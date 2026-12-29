// Integração P1 (seção 12 + 42): acessibilidade/responsividade estática,
// navegação × permissões por cargo, busca pura e indicadores puros do
// dashboard — sem navegador e sem Supabase. Uso: npm run test:a11y
//
// Limites declarados: isto NÃO exercita larguras/zoom no navegador real
// (320/360/768/1024/1440px, zoom 200%) nem leitor de tela; cobre o que é
// verificável no código-fonte e na lógica pura. A busca global vive
// acoplada ao shell (components/shell.tsx, frente de outra pessoa): aqui
// testamos a parte pura dela (searchableTabs filtrada por permissão) e a
// busca pura de tarefas/membros (lib/projects.ts). O dashboard em si
// (components/modules/central.tsx + app/(app)/inicio) também é de outra
// frente: testamos os indicadores puros que ele consome
// (lib/schedule.ts + lib/format.ts), sem tocar na tela.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import {
  lerFonteExpandida, prepararModulosPuros,
} from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'a11y-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(relPath, outName) {
  const source = readFileSync(join(root, relPath), 'utf8')
    .replaceAll("from './schedule'", "from './schedule.mjs'")
    .replaceAll("from './types'", "from './types.mjs'")
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const out = join(tmp, outName);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

await loadTs('lib/types.ts', 'types.mjs');
const schedule = await loadTs('lib/schedule.ts', 'schedule.mjs');
const proj = await loadTs('lib/projects.ts', 'projects.mjs');
const nav = await loadTs('lib/nav.ts', 'nav.mjs');
const perms = await loadTs('lib/permissions.ts', 'permissions.mjs');
const format = await loadTs('lib/format.ts', 'format.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

// ---------------------------------------------------------------------------
// Arquivos auditados estaticamente: tudo menos os reservados a outras
// frentes (shell/sidebar, dashboard/inicio+central, modelo-cad, cali-panels,
// globals.css — este último só é LIDO para conferir foco/movimento).
// ---------------------------------------------------------------------------
const RESERVED = new Set([
  'components/shell.tsx', 'components/modules/central.tsx',
  'components/modules/modelo-cad.tsx', 'components/cali/cali-panels.tsx',
  'app/(app)/inicio/page.tsx',
  // Dashboard/Início é de outra frente (arquivo criado durante a P1):
  'components/modules/inicio-dashboard.tsx',
]);
function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}
const tsxFiles = [...walk(join(root, 'app')), ...walk(join(root, 'components'))]
  .filter((f) => f.endsWith('.tsx'))
  .map((f) => relative(root, f))
  .filter((f) => !RESERVED.has(f));
const read = (rel) => lerFonteExpandida(root, rel);
const lineOf = (src, idx) => src.slice(0, idx).split('\n').length;

// Extrai <button ...>...</button> respeitando chaves/aspas do atributo.
function buttons(src) {
  const out = [];
  let i = 0;
  while (true) {
    const s = src.indexOf('<button', i);
    if (s < 0) break;
    let j = s + 7; let depth = 0; let q = null;
    while (j < src.length) {
      const c = src[j];
      if (q) { if (c === q) q = null; }
      else if (c === '"' || c === "'") q = c;
      else if (c === '{') depth += 1;
      else if (c === '}') depth -= 1;
      else if (c === '>' && depth === 0) break;
      j += 1;
    }
    const close = src.indexOf('</button>', j);
    if (close < 0) { i = j + 1; continue; }
    out.push({ open: src.slice(s, j + 1), inner: src.slice(j + 1, close), line: lineOf(src, s) });
    i = close + 9;
  }
  return out;
}

// --- Acessibilidade estática ------------------------------------------------

check('botão só-ícone sempre tem nome acessível (aria-label/title/texto)', () => {
  const bad = [];
  for (const file of tsxFiles) {
    for (const b of buttons(read(file))) {
      if (/aria-label|aria-labelledby|title=/.test(b.open)) continue;
      const text = b.inner.replace(/<[^>]+>/g, ' ').replace(/\{[^}]*\}/g, ' ')
        .replace(/\s+/g, ' ').trim();
      // Expressão que renderiza texto ({label}, {X_LABELS[s]}, {'Excluir?'})
      // também é nome acessível; ícone puro não é.
      const exprText = /\{[^}]*(\?\s*['"`][^'"`]+['"`]|['"`][^'"`]{2,}['"`])/.test(b.inner)
        || /\{\s*[A-Za-z_$][\w$.[\]]*\s*\}/.test(b.inner.replace(/<[^>]+>/g, ''))
        // {fullById.get(id)?.label ?? id}, {algo.toUpperCase()} etc.
        || /\{[^}]*(\?\?|\?\.|\.\w+\()/.test(b.inner.replace(/<[^>]+>/g, ''));
      if (!text && !exprText) bad.push(`${file}:${b.line}`);
    }
  }
  assert.deepEqual(bad, []);
});

check('toda imagem (<img>/<Image>) declara alt (vazio só decorativo)', () => {
  const bad = [];
  for (const file of tsxFiles) {
    const src = read(file);
    for (const m of src.matchAll(/<(?:img|Image)\b[^>]*>/gs)) {
      const lineStart = src.lastIndexOf('\n', m.index) + 1;
      if (src.slice(lineStart, m.index).trim().startsWith('//')) continue; // comentário
      if (!/\balt=/.test(m[0])) bad.push(`${file}:${lineOf(src, m.index)}`);
    }
  }
  assert.deepEqual(bad, []);
});

check('campo de busca (placeholder "Buscar…") tem aria-label, não só placeholder', () => {
  const bad = [];
  for (const file of tsxFiles) {
    const src = read(file);
    for (const m of src.matchAll(/<input\b[^>]*>/gs)) {
      if (/placeholder="Buscar/.test(m[0]) && !/aria-label/.test(m[0])) {
        bad.push(`${file}:${lineOf(src, m.index)}`);
      }
    }
  }
  assert.deepEqual(bad, []);
});

check('contraste: amarelo/vermelho ilegíveis no claro não voltam (text-calango-dark, text-red-500)', () => {
  // #D9AD00/branco = 2,12:1 e #EF4444/branco = 3,76:1 — abaixo do AA
  // (4,5:1) para texto normal. Substitutos: yellow-800 (6,85:1) no claro
  // com dark:text-calango, red-600 (4,83:1) com dark:text-red-400.
  const bad = [];
  for (const file of tsxFiles) {
    const src = read(file);
    for (const m of src.matchAll(/text-calango-dark|text-red-500/g)) {
      bad.push(`${file}:${lineOf(src, m.index)} ${m[0]}`);
    }
  }
  assert.deepEqual(bad, []);
});

check('tabela com min-width vive dentro de contêiner com rolagem horizontal', () => {
  const bad = [];
  for (const file of tsxFiles) {
    const src = read(file);
    for (const m of src.matchAll(/<table\b[^>]*min-w-\[\d+px\]/g)) {
      const before = src.slice(Math.max(0, m.index - 400), m.index);
      if (!/overflow-(x-)?auto/.test(before)) bad.push(`${file}:${lineOf(src, m.index)}`);
    }
  }
  assert.deepEqual(bad, []);
});

check('Modal compartilhado: labelledby, Esc, trap de Tab, retorno de foco, fechar 40px', () => {
  const ui = read('components/ui.tsx');
  assert.match(ui, /aria-modal="true"/);
  assert.match(ui, /aria-labelledby=\{`\$\{id\}-title`\}/);
  assert.match(ui, /e\.key === 'Escape'/);
  assert.match(ui, /e\.key === 'Tab'/);
  assert.match(ui, /opener\.focus\(\)/);
  assert.match(ui, /modalStack/); // Esc fecha só o modal do topo
  assert.match(ui, /aria-label="Fechar"[\s\S]{0,200}h-10 w-10/);
});

check('ações/campos principais com alvo >= 40px (btnPrimary/btnGhost/inputCls)', () => {
  const ui = read('components/ui.tsx');
  for (const name of ['inputCls', 'btnPrimary', 'btnGhost']) {
    const block = ui.slice(ui.indexOf(`export const ${name}`), ui.indexOf(';', ui.indexOf(`export const ${name}`)));
    assert.match(block, /min-h-10/, name);
  }
});

check('globals.css (leitura): foco visível e movimento reduzido declarados', () => {
  const css = read('app/globals.css');
  assert.match(css, /:focus-visible/);
  assert.match(css, /prefers-reduced-motion: reduce/);
});

check('título Edo nunca parte palavra: sem break-words e com trava no CSS', () => {
  const css = read('app/globals.css');
  const block = css.slice(css.indexOf('.font-title {'), css.indexOf('}', css.indexOf('.font-title {')));
  assert.match(block, /overflow-wrap: normal/);
  assert.match(block, /word-break: normal/);
  assert.match(block, /hyphens: none/);
  // Nenhum elemento com font-title pode carregar break-words (partia
  // MARCELO em MARCEL/O e a marca da sidebar em duas linhas).
  const hits = tsxFiles.flatMap((f) => read(f).split('\n')
    .filter((l) => l.includes('font-title') && l.includes('break-words'))
    .map((l) => `${f}: ${l.trim()}`));
  assert.deepEqual(hits, []);
  // Marca da sidebar em uma linha, tamanho que cabe nos 168px úteis.
  assert.match(read('components/shell.tsx'), /whitespace-nowrap font-title text-\[23px\]/);
});

check('Kanban: arrastar é só atalho — mover por botão/menu/select existe', () => {
  const src = read('components/modules/projetos.tsx');
  assert.match(src, /draggable=\{editable\}/);
  assert.match(src, /Mover para/); // menu do cartão + select no detalhe
  assert.match(src, /aria-label=\{`Voltar para /);
  assert.match(src, /aria-label=\{`Avançar para /);
  assert.match(src, /aria-label="Mover tarefa para"/);
});

check('viewport permite zoom (sem maximumScale/userScalable) e lang pt-BR', () => {
  const layout = read('app/layout.tsx');
  assert.doesNotMatch(layout, /maximumScale|userScalable/);
  assert.match(layout, /lang="pt-BR"/);
});

// --- Contraste calculado (WCAG 2.x, luminância relativa) --------------------

function ratio(a, b) {
  const lum = (hex) => {
    const rgb = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

check('pares principais passam AA (4,5:1 texto normal)', () => {
  const pairs = [
    ['preto sobre amarelo #FFCC00 (botão primário)', '#000000', '#FFCC00'],
    ['amarelo #FFCC00 sobre preto #0A0A0A (tema escuro)', '#FFCC00', '#0A0A0A'],
    ['yellow-800 sobre branco (link/ênfase no claro)', '#854D0E', '#FFFFFF'],
    ['neutral-600 sobre branco (texto secundário claro)', '#525252', '#FFFFFF'],
    ['neutral-600 sobre fundo #F5F5F5', '#525252', '#F5F5F5'],
    ['neutral-400 sobre carbon-850 #171717 (secundário escuro)', '#A3A3A3', '#171717'],
    ['red-600 sobre branco (destrutivo no claro)', '#DC2626', '#FFFFFF'],
    ['branco sobre red-600 (confirmar exclusão)', '#FFFFFF', '#DC2626'],
  ];
  for (const [name, fg, bg] of pairs) {
    assert.ok(ratio(fg, bg) >= 4.5, `${name}: ${ratio(fg, bg).toFixed(2)}:1`);
  }
  // E os pares proibidos de fato falham (documenta o porquê da guarda acima).
  assert.ok(ratio('#FFCC00', '#FFFFFF') < 3, 'amarelo sobre branco falha até AA grande');
  assert.ok(ratio('#D9AD00', '#FFFFFF') < 3, 'calango-dark sobre branco falha até AA grande');
});

// --- Navegação × permissões (integração nav.ts + permissions.ts) ------------

const ROLES = Object.keys(perms.ROLE_PERMISSIONS);
const hasFor = (...roles) => {
  const set = perms.memberPermissions({ status: 'ativo', roles });
  return (p) => set.has(p);
};

check('7 cargos: entrada de cada hub visível resolve "ok" e cai em aba permitida', () => {
  assert.equal(ROLES.length, 7);
  for (const role of ROLES) {
    const has = hasFor(role);
    for (const hub of nav.visibleHubs(has)) {
      const href = nav.hubEntryHref(hub, has);
      assert.ok(href, `${role}/${hub.slug}`);
      const aba = href.includes('?aba=') ? href.split('?aba=')[1] : null;
      assert.equal(nav.resolveHubTab(hub.slug, aba, has).state, 'ok', `${role} ${href}`);
    }
    // Barra mobile: no máximo 4, únicos, todos visíveis para o cargo.
    const bar = nav.mobilePrimaryHubs(has);
    assert.ok(bar.length <= 4 && new Set(bar.map((h) => h.slug)).size === bar.length, role);
    assert.ok(bar.every((h) => nav.visibleHubs(has).includes(h)), role);
  }
});

check('busca global (parte pura): searchableTabs só oferece aba permitida, href exato', () => {
  for (const role of ROLES) {
    const has = hasFor(role);
    for (const { hub, tab, href } of nav.searchableTabs(has)) {
      assert.ok(nav.tabPermitted(tab, has), `${role} ${hub.slug}/${tab.slug}`);
      assert.equal(href, nav.tabHref(hub, tab));
      assert.equal(nav.resolveHubTab(hub.slug,
        href.includes('?aba=') ? tab.slug : null, has).state, 'ok');
    }
  }
  // Trainee encontra só o dashboard agregado do Financeiro, nunca
  // Compras/Pilotos/Control Center pela busca.
  const traineeTabs = nav.searchableTabs(hasFor('trainee')).map((t) => t.tab.slug);
  assert.ok(traineeTabs.includes('financeiro'));
  for (const slug of ['compras', 'pilotos', 'controle', 'administracao']) {
    assert.ok(!traineeTabs.includes(slug), slug);
  }
});

check('matriz: selo não abre sensível; admin.access em nenhum cargo', () => {
  const selo = perms.memberPermissions(
    { status: 'ativo', roles: ['membro'], is_system_admin: true });
  const admin = (perm) => selo.has(perm);
  for (const p of ['members.view_health_data', 'members.view_personal_data',
    'members.view_emergency_contacts', 'members.export_sensitive_data']) {
    assert.equal(admin(p), false, p);
  }
  assert.equal(admin('admin.access'), true);
  for (const role of ROLES) {
    assert.equal(hasFor(role)('admin.access'), false, role);
  }
  assert.equal(hasFor('capitania')('members.view_health_data'), true);
  assert.equal(hasFor('orientador')('members.view_health_data'), true);
  assert.equal(hasFor('orientador')('members.edit_health_data'), false);
});

check('matriz: trainee/orientador não executam ação pela CalangoGPT', () => {
  for (const role of ['trainee', 'orientador']) {
    assert.equal(hasFor(role)('ai.use'), true, role);
    assert.equal(hasFor(role)('ai.execute_actions'), false, role);
  }
  assert.equal(hasFor('membro')('ai.execute_actions'), true);
});

check('membro inativo/nulo/cargo desconhecido: nenhuma permissão', () => {
  assert.equal(perms.memberPermissions(null).size, 0);
  assert.equal(perms.memberPermissions({ status: 'pendente', roles: ['capitania'], is_system_admin: true }).size, 0);
  assert.equal(perms.memberPermissions({ status: 'ativo', roles: ['cargo-x'] }).size, 0);
  assert.equal(perms.can(null, 'dashboard.view'), false);
  // Sem permissão nenhuma, só Configurações (aba sem permission) aparece.
  const tabs = nav.searchableTabs(() => false).map((t) => t.tab.slug);
  assert.deepEqual(tabs, ['configuracoes']);
});

// --- Busca pura (lib/projects.ts) --------------------------------------------

const now = new Date('2026-12-24T12:00:00Z').getTime();
const day = 86400000;
const iso = (offset) => new Date(now + offset * day).toISOString();
const task = (over) => ({
  id: 't', title: 'Tarefa', status: 'a_fazer', priority: 'media',
  assignee_ids: [], is_milestone: false, depends_on_ids: [],
  created_at: iso(-10), ...over,
});

check('busca de tarefas: sem acento/caixa, título+descrição, filtros combinam', () => {
  const tasks = [
    task({ id: 'a', title: 'Soldagem do chassi', description: 'MIG', subsystem_id: 'sub-est' }),
    task({ id: 'b', title: 'Revisão elétrica', description: 'soldagem de fios', subsystem_id: 'sub-ele' }),
    task({ id: 'c', title: 'Pintura', status: 'concluido' }),
  ];
  const ctx = { projects: [], now };
  const q = (filters) => proj.filterTasks(tasks,
    { ...proj.EMPTY_TASK_FILTERS, ...filters }, ctx).map((t) => t.id);
  assert.deepEqual(q({ q: 'SOLDAGEM' }), ['a', 'b']);
  assert.deepEqual(q({ q: 'eletrica' }), ['b']); // acento ignorado
  assert.deepEqual(q({ q: 'soldagem', subsystemId: 'sub-ele' }), ['b']);
  assert.deepEqual(q({ q: 'inexistente' }), []);
  assert.equal(proj.normalizeText('  Suspensão ÇÃ '), 'suspensao ca');
});

check('busca de membros: só nome, só ativos (e-mail/documento fora)', () => {
  const members = [
    { id: '1', full_name: 'Ana Suspensão', display_name: null, status: 'ativo', email: 'ana@x' },
    { id: '2', full_name: 'Bruno', display_name: 'Ana B.', status: 'ativo' },
    { id: '3', full_name: 'Ana Inativa', display_name: null, status: 'inativo' },
  ];
  assert.deepEqual(proj.searchMembers(members, 'ana').map((m) => m.id), ['1', '2']);
  assert.deepEqual(proj.searchMembers(members, 'ana@x'), []);
  assert.deepEqual(proj.searchMembers(members, '').map((m) => m.id), ['1', '2']);
});

// --- Indicadores puros do dashboard (lib/schedule.ts + lib/format.ts) --------

check('dashboard: progresso por subsistema derivado (feitas/atrasadas/bloqueadas)', () => {
  const subsystems = [
    { id: 's1', slug: 'estrutura', name: 'Estrutura', sort_order: 2 },
    { id: 's2', slug: 'freios', name: 'Freios', sort_order: 1 },
  ];
  const tasks = [
    task({ id: 'a', subsystem_id: 's1', status: 'concluido' }),
    task({ id: 'b', subsystem_id: 's1', status: 'em_andamento', due_at: iso(-1) }),
    task({ id: 'c', subsystem_id: 's1', status: 'a_fazer', depends_on_ids: ['b'] }),
  ];
  const [freios, estrutura] = schedule.subsystemProgress(subsystems, tasks, now);
  assert.equal(freios.subsystem.id, 's2'); // ordem por sort_order
  assert.deepEqual(
    { total: estrutura.total, done: estrutura.done, overdue: estrutura.overdue, blocked: estrutura.blocked },
    { total: 3, done: 1, overdue: 1, blocked: 1 });
  assert.ok(Math.abs(estrutura.ratio - 1 / 3) < 1e-9);
  assert.equal(freios.ratio, 0); // sem tarefas: 0, nunca NaN
});

check('dashboard: próximo prazo = marco aberto ou competição, o mais perto', () => {
  const tasks = [
    task({ id: 'm1', title: 'Carro anda', is_milestone: true, due_at: iso(10) }),
    task({ id: 'm2', title: 'Marco feito', is_milestone: true, status: 'concluido', due_at: iso(2) }),
    task({ id: 'm3', title: 'Não é marco', due_at: iso(1) }),
  ];
  const comps = [{ id: 'c1', name: 'Baja SAE Sul', starts_at: iso(5) }];
  const next = schedule.nextDeadline(tasks, comps, now);
  assert.equal(next.kind, 'competicao');
  assert.equal(next.days, 5);
  assert.equal(schedule.nextDeadline([], [], now), null);
  assert.equal(schedule.isTaskOverdue(task({ due_at: iso(-1) }), now), true);
  assert.equal(schedule.isTaskOverdue(task({ due_at: iso(-1), status: 'concluido' }), now), false);
});

check('dashboard: totais de compras excluem rejeitadas; formatação pt-BR', () => {
  const subsystems = [{ id: 's1', slug: 'estrutura', name: 'Estrutura', sort_order: 1 }];
  const purchases = [
    { id: 'p1', subsystem_id: 's1', status: 'aprovada', estimated_value: 100 },
    { id: 'p2', subsystem_id: 's1', status: 'rejeitada', estimated_value: 999 },
    { id: 'p3', subsystem_id: null, status: 'solicitada', estimated_value: 50 },
  ];
  const { groups, grandTotal } = schedule.purchaseGroups(purchases, subsystems);
  assert.equal(grandTotal, 150);
  assert.equal(groups.length, 2); // subsistema + geral
  assert.match(format.fmtMoney(1234.5), /R\$\s?1\.234,50/);
  assert.equal(format.fmtDate(null), 'não informada');
  assert.equal(format.fmtDate('não-é-data'), 'não informada');
  assert.equal(format.daysUntil(null), null);
});

// --- C3/C4: indicadores, empilhamento, semântica e alvos --------------------
// Escopo da onda: shared.tsx, shell.tsx, hub-view.tsx, globals.css.
// Verificação estática do padrão; altura real no celular e leitor de
// tela continuam fora do alcance deste teste (limite declarado acima).

check('C3: IndicatorStrip tem teto de 4, prioriza ativo/clicável e abre o excedente por botão nomeado', () => {
  const shared = read('components/modules/shared.tsx');
  assert.match(shared, /const MAX_INDICATORS = 4;/);
  assert.match(shared, /ranked\.slice\(0, MAX_INDICATORS\)/);
  // Prioridade do corte: ativo, depois href/onClick, por último estático.
  assert.match(shared, /item\.active \? 0 : item\.href \|\| item\.onClick \? 1 : 2/);
  // Excedente abre por botão nomeado com os números que faltam;
  // texto interno de indicador não vaza na tela (auditoria 2026-12-28).
  assert.match(shared, /Ver mais \$\{overflow\}/);
  assert.doesNotMatch(shared, /nesta aba/);
  assert.doesNotMatch(shared, /xl:grid-cols-6/); // faixa de 5/6 não volta
});

check('C3: celular compacto (2 colunas, valor menor, hint integral, padding menor)', () => {
  const shared = read('components/modules/shared.tsx');
  assert.match(shared, /'grid-cols-2 lg:grid-cols-4'/);
  assert.match(shared, /text-2xl font-bold leading-none sm:text-3xl/);
  assert.match(shared, /mt-1 block break-words text-xs leading-snug/);
  assert.doesNotMatch(shared, /mt-1 line-clamp-1 block break-words/);
  const css = read('app/globals.css');
  assert.match(css, /@media \(max-width: 639px\) \{\s*\.density-indicator \{ --density-indicator-pad-y: 0\.5rem; \}/);
});

check('Refinamento visual: tabelas, filtros e popovers se adaptam à largura', () => {
  const css = read('app/globals.css');
  const shared = read('components/modules/shared.tsx');
  const projects = read('components/modules/projetos.tsx');
  const shell = read('components/shell.tsx');
  const search = read('components/global-search.tsx');
  assert.match(css, /\.table-cards-mobile \.crud-primary-col \{ min-width: 13rem;/);
  assert.match(css, /\.table-cards-mobile \.crud-meta-col \{ min-width: 5\.5rem;/);
  assert.match(css, /\.table-cards-mobile \.crud-primary-col \{ overflow-wrap: anywhere;/);
  assert.match(shared, /index === 0 \? 'crud-primary-col' : 'crud-meta-col'/);
  assert.match(shared, /variant === 'tabela' \? 'lg:flex-nowrap'/);
  assert.match(shared, /<th scope="col" className=\{`density-cell px-3 text-right font-bold/);
  assert.match(shared, />Ações<\/th>/);
  assert.match(projects, /grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6/);
  assert.match(projects, /aria-label="Filtros rápidos de tarefas"/);
  for (const filter of ['Subsistema', 'Responsável', 'Prioridade', 'Projeto', 'Status', 'Ordenar por']) {
    assert.ok(projects.includes(filter));
  }
  assert.match(shell, /order-4 flex w-full min-w-0 items-center gap-2 xl:order-none xl:w-auto/);
  assert.match(shell, /ref=\{notificationsRef\} className="sm:relative"/);
  assert.match(shell, /ref=\{profileRef\} className="sm:relative"/);
  assert.match(search, /max-\[479px\]:min-w-\[8rem\]/);
});

check('C3: rótulo da faixa só vira texto visível com número ou regra', () => {
  const shared = read('components/modules/shared.tsx');
  assert.match(shared, /function labelCarriesRule/);
  assert.match(shared, /aria-label=\{showLabel \? undefined : label \?\? 'Indicadores'\}/);
  assert.match(shared, /aria-labelledby=\{showLabel \? labelId : undefined\}/);
});

check('C3: zero neutro, verde com 0 só com hint de fila limpa', () => {
  const shared = read('components/modules/shared.tsx');
  assert.match(shared, /function isZeroValue/);
  assert.match(shared, /function hintDeclaresCleanQueue/);
  assert.match(shared, /item\.tone === 'green' && isZeroValue\(item\.value\)\s*&& !hintDeclaresCleanQueue\(item\.hint\)\s*\? 'neutral'/);
});

check('C3/C4: SectionBlock h2 text-lg nomeia a região sem aria-label duplicado', () => {
  const shared = read('components/modules/shared.tsx');
  assert.match(shared, /<section id=\{id\} aria-labelledby=\{titleId\}/);
  assert.doesNotMatch(shared, /aria-label=\{title\}/);
  assert.match(shared, /<h2 id=\{titleId\} className="font-title text-lg/);
  // h3 de cartão genérico nunca maior que o h2 da seção.
  assert.doesNotMatch(shared, /1\.875rem/);
});

check('C3/C4: FilterBar com busca em largura total no celular e alvos de 40px', () => {
  const shared = read('components/modules/shared.tsx');
  assert.match(shared, /className="filter-bar mb-4 flex flex-wrap/);
  assert.match(shared, /relative w-full min-w-0 basis-full sm:w-auto/);
  assert.match(shared, /min-h-10 w-full pl-9/);
  const css = read('app/globals.css');
  assert.match(css, /\.filter-bar button, \.filter-bar select, \.filter-bar input, \.filter-bar a \{\s*min-height: var\(--density-target\);/);
});

check('Pacote 03: busca genérica diferencia vazio de filtro e formulário protege envio', () => {
  const shared = read('components/modules/shared.tsx');
  const crud = shared.slice(shared.indexOf('export function SimpleCrud'), shared.indexOf('export function SeasonSelect'));
  assert.ok(crud.includes('normalizeText(String(r[k]'));
  assert.ok(crud.includes('searching && filteredTotal === 0'));
  assert.ok(crud.includes('Limpar busca'));
  assert.ok(crud.includes('required={f.required}'));
  assert.ok(crud.includes('<form onSubmit='));
  assert.ok(crud.includes('type="submit"'));
  assert.ok(crud.includes('savingRef.current = true'));
  assert.ok(crud.includes('finally {'));
  assert.ok(crud.includes('savingRef.current = false'));
  assert.ok(crud.includes('onClose={closeForm}'));
  const central = read('components/modules/central.tsx');
  assert.ok(central.includes("parseMyTaskFilter(searchParams.get('filtro'))"));
  assert.ok(central.includes("params.set('filtro', next)"));
  assert.ok(central.includes("query.trim() ? 'Limpar busca' : 'Ver tarefas abertas'"));
});
check('C4: skip link antes de sidebar/header, main com id e tabIndex -1, um só', () => {
  const shell = read('components/shell.tsx');
  const skip = shell.indexOf('href="#conteudo"');
  assert.ok(skip > 0);
  assert.ok(skip < shell.indexOf('<aside'), 'skip link antes da sidebar');
  assert.ok(skip < shell.indexOf('<header'), 'skip link antes do header');
  assert.equal(shell.split('href="#conteudo"').length - 1, 1);
  assert.match(shell, /<main id="conteudo" tabIndex=\{-1\}/);
  assert.match(shell, /focus:inline-flex focus:min-h-10/);
});

check('C4: shell não emite heading (h1 da página é o primeiro) e alvos >= 40px', () => {
  const shell = read('components/shell.tsx');
  assert.doesNotMatch(shell, /<h[1-6][\s>]/);
  assert.doesNotMatch(shell, /min-h-[89]\b/); // marcar lidas/retry pequenos não voltam
  // Selo compacto: desenho pequeno, área de toque 40x40.
  assert.match(shell, /absolute -right-1 -top-1 grid h-10 w-10 place-items-center/);
  assert.doesNotMatch(shell, /className="absolute -right-0\.5 -top-0\.5 flex h-5/);
});

check('C4: abas do hub são nav com aria-current e descrição acessível, sem tablist falso', () => {
  const hub = read('components/hub-view.tsx');
  assert.doesNotMatch(hub, /role="tablist"|role="tab"|aria-selected/);
  assert.match(hub, /<nav aria-label=\{`Abas de \$\{hub\.label\}`\}>/);
  assert.match(hub, /aria-current=\{active \? 'page' : undefined\}/);
  // Descrição por aria-describedby + texto oculto/visível, nunca só title.
  assert.match(hub, /aria-describedby=\{tab\.description/);
  assert.match(hub, /className="sr-only">\s*\{tab\.description\}/);
  assert.doesNotMatch(hub, /title=\{tab\.description\}/);
  // Teclado da barra continua: setas, Home, End, Esc.
  for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End', 'Escape']) {
    assert.match(hub, new RegExp(`case '${key}'`), key);
  }
  assert.match(hub, /flex min-h-10 max-w-full items-center/); // alvo da aba
});


check('ícones dos sete subsistemas: grade única, cor e rótulo acessível', () => {
  const icon = read('components/subsystem-icon.tsx');
  for (const slug of [
    'powertrain', 'suspensao-direcao', 'freios', 'eletronica',
    'estrutura', 'calculo-estrutural', 'gestao',
  ]) {
    assert.match(icon, new RegExp(`'${slug}'`), slug);
  }
  assert.doesNotMatch(icon, /ergonomia: \{/);
  assert.match(icon, /viewBox="0 0 48 48"/);
  assert.match(icon, /strokeWidth=\{detailed \? 2\.4 : 3\.6\}/);
  // Dois desenhos por subsistema, sem moldura em nenhum tamanho.
  assert.match(icon, /const DETAILED/);
  assert.match(icon, /const SIMPLE/);
  assert.doesNotMatch(icon, /FRAME_MIN_SIZE|<polygon|hexagon/i);
  assert.match(icon, /detailed \? DETAILED\[key\] : SIMPLE\[key\]/);
  // Ícone grande maior nos cards e na legenda do Modelo CAD.
  assert.match(read('components/modules/engenharia.tsx'), /<SubsystemIcon slug=\{s\.slug\} size=\{44\}/);
  assert.match(read('components/modules/modelo-cad.tsx'), /<SubsystemIcon slug=\{subsystem\.slug\} size=\{40\}/);
  assert.match(icon, /aria-hidden=\{label \? undefined : true\}/);
  assert.match(icon, /aria-label=\{label\}/);
  const shared = read('components/modules/shared.tsx');
  assert.match(shared, /<SubsystemIcon/);
  // Família nova: detalhado só a partir de 32px, compacto corrigido
  // nos três fracos e Suspensão vertical, sem mola inclinada.
  assert.match(icon, /DETAILED_MIN_SIZE = 32/);
  assert.doesNotMatch(icon, /rotate\(2[89]/);
  // Usos novos: página do subsistema com detalhado de 40px ao lado
  // do nome, busca global com 16px e Financeiro na linha do gasto.
  assert.match(read('components/modules/engenharia.tsx'),
    /<SubsystemIcon slug=\{s\.slug\} size=\{40\}/);
  const busca = read('components/global-search.tsx');
  assert.match(busca, /<SubsystemIcon[\s\S]{0,120}size=\{16\}/);
  assert.match(busca, /subsystemId/);
  assert.match(read('components/modules/recursos.tsx'),
    /<SubsystemDot subsystemId=\{row\.subsystem_id\} \/>/);
});

console.log(`\n${passed} verificações de acessibilidade/integração passaram.`);
