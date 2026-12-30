// P3 — dashboards personalizados + personalização: lógica pura de visões
// nomeadas (salvar/aplicar/renomear/excluir/padrão, normalização contra
// permissões atuais), densidade, padrão de chaves de preferência e guardas
// estáticas de contraste/densidade nas telas novas. Sem navegador e sem
// Supabase. Uso: npm run test:personalizacao
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import {
  lerFonteExpandida, prepararModulosPuros,
} from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'personalizacao-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(relPath, outName) {
  const source = readFileSync(join(root, relPath), 'utf8')
    .replaceAll("from './schedule'", "from './schedule.mjs'")
    .replaceAll("from './types'", "from './types.mjs'")
    .replaceAll("from './preferences'", "from './preferences.mjs'")
    .replaceAll("from './birthdays'", "from './birthdays.mjs'")
    .replaceAll("from './hierarquia'", "from './hierarquia.mjs'")
    .replaceAll("from './permissions'", "from './permissions.mjs'")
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
const prefs = await loadTs('lib/preferences.ts', 'preferences.mjs');
await loadTs('lib/birthdays.ts', 'birthdays.mjs');
await loadTs('lib/permissions.ts', 'permissions.mjs');
await loadTs('lib/hierarquia.ts', 'hierarquia.mjs');
const dash = await loadTs('lib/dashboard.ts', 'dashboard.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };
const read = (rel) => lerFonteExpandida(root, rel);

// --- Padrão de chaves (sidebar/dashboard/densidade/tema) -------------------

check('chaves seguem calangoverso-<área>-v1[:usuário]; pessoais por usuário', () => {
  const pattern = /^calangoverso-[a-z]+-v1(:.+)?$/;
  for (const key of [
    prefs.themeStorageKey(), prefs.densityStorageKey(),
    prefs.shellStorageKey('u1'), prefs.dashboardStorageKey('u1'),
    dash.prefsStorageKey('u1'),
  ]) assert.match(key, pattern, key);
  // Tema/densidade são do dispositivo; dashboard/sidebar, por usuário.
  assert.equal(prefs.themeStorageKey(), 'calangoverso-theme-v1');
  assert.equal(prefs.densityStorageKey(), 'calangoverso-density-v1');
  assert.equal(prefs.shellStorageKey('u1'), 'calangoverso-shell-v1:u1');
  assert.notEqual(prefs.shellStorageKey('u1'), prefs.shellStorageKey('u2'));
  assert.equal(dash.prefsStorageKey('u1'), prefs.dashboardStorageKey('u1'));
  // Legadas só para migração (leitura), nunca padrão novo.
  assert.equal(prefs.legacyThemeStorageKey(), 'calangoverso-theme');
  assert.equal(prefs.legacyShellStorageKey(), 'calangoverso-shell-v1');
});

check('tema/densidade: parse com padrão seguro', () => {
  assert.equal(prefs.parseTheme('light'), 'light');
  assert.equal(prefs.parseTheme('dark'), 'dark');
  assert.equal(prefs.parseTheme(null), 'dark');
  assert.equal(prefs.parseTheme('lixo'), 'dark');
  assert.equal(prefs.parseDensity('confortavel'), 'confortavel');
  assert.equal(prefs.parseDensity('compacta'), 'compacta');
  assert.equal(prefs.parseDensity(null), 'compacta');
  assert.equal(prefs.parseDensity('enorme'), 'compacta');
  assert.equal(prefs.densityClass('confortavel'), 'density-confortavel');
  assert.equal(prefs.densityClass('compacta'), 'density-compacta');
});

// --- Visões nomeadas ---------------------------------------------------------

const ALL = [...dash.DASHBOARD_WIDGETS];
const SEM_FINANCEIRO = ALL.filter((id) => id !== 'financeiro');

check('salvar visão: snapshot da configuração atual, ativa, nome saneado', () => {
  let state = dash.emptyDashboardState(ALL);
  state = { ...state, current: dash.toggleWidget(state.current, 'radar') };
  state = { ...state, current: dash.moveWidget(state.current, 'agenda', -1) };
  const result = dash.createView(state, '  Dia   de competição  ', 'v1');
  assert.ok(result.ok);
  assert.equal(result.state.views.length, 1);
  assert.equal(result.state.views[0].name, 'Dia de competição');
  assert.deepEqual(result.state.views[0].prefs, state.current);
  assert.equal(result.state.activeViewId, 'v1');
  // Snapshot é cópia: mexer depois não altera a visão salva.
  const changed = { ...result.state, current: dash.toggleWidget(result.state.current, 'agenda') };
  assert.notDeepEqual(changed.views[0].prefs, changed.current);
  assert.ok(dash.isActiveViewModified(changed, ALL));
  assert.ok(!dash.isActiveViewModified(result.state, ALL));
});

check('salvar visão: nome vazio/duplicado (sem caixa) e limite são recusados', () => {
  const base = dash.createView(dash.emptyDashboardState(ALL), 'Competição', 'v1').state;
  assert.equal(dash.createView(base, '   ', 'v2').ok, false);
  assert.equal(dash.createView(base, 'competição', 'v2').ok, false);
  assert.equal(dash.createView(base, 'Outra', 'v1').ok, false);
  let full = dash.emptyDashboardState(ALL);
  for (let i = 0; i < dash.MAX_DASHBOARD_VIEWS; i += 1) {
    full = dash.createView(full, `Visão ${i}`, `v${i}`).state;
  }
  assert.equal(dash.createView(full, 'Mais uma', 'vx').ok, false);
  assert.equal(dash.normalizeViewName('x'.repeat(60)).length, dash.MAX_VIEW_NAME_LENGTH);
});

check('aplicar visão antiga sem permissão: widget some, visão não é apagada', () => {
  // Salva com Financeiro visível (OR6: nasce oculto, a pessoa mostra);
  // depois a pessoa perde finance.view.
  const shown = dash.emptyDashboardState(ALL);
  shown.current = dash.toggleWidget(shown.current, 'financeiro');
  const saved = dash.createView(shown, 'Gestão', 'v1').state;
  assert.ok(saved.views[0].prefs.order.includes('financeiro'));
  const applied = dash.applyView(
    { ...saved, current: dash.defaultPrefs(SEM_FINANCEIRO) }, 'v1', SEM_FINANCEIRO,
  );
  assert.ok(!applied.current.order.includes('financeiro'));
  assert.ok(!dash.visibleWidgets(applied.current).includes('financeiro'));
  assert.equal(applied.activeViewId, 'v1');
  // A visão guardada continua completa: se a permissão voltar, ele volta.
  assert.ok(applied.views[0].prefs.order.includes('financeiro'));
  const back = dash.applyView(applied, 'v1', ALL);
  assert.ok(dash.visibleWidgets(back.current).includes('financeiro'));
  // Resumo derivado avisa o widget sem permissão.
  // Sem o widget de atividade (mora em Administração), nenhum outro
  // nasce oculto: só o Financeiro mostrado fica indisponível.
  assert.deepEqual(dash.viewSummary(saved.views[0], SEM_FINANCEIRO),
    { visible: SEM_FINANCEIRO.length, hidden: 0, unavailable: 1 });
  // Visão desconhecida não muda nada.
  assert.equal(dash.applyView(saved, 'nada', ALL), saved);
});

check('aplicar visão: widget disponível que ela não conhecia entra oculto', () => {
  // Visão salva sem Financeiro (sem permissão na época); permissão chega.
  const saved = dash.createView(
    dash.emptyDashboardState(SEM_FINANCEIRO), 'Sem financeiro', 'v1',
  ).state;
  const applied = dash.applyView(saved, 'v1', ALL);
  assert.ok(applied.current.order.includes('financeiro'));
  assert.ok(applied.current.hidden.includes('financeiro'));
  assert.ok(!dash.visibleWidgets(applied.current).includes('financeiro'));
});

check('renomear/excluir/padrão e restaurar preset mantêm o resto', () => {
  let state = dash.createView(dash.emptyDashboardState(ALL), 'A', 'v1').state;
  state = dash.createView(state, 'B', 'v2').state;
  assert.equal(dash.renameView(state, 'v2', 'a').ok, false);
  assert.equal(dash.renameView(state, 'v2', '  ').ok, false);
  state = dash.renameView(state, 'v2', 'B renomeada').state;
  assert.equal(state.views[1].name, 'B renomeada');
  state = dash.setDefaultView(state, 'v2');
  assert.equal(state.defaultViewId, 'v2');
  assert.equal(dash.setDefaultView(state, 'nada').defaultViewId, 'v2');
  // Restaurar preset: volta à ordem do preset, visões e padrão ficam.
  const tweaked = { ...state, current: dash.toggleWidget(state.current, 'radar') };
  const restored = dash.restorePreset(tweaked, ALL);
  assert.deepEqual(restored.current, dash.defaultPrefs(ALL));
  assert.equal(restored.activeViewId, null);
  assert.equal(restored.views.length, 2);
  assert.equal(restored.defaultViewId, 'v2');
  // Excluir a padrão/ativa limpa as referências.
  const deleted = dash.deleteView({ ...state, activeViewId: 'v2' }, 'v2');
  assert.equal(deleted.views.length, 1);
  assert.equal(deleted.defaultViewId, null);
  assert.equal(deleted.activeViewId, null);
});

check('abertura: visão padrão é aplicada normalizada; sem padrão, última usada', () => {
  let state = dash.emptyDashboardState(ALL);
  state = { ...state, current: dash.toggleWidget(state.current, 'agenda') };
  state = dash.createView(state, 'Foco', 'v1').state;
  state = dash.setDefaultView(state, 'v1');
  // Última configuração usada era outra; abrir aplica a padrão.
  const lastUsed = { ...state, current: dash.defaultPrefs(ALL), activeViewId: null };
  const opened = dash.resolveInitialState(lastUsed, ALL);
  assert.ok(opened.current.hidden.includes('agenda'));
  assert.equal(opened.activeViewId, 'v1');
  // Padrão com widget sem permissão hoje: abre sem ele.
  const openedSemPermissao = dash.resolveInitialState(lastUsed, SEM_FINANCEIRO);
  assert.ok(!openedSemPermissao.current.order.includes('financeiro'));
  // Sem padrão: mantém a última configuração, normalizada.
  const noDefault = dash.resolveInitialState(
    { ...lastUsed, defaultViewId: null }, SEM_FINANCEIRO,
  );
  assert.deepEqual(noDefault.current, dash.defaultPrefs(SEM_FINANCEIRO));
});

check('parse do registro: formato antigo, novo, quebrado e visões sujas', () => {
  const legacy = dash.parseDashboardState(
    JSON.stringify({ order: ['agenda', 'indicadores'], hidden: ['agenda'] }), ALL,
  );
  assert.deepEqual(legacy.views, []);
  assert.equal(legacy.current.order[0], 'agenda');
  assert.deepEqual(legacy.current.hidden, ['agenda']);
  assert.deepEqual(dash.parseDashboardState('{quebrado', ALL),
    dash.emptyDashboardState(ALL));
  assert.deepEqual(dash.parseDashboardState(null, ALL), dash.emptyDashboardState(ALL));
  const dirty = dash.parseDashboardState(JSON.stringify({
    current: { order: ['financeiro', 'indicadores'], hidden: [] },
    views: [
      { id: 'v1', name: ' Boa ', prefs: { order: ['agenda', 'agenda', 'x'], hidden: ['radar'] } },
      { id: 'v1', name: 'Duplicada', prefs: { order: [], hidden: [] } },
      { id: 'v2', name: 'boa', prefs: { order: [], hidden: [] } },
      { name: 'Sem id', prefs: { order: [], hidden: [] } },
      'lixo',
    ],
    defaultViewId: 'sumiu',
    activeViewId: 'v1',
  }), SEM_FINANCEIRO);
  assert.equal(dirty.views.length, 1);
  assert.equal(dirty.views[0].name, 'Boa');
  assert.deepEqual(dirty.views[0].prefs.order, ['agenda']);
  assert.equal(dirty.defaultViewId, null);
  assert.equal(dirty.activeViewId, 'v1');
  // current salvo com Financeiro não vaza para quem perdeu a permissão.
  assert.ok(!dirty.current.order.includes('financeiro'));
});

// --- Contraste calculado + texto sobre cor de subsistema --------------------

function ratio(a, b) {
  const lum = (hex) => [0, 2, 4]
    .map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

check('pares corrigidos passam AA; os antigos falhavam', () => {
  const pass = [
    ['neutral-600/branco', '#525252', '#FFFFFF'],
    ['neutral-600/fundo #F5F5F5', '#525252', '#F5F5F5'],
    ['neutral-400/carbon-850', '#A3A3A3', '#171717'],
    ['branco/emerald-700', '#FFFFFF', '#047857'],
    ['branco/red-600 e hover red-700', '#FFFFFF', '#B91C1C'],
    ['red-700/branco (alerta)', '#B91C1C', '#FFFFFF'],
    ['emerald-700/branco', '#047857', '#FFFFFF'],
    ['amber-700/branco', '#B45309', '#FFFFFF'],
    ['yellow-700/branco (contorno seleção CAD)', '#A16207', '#FFFFFF'],
  ];
  for (const [name, fg, bg] of pass) {
    assert.ok(ratio(fg, bg) >= 4.5, `${name}: ${ratio(fg, bg).toFixed(2)}:1`);
  }
  for (const [fg, bg] of [
    ['#A3A3A3', '#FFFFFF'], ['#737373', '#F5F5F5'], ['#737373', '#171717'],
    ['#FFFFFF', '#059669'], ['#FFFFFF', '#EF4444'], ['#F87171', '#FFFFFF'],
  ]) assert.ok(ratio(fg, bg) < 4.5, `${fg}/${bg} deveria falhar`);
});

check('readableTextOn escolhe preto/branco pelo maior contraste', () => {
  for (const color of Object.values(schedule.SUBSYSTEM_COLORS)) {
    const text = schedule.readableTextOn(color);
    assert.ok(ratio(text, color) >= 4.5, `${text} sobre ${color}`);
  }
  assert.equal(schedule.readableTextOn('#0A0A0A'), '#FFFFFF');
  assert.equal(schedule.readableTextOn('#FFCC00'), '#000000');
  assert.equal(schedule.readableTextOn('não-é-cor'), '#000000');
});

// --- Guardas estáticas: telas novas sem o contraste quebrado ----------------

const scopedFiles = [
  ...readdirSync(join(root, 'components/modules'))
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => `components/modules/${f}`),
  'components/cad/cad-tree-panel.tsx',
];
// Superfícies sempre escuras (bg-neutral-950 + classe dark): neutral-400
// nelas é 7,9:1, correto nos dois temas.
const ALWAYS_DARK = [
  'Toda equipe tem uma história. A nossa tem um verso.</p>',
  'ID interno {internalId(member.id)}',
  'text-neutral-400">{member.full_name}',
  'text-neutral-400">Ingresso</dt>',
  'text-neutral-400">Curso</dt>',
];

check('telas novas: sem text-neutral-400/500 solto (ilegível num dos temas)', () => {
  const bad = [];
  for (const file of scopedFiles) {
    read(file).split('\n').forEach((line, index) => {
      if (ALWAYS_DARK.some((snippet) => line.includes(snippet))) return;
      for (const m of line.matchAll(/(?<![\w:-])text-neutral-(400|500)\b/g)) {
        bad.push(`${file}:${index + 1} ${m[0]}`);
      }
    });
  }
  assert.deepEqual(bad, []);
});

check('telas novas: sem branco sobre emerald claro, hover vermelho claro etc.', () => {
  const bad = [];
  for (const file of scopedFiles) {
    read(file).split('\n').forEach((line, index) => {
      if (/text-white/.test(line) && /(?<![\w:-])bg-emerald-(500|600)\b/.test(line)) {
        bad.push(`${file}:${index + 1} branco/emerald-claro`);
      }
      if (/hover:bg-(red|emerald)-500(?![/\w-])/.test(line)) {
        bad.push(`${file}:${index + 1} hover claro`);
      }
      if (/(?<![\w:-])text-(red-400|amber-600|emerald-600)\b/.test(line)) {
        bad.push(`${file}:${index + 1} texto claro no tema claro`);
      }
      if (/color: node\.color/.test(line)) {
        bad.push(`${file}:${index + 1} ícone na cor da entidade`);
      }
    });
  }
  assert.deepEqual(bad, []);
});

check('superfícies sempre escuras declaram dark (Pill/botões internos legíveis)', () => {
  assert.match(read('components/modules/membro-perfil.tsx'),
    /className="dark relative mb-4 overflow-hidden rounded-2xl bg-neutral-950/);
  // C2: diretório leve com banner do cabeçalho único, sem faixa
  // escura própria; identidade fica no título Nossa equipe.
  assert.match(read('components/modules/membros.tsx'), /variant="banner"/);
});

// --- Guardas estáticas: densidade + fiação das preferências ------------------

check('densidade: variáveis com piso de 40px e confortável de 44px', () => {
  const css = read('app/globals.css');
  assert.match(css, /--density-target: 2\.5rem/);
  assert.match(css, /html\.density-confortavel \{[^}]*--density-target: 2\.75rem/s);
  for (const cls of [
    'density-target', 'density-card', 'density-gap', 'density-list',
    'density-row', 'density-cell', 'density-indicator',
  ]) assert.ok(css.includes(`.${cls}`), cls);
  // Aplicada antes da pintura, junto do tema, nas chaves padronizadas.
  const layout = read('app/layout.tsx');
  assert.ok(layout.includes('calangoverso-theme-v1'));
  assert.ok(layout.includes('calangoverso-density-v1'));
  assert.ok(layout.includes('density-confortavel'));
  // Componentes compartilhados e base consomem as classes.
  const shared = read('components/modules/shared.tsx');
  for (const cls of ['density-card', 'density-indicator', 'density-cell', 'density-target']) {
    assert.ok(shared.includes(cls), `shared ${cls}`);
  }
  const ui = read('components/ui.tsx');
  assert.ok((ui.match(/density-target/g) ?? []).length >= 3);
  assert.match(ui, /placeholder:text-neutral-600/);
});

check('fiação: sidebar por usuário com migração; dashboard com visões', () => {
  const shell = read('components/shell.tsx');
  assert.ok(shell.includes('shellStorageKey(userId)'));
  assert.ok(shell.includes('legacyShellStorageKey()'));
  assert.ok(!shell.includes("localStorage.setItem('calangoverso-theme'"));
  assert.ok(shell.includes("export { useTheme } from './preferences'"));
  for (const removed of [
    'favorites', 'recents', 'Favoritos', 'Recentes', 'Favoritar',
    'Desfavoritar', 'toggleFavorite',
  ]) assert.ok(!shell.includes(removed), `sidebar sem ${removed}`);
  assert.ok(shell.includes('parseShellPrefs(legacy)'));
  assert.ok(shell.includes('JSON.stringify(migrated)'));
  const dashboard = read('components/modules/inicio-dashboard.tsx');
  for (const needle of [
    'createView', 'applyView', 'renameView', 'deleteView', 'setDefaultView',
    'restorePreset', 'resolveInitialState', 'DensityControl', 'Minhas visões',
  ]) assert.ok(dashboard.includes(needle), needle);
  const sistema = read('components/modules/sistema.tsx');
  assert.ok(sistema.includes('DensityControl'));
  const hook = read('components/preferences.tsx');
  assert.ok(hook.includes('PREFERENCES_EVENT'));
  assert.ok(hook.includes("addEventListener('storage'"));
});

console.log(`\n${passed} verificações de personalização passaram.`);
