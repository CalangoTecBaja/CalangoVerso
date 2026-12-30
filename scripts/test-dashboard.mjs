// Exercita a lógica pura do Dashboard do Início (lib/dashboard.ts),
// nas três faixas da revisão I1 a I4: presets por cargo definindo a
// faixa da equipe, disponibilidade por permissão (bloco nunca concede
// acesso), personalização (ordem/ocultos e migração da preferência
// antiga), faixa Precisa de você por urgência com estado calmo, cartão
// do carro com marcos seguintes, Radar compacto, Agenda de sete dias,
// aniversários em faixa fina, financeiro autorizado e atividade
// recente sem dado sensível, mais o seed demo e checagens da UI.
// Sem navegador e sem Supabase.
// Uso: npm run test:dashboard
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'dashboard-test-'));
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
await loadTs('lib/preferences.ts', 'preferences.mjs');
const schedule = await loadTs('lib/schedule.ts', 'schedule.mjs');
await loadTs('lib/birthdays.ts', 'birthdays.mjs');
const perms = await loadTs('lib/permissions.ts', 'permissions.mjs');
const hier = await loadTs('lib/hierarquia.ts', 'hierarquia.mjs');
const dash = await loadTs('lib/dashboard.ts', 'dashboard.mjs');
const proj = await loadTs('lib/projects.ts', 'projects.mjs');
const nav = await loadTs('lib/nav.ts', 'nav.mjs');
const demo = await loadTs('lib/demo-data.ts', 'demo-data.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const DAY = 86400000;
// Meio-dia local: saudação determinística independente do fuso da máquina.
// Meio-dia em America/Bahia: a saudação é civil, não do servidor.
const now = Date.UTC(2026, 11, 24, 15, 0, 0);
const iso = (offsetDays) => new Date(now + offsetDays * DAY).toISOString();

const member = (over = {}) => ({
  id: 'u1', full_name: 'Ana Teste', email: 'ana@exemplo', roles: ['membro'],
  subsystem_ids: ['sub-a'], primary_subsystem_id: 'sub-a', status: 'ativo',
  course: 'Engenharia de Controle e Automação', entry_year: 2024,
  created_at: iso(-90), ...over,
});
const task = (over = {}) => ({
  id: 't', title: 'Tarefa', status: 'a_fazer', priority: 'media',
  assignee_ids: ['u1'], subsystem_id: 'sub-a', is_milestone: false,
  depends_on_ids: [], created_at: iso(-10), ...over,
});
const emptyData = (over = {}) => ({
  seasons: [], members: [], prototypes: [], subsystems: [], projects: [],
  tasks: [], task_comments: [], task_checklist_items: [], task_links: [],
  task_history: [], announcements: [], events: [], inventory_items: [],
  inventory_transactions: [], tools: [], purchase_requests: [],
  financial_transactions: [], sponsors: [], competitions: [],
  driver_records: [], recruitment_processes: [], candidates: [],
  knowledge_articles: [], documents: [], validation_records: [],
  nonconformities: [], notifications: [], ideas: [], idea_votes: [],
  reminders: [], entity_relationships: [], task_dependencies: [],
  graph_views: [], graph_node_positions: [], impact_simulations: [],
  member_personal_data: [], member_health_data: [],
  member_emergency_contacts: [], member_history: [],
  sensitive_access_logs: [], member_data_requests: [],
  member_completeness: [], ai_conversations: [], ai_messages: [],
  ai_memories: [], ai_action_runs: [], ai_audit_logs: [],
  ai_usage_records: [], ai_knowledge_chunks: [], ai_drafts: [],
  ai_settings: [], ...over,
});
const hasFor = (...roles) => {
  const set = hier.effectiveMemberPermissions(member({ roles }));
  return (p) => set.has(p);
};
const inputFor = (data, user, over = {}) => {
  const set = hier.effectiveMemberPermissions(user);
  return { data, user, has: (p) => set.has(p), now, ...over };
};

// --- Presets por cargo ------------------------------------------------------
check('preset por cargo: ordem das faixas e recorte do Radar', () => {
  assert.equal(dash.presetForRoles(['capitania']).key, 'capitania');
  assert.deepEqual(dash.presetForRoles(['capitania']).order.slice(0, 4),
    ['precisa', 'carro', 'radar', 'agenda']);
  assert.equal(dash.presetForRoles(['capitania']).radarScope, 'completo');
  assert.equal(dash.presetForRoles(['vice-capitania']).radarScope, 'completo');
  assert.equal(dash.presetForRoles(['gerente']).radarScope, 'proprio-primeiro');
  assert.equal(dash.presetForRoles(['lider_subsistema']).radarScope, 'proprio-recolhido');
  assert.equal(dash.presetForRoles(['membro']).radarScope, 'proprio-recolhido');
  assert.equal(dash.presetForRoles(['trainee']).radarScope, 'proprio-recolhido');
  // Membro e Trainee: Agenda antes do Radar recolhido.
  for (const role of ['membro', 'trainee']) {
    const order = dash.presetForRoles([role]).order;
    assert.ok(order.indexOf('agenda') < order.indexOf('radar'), role);
    assert.equal(order[0], 'precisa', role);
    assert.equal(order[1], 'carro', role);
  }
  // Orientador: carro e agenda primeiro, sem faixa pessoal de tarefa.
  assert.deepEqual(dash.presetForRoles(['orientador']).order.slice(0, 2),
    ['carro', 'agenda']);
  const orientador = dash.availableWidgets(
    hasFor('orientador'), dash.presetForRoles(['orientador']));
  assert.ok(!orientador.includes('precisa'), 'orientador sem Precisa de você');
  assert.deepEqual(orientador.slice(0, 2), ['carro', 'agenda']);
  assert.equal(dash.presetForRoles([]).key, 'membro');
});

check('cargos acumulados: maior responsabilidade institucional vence', () => {
  assert.equal(dash.presetForRoles(['capitania']).key, 'capitania');
  assert.equal(dash.presetForRoles(['vice-capitania', 'gerente']).key, 'vice-capitania');
  assert.equal(dash.presetForRoles(['membro', 'lider_subsistema']).key, 'lider_subsistema');
});

// --- Disponibilidade: widget nunca concede acesso ---------------------------
check('financeiro só com finance.view, em qualquer preset', () => {
  for (const roles of [['membro'], ['trainee'], ['lider_subsistema'], ['gerente'], ['orientador']]) {
    const available = dash.availableWidgets(hasFor(...roles), dash.presetForRoles(roles));
    assert.ok(!available.includes('financeiro'), roles.join(','));
  }
  for (const roles of [['capitania'], ['vice-capitania']]) {
    const available = dash.availableWidgets(hasFor(...roles), dash.presetForRoles(roles));
    assert.ok(available.includes('financeiro'), roles.join(','));
  }
});

check('aniversários só com members.view_directory', () => {
  const preset = dash.presetForRoles(['membro']);
  assert.ok(dash.availableWidgets(hasFor('membro'), preset).includes('aniversarios'));
  assert.ok(!dash.availableWidgets(
    (p) => p !== 'members.view_directory', preset).includes('aniversarios'));
});

check('sem permissão nenhuma, nenhum widget; trainee mantém o básico', () => {
  assert.deepEqual(dash.availableWidgets(() => false, dash.presetForRoles(['capitania'])), []);
  const trainee = dash.availableWidgets(hasFor('trainee'), dash.presetForRoles(['trainee']));
  assert.deepEqual(trainee, ['precisa', 'carro', 'agenda', 'radar', 'aniversarios']);
  // Atividade recente saiu do dashboard para Administração (2026-12-30).
  assert.ok(!dash.DASHBOARD_WIDGETS.includes('atividade'));
});

// --- Personalização ---------------------------------------------------------
check('personalização: mover entre visíveis, ocultar, mostrar, restaurar', () => {
  const available = ['precisa', 'agenda', 'carro', 'financeiro', 'radar'];
  let prefs = dash.defaultPrefs(available);
  // Financeiro nasce oculto, sem repetir aba vizinha.
  assert.deepEqual(prefs.hidden, ['financeiro']);
  prefs = dash.toggleWidget(prefs, 'financeiro');
  prefs = dash.moveWidget(prefs, 'agenda', -1);
  assert.deepEqual(dash.visibleWidgets(prefs),
    ['agenda', 'precisa', 'carro', 'financeiro', 'radar']);
  prefs = dash.toggleWidget(prefs, 'precisa');
  assert.deepEqual(dash.visibleWidgets(prefs), ['agenda', 'carro', 'financeiro', 'radar']);
  // Oculto não é obstáculo: carro sobe direto para antes da agenda.
  prefs = dash.moveWidget(prefs, 'carro', -1);
  assert.deepEqual(dash.visibleWidgets(prefs), ['carro', 'agenda', 'financeiro', 'radar']);
  prefs = dash.toggleWidget(prefs, 'precisa');
  assert.ok(dash.visibleWidgets(prefs).includes('precisa'));
  // Extremos não quebram.
  assert.deepEqual(dash.moveWidget(prefs, dash.visibleWidgets(prefs)[0], -1), prefs);
  assert.deepEqual(dash.defaultPrefs(available), { order: available, hidden: ['financeiro'] });
  // Preferência antiga migra: indicadores vira precisa, marco vira
  // carro, atividade (mora em Administração) é descartada sem quebrar
  // ordem nem ocultos da pessoa.
  const antiga = dash.parsePrefs(
    JSON.stringify({
      order: ['atividade', 'marco', 'indicadores', 'radar'],
      hidden: ['atividade', 'indicadores'],
    }),
    ['precisa', 'carro', 'agenda', 'radar'],
  );
  assert.deepEqual(antiga.order, ['carro', 'precisa', 'radar', 'agenda']);
  assert.deepEqual(antiga.hidden, ['precisa']);
});

check('preferência salva normaliza: desconhecido sai, novo entra, lixo vira preset', () => {
  const available = ['precisa', 'agenda', 'carro'];
  const prefs = dash.parsePrefs(
    JSON.stringify({ order: ['carro', 'financeiro', 'carro', 42], hidden: ['agenda', 'x'] }),
    available,
  );
  assert.deepEqual(prefs.order, ['carro', 'precisa', 'agenda']);
  assert.deepEqual(prefs.hidden, ['agenda']);
  assert.deepEqual(dash.parsePrefs('{quebrado', available), dash.defaultPrefs(available));
  assert.deepEqual(dash.parsePrefs(null, available), dash.defaultPrefs(available));
  assert.equal(dash.prefsStorageKey('u1'), 'calangoverso-dashboard-v1:u1');
  assert.notEqual(dash.prefsStorageKey('u1'), dash.prefsStorageKey('u2'));
});

// --- Bloco A: saudação -------------------------------------------------------
check('saudação: temporada/protótipo atuais sem eleger aposentado', () => {
  const data = emptyData({
    seasons: [
      { id: 's-old', name: 'Temporada antiga', year: 2025, is_current: false },
      { id: 's-now', name: 'Temporada 2026', year: 2026, is_current: true },
    ],
    prototypes: [
      { id: 'p-old', name: 'Carro aposentado', season_id: 's-old', status: 'Aposentado', created_at: iso(-400) },
      { id: 'p-now', name: 'Carro 4x4', season_id: 's-now', status: 'Em construção', created_at: iso(-100) },
    ],
  });
  const greeting = dash.greetingContext(inputFor(data, member({ display_name: 'Ana Clara' })));
  assert.equal(greeting.greeting, 'Boa tarde');
  assert.equal(greeting.firstName, 'Ana');
  assert.equal(greeting.season.id, 's-now');
  assert.equal(greeting.prototype.id, 'p-now');
  const empty = dash.greetingContext(inputFor(emptyData(), member()));
  assert.equal(empty.season, null);
  assert.equal(empty.prototype, null);
  assert.ok(!('pending' in empty), 'pendência saiu da saudação para a faixa');
  assert.ok(!('shortcuts' in empty), 'atalho duplicado saiu da saudação');
});

check('faixa Precisa de você: urgência, assinaturas, contexto e calma', () => {
  const data = emptyData({
    tasks: [
      task({ id: 'late', due_at: iso(-2) }),
      task({ id: 'blocked', status: 'bloqueado', due_at: iso(5) }),
      task({ id: 'soon', due_at: iso(3) }),
      task({ id: 'other-late', assignee_ids: ['u2'], due_at: iso(-1) }),
    ],
    reminders: [
      { id: 'r1', title: 'Vencido meu', due_at: iso(-1), assignee_id: 'u1', is_done: false, created_at: iso(-3) },
      { id: 'r2', title: 'Vencido alheio', due_at: iso(-1), assignee_id: 'u2', is_done: false, created_at: iso(-3) },
    ],
    notifications: [
      { id: 'n1', title: 'Minha', user_id: 'u1', is_read: false, created_at: iso(-1) },
      { id: 'n2', title: 'Alheia', user_id: 'u2', is_read: false, created_at: iso(-1) },
    ],
  });
  const faixa = dash.precisaDeVoce(inputFor(data, member({ roles: ['trainee'] })), 2);
  // Atrasado e vencido primeiro (tarefa, lembrete, assinaturas), depois
  // bloqueado, prazo de sete dias e notificação por último. Cada
  // contagem uma vez, sem cartão repetido.
  assert.deepEqual(faixa.items.map((i) => i.id), [
    'tarefas-atrasadas', 'lembretes-vencidos', 'assinaturas',
    'tarefas-bloqueadas', 'prazos-semana', 'notificacoes',
  ]);
  assert.deepEqual(faixa.items.map((i) => i.urgency), [0, 0, 0, 1, 2, 4]);
  assert.equal(faixa.items.find((i) => i.id === 'assinaturas').count, 2);
  assert.equal(faixa.items.find((i) => i.id === 'assinaturas').href,
    '/documentos-e-assinaturas?aba=para-assinar');
  // Minhas atividades abertas é contexto no fim da faixa, sem recortes.
  assert.equal(faixa.openMine, 3);
  assert.equal(faixa.calm, false);
  // Sem pendência e sabendo que não há assinatura vencendo: calma
  // declarada. Sem saber das assinaturas, nenhuma calma falsa.
  const calma = dash.precisaDeVoce(inputFor(emptyData(), member()), 0);
  assert.deepEqual(calma.items, []);
  assert.equal(calma.calm, true);
  assert.equal(calma.openMine, 0);
  assert.equal(dash.precisaDeVoce(inputFor(emptyData(), member()), null).calm, false);
  assert.equal(dash.precisaDeVoce(inputFor(emptyData(), member())).calm, false);
});

// --- Linha de apoio da equipe e destinos da faixa ----------------------------------------------------
check('linha da equipe sem Membros ativos e faixa sem segunda cópia', () => {
  const data = emptyData({
    members: [member(), member({ id: 'u2', full_name: 'Beto' }),
      member({ id: 'u3', full_name: 'Cida', status: 'arquivado' })],
    tasks: [
      task({ id: 'a', status: 'em_andamento', due_at: iso(3) }),
      task({ id: 'b', status: 'em_revisao', due_at: iso(-1) }),
      task({ id: 'c', status: 'a_fazer', due_at: iso(20), depends_on_ids: ['a'] }),
      task({ id: 'd', assignee_ids: ['u2'], due_at: iso(-3) }),
      task({ id: 'e', status: 'concluido', completed_at: iso(-2) }),
    ],
    notifications: [
      { id: 'n1', title: 'Geral', is_read: false, created_at: iso(-2), href: '/inicio?aba=comunicados' },
      { id: 'n2', title: 'Minha', user_id: 'u1', is_read: false, created_at: iso(-1), href: '/projetos' },
      { id: 'n3', title: 'Alheia', user_id: 'u2', is_read: false, created_at: iso(-1) },
      { id: 'n4', title: 'Lida', user_id: 'u1', is_read: true, created_at: iso(-4) },
    ],
  });
  const faixa = dash.precisaDeVoce(inputFor(data, member()), 0);
  const byId = Object.fromEntries(faixa.items.map((i) => [i.id, i]));
  assert.equal(byId['tarefas-atrasadas'].count, 1);
  assert.equal(byId['tarefas-bloqueadas'].count, 1);
  assert.equal(byId['prazos-semana'].count, 1);
  assert.equal(byId.notificacoes.count, 2);
  assert.equal(byId.notificacoes.href, '/projetos');
  assert.equal(faixa.openMine, 3);
  // Uma contagem por destino: nenhum id repetido na faixa.
  assert.equal(new Set(faixa.items.map((i) => i.id)).size, faixa.items.length);

  const line = dash.teamSupportLine(inputFor(data, member()));
  const institutional = Object.fromEntries(line.map((i) => [i.id, i]));
  assert.equal(institutional['equipe-abertas'].value, 4);
  assert.match(institutional['equipe-abertas'].hint, /1\/5/);
  assert.equal(institutional['equipe-atrasadas'].value, 2);
  assert.equal(institutional['equipe-bloqueadas'].value, 1);
  assert.equal(institutional['equipe-abertas'].href, '/projetos?status=abertas&visao=lista');
  assert.equal(institutional['equipe-atrasadas'].href, '/projetos?atrasadas=1&visao=lista');
  assert.equal(institutional['equipe-bloqueadas'].href, '/projetos?bloqueadas=1&visao=lista');
  assert.ok(!line.some((i) => i.id === 'membros'), 'Membros ativos fora');
  assert.ok(line.every((i) => i.href.startsWith('/')));
  // Sem projects.view, linha nenhuma.
  assert.deepEqual(dash.teamSupportLine({
    data, user: member(), now, has: () => false,
  }), []);
});

// Porta da faixa e da linha até a leitura do destino: o href gerado,
// depois da normalização que o chip aplica, tem de ser lido pelo
// parser da tela de destino com o filtro prometido.
check('faixa e linha até o destino: filtro sobrevive e é lido', () => {
  const data = emptyData({
    members: [member()],
    tasks: [
      task({ id: 'a', status: 'em_andamento', due_at: iso(3) }),
      task({ id: 'b', status: 'em_revisao', due_at: iso(-1) }),
      task({ id: 'c', status: 'a_fazer', due_at: iso(20), depends_on_ids: ['a'] }),
    ],
  });
  const faixa = dash.precisaDeVoce(inputFor(data, member()), 0);
  const byId = Object.fromEntries(faixa.items.map((i) => [i.id, i]));
  for (const [id, filtro] of Object.entries({
    'tarefas-atrasadas': 'atraso', 'tarefas-bloqueadas': 'bloqueadas',
    'prazos-semana': 'semana',
  })) {
    const url = new URL(nav.resolveLegacyHref(byId[id].href), 'https://example.test');
    assert.equal(url.pathname, '/inicio', id);
    assert.equal(url.searchParams.get('aba'), 'minhas-atividades', id);
    assert.equal(proj.parseMyTaskFilter(url.searchParams.get('filtro')), filtro, id);
  }
  const abertasUrl = new URL(
    nav.resolveLegacyHref(faixa.openMineHref), 'https://example.test');
  assert.equal(proj.parseMyTaskFilter(abertasUrl.searchParams.get('filtro')), 'abertas');
  const institutional = Object.fromEntries(
    dash.teamSupportLine(inputFor(data, member())).map((i) => [i.id, i]));
  const abertas = proj.parseTaskFilters(new URL(
    nav.resolveLegacyHref(institutional['equipe-abertas'].href), 'https://example.test',
  ).searchParams);
  assert.equal(abertas.status, 'abertas');
  assert.equal(abertas.view, 'lista');
  const atrasadas = proj.parseTaskFilters(new URL(
    nav.resolveLegacyHref(institutional['equipe-atrasadas'].href), 'https://example.test',
  ).searchParams);
  assert.equal(atrasadas.onlyOverdue, true);
  assert.equal(atrasadas.view, 'lista');
  const bloqueadas = proj.parseTaskFilters(new URL(
    nav.resolveLegacyHref(institutional['equipe-bloqueadas'].href), 'https://example.test',
  ).searchParams);
  assert.equal(bloqueadas.onlyBlocked, true);
  assert.equal(bloqueadas.view, 'lista');
});

// --- Cartão do carro: marco, competição e seguintes --------------------------------------
check('marco vence competição mais distante e progresso vem das dependências', () => {
  const data = emptyData({
    tasks: [
      task({ id: 'dep1', status: 'concluido' }),
      task({ id: 'dep2', status: 'em_andamento' }),
      task({
        id: 'marco', title: 'Chassi liberado', is_milestone: true,
        due_at: iso(9), depends_on_ids: ['dep1', 'dep2'],
      }),
    ],
    competitions: [{ id: 'comp', name: 'Etapa SAE', starts_at: iso(60), status: 'Planejada', created_at: iso(-5) }],
  });
  const milestone = dash.nextMilestone(inputFor(data, member()));
  assert.equal(milestone.kind, 'marco');
  assert.equal(milestone.days, 9);
  assert.equal(milestone.href, '/projetos?tarefa=marco');
  assert.deepEqual(milestone.progress, {
    done: 1, total: 2, label: 'dependências do marco concluídas',
  });
});

check('competição sem vínculo não inventa progresso; com lembretes, calcula', () => {
  const competition = { id: 'comp', name: 'Etapa SAE', starts_at: iso(30), status: 'Planejada', created_at: iso(-5) };
  const bare = dash.nextMilestone(inputFor(emptyData({ competitions: [competition] }), member()));
  assert.equal(bare.kind, 'competicao');
  assert.equal(bare.progress, null);
  const linked = dash.nextMilestone(inputFor(emptyData({
    competitions: [competition],
    reminders: [
      { id: 'r1', title: 'Docs', due_at: iso(5), owner_id: 'u1', competition_id: 'comp', is_done: true, created_at: iso(-2) },
      { id: 'r2', title: 'Transporte', due_at: iso(6), owner_id: 'u1', competition_id: 'comp', is_done: false, created_at: iso(-2) },
      { id: 'r3', title: 'Alheio', due_at: iso(6), owner_id: 'u2', competition_id: 'comp', is_done: false, created_at: iso(-2) },
    ],
  }), member()));
  assert.deepEqual(linked.progress, {
    done: 1, total: 2, label: 'lembretes de preparação concluídos',
  });
  assert.equal(dash.nextMilestone(inputFor(emptyData(), member())), null);
});

check('marco/competição filtrados pela permissão da fonte', () => {
  const data = emptyData({
    tasks: [task({ id: 'marco', is_milestone: true, due_at: iso(5) })],
    competitions: [{ id: 'comp', name: 'Etapa', starts_at: iso(3), status: 'Planejada', created_at: iso(-5) }],
  });
  const onlyCompetitions = dash.nextMilestone({
    data, user: member(), now, has: (p) => p === 'competitions.view',
  });
  assert.equal(onlyCompetitions.kind, 'competicao');
  const onlyProjects = dash.nextMilestone({
    data, user: member(), now, has: (p) => p === 'projects.view',
  });
  assert.equal(onlyProjects.kind, 'marco');
});

check('marcos seguintes dentro do cartão do carro, no máximo dois', () => {
  const data = emptyData({
    tasks: [
      task({ id: 'm1', title: 'Primeiro', is_milestone: true, due_at: iso(4) }),
      task({ id: 'm2', title: 'Segundo', is_milestone: true, due_at: iso(20) }),
      task({ id: 'm3', title: 'Terceiro', is_milestone: true, due_at: iso(40) }),
      task({ id: 'm4', title: 'Quarto', is_milestone: true, due_at: iso(60) }),
    ],
  });
  const following = dash.followingDeadlines(inputFor(data, member()));
  assert.deepEqual(following.map((f) => f.id), ['m2', 'm3']);
  assert.equal(following[0].days, 20);
  assert.equal(following[0].href, '/projetos?tarefa=m2');
  assert.deepEqual(dash.followingDeadlines(inputFor(emptyData(), member())), []);
});

check('contagem regressiva em dias de calendário: hoje = 0, amanhã = 1', () => {
  assert.equal(dash.calendarDaysUntil(new Date(now + 6 * 3600000).toISOString(), now), 0);
  assert.equal(dash.calendarDaysUntil(new Date(now + 13 * 3600000).toISOString(), now), 1);
  assert.equal(dash.calendarDaysUntil(iso(9), now), 9);
});

// --- Radar compacto ----------------------------------------------------------
const radarData = () => emptyData({
  subsystems: [
    { id: 'sub-a', name: 'Freios', slug: 'freios', sort_order: 1, is_active: true },
    { id: 'sub-b', name: 'Estrutura', slug: 'estrutura', sort_order: 0, is_active: true },
  ],
  members: [member(), member({ id: 'u2', subsystem_ids: ['sub-b'] })],
  tasks: [
    task({ id: 'blocked-a', title: 'Bloqueada freios', subsystem_id: 'sub-a', depends_on_ids: ['dep'] }),
    task({ id: 'dep', title: 'Dependência', subsystem_id: 'sub-b', status: 'em_andamento' }),
    task({ id: 'blocked-b', title: 'Bloqueada estrutura', subsystem_id: 'sub-b', status: 'bloqueado' }),
    task({ id: 'done-a', subsystem_id: 'sub-a', status: 'concluido' }),
    task({ id: 'marco', title: 'Marco próximo', is_milestone: true, due_at: iso(4) }),
    task({ id: 'marco2', title: 'Marco seguinte', is_milestone: true, due_at: iso(20) }),
  ],
  inventory_items: [
    { id: 'i1', name: 'Pastilha', category: 'Freios', unit: 'par', quantity: 0, min_quantity: 2, location: 'C1', is_active: true, created_at: iso(-9) },
    { id: 'i2', name: 'Parafuso', category: 'Fixadores', unit: 'un', quantity: 90, min_quantity: 10, location: 'A1', is_active: true, created_at: iso(-9) },
  ],
  purchase_requests: [
    { id: 'pr1', title: 'Compra pendente', estimated_value: 100, status: 'solicitada', requested_by: 'u2', created_at: iso(-2) },
    { id: 'pr2', title: 'Minha compra', estimated_value: 50, status: 'em_cotacao', requested_by: 'u1', created_at: iso(-1) },
  ],
  member_data_requests: [
    { id: 'mdr', member_id: 'u2', kind: 'correcao', status: 'aberta', created_at: iso(-1) },
  ],
  candidates: [{ id: 'cand', name: 'Candidata', stage: 'inscrito', created_at: iso(-1) }],
});

check('radar da capitania: subsistemas sem membros, seções com item, sem marcos nem cadastros', () => {
  const user = member({ roles: ['capitania'] });
  const result = dash.radar(inputFor(radarData(), user, { pendingRegistrationsCount: 3 }));
  assert.equal(result.subsystems.length, 2);
  assert.equal(result.scope, 'completo');
  assert.equal(result.collapseOthers, false);
  const freios = result.subsystems.find((s) => s.id === 'sub-a');
  assert.equal(freios.done, 1);
  assert.ok(freios.total >= 2);
  assert.ok(!('members' in freios), 'número de membros fora do Radar');
  const sections = Object.fromEntries(result.sections.map((s) => [s.id, s]));
  assert.deepEqual(sections.gargalos.items.map((i) => i.id).sort(), ['blocked-a', 'blocked-b']);
  assert.deepEqual(sections.estoque.items.map((i) => i.id), ['i1']);
  assert.equal(sections.aprovacoes.label, 'Compras aguardando aprovação');
  assert.equal(sections.aprovacoes.items.length, 2);
  assert.ok(sections.administrativas.items.some((i) => i.id === 'solicitacoes-dados'));
  assert.ok(sections.administrativas.items.some((i) => i.id === 'candidatos-triagem'));
  // Cadastro aguardando aprovação mora só na faixa de quem aprova e
  // marco seguinte mora só no cartão do carro: nada disso no Radar.
  assert.ok(!result.sections.some((sec) => sec.items
    .some((i) => i.id === 'cadastros-pendentes')));
  assert.ok(!sections['marcos-seguintes']);
  // Seção só existe com item e mostra até três, com total e restante.
  for (const section of result.sections) {
    assert.ok(section.items.length >= 1 && section.items.length <= 3, section.id);
    assert.equal(section.rest, Math.max(0, section.total - 3), section.id);
  }
});

check('radar: cadastros fora, selo sem fila, líder com próprio primeiro e demais recolhidos', () => {
  for (const roles of [['capitania'], ['vice-capitania']]) {
    const radar = dash.radar(inputFor(radarData(), member({ roles }),
      { pendingRegistrationsCount: 3 }));
    assert.ok(!radar.sections.some((sec) => sec.items
      .some((i) => i.id === 'cadastros-pendentes')), roles.join(','));
    // A contagem continua existindo, uma vez, na faixa de quem aprova.
    const faixa = dash.precisaDeVoce(inputFor(radarData(), member({ roles }),
      { pendingRegistrationsCount: 3 }), 0);
    assert.equal(faixa.items.find((i) => i.id === 'cadastros-aprovacao').count, 3);
  }
  const selo = member({ roles: ['membro'], is_system_admin: true });
  const seloFaixa = dash.precisaDeVoce(inputFor(radarData(), selo,
    { pendingRegistrationsCount: 3 }), 0);
  assert.ok(!seloFaixa.items.some((i) => i.id === 'cadastros-aprovacao'));

  const lider = member({ roles: ['lider_subsistema', 'membro'] });
  const liderRadar = dash.radar(inputFor(radarData(), lider));
  assert.equal(liderRadar.scope, 'proprio-recolhido');
  assert.equal(liderRadar.collapseOthers, true);
  assert.equal(liderRadar.subsystems[0].id, 'sub-a', 'próprio subsistema primeiro');
  assert.equal(liderRadar.subsystems[0].mine, true);
  const gargalos = liderRadar.sections.find((sec) => sec.id === 'gargalos');
  assert.equal(gargalos.label, 'Travando no seu subsistema');
  assert.deepEqual(gargalos.items.map((i) => i.id), ['blocked-a']);
  const compras = liderRadar.sections.find((sec) => sec.id === 'aprovacoes');
  assert.equal(compras.label, 'Compras aguardando decisão');

  // Gerência: próprio primeiro, demais à vista. Membro: recolhidos.
  const gerenteRadar = dash.radar(inputFor(radarData(), member({ roles: ['gerente'] })));
  assert.equal(gerenteRadar.scope, 'proprio-primeiro');
  assert.equal(gerenteRadar.collapseOthers, false);
  assert.equal(gerenteRadar.subsystems[0].id, 'sub-a');
  const membroRadar = dash.radar(inputFor(radarData(), member()));
  assert.equal(membroRadar.scope, 'proprio-recolhido');
  assert.equal(membroRadar.collapseOthers, true);
  assert.equal(membroRadar.subsystems[0].id, 'sub-a');
  // Sem subsistema próprio, nada recolhe.
  const semSub = dash.radar(inputFor(radarData(),
    member({ subsystem_ids: [], primary_subsystem_id: undefined })));
  assert.equal(semSub.collapseOthers, false);
});

check('radar: seção vazia some e restante conta para a aba dona', () => {
  const vazio = dash.radar(inputFor(emptyData({
    subsystems: [
      { id: 'sub-a', name: 'Freios', slug: 'freios', sort_order: 1, is_active: true },
    ],
  }), member({ roles: ['capitania'] })));
  assert.deepEqual(vazio.sections, [], 'sem gargalo, estoque ou compra, sem seção');
  const muitos = dash.radar(inputFor(emptyData({
    inventory_items: [1, 2, 3, 4, 5].map((n) => ({
      id: `i${n}`, name: `Item ${n}`, category: 'X', unit: 'un',
      quantity: 0, min_quantity: 1, location: 'A1', is_active: true,
      created_at: iso(-9),
    })),
  }), member({ roles: ['capitania'] })));
  const estoque = muitos.sections.find((sec) => sec.id === 'estoque');
  assert.equal(estoque.items.length, 3);
  assert.equal(estoque.total, 5);
  assert.equal(estoque.rest, 2);
  assert.equal(estoque.href, '/oficina-e-estoque?aba=estoque');
});

check('radar do membro: só as próprias solicitações de compra', () => {
  const result = dash.radar(inputFor(radarData(), member()));
  assert.ok(!result.sections.some((s) => s.id === 'aprovacoes'));
  const mine = result.sections.find((s) => s.id === 'minhas-compras');
  assert.deepEqual(mine.items.map((i) => i.id), ['pr2']);
  const trainee = dash.radar(inputFor(radarData(), member({ roles: ['trainee'] })));
  assert.ok(!trainee.sections.some((s) => s.id === 'estoque'), 'trainee sem inventory.view');
  assert.ok(!trainee.sections.some((s) => s.id.includes('compras')));
});

// --- Agenda curta e aniversários ---------------------------------------------------------
check('agenda: hoje e sete dias agrupados, sem marco, sem comunicado na lista', () => {
  const data = emptyData({
    events: [
      { id: 'e-hoje', title: 'Reunião de hoje', category: 'Reunião', starts_at: iso(0), created_at: iso(-3) },
      { id: 'e-semana', title: 'Oficina', category: 'Oficina', starts_at: iso(3), created_at: iso(-3) },
      { id: 'e-longe', title: 'Longe', category: 'Geral', starts_at: iso(20), created_at: iso(-3) },
    ],
    reminders: [
      { id: 'r-late', title: 'Lembrete vencido', due_at: iso(-1), assignee_id: 'u1', is_done: false, created_at: iso(-4) },
      { id: 'r-hoje', title: 'Lembrete de hoje', due_at: iso(0), assignee_id: 'u1', is_done: false, created_at: iso(-4) },
      { id: 'r-alheio', title: 'Lembrete alheio', due_at: iso(1), assignee_id: 'u2', is_done: false, created_at: iso(-4) },
      { id: 'r-done', title: 'Feito', due_at: iso(1), assignee_id: 'u1', is_done: true, created_at: iso(-4) },
    ],
    tasks: [
      task({ id: 'marco', title: 'Marco da semana', is_milestone: true, due_at: iso(3) }),
      task({ id: 'mine', title: 'Meu prazo', due_at: iso(4) }),
      task({ id: 'mine-late', title: 'Meu prazo atrasado', due_at: iso(-2) }),
      task({ id: 'theirs', title: 'Prazo alheio', assignee_ids: ['u2'], due_at: iso(4) }),
    ],
    competitions: [{ id: 'comp', name: 'Etapa da semana', starts_at: iso(5), status: 'Planejada', created_at: iso(-5) }],
    announcements: [
      { id: 'a-pin-novo', title: 'Fixado novo', body: 'x', category: 'Geral', audience: 'Toda a equipe', is_pinned: true, created_at: iso(-2) },
      { id: 'a-pin-velho', title: 'Fixado antigo', body: 'x', category: 'Geral', audience: 'Toda a equipe', is_pinned: true, created_at: iso(-40) },
      { id: 'a-recent', title: 'Recente sem fixar', body: 'x', category: 'Oficina', audience: 'Toda a equipe', is_pinned: false, created_at: iso(-2) },
    ],
  });
  const result = dash.agenda(inputFor(data, member()));
  assert.deepEqual(result.today.map((i) => i.id).sort(),
    ['evento-e-hoje', 'lembrete-r-hoje']);
  assert.equal(result.today.find((i) => i.id === 'evento-e-hoje').kind, 'reuniao');
  assert.deepEqual(result.week.map((i) => i.id).sort(),
    ['evento-e-semana', 'tarefa-mine']);
  const all = [...result.today, ...result.week].map((i) => i.id);
  for (const fora of ['evento-e-longe', 'lembrete-r-late', 'lembrete-r-alheio',
    'tarefa-marco', 'tarefa-mine-late', 'tarefa-theirs', 'competicao-comp']) {
    assert.ok(!all.includes(fora), fora);
  }
  assert.equal(result.rest, 0);
  // Fixado novo até 14 dias vira linha única; antigo e recente sem
  // fixar não entram. Comunicado mora na aba Comunicados.
  assert.deepEqual(result.pinnedNew, {
    count: 1, title: 'Fixado novo', at: iso(-2),
  });
  assert.ok(!('announcements' in result));
  const semFixadoNovo = dash.agenda(inputFor(emptyData({
    announcements: [
      { id: 'a1', title: 'Fixado antigo', body: 'x', category: 'Geral', audience: 'Toda a equipe', is_pinned: true, created_at: iso(-40) },
    ],
  }), member()));
  assert.equal(semFixadoNovo.pinnedNew, null);
});

check('aniversários: hoje e sete dias nomeados, resto do mês como contagem', () => {
  // now é 24/12: hoje, em 6 dias e resto do mês depois dos sete dias.
  const data = emptyData({
    members: [
      member({ id: 'a', full_name: 'Ana' }),
      member({ id: 'b', full_name: 'Bruno' }),
      member({ id: 'c', full_name: 'Carla' }),
      member({ id: 'd', full_name: 'Diego', status: 'arquivado' }),
      member({ id: 'e', full_name: 'Elisa' }),
    ],
    member_birthdays: [
      { member_id: 'a', birth_day: 24, birth_month: 12 },
      { member_id: 'b', birth_day: 30, birth_month: 12 },
      { member_id: 'c', birth_day: 31, birth_month: 12 },
      { member_id: 'd', birth_day: 25, birth_month: 12 },
      { member_id: 'e', birth_day: 2, birth_month: 1 },
    ],
  });
  const strip = dash.birthdayStrip(inputFor(data, member()));
  assert.deepEqual(strip.today.map((i) => i.member_id), ['a']);
  // 30/12 em 6 dias e 31/12 em 7 entram nomeados; 02/01 está a 9 dias,
  // fora da janela e fora do mês, e arquivado nunca entra.
  assert.deepEqual(strip.next7.map((i) => i.member_id), ['b', 'c']);
  assert.equal(strip.restOfMonth, 0);
  // No começo do mês, o resto depois dos sete dias vira contagem.
  const inicioDoMes = dash.birthdayStrip({
    ...inputFor(data, member()), now: Date.UTC(2026, 11, 10, 15, 0, 0),
  });
  assert.deepEqual(inicioDoMes.today, []);
  assert.deepEqual(inicioDoMes.next7, []);
  assert.equal(inicioDoMes.restOfMonth, 3);
  assert.equal(strip.calendarHref, '/inicio?aba=calendario&tipo=aniversario');
  // Só dia e mês: nenhum ano de nascimento na faixa.
  assert.ok(strip.today.every((i) => i.day === 24 && i.month === 12));
  // Sem diretório, faixa vazia.
  const semDiretorio = dash.birthdayStrip({
    data, user: member(), now, has: (perm) => perm !== 'members.view_directory',
  });
  assert.deepEqual(semDiretorio.today, []);
  assert.equal(semDiretorio.restOfMonth, 0);
});

// --- Financeiro autorizado ---------------------------------------------------
check('financeiro: saldo só de realizados e null sem permissão', () => {
  const data = emptyData({
    financial_transactions: [
      { id: 'f1', description: 'Patrocínio', category: 'Patrocínio', type: 'receita', amount: 5000, status: 'realizado', created_at: iso(-9) },
      { id: 'f2', description: 'Material', category: 'Oficina', type: 'despesa', amount: 640, status: 'realizado', created_at: iso(-8) },
      { id: 'f3', description: 'Inscrição', category: 'Competição', type: 'despesa', amount: 3200, status: 'previsto', due_at: iso(20), created_at: iso(-7) },
      { id: 'f4', description: 'Cancelado', category: 'X', type: 'receita', amount: 999, status: 'cancelado', created_at: iso(-6) },
    ],
  });
  const summary = dash.financeSummary(inputFor(data, member({ roles: ['capitania'] })));
  assert.equal(summary.saldoRealizado, 4360);
  assert.equal(summary.previstosCount, 1);
  assert.equal(summary.previstosNet, -3200);
  assert.equal(summary.nextDue.description, 'Inscrição');
  assert.equal(dash.financeSummary(inputFor(data, member())), null);
});

// --- Atividade recente (mora em Administração) ----------------------------------------------
check('atividade: histórico sem duplicar, sem sensível, por permissão', () => {
  const data = emptyData({
    members: [member(), member({ id: 'u2', full_name: 'Beto' })],
    tasks: [
      task({ id: 't1', title: 'Tarefa com histórico', status: 'concluido', completed_at: iso(-1), completed_by: 'u1' }),
      task({ id: 't2', title: 'Tarefa sem histórico', status: 'concluido', completed_at: iso(-2), completed_by: 'u2' }),
    ],
    task_history: [
      { id: 'h1', task_id: 't1', actor_id: 'u1', event_type: 'criada', detail: 'Tarefa criada.', created_at: iso(-5) },
      { id: 'h2', task_id: 't1', actor_id: 'u1', event_type: 'concluida', detail: 'Status: Em andamento → Concluído.', created_at: iso(-1) },
    ],
    member_history: [
      { id: 'mh1', member_id: 'u2', event_type: 'ingresso', detail: 'Ingresso na equipe.', created_at: iso(-3) },
      { id: 'mh2', member_id: 'u2', event_type: 'cadastro', detail: 'Cadastro atualizado com dado pessoal.', created_at: iso(-1) },
    ],
    candidates: [{ id: 'cand', name: 'Candidata Secreta', stage: 'inscrito', created_at: iso(-1) }],
    financial_transactions: [
      { id: 'f1', description: 'Lançamento secreto', category: 'X', type: 'receita', amount: 10, status: 'realizado', created_at: iso(-1) },
    ],
    purchase_requests: [
      { id: 'pr-mine', title: 'Minha compra', estimated_value: 10, status: 'solicitada', requested_by: 'u1', created_at: iso(-1) },
      { id: 'pr-theirs', title: 'Compra alheia', estimated_value: 10, status: 'solicitada', requested_by: 'u2', created_at: iso(-1) },
    ],
    reminders: [
      { id: 'r-mine', title: 'Meu lembrete feito', due_at: iso(-2), assignee_id: 'u1', is_done: true, done_at: iso(-1), created_at: iso(-4) },
      { id: 'r-theirs', title: 'Lembrete alheio feito', due_at: iso(-2), assignee_id: 'u2', is_done: true, done_at: iso(-1), created_at: iso(-4) },
    ],
  });
  const activity = dash.recentActivity(inputFor(data, member({ roles: ['capitania'] })), 20);
  const titles = activity.map((i) => i.title).join(' | ');
  assert.equal(activity.filter((i) => i.title === 'Tarefa com histórico').length, 2,
    'criada + concluída do histórico, sem derivada duplicada');
  assert.ok(activity.some((i) => i.kind === 'Tarefa concluída' && i.title === 'Tarefa sem histórico'));
  assert.ok(!titles.includes('Candidata Secreta'));
  assert.ok(!titles.includes('Lançamento secreto'));
  assert.ok(!activity.some((i) => /dado pessoal/.test(i.detail)));
  assert.ok(!titles.includes('Lembrete alheio feito'));

  const membroActivity = dash.recentActivity(inputFor(data, member()), 20);
  assert.ok(membroActivity.some((i) => i.title === 'Minha compra'));
  assert.ok(!membroActivity.some((i) => i.title === 'Compra alheia'),
    'quem só solicita compra só vê a própria na atividade');

  const traineeActivity = dash.recentActivity(
    inputFor(data, member({ roles: ['trainee'] })), 20,
  );
  assert.ok(!traineeActivity.some((i) => i.kind.includes('estoque')));
});

// --- Seed demo ---------------------------------------------------------------
check('seed demo: capitania deriva marco, radar, financeiro e atividade reais do seed', () => {
  const data = demo.buildDemoData();
  const capitania = data.members.find((m) => m.id === 'm-capitania');
  const input = { data, user: capitania, has: hasFor('capitania'), now: Date.now() };
  const milestone = dash.nextMilestone(input);
  assert.equal(milestone.kind, 'marco');
  assert.match(milestone.title, /\[DEMO\]/);
  assert.ok(milestone.progress && milestone.progress.total >= 1);
  const finance = dash.financeSummary(input);
  // Seed com arrecadação realizada de 1250 (0053) somando no saldo.
  assert.equal(finance.arrecadacoesRealizadas, 1250);
  assert.equal(finance.saldoRealizado, 5190);
  const radarResult = dash.radar(input);
  const estoque = radarResult.sections.find((s) => s.id === 'estoque');
  assert.equal(estoque.items.length, 2);
  const activity = dash.recentActivity(input, 20);
  assert.ok(activity.length > 0);
  assert.ok(!JSON.stringify(activity).includes('00000000191'), 'CPF demo nunca vaza');
  const greeting = dash.greetingContext(input);
  assert.match(greeting.prototype.name, /4x4/);
});

// --- UI: mascote sem corte, ausência compacta, personalização acessível -----
check('UI: mascote inteiro (object-contain, proporção real) e sem cartão gigante', () => {
  const ui = readFileSync(join(root, 'components/modules/inicio-dashboard.tsx'), 'utf8');
  assert.match(ui, /mascote-calangotec\.png/);
  // OR4: proporção real em tamanho de exibição, com sizes para o
  // otimizador não entregar a imagem inteira de 714px.
  assert.match(ui, /width=\{122\}/);
  assert.match(ui, /height=\{226\}/);
  assert.match(ui, /sizes=/);
  assert.match(ui, /object-contain/);
  assert.ok(!ui.includes('object-cover'), 'mascote não pode ser cortado');
  assert.match(ui, /Nenhum marco ou competição cadastrado/);
  assert.ok(!ui.includes('text-6xl'), 'sem número gigante de ausência');
  assert.match(ui, /prefsStorageKey\(currentUser\.id\)/);
  assert.match(ui, /Mover \$\{WIDGET_LABELS\[id\]\} para cima/);
  assert.match(ui, /Restaurar preset/);
  const central = readFileSync(join(root, 'components/modules/central.tsx'), 'utf8');
  // OR1: sem re-export do Dashboard (arrastava o módulo para os chunks
  // das outras abas); a página do Início importa direto da fonte.
  assert.ok(!central.includes("export { DashboardModule }"));
  const inicio = readFileSync(join(root, 'app/(app)/inicio/page.tsx'), 'utf8');
  assert.match(inicio, /modules\/inicio-dashboard/);
  assert.ok(!central.includes('object-cover'));
});


// --- C1: definição única de bloqueada e atrasada ----------------------------
check('C1 definição única: bloqueada por dependência ou status, nunca concluída', () => {
  const dep = task({ id: 'dep', status: 'em_andamento' });
  const byDep = task({ id: 'a', depends_on_ids: ['dep'] });
  const byMissing = task({ id: 'b', depends_on_ids: ['sumiu'] });
  const manual = task({ id: 'c', status: 'bloqueado' });
  const doneManual = task({ id: 'd', status: 'concluido', depends_on_ids: ['dep'] });
  const all = [dep, byDep, byMissing, manual, doneManual];
  assert.equal(schedule.isTaskBlocked(byDep, all), true);
  assert.equal(schedule.isTaskBlocked(byMissing, all), true);
  assert.equal(schedule.isTaskBlocked(manual, all), true);
  assert.equal(schedule.isTaskBlocked(doneManual, all), false);
  assert.match(schedule.taskBlockReason(manual, all), /status Bloqueado/);
  assert.deepEqual([...schedule.blockedTaskIds(all)].sort(), ['a', 'b', 'c']);
  // Dashboard reexporta a mesma função, sem conta própria.
  assert.equal(dash.isTaskBlocked, schedule.isTaskBlocked);
  assert.equal(dash.taskBlockReason, schedule.taskBlockReason);
});

check('C1 definição única: atrasada pelo dia civil em America/Bahia', () => {
  // now = 24/12 12h na Bahia. Prazo de hoje não é atraso, em qualquer
  // hora gravada; atraso começa no dia civil seguinte.
  assert.equal(schedule.isTaskOverdue(task({ due_at: '2026-12-24' }), now), false);
  assert.equal(schedule.isTaskOverdue(task({ due_at: '2026-12-24T12:00:00.000Z' }), now), false);
  assert.equal(schedule.isTaskOverdue(task({ due_at: '2026-12-25T02:00:00.000Z' }), now), false);
  assert.equal(schedule.isTaskOverdue(task({ due_at: '2026-12-23' }), now), true);
  assert.equal(schedule.isTaskOverdue(task({ due_at: iso(-1) }), now), true);
  assert.equal(schedule.isTaskOverdue(
    task({ status: 'concluido', due_at: iso(-5) }), now), false);
  assert.equal(schedule.isTaskOverdue(task({ due_at: undefined }), now), false);
});

check('filas do cargo na faixa: cadastros, compras por permissão e ficha', () => {
  const data = emptyData({
    members: [member({ roles: ['capitania'] })],
    purchase_requests: [
      { id: 'p1', title: 'A', estimated_value: 1, status: 'solicitada', requested_by: 'u2', created_at: iso(-2) },
      { id: 'p2', title: 'B', estimated_value: 1, status: 'em_cotacao', requested_by: 'u2', created_at: iso(-1) },
      { id: 'p3', title: 'C', estimated_value: 1, status: 'aprovada', requested_by: 'u2', created_at: iso(-1) },
      { id: 'p4', title: 'D', estimated_value: 1, status: 'recebida', requested_by: 'u2', created_at: iso(-1) },
    ],
    member_completeness: [{
      id: 'u1', member_id: 'u1', percent: 60, status: 'parcial',
      missing_categories: ['documentos', 'saude', 'emergencia'],
      created_at: iso(-3),
    }],
  });
  const capitania = dash.precisaDeVoce(inputFor(
    data, member({ roles: ['capitania'] }), { pendingRegistrationsCount: 2 }), 0);
  const byId = Object.fromEntries(capitania.items.map((item) => [item.id, item]));
  assert.equal(byId['cadastros-aprovacao'].count, 2);
  assert.equal(byId['cadastros-aprovacao'].href, '/administracao?aba=administracao');
  assert.equal(byId['compras-aprovacao'].count, 2);
  assert.equal(byId['minha-ficha'].count, 3);
  assert.equal(byId['minha-ficha'].href, '/equipe/membros/u1');
  // Aprovada aguardando compra é item próprio da faixa, sem atalho
  // duplicado na saudação e sem repetir a fila de decisão.
  assert.equal(byId['compras-aprovadas'].count, 1);
  assert.match(byId['compras-aprovadas'].label, /aprovada aguardando compra/);

  // Selo técnico sozinho não vê a fila de cadastros.
  const selo = dash.precisaDeVoce(inputFor(
    emptyData(), member({ is_system_admin: true }),
    { pendingRegistrationsCount: 5 }), 0);
  assert.ok(!selo.items.some((item) => item.id === 'cadastros-aprovacao'));

  // Quem só solicita compra vê as próprias aguardando decisão e a
  // própria aprovada aguardando compra.
  const membro = dash.precisaDeVoce(inputFor(emptyData({
    purchase_requests: [
      { id: 'm1', title: 'Minha', estimated_value: 1, status: 'solicitada', requested_by: 'u1', created_at: iso(-1) },
      { id: 'm2', title: 'Alheia', estimated_value: 1, status: 'solicitada', requested_by: 'u2', created_at: iso(-1) },
      { id: 'm3', title: 'Minha aprovada', estimated_value: 1, status: 'aprovada', requested_by: 'u1', created_at: iso(-1) },
    ],
  }), member()), 0);
  const membroById = Object.fromEntries(membro.items.map((item) => [item.id, item]));
  assert.equal(membroById['minhas-compras-decisao'].count, 1);
  assert.equal(membroById['compras-aprovadas'].count, 1);

  // Ficha sem dado de completude e institucional completa: nenhum item
  // afirma pendência. Institucional faltando, o item conta o conhecido.
  const semDado = dash.precisaDeVoce(inputFor(emptyData(), member()), 0);
  assert.deepEqual(semDado.items, []);
  assert.equal(semDado.calm, true);
  const incompleta = dash.precisaDeVoce(inputFor(
    emptyData(), member({ course: undefined, entry_year: undefined })), 0);
  assert.equal(incompleta.items.find((item) => item.id === 'minha-ficha').count, 2);
});

check('sem atalho de subsistema: atenção do subsistema mora no Radar', () => {
  const data = emptyData({
    subsystems: [
      { id: 'sub-a', name: 'Freios', slug: 'freios', sort_order: 1, is_active: true },
    ],
    tasks: [
      task({ id: 't1', status: 'bloqueado', assignee_ids: ['u2'] }),
      task({ id: 't2', due_at: iso(-1), assignee_ids: ['u2'] }),
      task({ id: 't3', status: 'concluido', due_at: iso(-1) }),
    ],
  });
  const faixa = dash.precisaDeVoce(inputFor(data, member()), 0);
  assert.ok(!faixa.items.some((item) => item.href.includes('/subsistemas/')),
    'faixa sem porta duplicada para o subsistema');
  const radar = dash.radar(inputFor(data, member()));
  const freios = radar.subsystems.find((sub) => sub.id === 'sub-a');
  assert.equal(freios.overdue, 1);
  assert.equal(freios.blocked, 1);
});

check('zero de atraso e bloqueio na linha da equipe fica neutro, sem verde', () => {
  const line = dash.teamSupportLine(inputFor(emptyData(), member()));
  for (const id of ['equipe-atrasadas', 'equipe-bloqueadas']) {
    const indicator = line.find((item) => item.id === id);
    assert.equal(indicator.value, 0, id);
    assert.equal(indicator.tone, 'neutral', id);
  }
});

check('UI: saudação é o h1 único, faixa com calma declarada, sem segunda cópia', () => {
  const ui = readFileSync(join(root, 'components/modules/inicio-dashboard.tsx'), 'utf8');
  assert.ok(!ui.includes('PageHeader'), 'sem cabeçalho Dashboard acima da saudação');
  assert.ok(!ui.includes('AskCali'), 'pergunta pronta fora do cabeçalho');
  assert.ok(!ui.includes('roleLabels'), 'cargo e selo fora da linha de contexto');
  assert.equal((ui.match(/<h1[\s>]/g) ?? []).length, 1, 'h1 único');
  assert.match(ui, /<h1[^>]*>\s*\{greeting\.greeting\}/);
  assert.match(ui, /text-\[clamp\(1\.25rem,5vw,1\.75rem\)\]/, 'saudação abaixo do teto antigo');
  assert.match(ui, /Dados \[DEMO\]/, 'demo continua declarado');
  assert.match(ui, /chipCls\(customizing\)/, 'Personalizar em inversão neutra');
  assert.ok(!ui.includes('customizing ? btnPrimary'), 'toggle sem amarelo cheio');
  assert.match(ui, /PrecisaChip[\s\S]*?min-h-10/, 'chip da faixa com 40px');
  assert.match(ui, /Nada pendente para você agora/, 'estado calmo declarado');
  assert.ok(!ui.includes('BlocoCarro'), 'bloco fixo do carro fundido no cartão');
  assert.match(ui, /macroSummary/, 'folga e frentes vêm do macro');
  assert.match(ui, /Frentes atrasadas/);
  assert.match(ui, /Folga de/);
  assert.ok(!ui.includes('DensityControl'), 'densidade fora do painel, só em Configurações');
  assert.ok(!ui.includes('Minhas visões'), 'visões nomeadas aposentadas');
  assert.ok(!ui.includes('recentActivity'), 'atividade recente fora do Início');
  assert.match(ui, /className="h-16 w-auto shrink-0 object-contain sm:h-20"/,
    'mascote menor, inteiro');
  assert.ok(!ui.includes('h-24'), 'mascote fora do tamanho antigo');
  const central = readFileSync(join(root, 'components/modules/central.tsx'), 'utf8');
  assert.match(central, /searchParams\.get\('tipo'\)/,
    'Calendário aceita filtro de aniversários pela URL');
});

check('C1 definição única importada por dashboard, mascote e Minhas atividades', () => {
  const dashboardSrc = readFileSync(join(root, 'lib/dashboard.ts'), 'utf8');
  const mascoteSrc = readFileSync(join(root, 'lib/mascote.ts'), 'utf8');
  const centralSrc = readFileSync(join(root, 'components/modules/central.tsx'), 'utf8');
  const scheduleSrc = readFileSync(join(root, 'lib/schedule.ts'), 'utf8');
  assert.match(scheduleSrc, /export function isTaskBlocked/);
  assert.match(scheduleSrc, /export function isTaskOverdue/);
  assert.match(dashboardSrc, /isTaskBlocked, isTaskOverdue[\s\S]*?from '\.\/schedule'/);
  assert.ok(!dashboardSrc.includes('function isTaskBlocked'), 'dashboard sem conta própria');
  assert.match(mascoteSrc, /blockedTaskIds, isTaskOverdue[\s\S]*?from '\.\/schedule'/);
  assert.ok(!mascoteSrc.includes("status === 'bloqueado'"), 'mascote sem conta própria');
  assert.match(centralSrc, /blockedTaskIds[\s\S]*?from '@\/lib\/schedule'/);
  assert.match(centralSrc, /blockedIds\.has\(t\.id\)/);
  assert.match(dashboardSrc, /blockedTaskIds\(data\.tasks\)/);
  assert.ok(!centralSrc.includes('dependencyState'),
    'Minhas atividades sem definição só por dependência');
});

console.log(`\n${passed} verificações do dashboard passaram.`);
