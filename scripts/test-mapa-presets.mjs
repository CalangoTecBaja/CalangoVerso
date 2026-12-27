// Presets ampliados + precisão (indicadores/impacto/radar/CPM/What If?)
// + permissões + marcadores mobile do Mapa de Dependências (Fase 5).
// Lógica pura (lib/graph.ts) e leitura estática do componente — sem
// navegador e sem Supabase. Uso: npm run test:mapa-presets
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import {
  lerFonteExpandida, prepararModulosPuros,
} from './modulos-puros.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'mapa-presets-test-'));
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
const onlyProjects = (p) => p === 'projects.view';

const now = new Date('2026-12-24T12:00:00Z').getTime();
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
const F = (over = {}) => ({ ...graph.EMPTY_GRAPH_FILTERS, ...over });

// Cenário base: protótipo + subsistema + cadeia até marco próximo.
const baseTasks = [
  task({ id: 'a', title: 'Soldar chassi', subsystem_id: 's1', starts_at: iso(0), due_at: iso(3), assignee_ids: [] }),
  task({ id: 'b', title: 'Montar suspensão', subsystem_id: 's1', depends_on_ids: ['a'], starts_at: iso(3), due_at: iso(6) }),
  task({ id: 'marco1', title: 'Marco rolante', is_milestone: true, subsystem_id: 's1', depends_on_ids: ['b'], starts_at: iso(6), due_at: iso(6), assignee_ids: [] }),
  task({ id: 'marco2', title: 'Marco distante', is_milestone: true, due_at: iso(60) }),
  task({ id: 'done', title: 'Já pronta', status: 'concluido', due_at: iso(-2), assignee_ids: [] }),
];
const baseData = emptyData({
  prototypes: [{ id: 'p1', name: 'Carro 4x4', status: 'Em construção', created_at: iso(-30) }],
  subsystems: [{ id: 's1', name: 'Estrutura', slug: 'estrutura', sort_order: 0, is_active: true }],
  projects: [{ id: 'proj1', name: 'Projeto chassi', subsystem_id: 's1', prototype_id: 'p1', created_at: iso(-20) }],
  tasks: baseTasks.map((t) => ({ ...t, project_id: 'proj1' })),
  members: [{ id: 'm1', full_name: 'Maria Membro', email: 'm@demo', roles: ['membro'], subsystem_ids: ['s1'], status: 'ativo', created_at: iso(-5) }],
  documents: [{ id: 'doc1', title: 'Documento restrito XYZ', doc_type: 'relatorio', version: '1', status: 'vigente', subsystem_id: 's1', created_at: iso(-3) }],
  purchase_requests: [{ id: 'pr1', title: 'Compra restrita XYZ', status: 'solicitada', subsystem_id: 's1', project_id: 'proj1', requested_by: 'm1', created_at: iso(-2) }],
});
const baseGraph = graph.getGraph(baseData, { has: admin, now });
const baseCpm = graph.criticalPath(
  graph.tasksVisibleInGraph(baseGraph, baseData.tasks, []).tasks, []);

// --- Presets -----------------------------------------------------------------
check('8 perguntas prontas, todas respondem com o grafo visível', () => {
  assert.equal(graph.GRAPH_PRESETS.length, 8);
  for (const preset of graph.GRAPH_PRESETS) {
    const result = graph.applyGraphPreset(preset.id, baseGraph, {
      cpm: baseCpm, now, subsystemName: () => 'Estrutura',
    });
    assert.ok(result.explanation.length > 10, preset.id);
    assert.ok(Array.isArray(result.answer) && result.answer.length > 0, preset.id);
    assert.ok(result.answer.every((line) => typeof line === 'string' && line.length > 0), preset.id);
  }
});

check('preset próximo marco: marco certo, bloqueadores e impacto a montante', () => {
  const result = graph.applyGraphPreset('bloqueia-proximo-marco', baseGraph, { now });
  assert.equal(result.selectedId, 'marco:marco1');
  assert.equal(result.focusDirection, 'predecessores');
  assert.deepEqual(result.impact, { originId: 'marco:marco1', direction: 'upstream' });
  assert.match(result.answer.join(' '), /Montar suspensão/);
  assert.equal(graph.nextMilestoneNode(baseGraph)?.entityId, 'marco1');
  const semMarco = graph.applyGraphPreset('bloqueia-proximo-marco',
    graph.getGraph(emptyData({ tasks: [task({ id: 'x' })] }), { has: admin, now }), { now });
  assert.match(semMarco.explanation, /Sem marco aberto com prazo/);
});

check('preset caminho crítico do protótipo + crítico sem responsável', () => {
  assert.equal(baseCpm.ok, true);
  const cc = graph.applyGraphPreset('caminho-critico-prototipo', baseGraph, { cpm: baseCpm });
  assert.equal(cc.viewMode, 'caminho-critico');
  assert.equal(cc.filters.prototypeId, 'p1');
  assert.match(cc.answer.join(' '), /Soldar chassi/);
  const semResp = graph.applyGraphPreset('critico-sem-responsavel', baseGraph, { cpm: baseCpm });
  assert.match(semResp.answer.join(' '), /Soldar chassi|Marco rolante/);
  const semCpm = graph.applyGraphPreset('caminho-critico-prototipo', baseGraph, {});
  assert.match(semCpm.explanation, /não calculável/);
});

check('preset gargalos por subsistema agrupa e nomeia o maior', () => {
  const groups = graph.bottlenecksBySubsystem(baseGraph, () => 'Estrutura');
  assert.ok(groups.length >= 1);
  assert.ok(groups.every((g) => g.items.length > 0 && g.topScore >= g.items[0].score));
  const result = graph.applyGraphPreset('gargalos-subsistema', baseGraph,
    { subsystemName: () => 'Estrutura' });
  assert.equal(result.viewMode, 'subsistema');
  assert.equal(result.bottomTab, 'radar');
  assert.match(result.answer.join(' '), /Estrutura|Geral/);
});

check('preset atrasar 5 dias: selecionado manda; sem seleção usa gargalo; simula isolado', () => {
  const chosen = graph.applyGraphPreset('impacto-atrasar-5d', baseGraph,
    { selectedId: 'tarefa:b' });
  assert.deepEqual(chosen.simulation, { kind: 'atraso', nodeId: 'tarefa:b', days: 5 });
  assert.equal(chosen.bottomTab, 'whatif');
  const fallback = graph.applyGraphPreset('impacto-atrasar-5d', baseGraph, {});
  assert.ok(fallback.simulation, 'fallback deveria achar alvo aberto');
  const sim = graph.simulate(baseGraph, baseData.tasks, [], chosen.simulation);
  assert.equal(sim.ok, true);
  assert.equal(sim.deltaDays, 5); // b está na cadeia crítica a→b→marco
  const compra = graph.applyGraphPreset('impacto-atrasar-5d', baseGraph,
    { selectedId: 'compra:pr1' });
  assert.equal(compra.simulation.kind, 'compra_atrasada');
});

// --- Permissões: restrito não vaza por preset/busca/impacto/export/detalhe ---
check('sem permissão da área, preset/busca/impacto/export não citam o restrito', () => {
  const restricted = graph.getGraph(baseData, { has: onlyProjects, userId: 'u1', now });
  assert.ok(!restricted.nodes.some((n) => n.type === 'documento' || n.type === 'compra'
    || n.type === 'membro' || n.type === 'subsistema' || n.type === 'prototipo'));
  const cpm = graph.criticalPath(
    graph.tasksVisibleInGraph(restricted, baseData.tasks, []).tasks, []);
  for (const preset of graph.GRAPH_PRESETS) {
    const result = graph.applyGraphPreset(preset.id, restricted, { cpm, now });
    const text = `${result.explanation} ${result.answer.join(' ')}`;
    assert.ok(!text.includes('restrito XYZ') && !text.includes('Maria Membro'), preset.id);
  }
  assert.equal(graph.searchGrouped(restricted, 'restrito').length, 0);
  const impact = graph.impactAnalysis(restricted, 'tarefa:a');
  assert.ok(!JSON.stringify(impact.entries.map((e) => e.node.label)).includes('XYZ'));
  const csv = graph.graphToCsv(restricted);
  const json = graph.graphToJson(restricted, { title: 't', exportedAt: 'hoje', filters: '' });
  assert.ok(!csv.includes('XYZ') && !json.includes('XYZ') && !json.includes('Maria'));
  // Detalhe do nó visível não traz nome de membro/subsistema sem leitura.
  const tarefa = restricted.nodes.find((n) => n.id === 'tarefa:b');
  const details = JSON.stringify(tarefa.details);
  assert.ok(!details.includes('Maria Membro') && !details.includes('Estrutura'));
  assert.match(details, /sem permissão de membros/);
});

check('CPM/What If? ignoram tarefa fora do grafo visível', () => {
  const restricted = graph.getGraph(
    emptyData({ tasks: [task({ id: 'visivel', starts_at: iso(0), due_at: iso(2) })] }),
    { has: onlyProjects, now });
  const allTasks = [
    task({ id: 'visivel', starts_at: iso(0), due_at: iso(2) }),
    task({ id: 'secreta', title: 'Tarefa secreta XYZ', starts_at: iso(0), due_at: iso(30) }),
  ];
  const visible = graph.tasksVisibleInGraph(restricted, allTasks, []);
  assert.deepEqual(visible.tasks.map((t) => t.id), ['visivel']);
  const removal = graph.simulate(restricted, allTasks, [],
    { kind: 'remocao_tarefa', taskId: 'secreta' });
  assert.equal(removal.ok, false);
  assert.match(removal.error, /sem permissão/);
  const novaDep = graph.simulate(restricted, allTasks, [], {
    kind: 'nova_dependencia', predecessorId: 'secreta', successorId: 'visivel',
    dependencyType: 'FS', lagDays: 0,
  });
  assert.equal(novaDep.ok, false);
  const atraso = graph.simulate(restricted, allTasks, [],
    { kind: 'atraso', nodeId: 'tarefa:visivel', days: 2 });
  assert.equal(atraso.durationBefore, 2); // secreta (30d) fora da conta
});

// --- Indicadores consistentes --------------------------------------------------
check('indicador clicável: número == nós do filtro aplicado', () => {
  const demoData = demo.buildDemoData();
  const demoGraph = graph.getGraph(demoData, { has: admin, now });
  for (const [g, data] of [[baseGraph, baseData], [demoGraph, demoData]]) {
    const visible = graph.tasksVisibleInGraph(g, data.tasks, data.task_dependencies);
    const cpm = graph.criticalPath(visible.tasks, visible.taskDeps);
    for (const indicator of graph.graphIndicators(g, cpm.criticalIds)) {
      if (indicator.key === 'relacoes') {
        assert.equal(indicator.value,
          graph.withoutHistoricalNodes(g).edges.length,
          'Relações conta o desenho padrão, sem histórico');
        continue;
      }
      const filtered = graph.applyGraphFilters(
        g, F(indicator.filter), { criticalIds: cpm.criticalIds, now });
      assert.equal(filtered.nodes.length, indicator.value,
        `${indicator.key}: filtro mostra ${filtered.nodes.length}, indicador diz ${indicator.value}`);
    }
  }
  // Regressões específicas: compra aprovada/estoque ok/concluída sem
  // responsável não entram na conta nem no clique.
  const g = graph.getGraph(emptyData({
    purchase_requests: [
      { id: 'p1', title: 'Pendente', status: 'em_cotacao', created_at: iso(-1) },
      { id: 'p2', title: 'Aprovada', status: 'aprovada', created_at: iso(-1) },
    ],
    inventory_items: [
      { id: 'i1', name: 'Baixo', quantity: 1, min_quantity: 5, unit: 'un', location: 'A1', category: 'x', is_active: true, created_at: iso(-1) },
      { id: 'i2', name: 'Ok', quantity: 50, min_quantity: 5, unit: 'un', location: 'A2', category: 'x', is_active: true, created_at: iso(-1) },
    ],
    tasks: [task({ id: 'done', status: 'concluido', assignee_ids: [] }),
      task({ id: 'open', assignee_ids: [] })],
  }), { has: admin, now });
  const byKey = Object.fromEntries(graph.graphIndicators(g).map((i) => [i.key, i]));
  assert.equal(byKey['compras-pendentes'].value, 1);
  assert.equal(byKey['estoque-baixo'].value, 1);
  assert.equal(byKey['sem-responsavel'].value, 1);
  const url = graph.encodeMapUrlState({
    viewMode: 'global', filters: F({ onlyPendingPurchases: true, onlyLowStock: true }),
    focusId: null, focusDepth: 2, focusDirection: 'ambos', selectedId: null,
    zoom: 1, expandedClusters: [], membersGrouped: true, showAll: false,
  });
  const decoded = graph.decodeMapUrlState(url);
  assert.equal(decoded.filters.onlyPendingPurchases, true);
  assert.equal(decoded.filters.onlyLowStock, true);
});

// --- Impacto / Radar / CPM precisão -------------------------------------------
check('impacto DFS mantém direto; confirmado vence caminho informativo curto', () => {
  const g = graph.getGraph(emptyData({
    tasks: [
      task({ id: 'a', title: 'A', due_at: iso(2) }),
      task({ id: 'b', title: 'B', depends_on_ids: ['a'], due_at: iso(4) }),
      task({ id: 'c', title: 'C', depends_on_ids: ['b'], due_at: iso(6) }),
      task({ id: 'd', title: 'D', depends_on_ids: ['a', 'c'], due_at: iso(9) }),
    ],
    entity_relationships: [{
      id: 'r1', source_type: 'tarefa', source_id: 'a', target_type: 'tarefa',
      target_id: 'c', relation_type: 'RELACIONADO_A', created_at: iso(-1),
    }],
  }), { has: admin, now });
  const dfs = graph.impactAnalysis(g, 'tarefa:a', { algorithm: 'dfs' });
  // d é vizinho direto de a mesmo se o DFS chegar nele via b→c.
  assert.ok(dfs.direct.some((e) => e.node.entityId === 'd'));
  assert.ok(dfs.direct.some((e) => e.node.entityId === 'b'));
  // c tem caminho confirmado a→b→c, apesar do RELACIONADO_A direto a→c.
  const c = dfs.entries.find((e) => e.node.entityId === 'c');
  assert.equal(c.classification, 'confirmado');
  assert.equal(c.depth, 1); // menor caminho (aresta informativa conta p/ distância)
});

check('radar: concluído não é gargalo; motivo de afetados não promete só confirmado', () => {
  const g = graph.getGraph(emptyData({
    tasks: [
      task({ id: 'done', title: 'Pronta', status: 'concluido', priority: 'critica', due_at: iso(-5) }),
      task({ id: 'x', title: 'X', depends_on_ids: ['done'] }),
      task({ id: 'y', title: 'Y', depends_on_ids: ['done'] }),
      task({ id: 'z', title: 'Z', depends_on_ids: ['done'] }),
    ],
  }), { has: admin, now });
  const radar = graph.bottleneckRadar(g);
  assert.ok(!radar.some((item) => item.node.entityId === 'done'));
  for (const item of radar) {
    assert.ok(!item.reasons.some((r) => r.includes('(impacto confirmado)')));
  }
});

check('CPM: lag negativo não começa antes do dia 0; SS sem datas não conta 2x', () => {
  const tasks = [
    task({ id: 'a', starts_at: iso(0), due_at: iso(2) }),
    task({ id: 'b', depends_on_ids: ['a'], starts_at: iso(0), due_at: iso(3) }),
    task({ id: 'semdata', depends_on_ids: ['a'] }),
  ];
  const result = graph.criticalPath(tasks, [
    { id: 'd1', predecessor_id: 'a', successor_id: 'b', dependency_type: 'FS', lag_days: -5, criticality: 'media', created_at: iso(-1) },
    { id: 'd2', predecessor_id: 'a', successor_id: 'semdata', dependency_type: 'SS', lag_days: 0, criticality: 'media', created_at: iso(-1) },
  ]);
  assert.equal(result.ok, true);
  assert.ok(result.entries.every((e) => e.earlyStart >= 0));
  assert.equal(result.excludedNonFs, 0); // semdata já fora por falta de datas
  assert.deepEqual(result.missingDateTaskIds, ['semdata']);
});

check('What If? dependência nova FS mostra deslocamento calculado', () => {
  const tasks = [
    task({ id: 'a', starts_at: iso(0), due_at: iso(5) }),
    task({ id: 'b', starts_at: iso(0), due_at: iso(2) }),
    task({ id: 'c', depends_on_ids: ['b'], starts_at: iso(2), due_at: iso(3) }),
  ];
  const g = graph.getGraph(emptyData({ tasks }), { has: admin, now });
  const sim = graph.simulate(g, tasks, [], {
    kind: 'nova_dependencia', predecessorId: 'a', successorId: 'b',
    dependencyType: 'FS', lagDays: 0,
  });
  assert.equal(sim.ok, true);
  const succ = sim.affected.find((item) => item.node.entityId === 'b');
  assert.equal(succ.depth, 0);
  assert.equal(succ.shiftDays, 5); // b começa no dia 5, não no 0
  const downstream = sim.affected.find((item) => item.node.entityId === 'c');
  assert.equal(downstream.shiftDays, 5);
});

// --- Mobile (leitura estática; não substitui navegador real) -------------------
check('mobile: folha inferior, alvos >=40px, sem overflow horizontal (estático)', () => {
  const src = lerFonteExpandida(root, 'components/modules/mapa-dependencias.tsx');
  assert.match(src, /max-xl:fixed max-xl:inset-x-0 max-xl:bottom-0/); // bottom sheet
  assert.match(src, /max-xl:rounded-t-3xl/);
  assert.match(src, /Fechar painel de detalhes/);
  assert.match(src, /inline-flex min-h-10 items-center justify-center rounded-full/); // chips
  assert.match(src, /overflow-x-clip/); // raiz sem overflow horizontal
  assert.match(src, /hidden rounded-xl border border-neutral-300[^"]*sm:block/); // minimapa sm+
  assert.match(src, /flex h-10 w-10 -translate-y-1\/2 cursor-crosshair/); // alça conectar
  assert.match(src, /presetAnswer/); // resposta do preset na tela
  assert.ok(!src.includes('data.members.find') && !src.includes('data.subsystems.map'),
    'nomes/opções não vêm da lista bruta');
});

console.log(`\n${passed} verificações de presets/precisão do Mapa passaram.`);
