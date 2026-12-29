// Fase 10 — modularização/performance/PWA: lógica pura e invariantes.
// 1) Coleções preguiçosas: só sai da carga inicial o que nenhuma
//    superfície sempre presente lê (dashboard, busca Ctrl+K, badges,
//    painel rápido do CalangoGPT); mapa hub+aba -> coleções exato.
// 2) Guarda de memória do store (lib/cali-guard.ts) equivalente à do
//    CalangoGPT (lib/cali.ts canApproveMemory), caso a caso.
// 3) Service worker: só manifest/ícones/logo em cache, sem skipWaiting
//    na instalação, versão sanitizada; aviso só com waiting+controller.
// 4) Invariantes estáticas do split: store sem import estático de
//    lib/cali/demo-data, widget/mapa/CAD/CalangoGPT dinâmicos com
//    fallback acessível, casca do hub buscando coleção da aba.
// Sem navegador, sem Supabase. Uso: npm run test:performance
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import {
  lerFonteExpandida, prepararModulosPuros,
} from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'performance-test-'));
prepararModulosPuros(root, tmp);
const read = (rel) => lerFonteExpandida(root, rel);

async function loadTs(relPath, outName) {
  let source = readFileSync(join(root, relPath), 'utf8');
  for (const mod of ['csv', 'format', 'graph', 'members', 'permissions', 'hierarquia', 'projects',
    'schedule', 'types', 'birthdays', 'provas-competicao', 'patrocinios', 'financeiro', 'ric', 'cali', 'cali-guard', 'lazy-collections',
    'pwa']) {
    source = source.replaceAll(`from './${mod}'`, `from './${mod}.mjs'`);
  }
  source = source.replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const out = join(tmp, outName);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

await loadTs('lib/types.ts', 'types.mjs');
await loadTs('lib/format.ts', 'format.mjs');
const schedule = await loadTs('lib/schedule.ts', 'schedule.mjs');
const projects = await loadTs('lib/projects.ts', 'projects.mjs');
await loadTs('lib/birthdays.ts', 'birthdays.mjs');
await loadTs('lib/permissions.ts', 'permissions.mjs');
await loadTs('lib/hierarquia.ts', 'hierarquia.mjs');
await loadTs('lib/csv.ts', 'csv.mjs');
await loadTs('lib/members.ts', 'members.mjs');
await loadTs('lib/graph.ts', 'graph.mjs');
await loadTs('lib/provas-competicao.ts', 'provas-competicao.mjs');
await loadTs('lib/patrocinios.ts', 'patrocinios.mjs');
await loadTs('lib/financeiro.ts', 'financeiro.mjs');
const cali = await loadTs('lib/cali.ts', 'cali.mjs');
const guard = await loadTs('lib/cali-guard.ts', 'cali-guard.mjs');
const lazy = await loadTs('lib/lazy-collections.ts', 'lazy-collections.mjs');
const pwa = await loadTs('lib/pwa.ts', 'pwa.mjs');
const search = await loadTs('lib/global-search-score.ts', 'global-search-score.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

// --- 1) coleções preguiçosas -------------------------------------------
check('preguiçosas são exatamente as 32 de módulo', () => {
  assert.deepEqual([...lazy.LAZY_COLLECTIONS].sort(), [
    'ai_action_runs', 'ai_audit_logs', 'ai_conversations',
    'ai_drafts', 'ai_knowledge_chunks', 'ai_knowledge_extractions',
    'ai_memories', 'ai_messages',
    'ai_settings', 'ai_usage_records', 'driver_records',
    'graph_node_positions', 'graph_views', 'idea_attachments',
    'idea_events', 'idea_votes',
    'impact_simulations', 'member_trajectory', 'recruitment_processes',
    'sponsor_contacts',
    'sponsor_plan_counterparties', 'sponsor_plan_history',
    'sponsor_status_history', 'sponsors', 'sponsorship_contributions',
    'sponsorship_financial_amounts', 'sponsorship_plan_amounts',
    'sponsorship_plan_counterparties', 'sponsorship_plans',
    'task_comments', 'task_links', 'tools',
  ]);
});

check('dashboard/busca/badges/widget nunca ficam sem coleção', () => {
  // União do que lib/dashboard.ts, components/global-search.tsx,
  // badges/cabeçalho do shell e answerLocal (lib/cali.ts) leem.
  const alwaysPresent = [
    'announcements', 'candidates', 'competitions', 'documents',
    'entity_relationships', 'events', 'financial_transactions',
    'ideas', 'inventory_items', 'inventory_transactions',
    'knowledge_articles', 'member_completeness', 'member_data_requests',
    'member_history', 'members', 'nonconformities', 'notifications',
    'projects', 'prototypes', 'purchase_requests', 'reminders',
    'seasons', 'subsystems', 'task_checklist_items', 'task_dependencies',
    'task_history', 'tasks', 'validation_records',
  ];
  for (const c of alwaysPresent) {
    assert.equal(lazy.isLazyCollection(c), false, `${c} não pode ser preguiçosa`);
  }
  // Sensível tem carga própria auditada (0018), fora desta lista.
  for (const c of ['member_personal_data', 'member_health_data',
    'member_emergency_contacts', 'sensitive_access_logs']) {
    assert.equal(lazy.isLazyCollection(c), false, `${c} é do fluxo sensível`);
  }
});

check('mapa hub+aba -> coleções', () => {
  const eq = (hub, tab, path, expected) =>
    assert.deepEqual(lazy.collectionsForHub(hub, tab, path), expected,
      `${hub}/${tab}`);
  eq('projetos', 'projetos', '/projetos', ['task_comments', 'task_links']);
  eq('projetos', 'projetos', '/projetos/abc', ['task_comments', 'task_links']);
  eq('ideias', 'ideias', '/ideias',
    ['idea_votes', 'idea_events', 'idea_attachments']);
  eq('cali', 'conversa', '/cali',
    ['ai_conversations', 'ai_messages', 'ai_action_runs', 'ai_settings']);
  eq('cali', 'memoria', '/cali', ['ai_memories']);
  eq('cali', 'rascunhos', '/cali', ['ai_drafts']);
  eq('cali', 'base-indexada', '/cali',
    ['ai_knowledge_chunks', 'ai_knowledge_extractions']);
  eq('cali', 'controle', '/cali',
    ['ai_settings', 'ai_audit_logs', 'ai_usage_records',
      'ai_memories', 'ai_knowledge_chunks',
      'ai_knowledge_extractions']);
  eq('projetos', 'mapa-dependencias', '/projetos',
    ['graph_views', 'graph_node_positions', 'impact_simulations']);
  eq('engenharia', 'documentacao', '/engenharia', []);
  eq('engenharia', 'modelo-cad', '/engenharia', []);
  eq('oficina-estoque', 'oficina', '/oficina-e-estoque', ['tools']);
  eq('oficina-estoque', 'ferramentas', '/oficina-e-estoque', ['tools']);
  eq('oficina-estoque', 'estoque', '/oficina-e-estoque', []);
  eq('financeiro', 'patrocinios', '/financeiro',
    ['sponsors', 'sponsorship_contributions',
      'sponsorship_financial_amounts', 'sponsorship_plans']);
  eq('patrocinios', 'patrocinios', '/patrocinios',
    ['sponsors', 'sponsor_contacts', 'sponsorship_contributions',
      'sponsorship_financial_amounts', 'sponsor_status_history',
      'sponsorship_plans', 'sponsorship_plan_amounts',
      'sponsorship_plan_counterparties', 'sponsor_plan_history',
      'sponsor_plan_counterparties']);
  eq('financeiro', 'financeiro', '/financeiro', []);
  eq('equipe', 'membros', '/equipe', []);
  eq('equipe', 'membros', '/equipe/membros/abc', ['driver_records']);
  eq('equipe', 'pilotos', '/equipe', ['driver_records']);
  eq('equipe', 'processos-seletivos', '/equipe', ['recruitment_processes']);
  eq('administracao', 'status', '/administracao', ['ai_settings']);
  eq('administracao', 'administracao', '/administracao', []);
  eq('inicio', 'dashboard', '/inicio', []);
  eq('competicoes', 'competicoes', '/competicoes', []);
  // Toda coleção pedida por algum hub é preguiçosa de verdade.
  for (const hub of ['projetos', 'ideias', 'cali', 'engenharia',
    'oficina-estoque', 'financeiro', 'patrocinios', 'equipe', 'administracao']) {
    for (const tab of ['conversa', 'memoria', 'rascunhos', 'base-indexada',
      'controle', 'mapa-dependencias', 'oficina', 'patrocinios', 'pilotos',
      'processos-seletivos', 'status']) {
      for (const c of lazy.collectionsForHub(hub, tab, '/x')) {
        assert.ok(lazy.isLazyCollection(c), `${hub}/${tab} pede ${c} não-preguiçosa`);
      }
    }
  }
});

// --- 2) guarda de memória equivalente ----------------------------------
check('canApproveAiMemory == canApproveMemory (lib/cali.ts)', () => {
  const member = (id, roles) => ({ id, roles, subsystem_ids: [] });
  const actors = [
    null,
    member('dono', ['membro']),
    member('outro', ['membro']),
    member('cap', ['capitania']),
    member('adm', ['administrador']),
    member('ger', ['gerente']),
  ];
  const memories = [];
  for (const scope of ['conversa', 'individual', 'subsistema', 'projeto',
    'prototipo', 'institucional']) {
    for (const owner_id of ['dono', 'outro', null]) {
      memories.push({ scope, owner_id, proposed_by: 'outro' });
    }
  }
  for (const actor of actors) {
    for (const memory of memories) {
      assert.equal(
        guard.canApproveAiMemory(actor, memory),
        cali.canApproveMemory(cali.caliActor(actor), memory),
        `ator=${actor?.id ?? 'null'} memória=${JSON.stringify(memory)}`,
      );
    }
  }
});

// --- 3) PWA -------------------------------------------------------------
check('SW só cacheia ativo público fixo, sem skipWaiting no install', () => {
  const src = pwa.serviceWorkerSource('abc123');
  assert.ok(src.includes("calangoverso-static-abc123"));
  for (const asset of pwa.PWA_STATIC_ASSETS) assert.ok(src.includes(asset));
  assert.ok(!src.includes('/api/'), 'API fora do SW');
  assert.ok(!src.includes('supabase'), 'Supabase fora do SW');
  const install = src.split("addEventListener('install'")[1]
    .split("addEventListener('message'")[0];
  assert.ok(!install.includes('self.skipWaiting()'),
    'install não pode trocar a versão sozinho');
  assert.ok(src.includes("event.data.type === 'SKIP_WAITING'"));
  assert.ok(src.includes('STATIC_ASSETS.includes(url.pathname)'));
  assert.ok(src.includes("event.request.method !== 'GET'"));
});

check('versão do SW sanitizada e aviso só com waiting+controller', () => {
  assert.equal(pwa.sanitizeSwVersion('a b";alert(1)//'), 'abalert1');
  assert.equal(pwa.sanitizeSwVersion(''), 'local');
  assert.equal(pwa.sanitizeSwVersion(null), 'local');
  assert.equal(pwa.sanitizeSwVersion('x'.repeat(100)).length, 64);
  assert.equal(pwa.shouldOfferUpdate(
    { hasWaitingWorker: true, hasController: true, dismissed: false }), true);
  assert.equal(pwa.shouldOfferUpdate(
    { hasWaitingWorker: true, hasController: false, dismissed: false }), false);
  assert.equal(pwa.shouldOfferUpdate(
    { hasWaitingWorker: false, hasController: true, dismissed: false }), false);
  assert.equal(pwa.shouldOfferUpdate(
    { hasWaitingWorker: true, hasController: true, dismissed: true }), false);
});

// --- 4) invariantes estáticas do split ---------------------------------
check('store sem import estático de lib/cali nem do seed demo', () => {
  const store = read('lib/store.tsx');
  assert.ok(!store.includes("from './cali'"), 'store não importa lib/cali');
  assert.ok(!store.includes("from './demo-data'"),
    'seed demo só por import dinâmico');
  assert.ok(store.includes("await import('./demo-data')"));
  assert.ok(store.includes('ensureCollections'));
  assert.ok(store.includes('isLazyCollection(collection)'));
  // Recarga relê preguiçosa já carregada; troca de conta limpa.
  assert.ok(store.includes('lazyToRefetch'));
  assert.ok(store.includes('clearLazyLoaded'));
});

check('casca do hub busca coleção da aba antes do módulo', () => {
  const hubView = read('components/hub-view.tsx');
  assert.ok(hubView.includes('collectionsForHub'));
  assert.ok(hubView.includes('ensureCollections'));
  assert.ok(hubView.includes('collectionsReady'));
  assert.ok(hubView.includes('role="alert"'), 'falha visível, não vazio');
});

check('módulos pesados dinâmicos com fallback acessível', () => {
  const cases = [
    ['app/(app)/projetos/page.tsx', 'mapa-dependencias'],
    ['app/(app)/engenharia/page.tsx', 'modelo-cad'],
    ['app/(app)/cali/page.tsx', 'cali-chat'],
    ['app/(app)/cali/page.tsx', 'cali-memory-panel'],
    ['app/(app)/cali/page.tsx', 'cali-drafts-panel'],
    ['app/(app)/cali/page.tsx', 'cali-knowledge-panel'],
    ['app/(app)/cali/page.tsx', 'cali-control-panel'],
    ['app/(app)/inicio/page.tsx', 'inicio-dashboard'],
    ['app/(app)/equipe/page.tsx', 'modules/membros'],
    ['components/shell.tsx', 'assistente-launcher'],
  ];
  for (const [file, needle] of cases) {
    const src = read(file);
    assert.ok(src.includes('dynamic('), `${file} usa dynamic`);
    assert.ok(src.includes(needle), `${file} carrega ${needle} sob demanda`);
  }
  for (const file of ['app/(app)/engenharia/page.tsx',
    'app/(app)/cali/page.tsx', 'app/(app)/inicio/page.tsx',
    'app/(app)/equipe/page.tsx', 'app/(app)/oficina-e-estoque/page.tsx']) {
    assert.ok(read(file).includes('ModuleLoading'),
      `${file} tem fallback acessível`);
  }
  const fallback = read('components/module-loading.tsx');
  assert.ok(fallback.includes('BrandLoading'),
    'fallback de módulo usa o padrão da marca');
  const brand = read('components/brand-loading.tsx');
  assert.ok(brand.includes('role="status"'));
  assert.ok(brand.includes('aria-busy'));
  assert.ok(brand.includes('/logo-calangotec-baja.png'),
    'loading com o logotipo real da equipe');
  assert.ok(read('components/shell.tsx').includes('BrandLoadingScreen'),
    'abertura do app com a tela de loading da marca');
  // CAD/three continua dinâmico dentro da aba Modelo CAD.
  assert.ok(read('components/modules/modelo-cad.tsx')
    .includes("dynamic(() => import('@/components/cad/cad-viewer')"));
  // Launcher único dinâmico; em /cali ele mesmo some.
  const shell = read('components/shell.tsx');
  assert.ok(!shell.includes("from './assistente-launcher'"),
    'launcher fora do import estático do shell');
  assert.ok(!shell.includes('CaliWidget'), 'sem segundo launcher');
});

check('SW versionado por deploy, aviso sem recarregar sozinho', () => {
  assert.ok(existsSync(join(root, 'app/sw.js/route.ts')));
  assert.ok(!existsSync(join(root, 'public/sw.js')),
    'public/sw.js estático saiu (versão vem da rota)');
  const route = read('app/sw.js/route.ts');
  assert.ok(route.includes('VERCEL_GIT_COMMIT_SHA'));
  assert.ok(route.includes('no-store'));
  const update = read('components/pwa-update.tsx');
  assert.ok(update.includes("register('/sw.js'"));
  assert.ok(update.includes('SKIP_WAITING'));
  assert.ok(update.includes('reloadArmedRef'),
    'recarregar só armado pelo clique da pessoa');
  assert.ok(read('app/layout.tsx').includes('<PwaUpdate />'));
  const manifest = JSON.parse(read('public/manifest.webmanifest'));
  assert.equal(manifest.start_url, '/inicio?aba=dashboard');
});

// --- Pacote 04: equivalência dos pontos de custo em listas -----------------
check('bloqueios em lote equivalem à definição individual (status, ausentes, dependências e concluídas)', () => {
  const tasks = Array.from({ length: 900 }, (_, i) => ({
    id: `t${i}`,
    title: `Tarefa ${i}`,
    status: i % 5 === 0 ? 'concluido' : i % 7 === 0 ? 'bloqueado' : 'a_fazer',
    subsystem_id: i % 2 ? 'a' : 'b',
    project_id: i % 2 ? 'p1' : 'p2',
    priority: 'media', assignee_ids: [], is_milestone: false,
    due_at: '2026-12-20',
    depends_on_ids: i === 0 ? [] : i % 11 === 0 ? ['ausente'] : [`t${i - 1}`],
  }));
  const expected = tasks.filter((t) => schedule.isTaskBlocked(t, tasks));
  assert.deepEqual([...schedule.blockedTaskIds(tasks)], expected.map((t) => t.id));
  const blocked = projects.filterTasks(tasks, { ...projects.EMPTY_TASK_FILTERS, onlyBlocked: true }, { projects: [] });
  assert.deepEqual(blocked.map((t) => t.id), expected.map((t) => t.id));
  const subsystems = [{ id: 'a', sort_order: 2 }, { id: 'b', sort_order: 1 }, { id: 'empty', sort_order: 3 }];
  const now = Date.UTC(2026, 11, 29, 15);
  const reference = [...subsystems].sort((a,b) => a.sort_order - b.sort_order)
    .map((subsystem) => {
      const own = tasks.filter((t) => t.subsystem_id === subsystem.id);
      const done = own.filter((t) => t.status === 'concluido').length;
      return { subsystem, total: own.length, done,
        overdue: own.filter((t) => schedule.isTaskOverdue(t, now)).length,
        blocked: own.filter((t) => schedule.isTaskBlocked(t, tasks)).length,
        ratio: own.length ? done / own.length : 0 };
    });
  assert.deepEqual(schedule.subsystemProgress(subsystems, tasks, now), reference);
  const cached = schedule.blockedTaskIds(tasks);
  assert.deepEqual(projects.projectProgress('p1', tasks, now, cached), projects.projectProgress('p1', tasks, now));
  assert.equal(projects.projectProgress('p1', tasks, now, cached).blocked, expected.filter((t) => t.project_id === 'p1').length);
});

check('consulta preparada preserva todas as pontuações, acentos, tokens e subtítulos', () => {
  const legacy = (query, label, extra = '') => {
    const norm = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const q = norm(query.trim());
    if (!q) return null;
    const tokens = q.split(/\s+/);
    const hayLabel = norm(label);
    const hayAll = `${hayLabel} ${norm(extra)}`;
    if (!tokens.every((t) => hayAll.includes(t))) return null;
    if (hayLabel.startsWith(q)) return 0;
    if (hayLabel.split(/[\s›·\u2014-]+/).some((word) => word.startsWith(tokens[0]))) return 1;
    if (hayLabel.includes(q)) return 2;
    return 3;
  };
  const labels = ['Regulamento Técnico', 'Pré-teste — Freios', 'Módulos › Engenharia', 'Revisão da suspensão', 'Soldagem'];
  for (const q of ['tecnico', ' TECNICO ', 'freios', 'teste freios', 'Engenharia', 'solda', 'de freios', 'xyz', ' ', 'co', '\u0301']) {
    const prepared = search.prepareSearchQuery(q);
    for (const label of labels) assert.equal(search.scoreSearchHit(prepared, label, 'Projeto de freios'), legacy(q, label, 'Projeto de freios'));
  }
  assert.equal(search.scoreSearchHit(search.prepareSearchQuery('tecnico'), 'Regulamento Técnico'), 1);
});
check('busca fechada não percorre registros e agrupamento não copia arrays', () => {
  const source = read('components/global-search.tsx');
  assert.match(source, /if \(!open\) return \[\];/);
  assert.match(source, /prepareSearchQuery\(q\)/);
  assert.match(source, /if \(category\) category\.push\(hit\)/);
  assert.match(source, /\[open, query, data, currentUser/);
  assert.match(source, /has\('members.view_directory'\)/);
});

// Pacote 05: contratos dos utilitários extraídos sem mudança de comportamento.
const crud = await loadTs('lib/crud-form.ts', 'crud-form.mjs');
const text = await loadTs('lib/text.ts', 'text.mjs');
const caliBase = await import(pathToFileURL(join(tmp, 'cali-base.mjs')).href);
const format = await import(pathToFileURL(join(tmp, 'format.mjs')).href);
const storeCarga = await loadTs('lib/store-carga.ts', 'store-carga.mjs');
const { DIRECTORY_COLUMNS } = await import(pathToFileURL(join(tmp, 'store-tabelas.mjs')).href);
const fields = [
  { key: 'name', label: 'Nome', required: true },
  { key: 'quantity', label: 'Quantidade', type: 'number' },
  { key: 'cost', label: 'Valor', type: 'moeda' },
  { key: 'date', label: 'Data', type: 'date' },
  { key: 'link', label: 'Vínculo', type: 'select' },
  { key: 'season', label: 'Temporada', type: 'season' },
  { key: 'status', label: 'Situação', type: 'botoes' },
  { key: 'notes', label: 'Notas', type: 'textarea' },
];
check('CRUD inicializa zero, moeda, data civil e campos ausentes; edição ignora defaults', () => {
  const defaults = { name: 'Peça', quantity: 0, cost: 1234.5, date: '2026-12-29', link: null };
  assert.deepEqual(crud.initializeCrudForm(fields, 'new', defaults), {
    name: 'Peça', quantity: '0', cost: '1.234,50', date: '2026-12-29',
    link: '', season: '', status: '', notes: '',
  });
  assert.equal(crud.initializeCrudForm(fields, { id: 'x', name: 'Outra' }, defaults).cost, '');
});
check('CRUD preserva defaults extras só na criação, números e limpeza explícita', () => {
  const form = { name: ' Peça ', quantity: '0', cost: '1.234,50', date: '2026-12-29', notes: ' ', status: 'ativo' };
  const defaults = { owner: 'a', name: 'Antigo' };
  const expected = { name: 'Peça', quantity: 0, cost: 1234.5,
    date: format.civilDateTimeToIso('2026-12-29', '12:00'), link: null, season: null, status: 'ativo', notes: undefined };
  assert.deepEqual(crud.buildCrudPayload(fields, form, 'new', defaults), { ok: true, payload: { owner: 'a', ...expected } });
  assert.deepEqual(crud.buildCrudPayload(fields, form, { id: 'x' }, defaults), { ok: true, payload: expected });
  assert.deepEqual(defaults, { owner: 'a', name: 'Antigo' });
  assert.equal(form.name, ' Peça ');
  assert.deepEqual(crud.buildCrudPayload(fields, { name: 'X' }, 'new'), { ok: true, payload: {
    name: 'X', quantity: undefined, cost: undefined, date: null, link: null, season: null, status: null, notes: undefined,
  } });
});
check('CRUD devolve a primeira mensagem original, sem converter entrada inválida em zero', () => {
  assert.deepEqual(crud.buildCrudPayload(fields, { name: ' ', quantity: 'a' }, 'new'), { ok: false, error: 'Preencha: Nome' });
  assert.deepEqual(crud.buildCrudPayload(fields, { name: 'X', quantity: 'Infinity' }, 'new'), { ok: false, error: 'Informe um número válido: Quantidade' });
  assert.deepEqual(crud.buildCrudPayload(fields, { name: 'X', cost: 'abc' }, 'new'), { ok: false, error: 'Informe um valor válido: Valor' });
});
check('data inválida não limpa vencimento opcional nem passa por obrigatório', () => {
  for (const required of [false, true]) {
    const dateFields = [{ key: 'date', label: 'Vencimento', type: 'date', required }];
    for (const date of ['2026-02-30', '2026-13-01', '29/12/2026']) {
      assert.deepEqual(crud.buildCrudPayload(dateFields, { date }, { id: 'x' }),
        { ok: false, error: 'Informe uma data válida: Vencimento' });
    }
    assert.deepEqual(crud.buildCrudPayload(dateFields, { date: '' }, { id: 'x' }),
      required ? { ok: false, error: 'Preencha: Vencimento' } : { ok: true, payload: { date: null } });
    assert.deepEqual(crud.buildCrudPayload(dateFields, { date: '2028-02-29' }, 'new'),
      { ok: true, payload: { date: format.civilDateTimeToIso('2028-02-29', '12:00') } });
  }
});
check('normalização mantém diferença histórica de espaços entre projetos, IA e busca', () => {
  const value = '  Suspensão ÇÃ  ';
  assert.equal(text.foldText(value), '  suspensao ca  ');
  assert.equal(projects.normalizeText(value), 'suspensao ca');
  assert.equal(caliBase.normalizeText(value), '  suspensao ca  ');
  assert.deepEqual(search.prepareSearchQuery(value), { q: 'suspensao ca', tokens: ['suspensao', 'ca'] });
});

function mockSupabase(respond) {
  const calls = [];
  return { calls, from(table) {
    const call = { table, order: [] }; calls.push(call);
    const query = {
      select(columns, options) { Object.assign(call, { columns, options }); return query; },
      order(column, options) { call.order.push([column, options]); return query; },
      async range(from, to) { Object.assign(call, { from, to }); return respond(call); },
    };
    return query;
  } };
}
const okPage = { data: [{ id: '1' }], count: 1, error: null };
const asc = (...columns) => columns.map(column => [column, { ascending: true }]);
{
  const db = mockSupabase(() => okPage);
  const result = await storeCarga.fetchCollectionPaged(db, 'tasks');
  assert.deepEqual(result.rows, okPage.data);
  assert.deepEqual(db.calls, [{ table: 'tasks', columns: '*', options: { count: 'exact' }, order: asc('created_at', 'id'), from: 0, to: 499 }]);
  check('consulta genérica mantém range, ordem e count exato', () => {});
}
{
  const db = mockSupabase(() => okPage);
  await storeCarga.fetchLinksPaged(db, 'task_links', 'task_id, id', ['task_id', 'id']);
  assert.deepEqual(db.calls[0], { table: 'task_links', columns: 'task_id, id', options: { count: 'exact' }, order: asc('task_id', 'id'), from: 0, to: 499 });
  check('vínculos preservam seleção explícita e ordem própria', () => {});
}
{
  const db = mockSupabase(call => call.table === 'member_directory' ? { data: null, count: null, error: { message: 'view ausente' } } : okPage);
  const result = await storeCarga.fetchDirectoryPaged(db);
  assert.deepEqual(result.rows, okPage.data);
  assert.deepEqual(db.calls.map(c => c.table), ['member_directory', 'profiles']);
  assert.ok(db.calls.every(c => c.columns === DIRECTORY_COLUMNS && !c.columns.includes('login_email')));
  assert.ok(db.calls.every(c => JSON.stringify(c.order) === JSON.stringify(asc('full_name', 'id'))));
  const success = mockSupabase(() => okPage);
  await storeCarga.fetchDirectoryPaged(success);
  assert.deepEqual(success.calls.map(c => c.table), ['member_directory']);
  check('diretório mantém colunas seguras, ordem e fallback apenas no erro', () => {});
}

// --- rolagem com mousepad: sem captura nem repintura por quadro ------
check('rolagem direta, faixa horizontal sem prender o gesto e cabeçalho sem blur', () => {
  const css = readFileSync(join(root, 'app/globals.css'), 'utf8');
  assert.ok(!css.includes('scroll-behavior: smooth'));
  assert.match(css, /\.overflow-x-auto\s*\{[^}]*overflow-y: hidden;[^}]*overscroll-behavior-x: contain;/s);
  assert.match(css, /\.overflow-y-auto\s*\{[^}]*overscroll-behavior-y: contain;/s);
  const shell = readFileSync(join(root, 'components/shell.tsx'), 'utf8');
  assert.ok(!shell.includes('backdrop-blur'));
  assert.ok(!shell.includes('transition-all'));
});

check('sincronização de URL de aba nunca apaga ?aba= (laço que puxava a rolagem)', () => {
  // Irmãos auditados: quem escreve a própria query preserva a aba.
  const projetos = readFileSync(join(root, 'components/modules/projetos.tsx'), 'utf8');
  assert.ok(projetos.includes('projectTabQuery('),
    'Projetos sincroniza pela query completa, com aba');
  const membros = readFileSync(join(root, 'components/modules/membros.tsx'), 'utf8');
  assert.ok(membros.includes("aba: 'membros'"));
  const graph = readFileSync(join(root, 'lib/graph-entrada.ts'), 'utf8');
  assert.ok(graph.includes("params.set('aba', 'mapa-dependencias')"));
  for (const rel of ['components/modules/equipe.tsx',
    'components/modules/engenharia.tsx', 'components/modules/central.tsx']) {
    const src = readFileSync(join(root, rel), 'utf8');
    assert.ok(src.includes('new URLSearchParams(searchParams.toString())'),
      `${rel} parte da query atual e preserva a aba`);
  }
});

console.log(`test-performance: ${passed} verificações OK`);
