// Exercita a lógica pura do Mapa de Dependências (lib/graph.ts), o seed
// demo e a migration 0010 — sem navegador e sem Supabase.
// Uso: npm run test:graph
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { prepararModulosPuros } from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'graph-test-'));
prepararModulosPuros(root, tmp);

async function loadTs(relPath, outName) {
  const source = readFileSync(join(root, relPath), 'utf8')
    .replaceAll("from './schedule'", "from './schedule.mjs'")
    .replaceAll("from './projects'", "from './projects.mjs'")
    .replaceAll("from './types'", "from './types.mjs'")
    .replaceAll("from './csv'", "from './csv.mjs'")
    .replace(/from '\.\/([a-z0-9-]+)'/g, "from './$1.mjs'");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const out = join(tmp, outName);
  writeFileSync(out, outputText);
  return import(pathToFileURL(out).href);
}

await loadTs('lib/types.ts', 'types.mjs');
await loadTs('lib/schedule.ts', 'schedule.mjs');
await loadTs('lib/projects.ts', 'projects.mjs');
await loadTs('lib/csv.ts', 'csv.mjs');
const graph = await loadTs('lib/graph.ts', 'graph.mjs');
const demo = await loadTs('lib/demo-data.ts', 'demo-data.mjs');
const perms = await loadTs('lib/permissions.ts', 'permissions.mjs');

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const hasFor = (...roles) => {
  const set = perms.memberPermissions({ status: 'ativo', roles });
  return (p) => set.has(p);
};
const admin = (() => {
  const set = perms.memberPermissions(
    { status: 'ativo', roles: ['capitania'], is_system_admin: true });
  return (perm) => set.has(perm);
})();
const membro = hasFor('membro');
const trainee = hasFor('trainee');
const lider = hasFor('lider_subsistema');

const now = new Date('2026-12-23T12:00:00Z').getTime();
const day = 86400000;
const iso = (offset) => new Date(now + offset * day).toISOString();
const task = (over) => ({
  id: 't', title: 'Tarefa', status: 'a_fazer', priority: 'media',
  assignee_ids: ['m1'], is_milestone: false, depends_on_ids: [],
  created_at: iso(-10), ...over,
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
  ...over,
});

// --- Grafo a partir do seed demo ---------------------------------------------
const demoData = demo.buildDemoData();
const demoGraph = graph.getGraph(demoData, { has: admin, userId: 'm-admin', now });

check('seed demo vira nós tipados de todas as entidades do mapa', () => {
  const types = new Set(demoGraph.nodes.map((n) => n.type));
  for (const type of ['prototipo', 'subsistema', 'projeto', 'tarefa', 'marco',
    'item_estoque', 'documento', 'compra', 'membro', 'competicao', 'validacao']) {
    assert.ok(types.has(type), type);
  }
  assert.ok(demoGraph.nodes.every((n) => n.href.startsWith('/')));
  assert.ok(demoGraph.nodes.some((n) => n.demo));
});

check('relações derivadas de FK, manuais e temporais sem duplicar aresta', () => {
  assert.ok(demoGraph.edges.some((e) => e.origin === 'derivada' && e.type === 'CONTEM'));
  assert.equal(demoGraph.edges.filter((e) => e.origin === 'manual').length, 4);
  const temporal = demoGraph.edges.filter((e) => e.origin === 'temporal');
  // t-8→t-9 (SS), t-1→marco, marco→t-10 (FS+1), marco→t-11: 4 pares únicos.
  assert.equal(temporal.length, 4);
  const keys = temporal.map((e) => `${e.source}|${e.target}`);
  assert.equal(new Set(keys).size, keys.length);
  const ss = temporal.find((e) => e.target === 'tarefa:t-9');
  assert.equal(ss.temporalType, 'SS');
  assert.equal(ss.lagDays, 2);
  const fs = temporal.find((e) => e.target === 'tarefa:t-10');
  assert.equal(fs.temporalType, 'FS');
  assert.equal(fs.lagDays, 1);
  assert.equal(fs.activeBlock, true); // marco aberto travando t-10
  // Convenção predecessora → sucessora.
  assert.equal(fs.source, 'marco:t-marco');
});

check('financeiro/pilotos não viram nó; valor de compra não vaza no nó', () => {
  assert.ok(!demoGraph.nodes.some((n) => /financeir|piloto/i.test(n.type)));
  const compra = demoGraph.nodes.find((n) => n.type === 'compra');
  assert.ok(!JSON.stringify(compra).includes('1800'));
  assert.ok(!JSON.stringify(demoGraph.nodes).includes('demo.calangoverso'));
});

check('permissão filtra nó antes do grafo (trainee, compra só própria)', () => {
  const traineeGraph = graph.getGraph(demoData, { has: trainee, userId: 'm-trainee', now });
  assert.ok(!traineeGraph.nodes.some((n) => n.type === 'documento'));
  assert.ok(!traineeGraph.nodes.some((n) => n.type === 'item_estoque'));
  assert.ok(!traineeGraph.nodes.some((n) => n.type === 'compra'));
  // Membro só solicita compra: vê apenas as próprias (pr-3, pr-4).
  const membroGraph = graph.getGraph(demoData, { has: membro, userId: 'm-membro', now });
  const compras = membroGraph.nodes.filter((n) => n.type === 'compra').map((n) => n.entityId);
  assert.deepEqual(compras.sort(), ['pr-3', 'pr-4']);
  // Aresta para nó invisível não existe (não vaza por vizinhança).
  const ids = new Set(membroGraph.nodes.map((n) => n.id));
  assert.ok(membroGraph.edges.every((e) => ids.has(e.source) && ids.has(e.target)));
});

check('relação manual exige gestão de uma área + leitura das duas', () => {
  assert.equal(graph.canManageRelation(lider, 'subsistema', 'projeto'), true);
  assert.equal(graph.canManageRelation(membro, 'projeto', 'documento'), false);
  assert.equal(graph.canManageRelation(trainee, 'projeto', 'documento'), false);
  assert.equal(graph.canManageRelation(admin, 'compra', 'tarefa'), true);
});

// --- Ciclos e validação --------------------------------------------------------
const chainTasks = [
  task({ id: 'a', title: 'A' }),
  task({ id: 'b', title: 'B', depends_on_ids: ['a'] }),
  task({ id: 'c', title: 'C', depends_on_ids: ['b'] }),
];

check('ciclo temporal é detectado; informativo pode ciclar', () => {
  const cyclic = graph.getGraph(emptyData({
    tasks: [
      task({ id: 'a', depends_on_ids: ['c'] }),
      task({ id: 'b', depends_on_ids: ['a'] }),
      task({ id: 'c', depends_on_ids: ['b'] }),
    ],
  }), { has: admin, now });
  assert.equal(graph.findCycles(cyclic).length, 1);
  const informative = {
    nodes: cyclic.nodes,
    edges: [
      { id: '1', source: 'tarefa:a', target: 'tarefa:b', type: 'RELACIONADO_A', category: 'informativa', origin: 'manual', label: '', activeBlock: false },
      { id: '2', source: 'tarefa:b', target: 'tarefa:a', type: 'RELACIONADO_A', category: 'informativa', origin: 'manual', label: '', activeBlock: false },
    ],
  };
  assert.equal(graph.findCycles(informative).length, 0);
});

check('wouldCreateTemporalCycle e validações de escrita', () => {
  assert.equal(graph.wouldCreateTemporalCycle(chainTasks, 'c', 'a'), true);
  assert.equal(graph.wouldCreateTemporalCycle(chainTasks, 'a', 'c'), false);
  assert.equal(graph.wouldCreateTemporalCycle(chainTasks, 'a', 'a'), true);
  assert.match(graph.validateTemporalDependency(
    { predecessorId: 'c', successorId: 'a', dependencyType: 'FS', lagDays: 0 },
    chainTasks), /ciclo/);
  assert.match(graph.validateTemporalDependency(
    { predecessorId: 'a', successorId: 'c', dependencyType: 'FS', lagDays: 999 },
    chainTasks), /Lag/);
  assert.equal(graph.validateTemporalDependency(
    { predecessorId: 'a', successorId: 'c', dependencyType: 'SS', lagDays: -2 },
    chainTasks), null);
});

check('relação manual duplicada (inclusive derivada) é recusada', () => {
  const derivedEdge = demoGraph.edges.find((e) => e.origin === 'derivada');
  assert.match(graph.validateManualRelation(demoGraph, {
    sourceId: derivedEdge.source, targetId: derivedEdge.target, type: derivedEdge.type,
  }), /já existe/);
  assert.match(graph.validateManualRelation(demoGraph, {
    sourceId: 'projeto:proj-chassi', targetId: 'projeto:proj-chassi', type: 'RELACIONADO_A',
  }), /consigo mesma/);
  assert.equal(graph.validateManualRelation(demoGraph, {
    sourceId: 'projeto:proj-chassi', targetId: 'competicao:comp-1', type: 'RELACIONADO_A',
  }), null);
});

// --- Impacto BFS/DFS -------------------------------------------------------------
check('impacto BFS: direto/indireto, confirmado × potencial × desconhecido', () => {
  const data = emptyData({
    subsystems: [{ id: 's1', name: 'Estrutura', slug: 'estrutura', sort_order: 0, is_active: true }],
    tasks: [
      task({ id: 'a', title: 'A', subsystem_id: 's1', due_at: iso(2) }),
      task({ id: 'b', title: 'B', subsystem_id: 's1', depends_on_ids: ['a'], due_at: iso(5) }),
      task({ id: 'c', title: 'C sem prazo nem responsável', depends_on_ids: ['b'], assignee_ids: [] }),
      task({ id: 'd', title: 'D', due_at: iso(9) }),
    ],
    entity_relationships: [{
      id: 'r1', source_type: 'tarefa', source_id: 'b', target_type: 'tarefa',
      target_id: 'd', relation_type: 'RELACIONADO_A', created_at: iso(-1),
    }],
  });
  const g = graph.getGraph(data, { has: admin, now });
  const impact = graph.impactAnalysis(g, 'tarefa:a');
  assert.deepEqual(impact.direct.map((e) => e.node.entityId), ['b']);
  assert.deepEqual(impact.indirect.map((e) => e.node.entityId).sort(), ['c', 'd']);
  const byId = Object.fromEntries(impact.entries.map((e) => [e.node.entityId, e]));
  assert.equal(byId.b.classification, 'confirmado');
  assert.equal(byId.d.classification, 'potencial'); // via RELACIONADO_A
  assert.equal(byId.c.classification, 'desconhecido'); // sem prazo/responsável
  assert.deepEqual(byId.c.path, ['tarefa:a', 'tarefa:b', 'tarefa:c']);
  assert.ok(impact.highlightedEdgeIds.size >= 2);
  const upstream = graph.impactAnalysis(g, 'tarefa:c', { direction: 'upstream' });
  assert.deepEqual(upstream.entries.map((e) => e.node.entityId).sort(), ['a', 'b', 's1']); // + subsistema pai (CONTEM)
  const dfs = graph.impactAnalysis(g, 'tarefa:a', { algorithm: 'dfs' });
  assert.equal(dfs.entries.length, 3);
});

// --- CPM ---------------------------------------------------------------------------
const cpmTasks = [
  task({ id: 'a', title: 'A', starts_at: iso(0), due_at: iso(3) }), // 3d
  task({ id: 'b', title: 'B', starts_at: iso(3), due_at: iso(5), depends_on_ids: ['a'] }), // 2d
  task({ id: 'c', title: 'C', starts_at: iso(3), due_at: iso(9), depends_on_ids: ['a'] }), // 6d
  task({ id: 'd', title: 'D', starts_at: iso(9), due_at: iso(10), depends_on_ids: ['b', 'c'] }), // 1d
  task({ id: 'e', title: 'E sem datas', depends_on_ids: ['d'] }),
];

check('CPM: duração, folgas total/livre e cadeia crítica (só FS)', () => {
  const result = graph.criticalPath(cpmTasks, [{
    id: 'x', predecessor_id: 'a', successor_id: 'b', dependency_type: 'SS',
    lag_days: 1, criticality: 'media', created_at: iso(-1),
  }]);
  assert.equal(result.ok, true);
  assert.equal(result.durationDays, 10);
  assert.equal(result.excludedNonFs, 1); // a→b SS fora; b fica sem predecessora FS
  assert.deepEqual(result.missingDateTaskIds, ['e']);
  const byId = Object.fromEntries(result.entries.map((e) => [e.taskId, e]));
  assert.equal(byId.a.earlyFinish, 3);
  assert.equal(byId.c.critical, true);
  assert.equal(byId.d.critical, true);
  assert.ok(result.pathIds.length >= 2);
  // Sem o SS, B tem folga: ES 3 (após A), EF 5, LF 9 -> folga total 4.
  const fsOnly = graph.criticalPath(cpmTasks);
  const b = fsOnly.entries.find((e) => e.taskId === 'b');
  assert.equal(b.totalFloat, 4);
  assert.equal(b.freeFloat, 4);
  assert.equal(b.critical, false);
  assert.deepEqual(fsOnly.pathIds, ['tarefa:a', 'tarefa:c', 'tarefa:d']);
});

check('CPM sem datas não inventa duração', () => {
  const result = graph.criticalPath([task({ id: 'x' }), task({ id: 'y', depends_on_ids: ['x'] })]);
  assert.equal(result.ok, false);
  assert.match(result.notes.join(' '), /não calculável|fora do CPM/);
});

// --- Gargalos -----------------------------------------------------------------------
check('Radar de Gargalos pontua marco liberador e bloqueio (heurístico)', () => {
  const radar = graph.bottleneckRadar(demoGraph);
  assert.ok(radar.length > 0);
  assert.ok(radar.every((item) => item.reasons.length > 0 && item.score >= 24));
  assert.ok(radar.some((item) => item.node.id === 'marco:t-marco'
    || item.node.id === 'tarefa:t-5' || item.node.type === 'item_estoque'));
  const sorted = [...radar].sort((a, b) => b.score - a.score);
  assert.deepEqual(radar.map((r) => r.node.id), sorted.map((r) => r.node.id));
});

// --- Filtros, foco, visões, limite ---------------------------------------------------
check('filtros combináveis + tipo de relação + isoladas', () => {
  const F = (over = {}) => ({ ...graph.EMPTY_GRAPH_FILTERS, ...over });
  const blocked = graph.applyGraphFilters(demoGraph, F({ onlyBlocked: true }));
  assert.ok(blocked.nodes.length > 0 && blocked.nodes.every((n) => n.blocked));
  const bySubsystem = graph.applyGraphFilters(demoGraph, F({ subsystemId: 'sub-freios' }));
  assert.ok(bySubsystem.nodes.some((n) => n.id === 'subsistema:sub-freios'));
  assert.ok(bySubsystem.nodes.every((n) =>
    n.subsystemIds.includes('sub-freios') || n.id === 'subsistema:sub-freios'));
  const temporalOnly = graph.applyGraphFilters(demoGraph, F({ relationTypes: ['DEPENDE_DE'] }));
  assert.ok(temporalOnly.edges.every((e) => e.type === 'DEPENDE_DE'));
  const isolated = graph.applyGraphFilters(demoGraph, F({ onlyIsolated: true }));
  // Sem conexões no desenho padrão: grau do recorte sem histórico,
  // o mesmo que o indicador conta.
  const degree = graph.degreeMap(graph.withoutHistoricalNodes(demoGraph));
  assert.ok(isolated.nodes.every((n) => (degree.get(n.id) ?? 0) === 0));
  const search = graph.applyGraphFilters(demoGraph, F({ q: 'gabarito' }));
  assert.ok(search.nodes.some((n) => n.entityId === 't-1'));
  const combo = graph.applyGraphFilters(demoGraph,
    F({ entityTypes: ['tarefa'], priority: 'critica' }));
  assert.ok(combo.nodes.every((n) => n.type === 'tarefa' && n.priority === 'critica'));
});

check('Modo Foco profundidade/direção e visões Bloqueios/Caminho crítico', () => {
  const focus1 = graph.focusSubgraph(demoGraph, 'marco:t-marco', 1, 'sucessores');
  assert.ok(focus1.focusedIds.has('tarefa:t-10'));
  assert.ok(!focus1.focusedIds.has('tarefa:t-1')); // predecessora fora
  const focusAll = graph.focusSubgraph(demoGraph, 'marco:t-marco', Infinity, 'ambos');
  assert.ok(focusAll.focusedIds.size > focus1.focusedIds.size);
  const bloqueios = graph.viewSubgraph(demoGraph, 'bloqueios');
  assert.ok(bloqueios.nodes.some((n) => n.blocked));
  const cpmDemo = graph.criticalPath(demoData.tasks, demoData.task_dependencies);
  const caminho = graph.viewSubgraph(demoGraph, 'caminho-critico', cpmDemo.criticalIds);
  assert.ok(caminho.nodes.every((n) => cpmDemo.criticalIds.has(n.id)));
});

check('limite de nós declara escondidos e prioriza foco/bloqueados', () => {
  const limited = graph.limitGraph(demoGraph, 10, 'marco:t-marco');
  assert.equal(limited.graph.nodes.length, 10);
  assert.equal(limited.hiddenCount, demoGraph.nodes.length - 10);
  assert.ok(limited.graph.nodes.some((n) => n.id === 'marco:t-marco'));
  const unlimited = graph.limitGraph(demoGraph, 10000);
  assert.equal(unlimited.hiddenCount, 0);
});

// --- Layouts ---------------------------------------------------------------------------
check('8 visões têm layout para todos os nós; fixado não se move; força é determinística', () => {
  for (const mode of Object.keys(graph.GRAPH_VIEW_LABELS)) {
    const positions = graph.layoutGraph(demoGraph, mode, { focusId: 'marco:t-marco' });
    assert.equal(Object.keys(positions).length, demoGraph.nodes.length, mode);
    assert.ok(Object.values(positions).every((p) =>
      Number.isFinite(p.x) && Number.isFinite(p.y)), mode);
  }
  const pinned = { 'marco:t-marco': { x: 123, y: 456 } };
  const withPin = graph.layoutGraph(demoGraph, 'hierarquica', { pinned });
  assert.deepEqual(withPin['marco:t-marco'], { x: 123, y: 456 });
  const force1 = graph.layoutGraph(demoGraph, 'organica');
  const force2 = graph.layoutGraph(demoGraph, 'organica');
  assert.deepEqual(force1, force2);
});

// --- What If? ------------------------------------------------------------------------------
check('What If? atraso crítico × com folga, compra, remoção, dependência nova', () => {
  const g = graph.getGraph(emptyData({ tasks: cpmTasks }), { has: admin, now });
  const delayCritical = graph.simulate(g, cpmTasks, [],
    { kind: 'atraso', nodeId: 'tarefa:c', days: 3 });
  assert.equal(delayCritical.ok, true);
  assert.equal(delayCritical.durationBefore, 10);
  assert.equal(delayCritical.durationAfter, 13);
  assert.equal(delayCritical.deltaDays, 3);
  const delayFloat = graph.simulate(g, cpmTasks, [],
    { kind: 'atraso', nodeId: 'tarefa:b', days: 3 }); // folga 4 absorve
  assert.equal(delayFloat.deltaDays, 0);
  const removal = graph.simulate(g, cpmTasks, [],
    { kind: 'remocao_tarefa', taskId: 'c' });
  assert.equal(removal.ok, true);
  assert.ok(removal.durationAfter < removal.durationBefore);
  const cycle = graph.simulate(g, cpmTasks, [], {
    kind: 'nova_dependencia', predecessorId: 'd', successorId: 'a',
    dependencyType: 'FS', lagDays: 0,
  });
  assert.equal(cycle.ok, false);
  assert.match(cycle.error, /ciclo/);
  const purchase = graph.simulate(demoGraph, demoData.tasks, demoData.task_dependencies,
    { kind: 'compra_atrasada', nodeId: 'compra:pr-1', days: 7 });
  assert.equal(purchase.ok, true);
  assert.match(purchase.notes.join(' '), /estimativa|isolada/);
  // Simulação não toca o dado oficial.
  assert.equal(cpmTasks.find((t) => t.id === 'c').due_at, iso(9));
});

// --- Indicadores, exportação, view salva, mascote, histórico -------------------------------
check('indicadores clicáveis derivados do grafo', () => {
  const indicators = graph.graphIndicators(demoGraph);
  const byKey = Object.fromEntries(indicators.map((i) => [i.key, i]));
  assert.equal(byKey.nos.value,
    graph.withoutHistoricalNodes(demoGraph).nodes.length,
    'Entidades conta o desenho padrão, sem histórico');
  assert.ok(byKey.bloqueadas.value > 0);
  assert.deepEqual(byKey.bloqueadas.filter, { onlyBlocked: true });
});

check('exportação CSV/JSON/SVG com título, legenda, data e filtros', () => {
  const positions = graph.layoutGraph(demoGraph, 'global');
  const meta = {
    title: 'Mapa de Dependências — Calangoverso',
    exportedAt: '23/12/2026 21:00', filters: 'visão Global', dark: true,
  };
  const svg = graph.graphToSvg(demoGraph, positions, meta);
  assert.match(svg, /Mapa de Dependências/);
  assert.match(svg, /predecessora → sucessora/);
  assert.match(svg, /Protótipo/); // legenda
  const csv = graph.graphToCsv(demoGraph);
  assert.match(csv, /origem_tipo;origem/);
  assert.equal(csv.split('\n').length, demoGraph.edges.length + 1);
  const json = JSON.parse(graph.graphToJson(demoGraph, meta));
  assert.equal(json.nos.length, demoGraph.nodes.length);
  assert.equal(json.relacoes.length, demoGraph.edges.length);
  assert.ok(!csv.includes('1800')); // valor de compra fora da exportação
});

check('visualização salva serializa/parseia e tolera lixo', () => {
  const config = {
    filters: { ...graph.EMPTY_GRAPH_FILTERS, onlyBlocked: true },
    viewMode: 'fluxo', viewport: { x: 10, y: 20, k: 1.2 },
    positions: { 'tarefa:t-1': { x: 1, y: 2 } }, pinned: ['tarefa:t-1'],
    focusId: 'marco:t-marco', focusDepth: 2,
  };
  const parsed = graph.parseGraphView(graph.serializeGraphView(config));
  assert.equal(parsed.viewMode, 'fluxo');
  assert.equal(parsed.filters.onlyBlocked, true);
  assert.deepEqual(parsed.positions['tarefa:t-1'], { x: 1, y: 2 });
  assert.equal(graph.parseGraphView('lixo{{{'), null);
  assert.equal(graph.parseGraphView('{"viewMode":"nada"}').viewMode, 'global');
});

check('mascote tem dica por evento GRAPH_* e histórico desfaz/refaz layout', () => {
  for (const event of graph.GRAPH_EVENTS) {
    assert.ok(graph.mascotTip(event).length > 10, event);
  }
  const history = new graph.LayoutHistory({ positions: { a: { x: 0, y: 0 } }, pinned: [] });
  history.push({ positions: { a: { x: 10, y: 0 } }, pinned: ['a'] });
  assert.equal(history.canUndo, true);
  assert.deepEqual(history.undo().positions.a, { x: 0, y: 0 });
  assert.deepEqual(history.redo().positions.a, { x: 10, y: 0 });
});

check('atalho Ver no mapa e rota do registro original', () => {
  assert.equal(graph.mapHref('projeto', 'p1'),
    '/engenharia?aba=mapa-dependencias&foco=projeto%3Ap1');
  assert.equal(graph.entityHref('subsistema', 's1'), '/subsistemas/s1');
  assert.equal(graph.entityHref('marco', 't1'), '/projetos?tarefa=t1');
  assert.deepEqual(graph.parseNodeId('tarefa:abc'), { type: 'tarefa', entityId: 'abc' });
  assert.equal(graph.parseNodeId('financeiro:abc'), null);
});

// --- Migration 0010 (leitura, sem Supabase real) -------------------------------------------
check('migration 0010: tabelas, anti-duplicada, ciclo, RLS sessão nula, auditoria', () => {
  const sql = readFileSync(join(root, 'supabase/migrations/0010_mapa_dependencias.sql'), 'utf8');
  for (const table of ['entity_relationships', 'task_dependencies', 'graph_views',
    'graph_node_positions', 'impact_simulations']) {
    assert.match(sql, new RegExp(`create table if not exists public\\.${table}`), table);
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`), table);
  }
  assert.match(sql, /entity_relationships_unique_active/);
  assert.match(sql, /where deleted_at is null/);
  assert.match(sql, /guard_task_dependency/);
  assert.match(sql, /ciclo temporal/);
  assert.match(sql, /sync_task_dependency_membership/);
  assert.match(sql, /insert into public\.task_dependencies[\s\S]*depends_on_ids/);
  assert.ok((sql.match(/auth\.uid\(\) is not null/g) ?? []).length >= 10);
  assert.match(sql, /graph_can_view_entity/);
  assert.match(sql, /graph_can_manage_relation/);
  assert.match(sql, /log_audit\(\)/);
  assert.match(sql, /deleted_at/);
  assert.ok(!/drop table/i.test(sql));
  assert.ok(!/finance\.view|drivers\.view/.test(sql.split('graph_can_view_entity')[1] ?? ''));
});

// --- M1+M2+M3: clusters, membros, entrada, presets, URL, LOD, busca -----------
check('M1 clusters por subsistema recolhem com contagem e expandem', () => {
  const name = (id) => demoData.subsystems.find((sub) => sub.id === id)?.name ?? 'Geral';
  const collapsed = graph.clusterGraph(demoGraph, new Set(), name);
  assert.ok(collapsed.hiddenCount > 0);
  assert.ok(collapsed.graph.nodes.length < demoGraph.nodes.length);
  const clusterNodes = collapsed.graph.nodes.filter((n) => n.clusterKey);
  assert.ok(clusterNodes.length > 0);
  assert.ok(clusterNodes.every((n) => n.clusterCount > 1 && /itens/.test(n.label)));
  // Nenhum nó some sem explicação: recolhidos + visíveis = total do recorte.
  const represented = collapsed.graph.nodes.reduce(
    (sum, n) => sum + (n.clusterCount ?? 1), 0);
  assert.equal(represented, demoGraph.nodes.length);
  assert.ok(collapsed.clusters.every((c) => c.count === c.nodeIds.length));
  const allKeys = new Set(collapsed.clusters.map((c) => c.key));
  const expanded = graph.clusterGraph(demoGraph, allKeys, name);
  assert.equal(expanded.hiddenCount, 0);
  assert.equal(expanded.graph.nodes.length, demoGraph.nodes.length);
  // keepIds (foco/selecionado) nunca é escondido pelo cluster.
  const kept = graph.clusterGraph(demoGraph, new Set(), name,
    { keepIds: new Set(['marco:t-marco']) });
  assert.ok(kept.graph.nodes.some((n) => n.id === 'marco:t-marco'));
  // Arestas remapeadas sem auto-loop nem duplicada.
  assert.ok(collapsed.graph.edges.every((e) => e.source !== e.target));
  const keys = collapsed.graph.edges.map((e) => `${e.source}|${e.target}|${e.type}`);
  assert.equal(new Set(keys).size, keys.length);
});

check('M3 membros agrupados por padrão, expandir e keepIds', () => {
  const name = (id) => demoData.subsystems.find((sub) => sub.id === id)?.name ?? 'Geral';
  // Grafo sintético com vários membros no mesmo subsistema.
  const many = graph.getGraph(emptyData({
    subsystems: [{ id: 's1', name: 'Estrutura', slug: 'estrutura', sort_order: 0, is_active: true }],
    members: [1, 2, 3, 4].map((i) => ({
      id: `m${i}`, full_name: `Membro ${i}`, email: `m${i}@demo`, roles: ['membro'],
      subsystem_ids: ['s1'], status: 'ativo', created_at: iso(-5),
    })),
    tasks: [task({ id: 'a', subsystem_id: 's1', assignee_ids: ['m1', 'm2'] })],
  }), { has: admin, now });
  const grouped = graph.groupMembers(many, true, name);
  assert.equal(grouped.hiddenCount, 4);
  const groupNode = grouped.graph.nodes.find((n) => n.memberGroupKey);
  assert.ok(groupNode && groupNode.clusterCount === 4);
  assert.ok(!grouped.graph.nodes.some((n) => n.type === 'membro' && !n.memberGroupKey));
  const ungrouped = graph.groupMembers(many, false, name);
  assert.equal(ungrouped.graph.nodes.filter((n) => n.type === 'membro').length, 4);
  const kept = graph.groupMembers(many, true, name, { keepIds: new Set(['membro:m1']) });
  assert.ok(kept.graph.nodes.some((n) => n.id === 'membro:m1'));
});

check('MP1 entrada responde pergunta em lista, nunca Ver tudo', () => {
  const entry = graph.initialGraphEntry(demoGraph);
  assert.ok(demoGraph.nodes.some((n) => n.blocked));
  assert.equal(entry.kind, 'pergunta');
  assert.equal(entry.questionId, 'bloqueando-carro');
  assert.equal(entry.viewMode, 'bloqueios');
  assert.equal(entry.prototypeId, 'proto-4x4');
  assert.match(entry.explanation, /resposta em lista/);
  const calm = graph.getGraph(emptyData({
    prototypes: [{ id: 'p1', name: 'Carro', status: 'Em construção', created_at: iso(-9) }],
    tasks: [task({ id: 'a', status: 'concluido' })],
  }), { has: admin, now });
  const calmEntry = graph.initialGraphEntry(calm);
  assert.equal(calmEntry.kind, 'pergunta');
  assert.equal(calmEntry.viewMode, 'fluxo');
  assert.equal(calmEntry.prototypeId, 'p1');
  const empty = graph.initialGraphEntry(graph.getGraph(emptyData(), { has: admin, now }));
  assert.equal(empty.kind, 'vazio');
  assert.notEqual(empty.viewMode, 'global');
  assert.equal(graph.activePrototypeNode(demoGraph)?.entityId, 'proto-4x4');
});

check('M3 presets de pergunta aplicam visão+filtros; carga é derivada', () => {
  const bloqueando = graph.applyGraphPreset('bloqueando-carro', demoGraph);
  assert.equal(bloqueando.viewMode, 'bloqueios');
  assert.equal(bloqueando.filters.prototypeId, 'proto-4x4');
  assert.equal(bloqueando.bottomTab, 'radar');
  const vence = graph.applyGraphPreset('vence-semana', demoGraph);
  assert.equal(vence.filters.dueWithinDays, 7);
  const dueSoon = graph.applyGraphFilters(demoGraph, vence.filters, { now });
  assert.ok(dueSoon.nodes.every((n) => n.dueAt
    && new Date(n.dueAt).getTime() <= now + 7 * day && n.status !== 'Concluído'));
  const sobre = graph.applyGraphPreset('sobrecarregado', demoGraph);
  assert.deepEqual(sobre.filters.entityTypes, ['membro']);
  assert.equal(sobre.membersGrouped, false);
  assert.match(sobre.explanation, /Não é avaliação de desempenho/);
  assert.ok(sobre.load.length > 0);
  assert.ok(sobre.load.every((item, i, arr) => i === 0 || arr[i - 1].score >= item.score));
  assert.equal(sobre.selectedId, sobre.load[0].node.id);
  assert.equal(graph.GRAPH_PRESETS.length, 8); // ampliado na Fase 5 (test:mapa-presets)
});

check('M3 estado na URL faz roundtrip e tolera lixo', () => {
  const state = {
    viewMode: 'fluxo',
    filters: {
      ...graph.EMPTY_GRAPH_FILTERS, q: 'chassi', subsystemId: 'sub-estrutura',
      entityTypes: ['tarefa', 'marco'], relationTypes: ['DEPENDE_DE'],
      onlyBlocked: true, dueWithinDays: 7, priority: 'alta',
    },
    focusId: 'marco:t-marco', focusDepth: 3, focusDirection: 'sucessores',
    selectedId: 'tarefa:t-10', zoom: 1.25,
    expandedClusters: ['sub-estrutura', 'geral'],
    membersGrouped: false, showAll: true,
  };
  const params = graph.encodeMapUrlState(state);
  assert.equal(params.get('aba'), 'mapa-dependencias');
  assert.equal(params.get('foco'), 'marco:t-marco'); // compat "Ver no mapa"
  const decoded = graph.decodeMapUrlState(params);
  assert.equal(decoded.viewMode, 'fluxo');
  assert.equal(decoded.filters.q, 'chassi');
  assert.deepEqual(decoded.filters.entityTypes, ['tarefa', 'marco']);
  assert.equal(decoded.filters.onlyBlocked, true);
  assert.equal(decoded.filters.dueWithinDays, 7);
  assert.equal(decoded.focusDepth, 3);
  assert.equal(decoded.focusDirection, 'sucessores');
  assert.equal(decoded.selectedId, 'tarefa:t-10');
  assert.equal(decoded.zoom, 1.25);
  assert.deepEqual(decoded.expandedClusters, ['sub-estrutura', 'geral']);
  assert.equal(decoded.membersGrouped, false);
  assert.equal(decoded.showAll, true);
  assert.equal(graph.hasMapUrlState(params), true);
  assert.equal(graph.hasMapUrlState(new URLSearchParams('aba=mapa-dependencias')), false);
  const lixo = graph.decodeMapUrlState(new URLSearchParams(
    'visao=nada&tipos=financeiro,tarefa&zoom=999&prof=9&vence=-3'));
  assert.equal(lixo.viewMode, undefined);
  assert.deepEqual(lixo.filters.entityTypes, ['tarefa']);
  assert.equal(lixo.zoom, 2.5);
  assert.equal(lixo.focusDepth, undefined);
  assert.equal(lixo.filters.dueWithinDays, 0);
});

check('M2 hierarquia/LOD: marco e bloqueio maiores, rótulo por zoom', () => {
  const marco = demoGraph.nodes.find((n) => n.id === 'marco:t-marco');
  const degree = graph.degreeMap(demoGraph);
  const big = graph.nodeHierarchy(marco, degree.get(marco.id) ?? 0);
  assert.ok(big.scale > 1);
  const isolated = { ...marco, id: 'x', type: 'documento', blocked: false, critical: false, overdue: false };
  assert.equal(graph.nodeHierarchy(isolated, 0).tier, 'discreto');
  assert.equal(graph.lodForZoom(0.3), 'icone');
  assert.equal(graph.lodForZoom(0.8), 'compacto');
  assert.equal(graph.lodForZoom(1.3), 'detalhado');
  assert.equal(graph.lodForZoom(0.8, true), 'detalhado');
  assert.equal(graph.showEdgeLabel(0.4, false, true), false);
  assert.equal(graph.showEdgeLabel(0.4, true, true), true);
  assert.equal(graph.showEdgeLabel(0.9, false, false), false);
});

check('M1 busca agrupada por tipo sem vazar restrito; histórico navega', () => {
  const groups = graph.searchGrouped(demoGraph, 'demo', 3);
  assert.ok(groups.length > 1);
  assert.ok(groups.every((g) => g.nodes.length <= 3
    && g.nodes.every((n) => n.type === g.type)));
  const traineeGraph = graph.getGraph(demoData, { has: trainee, userId: 'm-trainee', now });
  const traineeGroups = graph.searchGrouped(traineeGraph, 'relatório');
  assert.ok(!traineeGroups.some((g) => g.type === 'documento'));
  const history = new graph.SelectionHistory();
  history.push('a'); history.push('b'); history.push('c');
  assert.deepEqual(history.breadcrumb, ['a', 'b', 'c']);
  assert.equal(history.back(), 'b');
  assert.equal(history.canForward, true);
  assert.equal(history.forward(), 'c');
  history.back();
  history.push('d'); // nova seleção corta o futuro
  assert.deepEqual(history.breadcrumb, ['a', 'b', 'd']);
  assert.equal(history.canForward, false);
  assert.equal(history.jumpTo('a'), 'a');
});

check('M2 aresta curva e mini-cartão de hover', () => {
  const curve = graph.edgePath({ x: 0, y: 0 }, { x: 200, y: 0 });
  assert.match(curve.d, /^M 0 0 C /);
  assert.ok(Math.abs(curve.midX - 100) < 1);
  assert.ok(curve.midY !== 0); // curva, não reta
  const node = demoGraph.nodes.find((n) => n.id === 'tarefa:t-10');
  const card = graph.hoverCard(demoGraph, node,
    (id) => demoData.members.find((m) => m.id === id)?.full_name ?? id);
  assert.equal(card.title, node.label);
  assert.ok(card.connections > 0);
  assert.equal(typeof card.blocked, 'boolean');
  assert.ok(card.assigneesLabel.length > 0);
});

check('M3 visualização pessoal × equipe respeita permissão (espelho da RLS)', () => {
  const pessoal = { owner_id: 'm-admin', scope: 'pessoal' };
  const equipe = { owner_id: 'm-admin', scope: 'equipe' };
  assert.equal(graph.canSeeGraphView(pessoal, 'm-membro', membro), false);
  assert.equal(graph.canSeeGraphView(pessoal, 'm-admin', membro), true);
  assert.equal(graph.canSeeGraphView(equipe, 'm-membro', membro), true); // engineering.view
  assert.equal(graph.canSeeGraphView(equipe, 'm-trainee', trainee), false); // sem engineering.view
  assert.equal(graph.canEditGraphView(equipe, 'm-membro'), false);
  assert.equal(graph.canEditGraphView(equipe, 'm-admin'), true);
  assert.equal(graph.canCreateTeamGraphView(lider), true); // engineering.manage
  assert.equal(graph.canCreateTeamGraphView(membro), false);
  const config = graph.parseGraphView(graph.serializeGraphView({
    scope: 'equipe', expandedClusters: ['sub-freios'], membersGrouped: false,
    filters: graph.EMPTY_GRAPH_FILTERS, viewMode: 'bloqueios',
    viewport: { x: 0, y: 0, k: 1 }, positions: {}, pinned: [],
    focusId: null, focusDepth: 2,
  }));
  assert.equal(config.scope, 'equipe');
  assert.deepEqual(config.expandedClusters, ['sub-freios']);
  assert.equal(config.membersGrouped, false);
});

check('migration 0011: escopo em graph_views, RLS equipe, sem drop de tabela', () => {
  const sql = readFileSync(
    join(root, 'supabase/migrations/0011_mapa_views_equipe.sql'), 'utf8');
  assert.match(sql, /add column if not exists scope/);
  assert.match(sql, /scope in \('pessoal', 'equipe'\)/);
  assert.match(sql, /graph_views_team_name_unique/);
  assert.match(sql, /graph_views_personal_name_unique/);
  assert.match(sql, /scope = 'equipe' and public\.has_permission\('engineering\.view'\)/);
  assert.match(sql, /public\.has_permission\('engineering\.manage'\)/);
  assert.ok((sql.match(/auth\.uid\(\) is not null/g) ?? []).length >= 6);
  assert.match(sql, /graph_node_positions_select/);
  assert.match(sql, /audit_graph_views/);
  assert.ok(!/drop table/i.test(sql));
  assert.ok(!/create table/i.test(sql)); // reutiliza graph_views
});

check('desempenho: 171+ nós agrupam sem perder contagem', () => {
  const subsystems = Array.from({ length: 7 }, (_, i) => ({
    id: `s${i}`, name: `Subsistema ${i}`, slug: `s${i}`, sort_order: i, is_active: true,
  }));
  const members = Array.from({ length: 30 }, (_, i) => ({
    id: `m${i}`, full_name: `Membro ${i}`, email: `m${i}@demo`, roles: ['membro'],
    subsystem_ids: [`s${i % 7}`], status: 'ativo', created_at: iso(-5),
  }));
  const tasks = Array.from({ length: 140 }, (_, i) => task({
    id: `t${i}`, title: `Tarefa ${i}`, subsystem_id: `s${i % 7}`,
    assignee_ids: [`m${i % 30}`],
    depends_on_ids: i > 0 ? [`t${i - 1}`] : [],
  }));
  const big = graph.getGraph(emptyData({ subsystems, members, tasks }),
    { has: admin, now });
  assert.ok(big.nodes.length >= 171, String(big.nodes.length));
  const name = (id) => subsystems.find((sub) => sub.id === id)?.name ?? 'Geral';
  const clustered = graph.clusterGraph(big, new Set(), name);
  assert.ok(clustered.graph.nodes.length <= 12);
  const represented = clustered.graph.nodes.reduce(
    (sum, n) => sum + (n.clusterCount ?? 1), 0);
  assert.equal(represented, big.nodes.length);
  const groupedMembers = graph.groupMembers(big, true, name);
  assert.ok(groupedMembers.graph.nodes.length < big.nodes.length - 20);
});

console.log(`\n${passed} verificações do Mapa de Dependências passaram.`);
