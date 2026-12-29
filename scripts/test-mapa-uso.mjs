// MP1 + MP2 do Mapa (revisão de uso 2026-12-26): cada porta entrega o
// recorte que promete, aba abre respondendo em lista, recorte padrão só
// com espera e bloqueio, resumo embutido Travando/travado por e
// vocabulário da equipe. Sem navegador e sem Supabase.
// Uso: npm run test:mapa-uso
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
const tmp = mkdtempSync(join(tmpdir(), 'mapa-uso-test-'));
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
const read = (rel) => lerFonteExpandida(root, rel);

let passed = 0;
const check = (name, fn) => { fn(); passed += 1; console.log(`ok - ${name}`); };

const admin = () => true;
const now = new Date('2026-12-26T12:00:00Z').getTime();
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
  competition_entries: [], ...over,
});

// Cadeia: correia (compra Powertrain) segura projeto; montagem
// (Powertrain) segura teste (Freios); tarefa solta sem espera.
const data = emptyData({
  members: [{ id: 'm1', full_name: 'Ana', status: 'ativo', roles: ['membro'], subsystem_ids: ['sub-pt'] }],
  prototypes: [{ id: 'p1', name: 'Carro 4x4', status: 'Em construção', created_at: iso(-30) }],
  subsystems: [
    { id: 'sub-pt', name: 'Powertrain', is_active: true, sort_order: 1, leader_id: 'm1' },
    { id: 'sub-fr', name: 'Freios', is_active: true, sort_order: 2 },
  ],
  projects: [{
    id: 'proj1', name: 'Montagem do carro', status: 'Em andamento',
    subsystem_id: 'sub-pt', prototype_id: 'p1', owner_id: 'm1',
    starts_at: iso(-5), ends_at: iso(20), created_at: iso(-20),
  }],
  tasks: [
    task({
      id: 'montagem', title: 'Montar Powertrain', project_id: 'proj1',
      subsystem_id: 'sub-pt', starts_at: iso(-2), due_at: iso(3),
    }),
    task({
      id: 'teste', title: 'Testar o carro', project_id: 'proj1',
      subsystem_id: 'sub-fr', depends_on_ids: ['montagem'],
      starts_at: iso(3), due_at: iso(6),
    }),
    task({
      id: 'marco', title: 'Carro rodando', is_milestone: true,
      project_id: 'proj1', subsystem_id: 'sub-pt',
      depends_on_ids: ['teste'], due_at: iso(7),
    }),
    task({
      id: 'solta', title: 'Tarefa sem espera', project_id: 'proj1',
      subsystem_id: 'sub-pt', status: 'bloqueado',
    }),
    task({
      id: 'outra', title: 'Bloqueada de Freios', subsystem_id: 'sub-fr',
      status: 'bloqueado',
    }),
  ],
  purchase_requests: [{
    id: 'compra1', title: 'Correia da CVT', status: 'solicitada',
    subsystem_id: 'sub-pt', project_id: 'proj1', requested_by: 'm1',
    created_at: iso(-3),
  }],
  task_dependencies: [
    { id: 'd1', predecessor_id: 'montagem', successor_id: 'teste', dependency_type: 'FS', lag_days: 0 },
    { id: 'd2', predecessor_id: 'teste', successor_id: 'marco', dependency_type: 'FS', lag_days: 0 },
  ],
});
const g = graph.getGraph(data, { has: admin, userId: 'm1', now });

check('MP1 porta do indicador: bloqueadas já filtradas no subsistema', () => {
  const href = graph.blockedSubsystemHref('sub-pt');
  const params = new URLSearchParams(href.split('?')[1]);
  assert.equal(params.get('aba'), 'mapa-dependencias');
  assert.equal(params.get('sub'), 'sub-pt');
  assert.equal(params.get('flags'), 'bloqueadas');
  const state = graph.decodeMapUrlState(params);
  assert.equal(state.filters.subsystemId, 'sub-pt');
  assert.equal(state.filters.onlyBlocked, true);
  // Lista coerente com o número: bloqueadas do Powertrain são a solta
  // (status) e o marco (esperando o teste). A de Freios fica fora.
  const list = graph.applyGraphFilters(g, state.filters).nodes
    .map((n) => n.entityId).sort();
  assert.deepEqual(list, ['marco', 'solta']);
  const equipe = new URLSearchParams(
    graph.blockedSubsystemHref().split('?')[1]);
  assert.equal(equipe.get('sub'), null);
  assert.equal(equipe.get('flags'), 'bloqueadas');
});

check('MP1 entrada: pergunta no protótipo atual, Ver tudo nunca inicial', () => {
  const entry = graph.initialGraphEntry(g);
  assert.equal(entry.kind, 'pergunta');
  assert.equal(entry.questionId, 'bloqueando-carro');
  assert.equal(entry.prototypeId, 'p1');
  assert.notEqual(entry.viewMode, 'global');
  const empty = graph.initialGraphEntry(
    graph.getGraph(emptyData(), { has: admin, now }));
  assert.equal(empty.kind, 'vazio');
  assert.notEqual(empty.viewMode, 'global');
});

check('MP1 recorte padrão: só espera e bloqueio, estrutura se pedir', () => {
  const cut = graph.waitingGraph(g, { scope: { kind: 'prototipo', id: 'p1' } });
  const types = new Set(cut.edges.map((e) => e.type));
  assert.ok(!types.has('CONTEM'), 'estrutura fora do padrão');
  assert.ok(!types.has('RESPONSAVEL_POR'), 'responsável fora do padrão');
  assert.ok(types.has('DEPENDE_DE'));
  assert.ok(types.has('REQUER'), 'compra que segura o projeto entra');
  assert.ok(cut.nodes.some((n) => n.id === 'compra:compra1'));
  assert.ok(cut.nodes.some((n) => n.id === 'tarefa:solta'),
    'bloqueada sem dependência continua na lista');
  const withStructure = graph.waitingGraph(g, {
    scope: { kind: 'prototipo', id: 'p1' }, includeStructure: true,
  });
  assert.ok(withStructure.edges.some((e) => e.type === 'CONTEM'));
  const pruned = graph.pruneToWaiting(g, new Set(['prototipo:p1']));
  assert.ok(pruned.edges.every((e) => ['DEPENDE_DE', 'REQUER', 'BLOQUEIA']
    .includes(e.type)));
});

check('MP1 perguntas respondem em lista, com estrutura só se pedida', () => {
  for (const preset of graph.GRAPH_PRESETS) {
    assert.ok(preset.label.endsWith('?'), preset.label);
    const result = graph.applyGraphPreset(preset.id, g, {
      cpm: graph.criticalPath(data.tasks, data.task_dependencies),
    });
    assert.ok(Array.isArray(result.answerNodes), preset.id);
    assert.equal(typeof result.showStructure, 'boolean', preset.id);
    assert.notEqual(result.viewMode, 'global', preset.id);
  }
  const travando = graph.applyGraphPreset('bloqueando-carro', g);
  assert.deepEqual(
    travando.answerNodes.map((n) => n.entityId).sort(),
    ['marco', 'solta', 'teste']);
  assert.equal(travando.showStructure, false);
  const sobre = graph.applyGraphPreset('sobrecarregado', g);
  assert.equal(sobre.showStructure, true,
    'sobrecarga precisa da ligação de responsável');
});

check('MP2 resumo embutido do subsistema, do mesmo motor, sem desenho', () => {
  const summary = graph.embeddedWaitingSummary(
    g, { kind: 'subsistema', id: 'sub-pt' });
  // Travando: montagem segura teste (Freios) e compra segura projeto.
  assert.ok(summary.travando.some((e) => e.blocker.entityId === 'montagem'
    && e.waiting.entityId === 'teste' && !e.internal && e.active));
  assert.ok(summary.travando.some((e) => e.blocker.entityId === 'compra1'
    && e.waiting.entityId === 'proj1'),
  'compra REQUER lê como quem segura o projeto');
  // Travado por: marco espera teste.
  assert.ok(summary.travadoPor.some((e) => e.waiting.entityId === 'marco'
    && e.blocker.entityId === 'teste'));
  assert.deepEqual(
    summary.blocked.map((n) => n.entityId).sort(), ['marco', 'solta']);
  assert.equal(summary.href, graph.scopeMapHref('subsistema', 'sub-pt'));
  const freios = graph.embeddedWaitingSummary(
    g, { kind: 'subsistema', id: 'sub-fr' });
  assert.ok(freios.travadoPor.some((e) => e.waiting.entityId === 'teste'));
  assert.ok(freios.travando.some((e) => e.blocker.entityId === 'teste'
    && e.waiting.entityId === 'marco'));
});

check('MP2 resumo embutido do protótipo no legado', () => {
  const summary = graph.embeddedWaitingSummary(
    g, { kind: 'prototipo', id: 'p1' });
  assert.ok(summary.travando.length >= 2);
  assert.ok(summary.travadoPor.length >= 2);
  assert.equal(summary.href, graph.scopeMapHref('prototipo', 'p1'));
  const vazio = graph.embeddedWaitingSummary(
    graph.getGraph(emptyData(), { has: admin, now }),
    { kind: 'prototipo', id: 'p1' });
  assert.deepEqual(vazio.travando, []);
  assert.deepEqual(vazio.blocked, []);
});

check('MP2 frases: sequência, impacto e simulação quando há dado', () => {
  const cpm = graph.criticalPath(data.tasks, data.task_dependencies);
  const sentence = graph.criticalPathSentence(cpm, g);
  assert.match(sentence, /Sequência que não pode atrasar/);
  assert.match(sentence, /folga zero/);
  const semDado = graph.criticalPathSentence(
    graph.criticalPath([], []), g);
  assert.match(semDado, /ainda não calculável/);
  const impact = graph.impactAnalysis(g, 'tarefa:montagem');
  assert.match(graph.impactSentence(impact), /Se "Montar Powertrain" atrasar/);
  const simulation = graph.simulate(
    g, data.tasks, data.task_dependencies,
    { kind: 'atraso', nodeId: 'tarefa:montagem', days: 5 });
  const simSentence = graph.simulationSentence(
    simulation, 'Montar Powertrain', 5);
  assert.match(simSentence, /atrasar 5 dias/);
});

check('MP1 vocabulário da equipe nas visões e perguntas', () => {
  const labels = [
    ...Object.values(graph.GRAPH_VIEW_LABELS),
    ...graph.GRAPH_PRESETS.map((preset) => preset.label),
  ].join(' ');
  for (const jargon of ['Global', 'Orgânica', 'Radial', 'Fluxo', 'CPM',
    'Preset', 'Gargalo', 'What If']) {
    assert.ok(!labels.includes(jargon), jargon);
  }
  assert.equal(graph.GRAPH_VIEW_LABELS.global, 'Ver tudo');
  assert.equal(graph.GRAPH_VIEW_LABELS.bloqueios, 'Travando agora');
});

check('MP1/MP2 tela: lista antes do desenho, menu secundário, selo', () => {
  const mapa = read('components/modules/mapa-dependencias.tsx');
  assert.ok(mapa.indexOf('Perguntas prontas')
    < mapa.indexOf('aria-label="Canvas do Mapa'),
  'perguntas e lista antes do desenho');
  assert.ok(mapa.indexOf('Resposta em lista')
    < mapa.indexOf('Indicadores do mapa'));
  assert.match(mapa, /tabHeader\('projetos', 'mapa-dependencias'\)/);
  assert.ok(!mapa.includes('Mostrar tudo'), 'Ver tudo só no menu');
  assert.match(mapa, /menuItem\('Ver tudo', showEverything\)/);
  assert.match(mapa, /menuItem\('Salvar visualização'/);
  assert.match(mapa, /Arrastar para conectar: ligar/);
  assert.match(mapa, /connectEnabled && !node\.clusterKey/);
  assert.match(mapa, /readAssistentePrefs/);
  assert.ok(!mapa.includes('calangoverso-mapa-mascote-off'),
    'sem chave própria de dica do mapa');
  const nav = read('lib/nav.ts');
  assert.match(nav, /slug: 'mapa-dependencias'.*status: 'completo'/);
});

check('MP2 portas enxutas: detalhe sim, linha não', () => {
  const engenharia = read('components/modules/engenharia.tsx');
  assert.match(engenharia, /detailActions=\{\(r\) => <ViewInMapLink type="documento"/);
  assert.match(engenharia, /detailActions=\{\(r\) => <ViewInMapLink type="validacao"/);
  assert.match(engenharia, /blockedSubsystemHref\(\)/);
  assert.match(engenharia, /subsystemAttentionHref\(s\.id\)/,
    'indicador do detalhe entrega atrasadas e bloqueadas');
  assert.match(engenharia, /<ViewInMapLink type="prototipo"/);
  assert.ok(!engenharia.includes('ViewInMapLink type="subsistema"'),
    'card de subsistema sem porta: indicador e seção embutida entregam');
  const shared = read('components/modules/shared.tsx');
  assert.match(shared, /mapDoorAllowedFor\(data, type, id\)/,
    'cerca por estado mora no botão, nenhum chamador esquece');
  const projetos = read('components/modules/projetos.tsx');
  assert.equal(projetos.match(/ViewInMapLink type="projeto"/g).length, 1,
    'projeto só no detalhe');
  assert.match(projetos, /ViewInMapLink type=\{task\.is_milestone/);
  const historico = read('components/modules/historico-equipe.tsx');
  assert.match(historico, /<ViewInMapLink type="competicao"/);
  const recursos = read('components/modules/recursos.tsx');
  assert.match(recursos, /ViewInMapLink type="compra"/);
  assert.match(recursos, /ViewInMapLink type="item_estoque"/);
});

check('MP2 bloco embutido na página do subsistema e no legado', () => {
  assert.match(read('components/modules/subsistema-pagina.tsx'),
    /TravandoTravadoPor[\s\S]*kind="subsistema"/);
  assert.match(read('components/modules/participacoes.tsx'),
    /TravandoTravadoPor[\s\S]*kind="prototipo"/);
  const bloco = read('components/modules/mapa-resumo.tsx');
  assert.match(bloco, /embeddedWaitingSummary/);
  assert.match(bloco, /Ver a cadeia completa no Mapa/);
  assert.match(bloco, /Travando \/ travado por/);
  const participacoes = read('components/modules/participacoes.tsx');
  assert.match(participacoes, /hasWaitingResidual\(waitingSummary\)/,
    'legado de aposentado só mostra Travando com resíduo');
  assert.match(participacoes, /Resíduo aberto de carro aposentado/);
});

check('MP1 preferência geral absorve o toggle do Mapa', () => {
  const sistema = read('components/modules/sistema.tsx');
  assert.ok(!sistema.includes('Mostrar dicas do mascote no Mapa'));
  const dashboard = read('lib/dashboard.ts');
  assert.match(dashboard, /'Travando agora'/);
  assert.ok(!dashboard.includes('Gargalos e bloqueios'));
  const cali = read('lib/cali.ts');
  assert.match(cali, /O que está travando o carro\?/);
  assert.ok(!cali.includes("title: 'Gargalos'"));
});


check('P1 porta cercada pelo estado, em todos os tipos', () => {
  const porta = (over) => graph.mapDoorAllowedFor(
    emptyData(over.data), over.type, over.id, new Date(now));
  assert.equal(porta({ type: 'prototipo', id: 'p1', data: {
    prototypes: [{ id: 'p1', name: 'CL-01', status: 'Aposentado', created_at: iso(-90) }],
  } }), false, 'aposentado sem porta');
  assert.equal(porta({ type: 'prototipo', id: 'p1', data: {
    prototypes: [{ id: 'p1', name: 'CL-04', status: 'Em construção', created_at: iso(-9) }],
  } }), true);
  assert.equal(porta({ type: 'tarefa', id: 't1', data: {
    tasks: [task({ id: 't1', status: 'concluido' })],
  } }), false, 'concluída sem porta');
  assert.equal(porta({ type: 'tarefa', id: 't1', data: {
    tasks: [task({ id: 't1', status: 'bloqueado' })],
  } }), true, 'bloqueada com porta');
  assert.equal(porta({ type: 'projeto', id: 'pr1', data: {
    projects: [{ id: 'pr1', name: 'P', status: 'Arquivado', created_at: iso(-9) }],
  } }), false);
  assert.equal(porta({ type: 'projeto', id: 'pr1', data: {
    projects: [{ id: 'pr1', name: 'P', status: 'Em andamento', created_at: iso(-9) }],
    tasks: [task({ id: 't1', project_id: 'pr1', status: 'concluido' })],
  } }), false, 'projeto concluído pelas tarefas sem porta');
  for (const status of ['rejeitada', 'cancelada', 'recebida']) {
    assert.equal(porta({ type: 'compra', id: 'c1', data: {
      purchase_requests: [{ id: 'c1', title: 'C', status, created_at: iso(-2) }],
    } }), false, status);
  }
  assert.equal(porta({ type: 'compra', id: 'c1', data: {
    purchase_requests: [{ id: 'c1', title: 'C', status: 'comprada', created_at: iso(-2) }],
  } }), true);
  assert.equal(porta({ type: 'documento', id: 'd1', data: {
    documents: [{ id: 'd1', title: 'D', status: 'Obsoleto', created_at: iso(-2) }],
  } }), false);
  assert.equal(porta({ type: 'documento', id: 'd1', data: {
    documents: [{ id: 'd1', title: 'D', status: 'Aprovado', created_at: iso(-2) }],
  } }), false, 'aprovado sem porta, vigente no desenho');
  assert.equal(porta({ type: 'documento', id: 'd1', data: {
    documents: [{ id: 'd1', title: 'D', status: 'Em revisão', created_at: iso(-2) }],
  } }), true);
  assert.equal(porta({ type: 'validacao', id: 'v1', data: {
    validation_records: [{ id: 'v1', title: 'V', result: 'aprovado', created_at: iso(-2) }],
  } }), false);
  assert.equal(porta({ type: 'validacao', id: 'v1', data: {
    validation_records: [{ id: 'v1', title: 'V', result: 'reprovado', created_at: iso(-2) }],
  } }), true);
  assert.equal(porta({ type: 'item_estoque', id: 'i1', data: {
    inventory_items: [{ id: 'i1', name: 'I', quantity: 10, min_quantity: 2, is_active: true, created_at: iso(-2) }],
  } }), false, 'estoque cheio sem porta');
  assert.equal(porta({ type: 'item_estoque', id: 'i1', data: {
    inventory_items: [{ id: 'i1', name: 'I', quantity: 2, min_quantity: 2, is_active: true, created_at: iso(-2) }],
  } }), true, 'no mínimo com porta');
  assert.equal(graph.mapDoorAllowed({ type: 'subsistema' }), false);
});

check('P1 competição: futura ou em andamento, só com espera', () => {
  const comp = (over, rels = []) => graph.mapDoorAllowedFor(emptyData({
    competitions: [{
      id: 'comp1', name: 'Etapa', status: 'Inscrita',
      starts_at: iso(10), ends_at: iso(12), created_at: iso(-2), ...over,
    }],
    entity_relationships: rels,
  }), 'competicao', 'comp1', new Date(now));
  assert.equal(comp({}), false, 'futura sem espera sem porta');
  const espera = [{
    id: 'r1', source_type: 'marco', source_id: 'm1',
    target_type: 'competicao', target_id: 'comp1',
    relation_type: 'DEPENDE_DE', created_at: iso(-1),
  }];
  assert.equal(comp({}, espera), true, 'futura com espera com porta');
  assert.equal(comp(
    { starts_at: iso(-1), ends_at: iso(1), status: 'Competindo' }, espera),
  true, 'em andamento com espera com porta');
  assert.equal(comp(
    { starts_at: iso(-10), ends_at: iso(-8), status: 'Encerrada' }, espera),
  false, 'passada sem porta mesmo com espera');
  assert.equal(comp({}, [{ ...espera[0], deleted_at: iso(0) }]), false,
    'relação excluída não abre porta');
});

check('P2 foco de recipiente responde pelo escopo', () => {
  const proto = g.nodes.find((n) => n.id === 'prototipo:p1');
  const resposta = graph.focusWaitingAnswer(g, proto);
  assert.ok(resposta.lines.join(' ').includes('Montar Powertrain'),
    'espera das tarefas do carro, não resposta vazia do recipiente');
  assert.ok(resposta.answerNodes.some((n) => n.entityId === 'teste'));
  const projeto = g.nodes.find((n) => n.id === 'projeto:proj1');
  const doProjeto = graph.focusWaitingAnswer(g, projeto);
  assert.ok(doProjeto.lines.join(' ').includes('Correia da CVT'),
    'compra requerida entra');
  assert.ok(doProjeto.answerNodes.some((n) => n.entityId === 'solta'),
    'tarefa bloqueada do projeto entra, não só a compra');
  const escopo = graph.scopeWaitingAnswer(
    g, { kind: 'subsistema', id: 'sub-pt' }, '"Powertrain"');
  assert.match(escopo.heading, /Cadeia de espera/);
  assert.ok(escopo.answerNodes.some((n) => n.entityId === 'teste'),
    'quem espera fora do escopo entra na cadeia');
  const href = graph.scopeMapHref('subsistema', 'sub-pt');
  const state = graph.decodeMapUrlState(
    new URLSearchParams(href.split('?')[1]));
  assert.deepEqual(state.scope, { kind: 'subsistema', id: 'sub-pt' });
  assert.equal(graph.hasMapUrlState(
    new URLSearchParams(href.split('?')[1])), true);
});

check('P2 indicador entrega atrasadas e bloqueadas juntas', () => {
  const href = graph.subsystemAttentionHref('sub-pt');
  const state = graph.decodeMapUrlState(
    new URLSearchParams(href.split('?')[1]));
  assert.equal(state.filters.onlyOverdueOrBlocked, true);
  assert.equal(state.filters.subsystemId, 'sub-pt');
  const comAtraso = graph.getGraph(emptyData({
    subsystems: [{ id: 'sub-pt', name: 'Powertrain', is_active: true, sort_order: 1 }],
    tasks: [
      task({ id: 'atrasada', subsystem_id: 'sub-pt', due_at: iso(-2) }),
      task({ id: 'travada', subsystem_id: 'sub-pt', status: 'bloqueado' }),
      task({ id: 'ambas', subsystem_id: 'sub-pt', status: 'bloqueado', due_at: iso(-1) }),
      task({ id: 'ok', subsystem_id: 'sub-pt', due_at: iso(5) }),
    ],
  }), { has: admin, now });
  const lista = graph.applyGraphFilters(comAtraso, state.filters, { now })
    .nodes.map((n) => n.entityId).sort();
  assert.deepEqual(lista, ['ambas', 'atrasada', 'travada'],
    'união dos dois recortes, sem duplicar quem está nos dois');
});

check('P3 histórico fora do desenho, opt-in declarado', () => {
  const historico = graph.getGraph(emptyData({
    prototypes: [
      { id: 'velho', name: 'CL-01', status: 'Aposentado', created_at: iso(-90) },
      { id: 'novo', name: 'CL-04', status: 'Em construção', created_at: iso(-9) },
    ],
    competitions: [{
      id: 'passada', name: 'Etapa antiga', status: 'Encerrada',
      starts_at: iso(-30), ends_at: iso(-28), created_at: iso(-40),
    }],
    projects: [{ id: 'arquivado', name: 'P', status: 'Arquivado', created_at: iso(-9) }],
    tasks: [
      task({ id: 'feita', status: 'concluido' }),
      task({ id: 'aberta', depends_on_ids: ['feita'] }),
    ],
    purchase_requests: [
      { id: 'recebida', title: 'C', status: 'recebida', created_at: iso(-2) },
    ],
    documents: [
      { id: 'obsoleto', title: 'D', status: 'Obsoleto', created_at: iso(-2) },
      { id: 'vigente', title: 'D2', status: 'Aprovado', created_at: iso(-2) },
    ],
    subsystems: [
      { id: 'inativo', name: 'Antigo', is_active: false, sort_order: 9 },
    ],
    validation_records: [
      { id: 'aprovada', title: 'V', result: 'aprovado', created_at: iso(-2) },
    ],
  }), { has: admin, now });
  const padrao = graph.applyGraphFilters(
    historico, graph.EMPTY_GRAPH_FILTERS, { now })
    .nodes.map((n) => n.entityId);
  for (const fora of ['velho', 'passada', 'arquivado', 'feita',
    'recebida', 'obsoleto', 'inativo', 'aprovada']) {
    assert.ok(!padrao.includes(fora), `${fora} fora do padrão`);
  }
  assert.ok(padrao.includes('novo') && padrao.includes('aberta')
    && padrao.includes('vigente'),
  'vigente continua: carro atual, tarefa aberta, documento aprovado');
  const comHistorico = graph.applyGraphFilters(historico, {
    ...graph.EMPTY_GRAPH_FILTERS, includeHistory: true,
  }, { now }).nodes.map((n) => n.entityId);
  assert.ok(comHistorico.includes('velho')
    && comHistorico.includes('passada'),
  'filtro Histórico traz de volta');
  const params = graph.encodeMapUrlState({
    viewMode: 'global',
    filters: { ...graph.EMPTY_GRAPH_FILTERS, includeHistory: true },
    focusId: null, focusDepth: 2, focusDirection: 'ambos',
    selectedId: null, zoom: 1, expandedClusters: [],
    membersGrouped: true, showAll: true,
  });
  assert.equal(params.get('flags'), 'historico');
  assert.equal(graph.decodeMapUrlState(params).filters.includeHistory, true);
});

check('P3 relação manual ativa mantém ponta encerrada', () => {
  const comManual = graph.getGraph(emptyData({
    prototypes: [{ id: 'velho', name: 'CL-01', status: 'Aposentado', created_at: iso(-90) }],
    tasks: [task({ id: 'aberta', status: 'bloqueado' })],
    entity_relationships: [{
      id: 'r1', source_type: 'prototipo', source_id: 'velho',
      target_type: 'tarefa', target_id: 'aberta',
      relation_type: 'BLOQUEIA', created_at: iso(-1),
    }],
  }), { has: admin, now });
  const padrao = graph.applyGraphFilters(
    comManual, graph.EMPTY_GRAPH_FILTERS, { now })
    .nodes.map((n) => n.entityId);
  assert.ok(padrao.includes('velho'),
    'gargalo manual declarado não some');
  const rels = graph.currentWaitingRelations(comManual, new Date(now));
  assert.equal(rels.length, 1, 'espera manual continua vigente');
  const resumo = graph.embeddedWaitingSummary(
    comManual, { kind: 'prototipo', id: 'velho' });
  assert.equal(graph.hasWaitingResidual(resumo), true,
    'resíduo do legado aparece');
  const semResiduo = graph.embeddedWaitingSummary(
    graph.getGraph(emptyData({
      prototypes: [{ id: 'velho', name: 'CL-01', status: 'Aposentado', created_at: iso(-90) }],
      tasks: [task({ id: 'feita', status: 'concluido' })],
    }), { has: admin, now }),
    { kind: 'prototipo', id: 'velho' });
  assert.equal(graph.hasWaitingResidual(semResiduo), false);
});

console.log(`\n${passed} verificações MP1+MP2+P1 a P3 do Mapa passaram.`);
