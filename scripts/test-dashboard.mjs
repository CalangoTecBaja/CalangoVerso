// Exercita a lógica pura do Dashboard inteligente (lib/dashboard.ts):
// presets por cargo, disponibilidade por permissão (widget nunca concede
// acesso), personalização (ordem/ocultos/restaurar), indicadores pessoais
// × institucionais, próximo marco/competição com progresso calculável,
// radar, agenda, financeiro autorizado e atividade recente sem dado
// sensível — mais o seed demo e checagens da UI (mascote sem corte, sem
// cartão amarelo gigante de ausência). Sem navegador e sem Supabase.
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
check('preset por cargo: ordem inicial de cada papel', () => {
  assert.equal(dash.presetForRoles(['capitania']).key, 'capitania');
  assert.deepEqual(dash.presetForRoles(['capitania']).order.slice(0, 4),
    ['indicadores', 'marco', 'radar', 'financeiro']);
  assert.equal(dash.presetForRoles(['gerente']).key, 'gerente');
  assert.equal(dash.presetForRoles(['lider_subsistema']).key, 'lider_subsistema');
  assert.equal(dash.presetForRoles(['membro']).key, 'membro');
  assert.equal(dash.presetForRoles(['orientador']).order[0], 'marco');
  assert.equal(dash.presetForRoles(['vice-capitania']).key, 'vice-capitania');
  assert.equal(dash.presetForRoles(['trainee']).key, 'trainee');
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
  assert.deepEqual(trainee, ['indicadores', 'agenda', 'marco', 'aniversarios', 'radar']);
  // Atividade recente saiu do dashboard para Administração (2026-12-30).
  assert.ok(!dash.DASHBOARD_WIDGETS.includes('atividade'));
});

// --- Personalização ---------------------------------------------------------
check('personalização: mover entre visíveis, ocultar, mostrar, restaurar', () => {
  const available = ['indicadores', 'agenda', 'marco', 'financeiro', 'radar'];
  let prefs = dash.defaultPrefs(available);
  // OR6: financeiro nasce oculto, sem repetir aba vizinha.
  assert.deepEqual(prefs.hidden, ['financeiro']);
  prefs = dash.toggleWidget(prefs, 'financeiro');
  prefs = dash.moveWidget(prefs, 'agenda', -1);
  assert.deepEqual(dash.visibleWidgets(prefs),
    ['agenda', 'indicadores', 'marco', 'financeiro', 'radar']);
  prefs = dash.toggleWidget(prefs, 'indicadores');
  assert.deepEqual(dash.visibleWidgets(prefs), ['agenda', 'marco', 'financeiro', 'radar']);
  // Oculto não é obstáculo: marco sobe direto para antes da agenda.
  prefs = dash.moveWidget(prefs, 'marco', -1);
  assert.deepEqual(dash.visibleWidgets(prefs), ['marco', 'agenda', 'financeiro', 'radar']);
  prefs = dash.toggleWidget(prefs, 'indicadores');
  assert.ok(dash.visibleWidgets(prefs).includes('indicadores'));
  // Extremos não quebram.
  assert.deepEqual(dash.moveWidget(prefs, dash.visibleWidgets(prefs)[0], -1), prefs);
  assert.deepEqual(dash.defaultPrefs(available), { order: available, hidden: ['financeiro'] });
  // Preferência salva com o widget antigo de atividade é descartada
  // na normalização, sem quebrar ordem nem ocultos da pessoa.
  const antiga = dash.parsePrefs(
    JSON.stringify({ order: ['atividade', 'marco', 'indicadores'], hidden: ['atividade'] }),
    ['indicadores', 'marco', 'agenda'],
  );
  assert.deepEqual(antiga.order, ['marco', 'indicadores', 'agenda']);
  assert.deepEqual(antiga.hidden, []);
});

check('preferência salva normaliza: desconhecido sai, novo entra, lixo vira preset', () => {
  const available = ['indicadores', 'agenda', 'marco'];
  const prefs = dash.parsePrefs(
    JSON.stringify({ order: ['marco', 'financeiro', 'marco', 42], hidden: ['agenda', 'x'] }),
    available,
  );
  assert.deepEqual(prefs.order, ['marco', 'indicadores', 'agenda']);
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
  assert.deepEqual(empty.pending, []);
});

check('saudação: pendências pessoais e atalhos respeitam permissão', () => {
  const data = emptyData({
    tasks: [
      task({ id: 'late', due_at: iso(-2) }),
      task({ id: 'blocked', status: 'bloqueado', due_at: iso(5) }),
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
  const greeting = dash.greetingContext(inputFor(data, member({ roles: ['trainee'] })));
  assert.deepEqual(greeting.pending.map((p) => p.count), [1, 1, 1, 1]);
  assert.deepEqual(greeting.pending.map((p) => p.id),
    ['tarefas-atrasadas', 'tarefas-bloqueadas', 'lembretes-vencidos', 'notificacoes']);
  // C1: atalho só com número de estado e destino fora das abas vizinhas.
  // Sem subsistema cadastrado e sem compra aprovada, nenhum atalho.
  assert.deepEqual(greeting.shortcuts, []);
});

// --- Bloco B: indicadores ----------------------------------------------------
check('indicadores pessoais × institucionais, sem repetir métrica', () => {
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
  const groups = dash.indicators(inputFor(data, member()));
  const personal = Object.fromEntries(groups.personal.map((i) => [i.id, i]));
  assert.equal(personal.minhas.value, 3);
  assert.equal(personal.andamento.value, 1);
  assert.match(personal.andamento.hint, /1 em revisão/);
  assert.equal(personal.atrasadas.value, 1);
  assert.equal(personal.bloqueadas.value, 1);
  assert.equal(personal.prazos.value, 1);
  for (const [id, filtro] of Object.entries({
    minhas: 'abertas', andamento: 'andamento', atrasadas: 'atraso',
    bloqueadas: 'bloqueadas', prazos: 'semana',
  })) {
    const url = new URL(personal[id].href, 'https://example.test');
    assert.equal(url.pathname, '/inicio', id);
    assert.equal(url.searchParams.get('aba'), 'minhas-atividades', id);
    assert.equal(url.searchParams.get('filtro'), filtro, id);
  }
  assert.equal(personal.notificacoes.value, 2);
  assert.equal(personal.notificacoes.href, '/projetos');
  const institutional = Object.fromEntries(groups.institutional.map((i) => [i.id, i]));
  assert.equal(institutional['equipe-abertas'].value, 4);
  assert.match(institutional['equipe-abertas'].hint, /1\/5/);
  assert.equal(institutional['equipe-atrasadas'].value, 2);
  assert.equal(institutional['equipe-bloqueadas'].value, 1);
  assert.equal(institutional['equipe-abertas'].href, '/projetos?status=abertas&visao=lista');
  assert.equal(institutional['equipe-atrasadas'].href, '/projetos?atrasadas=1&visao=lista');
  assert.equal(institutional['equipe-bloqueadas'].href, '/projetos?bloqueadas=1&visao=lista');
  assert.equal(institutional.membros.value, 2);
  const ids = [...groups.personal, ...groups.institutional].map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok([...groups.personal, ...groups.institutional].every((i) => i.href.startsWith('/')));
});

// Porta do indicador até a leitura do destino: o href gerado, depois da
// normalização que o cartão aplica, tem de ser lido pelo parser da tela
// de destino com o filtro prometido. Trava a regressão vista no publicado
// em que Atrasadas e Bloqueadas abriam Minhas atividades em Abertas.
check('indicador até o destino: filtro sobrevive à normalização e é lido', () => {
  const data = emptyData({
    members: [member()],
    tasks: [
      task({ id: 'a', status: 'em_andamento', due_at: iso(3) }),
      task({ id: 'b', status: 'em_revisao', due_at: iso(-1) }),
      task({ id: 'c', status: 'a_fazer', due_at: iso(20), depends_on_ids: ['a'] }),
    ],
  });
  const groups = dash.indicators(inputFor(data, member()));
  const personal = Object.fromEntries(groups.personal.map((i) => [i.id, i]));
  for (const [id, filtro] of Object.entries({
    minhas: 'abertas', andamento: 'andamento', atrasadas: 'atraso',
    bloqueadas: 'bloqueadas', prazos: 'semana',
  })) {
    const url = new URL(nav.resolveLegacyHref(personal[id].href), 'https://example.test');
    assert.equal(url.pathname, '/inicio', id);
    assert.equal(url.searchParams.get('aba'), 'minhas-atividades', id);
    assert.equal(proj.parseMyTaskFilter(url.searchParams.get('filtro')), filtro, id);
  }
  const institutional = Object.fromEntries(groups.institutional.map((i) => [i.id, i]));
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
  // Chips de pendência da saudação usam a mesma porta.
  const pending = Object.fromEntries(
    dash.greetingContext(inputFor(data, member())).pending.map((p) => [p.id, p]),
  );
  for (const [id, filtro] of Object.entries({
    'tarefas-atrasadas': 'atraso', 'tarefas-bloqueadas': 'bloqueadas',
  })) {
    const url = new URL(nav.resolveLegacyHref(pending[id].href), 'https://example.test');
    assert.equal(proj.parseMyTaskFilter(url.searchParams.get('filtro')), filtro, id);
  }
});

// --- Bloco C: próximo marco/competição --------------------------------------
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

check('contagem regressiva em dias de calendário: hoje = 0, amanhã = 1', () => {
  assert.equal(dash.calendarDaysUntil(new Date(now + 6 * 3600000).toISOString(), now), 0);
  assert.equal(dash.calendarDaysUntil(new Date(now + 13 * 3600000).toISOString(), now), 1);
  assert.equal(dash.calendarDaysUntil(iso(9), now), 9);
});

// --- Bloco D: radar ----------------------------------------------------------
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

check('radar da capitania: subsistemas, gargalos, estoque, aprovações, marcos seguintes', () => {
  const user = member({ roles: ['capitania'] });
  const result = dash.radar(inputFor(radarData(), user, { pendingRegistrationsCount: 3 }));
  assert.equal(result.subsystems.length, 2);
  const freios = result.subsystems.find((s) => s.id === 'sub-a');
  assert.equal(freios.done, 1);
  assert.ok(freios.total >= 2);
  const sections = Object.fromEntries(result.sections.map((s) => [s.id, s]));
  assert.deepEqual(sections.gargalos.items.map((i) => i.id).sort(), ['blocked-a', 'blocked-b']);
  assert.deepEqual(sections.estoque.items.map((i) => i.id), ['i1']);
  assert.equal(sections.aprovacoes.label, 'Compras aguardando aprovação');
  assert.equal(sections.aprovacoes.items.length, 2);
  assert.ok(sections.administrativas.items.some((i) => i.id === 'solicitacoes-dados'));
  assert.ok(sections.administrativas.items.some((i) => i.id === 'candidatos-triagem'));
  // Fila de cadastros é do comando (members.approve): entra no radar
  // da Capitania quando a contagem é informada.
  assert.deepEqual(sections['marcos-seguintes'].items.map((i) => i.id), ['marco2']);
});

check('radar do comando inclui cadastros pendentes; selo sozinho não; líder vê gargalo só do seu subsistema', () => {
  for (const roles of [['capitania'], ['vice-capitania']]) {
    const radar = dash.radar(inputFor(radarData(), member({ roles }),
      { pendingRegistrationsCount: 3 }));
    const section = radar.sections.find((s) => s.id === 'administrativas');
    assert.ok(section.items.some((i) => i.id === 'cadastros-pendentes'
      && /3 cadastro/.test(i.title)), roles.join(','));
  }
  const selo = member({ roles: ['membro'], is_system_admin: true });
  const seloRadar = dash.radar(inputFor(radarData(), selo,
    { pendingRegistrationsCount: 3 }));
  assert.ok(!seloRadar.sections.some((s) => s.items
    .some((i) => i.id === 'cadastros-pendentes')));

  const lider = member({ roles: ['lider_subsistema', 'membro'] });
  const liderRadar = dash.radar(inputFor(radarData(), lider));
  assert.equal(liderRadar.subsystems[0].id, 'sub-a', 'próprio subsistema primeiro');
  assert.equal(liderRadar.subsystems[0].mine, true);
  const gargalos = liderRadar.sections.find((s) => s.id === 'gargalos');
  assert.equal(gargalos.label, 'Travando no seu subsistema');
  assert.deepEqual(gargalos.items.map((i) => i.id), ['blocked-a']);
  const compras = liderRadar.sections.find((s) => s.id === 'aprovacoes');
  assert.equal(compras.label, 'Compras aguardando decisão');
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

// --- Bloco E: agenda ---------------------------------------------------------
check('agenda: vencido primeiro, marco destacado fora, prazo alheio fora', () => {
  const data = emptyData({
    events: [{ id: 'e1', title: 'Reunião geral', category: 'Reunião', starts_at: iso(2), created_at: iso(-3) }],
    reminders: [
      { id: 'r-late', title: 'Lembrete vencido', due_at: iso(-1), assignee_id: 'u1', is_done: false, created_at: iso(-4) },
      { id: 'r-done', title: 'Feito', due_at: iso(1), assignee_id: 'u1', is_done: true, created_at: iso(-4) },
    ],
    tasks: [
      task({ id: 'marco', title: 'Marco destacado', is_milestone: true, due_at: iso(3) }),
      task({ id: 'mine', title: 'Meu prazo', due_at: iso(4) }),
      task({ id: 'theirs', title: 'Prazo alheio', assignee_ids: ['u2'], due_at: iso(4) }),
    ],
    competitions: [{ id: 'comp', name: 'Etapa distante', starts_at: iso(40), status: 'Planejada', created_at: iso(-5) }],
    announcements: [
      { id: 'a-pin', title: 'Fixado antigo', body: 'x', category: 'Geral', audience: 'Toda a equipe', is_pinned: true, created_at: iso(-40) },
      { id: 'a-recent', title: 'Recente', body: 'x', category: 'Oficina', audience: 'Toda a equipe', is_pinned: false, created_at: iso(-2) },
      { id: 'a-old', title: 'Velho não fixado', body: 'x', category: 'Geral', audience: 'Toda a equipe', is_pinned: false, created_at: iso(-40) },
    ],
  });
  const result = dash.agenda(inputFor(data, member()));
  assert.equal(result.upcoming[0].id, 'lembrete-r-late');
  assert.equal(result.upcoming[0].overdue, true);
  const ids = result.upcoming.map((i) => i.id);
  assert.ok(ids.includes('evento-e1'));
  assert.equal(result.upcoming.find((i) => i.id === 'evento-e1').kind, 'reuniao');
  assert.ok(ids.includes('tarefa-mine'));
  assert.ok(!ids.includes('tarefa-theirs'));
  assert.ok(!ids.includes('tarefa-marco'), 'destacado no Bloco C não repete na agenda');
  assert.ok(ids.includes('competicao-comp'));
  assert.deepEqual(result.announcements.map((a) => a.id), ['a-pin', 'a-recent']);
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

// --- Bloco F: atividade recente ----------------------------------------------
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

check('C1 filas do cargo: cadastros, compras por permissão e ficha própria', () => {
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
  const capitania = dash.greetingContext(inputFor(
    data, member({ roles: ['capitania'] }), { pendingRegistrationsCount: 2 }));
  const byId = Object.fromEntries(capitania.pending.map((item) => [item.id, item]));
  assert.equal(byId['cadastros-aprovacao'].count, 2);
  assert.equal(byId['cadastros-aprovacao'].href, '/administracao?aba=administracao');
  assert.equal(byId['compras-aprovacao'].count, 2);
  assert.equal(byId['minha-ficha'].count, 3);
  assert.equal(byId['minha-ficha'].href, '/equipe/membros/u1');
  // Atalho Compras conta aprovada aguardando compra, sem repetir o chip.
  assert.deepEqual(capitania.shortcuts, [{
    label: 'Compras', href: '/financeiro?aba=compras', count: 1,
    countLabel: 'aprovada aguardando compra',
  }]);

  // Selo técnico sozinho não vê a fila de cadastros.
  const selo = dash.greetingContext(inputFor(
    emptyData(), member({ is_system_admin: true }),
    { pendingRegistrationsCount: 5 }));
  assert.ok(!selo.pending.some((item) => item.id === 'cadastros-aprovacao'));

  // Quem só solicita compra vê as próprias aguardando decisão.
  const membro = dash.greetingContext(inputFor(emptyData({
    purchase_requests: [
      { id: 'm1', title: 'Minha', estimated_value: 1, status: 'solicitada', requested_by: 'u1', created_at: iso(-1) },
      { id: 'm2', title: 'Alheia', estimated_value: 1, status: 'solicitada', requested_by: 'u2', created_at: iso(-1) },
      { id: 'm3', title: 'Minha aprovada', estimated_value: 1, status: 'aprovada', requested_by: 'u1', created_at: iso(-1) },
    ],
  }), member()));
  const membroById = Object.fromEntries(membro.pending.map((item) => [item.id, item]));
  assert.equal(membroById['minhas-compras-decisao'].count, 1);
  assert.deepEqual(membro.shortcuts.map((item) => item.count), [1]);

  // Ficha sem dado de completude e institucional completa: nenhum chip
  // afirma pendência. Institucional faltando, o chip conta o conhecido.
  const semDado = dash.greetingContext(inputFor(emptyData(), member()));
  assert.deepEqual(semDado.pending, []);
  assert.deepEqual(semDado.shortcuts, []);
  const incompleta = dash.greetingContext(inputFor(
    emptyData(), member({ course: undefined, entry_year: undefined })));
  assert.equal(incompleta.pending.find((item) => item.id === 'minha-ficha').count, 2);
});

check('C1 atalhos: só subsistema específico e Compras, sempre com número', () => {
  const data = emptyData({
    subsystems: [
      { id: 'sub-a', name: 'Freios', slug: 'freios', sort_order: 1, is_active: true },
    ],
    tasks: [
      task({ id: 't1', status: 'bloqueado', assignee_ids: ['u2'] }),
      task({ id: 't2', due_at: iso(-1), assignee_ids: ['u2'] }),
      task({ id: 't3', status: 'concluido', due_at: iso(-1) }),
      task({ id: 't4', subsystem_id: 'sub-b', status: 'bloqueado' }),
    ],
  });
  const greeting = dash.greetingContext(inputFor(data, member()));
  assert.deepEqual(greeting.shortcuts, [{
    label: 'Freios', href: '/subsistemas/sub-a', count: 2,
    countLabel: 'tarefas em atraso ou bloqueadas',
  }]);
  const hrefs = greeting.shortcuts.map((item) => item.href);
  for (const generic of ['minhas-atividades', 'calendario', '/projetos',
    'estoque', 'comunicados', '/ideias', 'administracao']) {
    assert.ok(!hrefs.some((href) => href.includes(generic)), generic);
  }
  // Subsistema sem tarefa travada: atalho some, sem número pelado.
  const calm = dash.greetingContext(inputFor(emptyData({
    subsystems: data.subsystems,
    tasks: [task({ id: 'ok', due_at: iso(3) })],
  }), member()));
  assert.deepEqual(calm.shortcuts, []);
});

check('C1 indicadores: zero de atraso e bloqueio fica neutro, sem verde', () => {
  const groups = dash.indicators(inputFor(emptyData(), member()));
  const all = [...groups.personal, ...groups.institutional];
  for (const id of ['atrasadas', 'bloqueadas', 'equipe-atrasadas', 'equipe-bloqueadas']) {
    const indicator = all.find((item) => item.id === id);
    assert.equal(indicator.value, 0, id);
    assert.equal(indicator.tone, 'neutral', id);
  }
});

check('C1 UI: saudação é o h1 único, chips de 40px, sem selo de zero', () => {
  const ui = readFileSync(join(root, 'components/modules/inicio-dashboard.tsx'), 'utf8');
  assert.ok(!ui.includes('PageHeader'), 'sem cabeçalho Dashboard acima da saudação');
  assert.ok(!ui.includes('AskCali'), 'pergunta pronta fora do cabeçalho');
  assert.ok(!ui.includes('roleLabels'), 'cargo e selo fora da linha de contexto');
  assert.ok(!ui.includes('Sem pendências'), 'zerado não anuncia selo');
  assert.equal((ui.match(/<h1[\s>]/g) ?? []).length, 1, 'h1 único');
  assert.match(ui, /<h1[^>]*>\s*\{greeting\.greeting\}/);
  assert.match(ui, /text-\[clamp\(1\.25rem,5vw,1\.75rem\)\]/, 'saudação abaixo do teto antigo');
  assert.match(ui, /Dados \[DEMO\]/, 'demo continua declarado');
  assert.match(ui, /chipCls\(customizing\)/, 'Personalizar em inversão neutra');
  assert.ok(!ui.includes('customizing ? btnPrimary'), 'toggle sem amarelo cheio');
  assert.match(ui, /pendingChipCls[\s\S]*?min-h-10/, 'chip de pendência com 40px');
  assert.match(ui, /shortcut\.count/, 'atalho renderiza o número');
  assert.match(ui, /shortcut\.countLabel/);
  assert.match(ui, /className="h-16 w-auto shrink-0 object-contain sm:h-20"/,
    'mascote menor, inteiro');
  assert.ok(!ui.includes('h-24'), 'mascote fora do tamanho antigo');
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
