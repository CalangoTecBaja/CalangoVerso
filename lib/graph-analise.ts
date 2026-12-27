// Análise do grafo (OR7: separado de lib/graph.ts): ciclos,
// filtros, foco, visões, impacto, gargalos, CPM e simulação.

import { normalizeText } from './projects';
import { type GraphEntityType, type RelationType, type Task, type TaskDependency, type TemporalDependencyType } from './types';
import { DAY, ENTITY_LABELS, Graph, GraphEdge, GraphNode, RELATION_CATEGORY, RELATION_LABELS, nodeId, plural } from './graph-base';
import { degreeMap, dependents, indexGraph } from './graph-montagem';
import { layoutGraph } from './graph-layout';
import {
  isHistoricalGraphNode, manualWaitingEndpointIds,
  withoutHistoricalNodes,
} from './graph-portas';

// ---------------------------------------------------------------------------
// Ciclos e validação de escrita
// ---------------------------------------------------------------------------

/**
 * Ciclos nas arestas temporais (DEPENDE_DE/BLOQUEIA/REQUER). Relações
 * informativas/estruturais PODEM ciclar (ex.: A relacionado a B e B a A);
 * ciclo temporal é erro de cadastro e a escrita é recusada (UI + banco).
 * Retorna cada ciclo uma vez, como lista de ids de nó.
 */
export function findCycles(graph: Graph, onlyTemporal = true): string[][] {
  const adjacency = new Map<string, string[]>();
  for (const e of graph.edges) {
    if (onlyTemporal && e.category !== 'temporal' && e.category !== 'bloqueio') continue;
    adjacency.set(e.source, [...(adjacency.get(e.source) ?? []), e.target]);
  }
  const cycles: string[][] = [];
  const seenCycleKeys = new Set<string>();
  const state = new Map<string, 'visitando' | 'pronto'>();
  const stack: string[] = [];
  const visit = (id: string) => {
    state.set(id, 'visitando');
    stack.push(id);
    for (const next of adjacency.get(id) ?? []) {
      if (state.get(next) === 'visitando') {
        const cycle = stack.slice(stack.indexOf(next));
        const key = [...cycle].sort().join('|');
        if (!seenCycleKeys.has(key)) {
          seenCycleKeys.add(key);
          cycles.push(cycle);
        }
      } else if (!state.has(next)) {
        visit(next);
      }
    }
    stack.pop();
    state.set(id, 'pronto');
  };
  for (const node of graph.nodes) {
    if (!state.has(node.id)) visit(node.id);
  }
  return cycles;
}

/** Nova dependência temporal predecessora→sucessora criaria ciclo?
 *  (inclui o caso trivial predecessora = sucessora). */
export function wouldCreateTemporalCycle(
  tasks: Task[], predecessorId: string, successorId: string,
  extraDeps: TaskDependency[] = [],
): boolean {
  if (predecessorId === successorId) return true;
  const predsOf = new Map<string, string[]>();
  for (const t of tasks) predsOf.set(t.id, [...(t.depends_on_ids ?? [])]);
  for (const dep of extraDeps) {
    predsOf.set(dep.successor_id, [...(predsOf.get(dep.successor_id) ?? []), dep.predecessor_id]);
  }
  // Sucessora já é (in)diretamente predecessora da nova predecessora?
  const seen = new Set<string>();
  const stack = [predecessorId];
  while (stack.length) {
    const id = stack.pop() as string;
    if (id === successorId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const pred of predsOf.get(id) ?? []) stack.push(pred);
  }
  return false;
}

export function validateTemporalDependency(input: {
  predecessorId: string; successorId: string;
  dependencyType: TemporalDependencyType; lagDays: number;
  justification?: string;
}, tasks: Task[], extraDeps: TaskDependency[] = []): string | null {
  if (!input.predecessorId || !input.successorId) return 'Escolha as duas tarefas.';
  if (input.predecessorId === input.successorId) {
    return 'Uma tarefa não pode depender de si mesma.';
  }
  if (!Number.isInteger(input.lagDays) || input.lagDays < -365 || input.lagDays > 365) {
    return 'Lag deve ser um número inteiro de dias entre -365 e 365.';
  }
  if (wouldCreateTemporalCycle(tasks, input.predecessorId, input.successorId, extraDeps)) {
    return 'Essa dependência criaria um ciclo temporal entre tarefas.';
  }
  return null;
}

/** Valida relação manual nova contra o grafo visível (anti-duplicada
 *  inclusive contra relação derivada: derivada não se recadastra). */
export function validateManualRelation(
  graph: Graph,
  input: { sourceId: string; targetId: string; type: RelationType },
): string | null {
  if (!input.sourceId || !input.targetId) return 'Escolha as duas entidades.';
  if (input.sourceId === input.targetId) return 'Uma entidade não se relaciona consigo mesma no mapa.';
  const byId = indexGraph(graph);
  if (!byId.has(input.sourceId) || !byId.has(input.targetId)) {
    return 'Entidade não encontrada ou sem permissão de leitura.';
  }
  const duplicate = graph.edges.some((e) =>
    e.source === input.sourceId && e.target === input.targetId && e.type === input.type);
  if (duplicate) {
    return 'Essa relação já existe (derivada do cadastro ou manual). Não é recadastrada.';
  }
  if ((input.type === 'DEPENDE_DE' || input.type === 'BLOQUEIA')
    && findCycles({
      nodes: graph.nodes,
      edges: [...graph.edges, {
        id: 'e:nova', source: input.sourceId, target: input.targetId,
        type: input.type, category: RELATION_CATEGORY[input.type],
        origin: 'manual', label: RELATION_LABELS[input.type], activeBlock: false,
      }],
    }).length > findCycles(graph).length) {
    return 'Essa relação criaria um ciclo temporal. Relações informativas podem ciclar; temporais, não.';
  }
  return null;
}

// ---------------------------------------------------------------------------
// Filtros, foco, visões e limite de nós
// ---------------------------------------------------------------------------

export interface GraphFilters {
  q: string;
  prototypeId: string;
  subsystemId: string;
  projectId: string;
  entityTypes: GraphEntityType[];
  relationTypes: RelationType[];
  status: string;
  priority: '' | Task['priority'];
  assigneeId: string;
  onlyOverdue: boolean;
  onlyBlocked: boolean;
  /** União dos dois recortes (indicador "Em atraso / bloqueadas"). */
  onlyOverdueOrBlocked: boolean;
  onlyCritical: boolean;
  onlyUnassigned: boolean;
  onlyIsolated: boolean;
  /** Só compras aguardando decisão/cotação (indicador "Compras pendentes":
   *  o clique tem de mostrar exatamente o que o indicador contou). */
  onlyPendingPurchases: boolean;
  /** Só itens de estoque no/abaixo do mínimo (indicador "Estoque no mínimo"). */
  onlyLowStock: boolean;
  /** Vence em até N dias (0 = desligado; preset "vence esta semana"). */
  dueWithinDays: number;
  /** Histórico no desenho: registro encerrado só com este filtro
   *  ligado e declarado, ou ponta de relação manual de espera. */
  includeHistory: boolean;
}

export const EMPTY_GRAPH_FILTERS: GraphFilters = {
  q: '', prototypeId: '', subsystemId: '', projectId: '',
  entityTypes: [], relationTypes: [], status: '', priority: '',
  assigneeId: '', onlyOverdue: false, onlyBlocked: false,
  onlyOverdueOrBlocked: false,
  onlyCritical: false, onlyUnassigned: false, onlyIsolated: false,
  onlyPendingPurchases: false, onlyLowStock: false,
  dueWithinDays: 0, includeHistory: false,
};

export function hasActiveGraphFilters(f: GraphFilters): boolean {
  return Boolean(
    f.q.trim() || f.prototypeId || f.subsystemId || f.projectId
    || f.entityTypes.length || f.relationTypes.length || f.status
    || f.priority || f.assigneeId || f.onlyOverdue || f.onlyBlocked
    || f.onlyOverdueOrBlocked
    || f.onlyCritical || f.onlyUnassigned || f.onlyIsolated
    || f.onlyPendingPurchases || f.onlyLowStock
    || f.dueWithinDays > 0 || f.includeHistory,
  );
}

/** Compra aguardando decisão/cotação — mesma definição no indicador,
 *  no filtro, no radar e nos presets (uma fonte só). */
export function isPendingPurchase(node: GraphNode): boolean {
  return node.type === 'compra'
    && ['solicitada', 'em_cotacao'].includes(node.status);
}

/** Item de estoque no/abaixo do mínimo cadastrado. */
export function isLowStock(node: GraphNode): boolean {
  return node.type === 'item_estoque' && node.status === 'Abaixo do mínimo';
}

function nodeMatches(
  node: GraphNode, f: GraphFilters, degree: number, criticalIds?: Set<string>,
  now: number = Date.now(),
): boolean {
  if (f.q.trim()) {
    const haystack = normalizeText(
      `${node.label} ${ENTITY_LABELS[node.type]} ${node.status} ${node.subtitle}`);
    if (!haystack.includes(normalizeText(f.q))) return false;
  }
  if (f.prototypeId && node.prototypeId !== f.prototypeId
    && node.id !== nodeId('prototipo', f.prototypeId)) return false;
  if (f.subsystemId && !node.subsystemIds.includes(f.subsystemId)
    && node.id !== nodeId('subsistema', f.subsystemId)) return false;
  if (f.projectId && node.projectId !== f.projectId
    && node.id !== nodeId('projeto', f.projectId)) return false;
  if (f.entityTypes.length && !f.entityTypes.includes(node.type)) return false;
  if (f.status && node.status !== f.status) return false;
  if (f.priority && node.priority !== f.priority) return false;
  if (f.assigneeId && !node.assigneeIds.includes(f.assigneeId)) return false;
  if (f.onlyOverdue && !node.overdue) return false;
  if (f.onlyBlocked && !node.blocked) return false;
  if (f.onlyOverdueOrBlocked && !node.overdue && !node.blocked) return false;
  if (f.onlyCritical && !node.critical && !(criticalIds?.has(node.id))) return false;
  // "Sem responsável" = tarefa/marco ABERTO sem responsável — exatamente o
  // que o indicador conta. (Antes incluía projeto e concluída: o clique
  // mostrava mais nós do que o número do indicador.)
  if (f.onlyUnassigned
    && !((node.type === 'tarefa' || node.type === 'marco')
      && node.status !== 'Concluído' && node.assigneeIds.length === 0)) return false;
  if (f.onlyIsolated && degree > 0) return false;
  if (f.onlyPendingPurchases && !isPendingPurchase(node)) return false;
  if (f.onlyLowStock && !isLowStock(node)) return false;
  if (f.dueWithinDays > 0) {
    if (!node.dueAt || node.status === 'Concluído') return false;
    const due = new Date(node.dueAt).getTime();
    if (Number.isNaN(due) || due > now + f.dueWithinDays * DAY) return false;
  }
  return true;
}

/** Filtros combináveis. Filtro de tipo de relação mantém só nós incidentes
 *  a arestas daquele tipo. `keepIds` força nós (expansão sob demanda/foco)
 *  mesmo fora do filtro — usado pela expansão de vizinhos. */
export function applyGraphFilters(
  graph: Graph, filters: GraphFilters,
  opts: { criticalIds?: Set<string>; keepIds?: Set<string>; now?: number } = {},
): Graph {
  // P3: histórico fora do recorte padrão, inclusive do Ver tudo.
  // Volta com includeHistory, nó forçado ou relação manual de espera.
  const current = withoutHistoricalNodes(graph, {
    includeHistory: filters.includeHistory,
    keepIds: opts.keepIds,
    now: opts.now ? new Date(opts.now) : undefined,
  });
  const degree = degreeMap(current);
  let nodes = current.nodes.filter((n) =>
    nodeMatches(n, filters, degree.get(n.id) ?? 0, opts.criticalIds, opts.now)
    || opts.keepIds?.has(n.id));
  let edges = current.edges;
  if (filters.relationTypes.length) {
    edges = edges.filter((e) => filters.relationTypes.includes(e.type));
    const incident = new Set<string>();
    for (const e of edges) { incident.add(e.source); incident.add(e.target); }
    nodes = nodes.filter((n) => incident.has(n.id) || opts.keepIds?.has(n.id));
  }
  const visible = new Set(nodes.map((n) => n.id));
  edges = edges.filter((e) => visible.has(e.source) && visible.has(e.target));
  return { nodes, edges };
}

export type FocusDirection = 'ambos' | 'predecessores' | 'sucessores';

/**
 * Modo Foco: subgrafo a `depth` saltos do nó (1/2/3 ou todos = Infinity),
 * seguindo predecessores (arestas de entrada), sucessores (saída) ou ambos.
 * Retorna também o conjunto focado para esmaecer o resto quando a tela
 * prefere manter o grafo inteiro com opacidade fora do foco.
 */
export function focusSubgraph(
  graph: Graph, focusId: string, depth: number,
  direction: FocusDirection = 'ambos',
): { graph: Graph; focusedIds: Set<string>; depthById: Map<string, number> } {
  const depthById = new Map<string, number>([[focusId, 0]]);
  let frontier = [focusId];
  const maxDepth = depth === Infinity ? graph.nodes.length : depth;
  for (let d = 1; d <= maxDepth && frontier.length; d += 1) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const e of graph.edges) {
        if ((direction !== 'predecessores') && e.source === id && !depthById.has(e.target)) {
          depthById.set(e.target, d); next.push(e.target);
        }
        if ((direction !== 'sucessores') && e.target === id && !depthById.has(e.source)) {
          depthById.set(e.source, d); next.push(e.source);
        }
      }
    }
    frontier = next;
  }
  const focusedIds = new Set(depthById.keys());
  return {
    focusedIds, depthById,
    graph: {
      nodes: graph.nodes.filter((n) => focusedIds.has(n.id)),
      edges: graph.edges.filter((e) => focusedIds.has(e.source) && focusedIds.has(e.target)),
    },
  };
}

export type GraphViewMode =
  | 'global' | 'hierarquica' | 'organica' | 'radial' | 'fluxo'
  | 'subsistema' | 'bloqueios' | 'caminho-critico';

export const GRAPH_VIEW_LABELS: Record<GraphViewMode, string> = {
  global: 'Ver tudo',
  hierarquica: 'Do carro à tarefa',
  organica: 'Espalhado',
  radial: 'Ao redor do foco',
  fluxo: 'Quem espera quem',
  subsistema: 'Por subsistema',
  bloqueios: 'Travando agora',
  'caminho-critico': 'Não pode atrasar',
};

/**
 * Recorte de cada visão (o layout é layoutGraph). Trocar de visão mantém os
 * filtros porque a tela aplica filtros antes e isto depois.
 * - bloqueios: nós bloqueados + quem bloqueia + quem é afetado (1 salto).
 * - caminho-critico: só tarefas/marcos críticos do CPM + arestas entre eles.
 */
export function viewSubgraph(
  graph: Graph, mode: GraphViewMode, criticalIds: Set<string> = new Set(),
): Graph {
  if (mode === 'bloqueios') {
    const keep = new Set<string>();
    for (const node of graph.nodes) if (node.blocked) keep.add(node.id);
    for (const e of graph.edges) {
      if (e.activeBlock || keep.has(e.source) || keep.has(e.target)) {
        if (e.activeBlock || e.origin === 'temporal') {
          keep.add(e.source); keep.add(e.target);
        }
      }
    }
    return {
      nodes: graph.nodes.filter((n) => keep.has(n.id)),
      edges: graph.edges.filter((e) => keep.has(e.source) && keep.has(e.target)),
    };
  }
  if (mode === 'caminho-critico') {
    const keep = new Set([...criticalIds].filter((id) =>
      graph.nodes.some((n) => n.id === id)));
    return {
      nodes: graph.nodes.filter((n) => keep.has(n.id)),
      edges: graph.edges.filter((e) => keep.has(e.source) && keep.has(e.target)),
    };
  }
  return graph;
}

/**
 * Limite inicial de nós (performance): prioriza foco, bloqueados, críticos,
 * atrasados e maior grau. O resto entra por expansão sob demanda
 * ("mostrar mais" / expandir vizinhos). Nunca esconde sem declarar:
 * retorna quantos ficaram fora.
 */
export function limitGraph(
  graph: Graph, limit: number, focusId?: string | null,
): { graph: Graph; hiddenCount: number } {
  if (graph.nodes.length <= limit) return { graph, hiddenCount: 0 };
  const degree = degreeMap(graph);
  const score = (n: GraphNode) =>
    (n.id === focusId ? 100000 : 0)
    + (n.blocked ? 4000 : 0) + (n.critical ? 3000 : 0)
    + (n.overdue ? 2000 : 0) + (degree.get(n.id) ?? 0) * 10;
  const kept = [...graph.nodes].sort((a, b) => score(b) - score(a)).slice(0, limit);
  const keep = new Set(kept.map((n) => n.id));
  return {
    hiddenCount: graph.nodes.length - kept.length,
    graph: {
      nodes: graph.nodes.filter((n) => keep.has(n.id)),
      edges: graph.edges.filter((e) => keep.has(e.source) && keep.has(e.target)),
    },
  };
}

/** Agrupamento para a lista/árvore alternativa (mobile e teclado). */
export function graphListGroups(
  graph: Graph, subsystemName: (id: string | null) => string,
): { title: string; nodes: GraphNode[] }[] {
  const groups = new Map<string, GraphNode[]>();
  for (const node of graph.nodes) {
    const title = node.type === 'subsistema'
      ? node.label
      : subsystemName(node.subsystemId);
    groups.set(title, [...(groups.get(title) ?? []), node]);
  }
  return [...groups.entries()]
    .map(([title, nodes]) => ({
      title,
      nodes: [...nodes].sort((a, b) =>
        ENTITY_LABELS[a.type].localeCompare(ENTITY_LABELS[b.type])
        || a.label.localeCompare(b.label)),
    }))
    .sort((a, b) => a.title.localeCompare(b.title));
}

// ---------------------------------------------------------------------------
// Análise de impacto (BFS/DFS) e Radar de Gargalos (heurístico)
// ---------------------------------------------------------------------------

export type ImpactClassification = 'confirmado' | 'potencial' | 'desconhecido';

export interface ImpactEntry {
  node: GraphNode;
  depth: number;
  classification: ImpactClassification;
  /** Caminho do nó de origem até este (ids), para destacar no mapa. */
  path: string[];
}

export interface ImpactResult {
  origin: GraphNode | null;
  entries: ImpactEntry[];
  direct: ImpactEntry[];
  indirect: ImpactEntry[];
  /** Afetados sem prazo/responsável: impacto não estimável com o cadastro. */
  unknown: ImpactEntry[];
  subsystemIds: string[];
  projectIds: string[];
  milestoneIds: string[];
  assigneeIds: string[];
  highlightedEdgeIds: Set<string>;
}

/**
 * Impacto a partir de um nó, respeitando direção e significado das arestas:
 * - downstream (padrão): quem é afetado se este nó atrasar/faltar — segue
 *   arestas de saída (predecessora→sucessora, pai→filho, responsável→tarefa).
 * - upstream: do que este nó depende (arestas de entrada).
 * Classificação: confirmado = EXISTE caminho só por arestas estruturais/
 * temporais/bloqueio; potencial = só se chega por relação informativa;
 * desconhecido = afetado sem prazo nem responsável cadastrados (não dá para
 * estimar efeito com o dado atual — declarado, nunca inventado).
 * Profundidade (direto × indireto) é sempre o MENOR caminho (BFS), mesmo
 * no modo DFS: DFS muda o caminho destacado, não rebaixa um vizinho direto
 * a "indireto" só porque a busca profunda o encontrou por um desvio.
 */
export function impactAnalysis(
  graph: Graph, originId: string,
  opts: { direction?: 'downstream' | 'upstream' | 'ambos'; algorithm?: 'bfs' | 'dfs' } = {},
): ImpactResult {
  const direction = opts.direction ?? 'downstream';
  const algorithm = opts.algorithm ?? 'bfs';
  const byId = indexGraph(graph);
  const origin = byId.get(originId) ?? null;
  const empty: ImpactResult = {
    origin, entries: [], direct: [], indirect: [], unknown: [],
    subsystemIds: [], projectIds: [], milestoneIds: [], assigneeIds: [],
    highlightedEdgeIds: new Set(),
  };
  if (!origin) return empty;

  const adjacency = new Map<string, { to: string; edge: GraphEdge }[]>();
  for (const e of graph.edges) {
    if (direction !== 'upstream') {
      adjacency.set(e.source, [...(adjacency.get(e.source) ?? []), { to: e.target, edge: e }]);
    }
    if (direction !== 'downstream') {
      adjacency.set(e.target, [...(adjacency.get(e.target) ?? []), { to: e.source, edge: e }]);
    }
  }

  // Menor caminho (BFS) — define profundidade e direto × indireto.
  const depthById = new Map<string, number>([[originId, 0]]);
  {
    let frontier = [originId];
    for (let depth = 1; frontier.length; depth += 1) {
      const next: string[] = [];
      for (const id of frontier) {
        for (const { to } of adjacency.get(id) ?? []) {
          if (!byId.has(to) || depthById.has(to)) continue;
          depthById.set(to, depth);
          next.push(to);
        }
      }
      frontier = next;
    }
  }
  // Alcançável sem passar por relação informativa = confirmado. (Antes a
  // classificação dependia do PRIMEIRO caminho achado: um caminho
  // informativo curto escondia um caminho confirmado mais longo.)
  const confirmedIds = new Set<string>([originId]);
  {
    let frontier = [originId];
    while (frontier.length) {
      const next: string[] = [];
      for (const id of frontier) {
        for (const { to, edge } of adjacency.get(id) ?? []) {
          if (!byId.has(to) || edge.category === 'informativa'
            || confirmedIds.has(to)) continue;
          confirmedIds.add(to);
          next.push(to);
        }
      }
      frontier = next;
    }
  }
  // Caminho destacado: BFS (menor) ou DFS (profundo), conforme escolhido.
  const parent = new Map<string, { from: string; edge: GraphEdge }>();
  if (algorithm === 'bfs') {
    let frontier = [originId];
    const seen = new Set<string>([originId]);
    while (frontier.length) {
      const next: string[] = [];
      for (const id of frontier) {
        for (const { to, edge } of adjacency.get(id) ?? []) {
          if (!byId.has(to) || seen.has(to)) continue;
          seen.add(to);
          parent.set(to, { from: id, edge });
          next.push(to);
        }
      }
      frontier = next;
    }
  } else {
    const seen = new Set<string>([originId]);
    const visit = (id: string) => {
      for (const { to, edge } of adjacency.get(id) ?? []) {
        if (!byId.has(to) || seen.has(to)) continue;
        seen.add(to);
        parent.set(to, { from: id, edge });
        visit(to);
      }
    };
    visit(originId);
  }

  const pathTo = (id: string): string[] => {
    const path = [id];
    let current = id;
    while (parent.has(current)) {
      current = (parent.get(current) as { from: string }).from;
      path.unshift(current);
    }
    return path;
  };

  const highlightedEdgeIds = new Set<string>();
  const entries: ImpactEntry[] = [];
  for (const [id, depth] of depthById) {
    if (id === originId) continue;
    const node = byId.get(id);
    if (!node) continue; // aresta para fora do grafo visível não vaza
    const p = parent.get(id);
    if (p) highlightedEdgeIds.add(p.edge.id);
    const unknown = !node.dueAt && node.assigneeIds.length === 0
      && (node.type === 'tarefa' || node.type === 'marco' || node.type === 'projeto');
    entries.push({
      node, depth, path: pathTo(id),
      classification: unknown
        ? 'desconhecido'
        : confirmedIds.has(id) ? 'confirmado' : 'potencial',
    });
  }
  entries.sort((a, b) => a.depth - b.depth || a.node.label.localeCompare(b.node.label));

  const collect = (pick: (n: GraphNode) => string[]) =>
    [...new Set(entries.flatMap((e) => pick(e.node)))];
  return {
    origin,
    entries,
    direct: entries.filter((e) => e.depth === 1),
    indirect: entries.filter((e) => e.depth > 1),
    unknown: entries.filter((e) => e.classification === 'desconhecido'),
    subsystemIds: collect((n) => n.subsystemIds),
    projectIds: collect((n) => (n.projectId ? [n.projectId] : [])),
    milestoneIds: entries.filter((e) => e.node.type === 'marco').map((e) => e.node.id),
    assigneeIds: collect((n) => n.assigneeIds),
    highlightedEdgeIds,
  };
}

export interface Bottleneck {
  node: GraphNode;
  score: number;
  severity: 'alta' | 'media' | 'baixa';
  reasons: string[];
  affectedCount: number;
  affectedIds: string[];
  assigneeIds: string[];
  dueAt: string | null;
}

/**
 * Radar de Gargalos — HEURÍSTICO (rotulado como tal na tela): pontua nós
 * pelo que o cadastro mostra hoje (dependentes travados, atraso, estoque
 * no mínimo ligado a projeto, compra pendente, membro sobrecarregado,
 * marco com muitos dependentes). Não é previsão nem IA.
 */
export function bottleneckRadar(graph: Graph, limit = 12): Bottleneck[] {
  const out: Bottleneck[] = [];
  const byId = indexGraph(graph);
  const manualEndpoints = manualWaitingEndpointIds(graph);
  for (const node of graph.nodes) {
    // Registro encerrado não é gargalo: predecessora concluída já
    // liberou quem esperava, compra recebida já chegou. Ponta de
    // relação manual de espera continua, porque é declaração vigente.
    if (isHistoricalGraphNode(node) && !manualEndpoints.has(node.id)) {
      continue;
    }
    const reasons: string[] = [];
    let score = 0;
    const succ = dependents(graph, node.id);
    const openSucc = succ.filter((n) => n.status !== 'Concluído');
    const impact = impactAnalysis(graph, node.id);
    const affectedOpen = impact.entries.filter(
      (e) => e.node.status !== 'Concluído' && e.classification !== 'potencial');

    if (openSucc.length >= 2) {
      score += openSucc.length * 18;
      reasons.push(`${openSucc.length} dependentes diretos aguardando`);
    } else if (openSucc.length === 1) {
      score += 10;
      reasons.push('1 dependente direto aguardando');
    }
    if (node.type === 'marco' && openSucc.length > 0) {
      score += 22;
      reasons.push('marco que libera dependentes');
    }
    if (node.overdue) {
      score += 26;
      reasons.push('em atraso pelo prazo cadastrado');
    }
    if (node.blocked) {
      score += 16;
      reasons.push('bloqueado por dependência/status');
    }
    if (node.critical && node.status !== 'Concluído') {
      score += 12;
      reasons.push('prioridade crítica');
    }
    if (isLowStock(node)) {
      score += node.critical ? 34 : 20;
      reasons.push(node.critical ? 'estoque zerado' : 'estoque no/abaixo do mínimo');
    }
    if (isPendingPurchase(node)) {
      score += 18;
      reasons.push('compra aguardando decisão/cotação');
    }
    if (node.type === 'membro') {
      // Só tarefa/marco aberto conta como "tarefas abertas" (antes projeto
      // e compra sob responsabilidade inflavam o motivo).
      const openTasks = graph.edges.filter((e) => {
        if (e.source !== node.id || e.type !== 'RESPONSAVEL_POR') return false;
        const target = byId.get(e.target);
        return Boolean(target)
          && (target?.type === 'tarefa' || target?.type === 'marco')
          && target?.status !== 'Concluído';
      }).length;
      if (openTasks >= 4) {
        score += openTasks * 6;
        reasons.push(`${openTasks} tarefas abertas sob responsabilidade`);
      }
    }
    if (node.type === 'subsistema') {
      const blockedHere = graph.nodes.filter(
        (n) => n.subsystemIds.includes(node.entityId) && n.blocked).length;
      if (blockedHere >= 2) {
        score += blockedHere * 8;
        reasons.push(`${blockedHere} itens bloqueados no subsistema`);
      }
    }
    if (affectedOpen.length >= 4) {
      score += Math.min(30, affectedOpen.length * 4);
      // affectedOpen exclui potencial, mas inclui desconhecido (sem
      // prazo/responsável): o motivo não pode dizer só "confirmado".
      reasons.push(`${affectedOpen.length} itens afetados a jusante (confirmado/desconhecido, sem potencial)`);
    }
    if (score < 24 || reasons.length === 0) continue;
    out.push({
      node, score,
      severity: score >= 70 ? 'alta' : score >= 42 ? 'media' : 'baixa',
      reasons,
      affectedCount: affectedOpen.length,
      affectedIds: affectedOpen.map((e) => e.node.id),
      assigneeIds: node.assigneeIds,
      dueAt: node.dueAt,
    });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

// ---------------------------------------------------------------------------
// CPM (Critical Path Method) — só FS, declarado
// ---------------------------------------------------------------------------

export interface CpmEntry {
  taskId: string;
  nodeId: string;
  title: string;
  durationDays: number;
  earlyStart: number;
  earlyFinish: number;
  lateStart: number;
  lateFinish: number;
  totalFloat: number;
  freeFloat: number;
  critical: boolean;
}

export interface CpmResult {
  ok: boolean;
  /** Por que não calculou / o que ficou fora (nunca inventa duração). */
  notes: string[];
  durationDays: number;
  entries: CpmEntry[];
  criticalIds: Set<string>;
  /** Uma cadeia crítica completa (ids de nó, predecessora → sucessora). */
  pathIds: string[];
  /** Dependências não-FS ignoradas no cálculo (SS/FF/SF). */
  excludedNonFs: number;
  /** Tarefas sem início+prazo: fora do CPM, listadas. */
  missingDateTaskIds: string[];
}

function taskDurationDays(task: Task): number | null {
  if (task.is_milestone) return 0;
  if (!task.starts_at || !task.due_at) return null;
  const start = new Date(task.starts_at).getTime();
  const due = new Date(task.due_at).getTime();
  if (Number.isNaN(start) || Number.isNaN(due) || due < start) return null;
  return Math.max(1, Math.ceil((due - start) / DAY));
}

/**
 * CPM sobre tarefas/marcos com início+prazo cadastrados (marco = duração 0).
 * SÓ dependências FS entram no cálculo (com lag); SS/FF/SF são contadas e
 * declaradas como excluídas. Tempos em dias relativos ao início do projeto
 * (dia 0), não datas de calendário. Sem dado suficiente, diz — não inventa.
 */
export function criticalPath(
  tasks: Task[], taskDeps: TaskDependency[] = [],
  opts: { durationOverrides?: Map<string, number>; extraFs?: { predecessorId: string; successorId: string; lagDays: number }[]; removedTaskIds?: Set<string> } = {},
): CpmResult {
  const notes: string[] = [
    'CPM só com FS e datas cadastradas.',
    'Tempos em dias relativos (dia 0 = início mais cedo), de início/prazo planejados. SS/FF/SF fora.',
  ];
  const removed = opts.removedTaskIds ?? new Set<string>();
  const usable = new Map<string, { task: Task; duration: number }>();
  const missingDateTaskIds: string[] = [];
  for (const task of tasks) {
    if (removed.has(task.id)) continue;
    const override = opts.durationOverrides?.get(task.id);
    const duration = override ?? taskDurationDays(task);
    if (duration === null) {
      missingDateTaskIds.push(task.id);
      continue;
    }
    usable.set(task.id, { task, duration });
  }
  if (missingDateTaskIds.length) {
    notes.push(`${plural(missingDateTaskIds.length, 'tarefa', 'tarefas')} sem início+prazo fora do CPM (duração não inventada).`);
  }
  if (usable.size === 0) {
    return {
      ok: false, notes: [...notes, 'Sem tarefa com início e prazo: CPM não calculável.'],
      durationDays: 0, entries: [], criticalIds: new Set(), pathIds: [],
      excludedNonFs: 0, missingDateTaskIds,
    };
  }

  const meta = new Map(taskDeps.map((d) => [`${d.predecessor_id}|${d.successor_id}`, d]));
  let excludedNonFs = 0;
  const countedNonFs = new Set<string>();
  const fsEdges: { pred: string; succ: string; lag: number }[] = [];
  const seenPair = new Set<string>();
  const addFs = (pred: string, succ: string, lag: number) => {
    const key = `${pred}|${succ}`;
    if (seenPair.has(key) || !usable.has(pred) || !usable.has(succ)) return;
    seenPair.add(key);
    fsEdges.push({ pred, succ, lag });
  };
  for (const task of tasks) {
    if (removed.has(task.id)) continue;
    for (const predId of task.depends_on_ids ?? []) {
      const dep = meta.get(`${predId}|${task.id}`);
      if (dep && dep.dependency_type !== 'FS') {
        // Só conta como "excluída do CPM" se as duas pontas entraram no
        // cálculo; ponta sem datas já foi declarada fora por falta de data
        // (antes contava duas vezes o mesmo motivo).
        if (usable.has(predId) && usable.has(task.id)
          && !countedNonFs.has(`${predId}|${task.id}`)) {
          countedNonFs.add(`${predId}|${task.id}`);
          excludedNonFs += 1;
        }
        continue;
      }
      addFs(predId, task.id, dep?.lag_days ?? 0);
    }
  }
  for (const dep of taskDeps) {
    if (dep.dependency_type !== 'FS') {
      if (usable.has(dep.predecessor_id) && usable.has(dep.successor_id)
        && !countedNonFs.has(`${dep.predecessor_id}|${dep.successor_id}`)) {
        countedNonFs.add(`${dep.predecessor_id}|${dep.successor_id}`);
        excludedNonFs += 1;
      }
      continue;
    }
    addFs(dep.predecessor_id, dep.successor_id, dep.lag_days);
  }
  for (const extra of opts.extraFs ?? []) addFs(extra.predecessorId, extra.successorId, extra.lagDays);
  if (excludedNonFs > 0) {
    notes.push(`${plural(excludedNonFs, 'dependência', 'dependências')} SS/FF/SF fora do CPM.`);
  }

  // Ordem topológica (Kahn). Ciclo FS = dado inválido: declara e para.
  const indegree = new Map<string, number>([...usable.keys()].map((id) => [id, 0]));
  const succOf = new Map<string, { succ: string; lag: number }[]>();
  const predOf = new Map<string, { pred: string; lag: number }[]>();
  for (const e of fsEdges) {
    indegree.set(e.succ, (indegree.get(e.succ) ?? 0) + 1);
    succOf.set(e.pred, [...(succOf.get(e.pred) ?? []), { succ: e.succ, lag: e.lag }]);
    predOf.set(e.succ, [...(predOf.get(e.succ) ?? []), { pred: e.pred, lag: e.lag }]);
  }
  const queue = [...usable.keys()].filter((id) => (indegree.get(id) ?? 0) === 0);
  const order: string[] = [];
  while (queue.length) {
    const id = queue.shift() as string;
    order.push(id);
    for (const { succ } of succOf.get(id) ?? []) {
      indegree.set(succ, (indegree.get(succ) ?? 0) - 1);
      if ((indegree.get(succ) ?? 0) === 0) queue.push(succ);
    }
  }
  if (order.length < usable.size) {
    return {
      ok: false,
      notes: [...notes, 'Ciclo entre dependências FS: corrija o cadastro.'],
      durationDays: 0, entries: [], criticalIds: new Set(), pathIds: [],
      excludedNonFs, missingDateTaskIds,
    };
  }

  const es = new Map<string, number>();
  const ef = new Map<string, number>();
  for (const id of order) {
    const preds = predOf.get(id) ?? [];
    // Lag negativo (lead) não faz a tarefa começar antes do dia 0 do
    // projeto: início cedo é limitado a 0.
    const start = preds.length
      ? Math.max(0, ...preds.map(({ pred, lag }) => (ef.get(pred) ?? 0) + lag))
      : 0;
    es.set(id, start);
    ef.set(id, start + (usable.get(id)?.duration ?? 0));
  }
  const durationDays = Math.max(0, ...ef.values());
  const lf = new Map<string, number>();
  const ls = new Map<string, number>();
  for (const id of [...order].reverse()) {
    const succs = succOf.get(id) ?? [];
    const finish = succs.length
      ? Math.min(...succs.map(({ succ, lag }) => (ls.get(succ) ?? durationDays) - lag))
      : durationDays;
    lf.set(id, finish);
    ls.set(id, finish - (usable.get(id)?.duration ?? 0));
  }

  const entries: CpmEntry[] = order.map((id) => {
    const { task, duration } = usable.get(id) as { task: Task; duration: number };
    const succs = succOf.get(id) ?? [];
    const freeFloat = succs.length
      ? Math.min(...succs.map(({ succ, lag }) => (es.get(succ) ?? 0) - lag)) - (ef.get(id) ?? 0)
      : durationDays - (ef.get(id) ?? 0);
    const totalFloat = (ls.get(id) ?? 0) - (es.get(id) ?? 0);
    return {
      taskId: id,
      nodeId: nodeId(task.is_milestone ? 'marco' : 'tarefa', id),
      title: task.title,
      durationDays: duration,
      earlyStart: es.get(id) ?? 0, earlyFinish: ef.get(id) ?? 0,
      lateStart: ls.get(id) ?? 0, lateFinish: lf.get(id) ?? 0,
      totalFloat, freeFloat,
      critical: Math.abs(totalFloat) < 1e-9,
    };
  });
  const criticalIds = new Set(entries.filter((e) => e.critical).map((e) => e.nodeId));

  // Uma cadeia crítica: do fim (EF = duração) voltando por predecessora
  // crítica que encosta (EF + lag = ES).
  const entryByTask = new Map(entries.map((e) => [e.taskId, e]));
  let cursor: CpmEntry | undefined = entries
    .filter((e) => e.critical && Math.abs(e.earlyFinish - durationDays) < 1e-9)
    .sort((a, b) => b.earlyStart - a.earlyStart)[0];
  const pathTaskIds: string[] = [];
  while (cursor) {
    pathTaskIds.unshift(cursor.taskId);
    const preds: { entry: CpmEntry | undefined; lag: number }[] = (predOf.get(cursor.taskId) ?? [])
      .map(({ pred, lag }) => ({ entry: entryByTask.get(pred), lag }))
      .filter(({ entry, lag }) => entry?.critical
        && Math.abs(entry.earlyFinish + lag - (cursor as CpmEntry).earlyStart) < 1e-9);
    cursor = preds[0]?.entry;
  }

  return {
    ok: true, notes, durationDays, entries, criticalIds,
    pathIds: pathTaskIds.map((id) => entryByTask.get(id)?.nodeId ?? id),
    excludedNonFs, missingDateTaskIds,
  };
}

// ---------------------------------------------------------------------------
// What If? — simulação isolada, nunca toca o dado oficial
// ---------------------------------------------------------------------------

export type SimulationScenario =
  | { kind: 'atraso'; nodeId: string; days: number }
  | { kind: 'compra_atrasada'; nodeId: string; days: number }
  | { kind: 'remocao_tarefa'; taskId: string }
  | { kind: 'nova_dependencia'; predecessorId: string; successorId: string; dependencyType: TemporalDependencyType; lagDays: number };

export interface SimulationResult {
  ok: boolean;
  error?: string;
  notes: string[];
  affected: { node: GraphNode; depth: number; classification: ImpactClassification; shiftDays: number | null }[];
  durationBefore: number | null;
  durationAfter: number | null;
  deltaDays: number | null;
  newCriticalIds: string[];
}

/** Ids de tarefa/marco presentes no grafo visível (permissão aplicada). */
export function graphTaskIds(graph: Graph): Set<string> {
  return new Set(graph.nodes
    .filter((n) => n.type === 'tarefa' || n.type === 'marco')
    .map((n) => n.entityId));
}

/**
 * Tarefas/dependências restritas ao que o grafo mostra. CPM e What If?
 * rodam sobre isto — nunca sobre a lista bruta: tarefa sem permissão de
 * leitura não pode vazar por título na tabela do CPM nem por duração
 * simulada (no demo os dados vêm inteiros; quem filtra é a permissão).
 */
export function tasksVisibleInGraph(
  graph: Graph, tasks: Task[], taskDeps: TaskDependency[] = [],
): { tasks: Task[]; taskDeps: TaskDependency[] } {
  const visible = graphTaskIds(graph);
  return {
    tasks: tasks.filter((t) => visible.has(t.id)),
    taskDeps: taskDeps.filter(
      (d) => visible.has(d.predecessor_id) && visible.has(d.successor_id)),
  };
}

/**
 * Simula sem gravar nada: atraso de tarefa/marco entra no CPM como duração
 * maior (deslocamento a jusante = diferença de início cedo); compra
 * atrasada não é tarefa do CPM, então o efeito é estimado pelo impacto a
 * jusante e declarado como estimativa; remoção recalcula o CPM sem a
 * tarefa; dependência nova valida ciclo e, se FS, entra no CPM.
 */
export function simulate(
  graph: Graph, rawTasks: Task[], rawTaskDeps: TaskDependency[],
  scenario: SimulationScenario,
): SimulationResult {
  const byId = indexGraph(graph);
  // Só o visível entra na simulação (ver tasksVisibleInGraph).
  const { tasks, taskDeps } = tasksVisibleInGraph(graph, rawTasks, rawTaskDeps);
  const before = criticalPath(tasks, taskDeps);
  const baseNotes = [
    'Simulação isolada. Nada é aplicado ao cadastro.',
    ...before.notes,
  ];
  const fail = (error: string): SimulationResult => ({
    ok: false, error, notes: baseNotes, affected: [],
    durationBefore: before.ok ? before.durationDays : null,
    durationAfter: null, deltaDays: null, newCriticalIds: [],
  });

  const affectedFromImpact = (
    originId: string, shiftFor: (entry: ImpactEntry) => number | null,
  ) => impactAnalysis(graph, originId).entries.map((entry) => ({
    node: entry.node, depth: entry.depth,
    classification: entry.classification, shiftDays: shiftFor(entry),
  }));

  if (scenario.kind === 'atraso' || scenario.kind === 'compra_atrasada') {
    const node = byId.get(scenario.nodeId);
    if (!node) return fail('Entidade não encontrada ou sem permissão.');
    if (!Number.isFinite(scenario.days) || scenario.days <= 0) {
      return fail('Informe um atraso maior que zero (dias).');
    }
    const isTask = node.type === 'tarefa' || node.type === 'marco';
    if (isTask && before.ok) {
      const entry = before.entries.find((e) => e.taskId === node.entityId);
      if (entry) {
        const after = criticalPath(tasks, taskDeps, {
          durationOverrides: new Map([[node.entityId, entry.durationDays + scenario.days]]),
        });
        const afterByTask = new Map(after.entries.map((e) => [e.taskId, e]));
        const beforeByTask = new Map(before.entries.map((e) => [e.taskId, e]));
        return {
          ok: after.ok,
          notes: [
            ...baseNotes,
            entry.critical
              ? 'No caminho crítico: atraso empurra o fim estimado.'
              : `Folga total de ${plural(entry.totalFloat, 'dia', 'dias')}: atraso até a folga não empurra o fim.`,
          ],
          affected: affectedFromImpact(node.id, (e) => {
            const b = beforeByTask.get(e.node.entityId);
            const a = afterByTask.get(e.node.entityId);
            return b && a ? Math.max(0, a.earlyStart - b.earlyStart) : null;
          }),
          durationBefore: before.durationDays,
          durationAfter: after.ok ? after.durationDays : null,
          deltaDays: after.ok ? after.durationDays - before.durationDays : null,
          newCriticalIds: [...after.criticalIds],
        };
      }
    }
    return {
      ok: true,
      notes: [
        ...baseNotes,
        node.type === 'compra'
          ? 'Compra fora do CPM: deslocamento estimado pelo impacto, não cálculo CPM.'
          : 'Sem CPM para esta entidade: efeito estimado pelo impacto.',
      ],
      affected: affectedFromImpact(node.id,
        (e) => (e.depth === 1 ? scenario.days : null)),
      durationBefore: before.ok ? before.durationDays : null,
      durationAfter: null, deltaDays: null,
      newCriticalIds: [...before.criticalIds],
    };
  }

  if (scenario.kind === 'remocao_tarefa') {
    const task = tasks.find((t) => t.id === scenario.taskId);
    if (!task) return fail('Tarefa não encontrada ou sem permissão.');
    const originId = nodeId(task.is_milestone ? 'marco' : 'tarefa', task.id);
    const after = criticalPath(tasks, taskDeps, {
      removedTaskIds: new Set([task.id]),
    });
    return {
      ok: true,
      notes: [
        ...baseNotes,
        'Remoção simulada: dependentes perderiam esta predecessora.',
      ],
      affected: affectedFromImpact(originId, () => null),
      durationBefore: before.ok ? before.durationDays : null,
      durationAfter: after.ok ? after.durationDays : null,
      deltaDays: before.ok && after.ok ? after.durationDays - before.durationDays : null,
      newCriticalIds: [...after.criticalIds],
    };
  }

  // nova_dependencia
  if (!tasks.some((t) => t.id === scenario.predecessorId)
    || !tasks.some((t) => t.id === scenario.successorId)) {
    return fail('Tarefa não encontrada ou sem permissão.');
  }
  const error = validateTemporalDependency({
    predecessorId: scenario.predecessorId, successorId: scenario.successorId,
    dependencyType: scenario.dependencyType, lagDays: scenario.lagDays,
  }, tasks, taskDeps);
  if (error) return fail(error);
  const succTask = tasks.find((t) => t.id === scenario.successorId);
  const originId = succTask
    ? nodeId(succTask.is_milestone ? 'marco' : 'tarefa', succTask.id)
    : '';
  if (scenario.dependencyType !== 'FS') {
    return {
      ok: true,
      notes: [
        ...baseNotes,
        `${scenario.dependencyType} fora do CPM (só FS): duração inalterada.`,
      ],
      affected: affectedFromImpact(originId, () => null),
      durationBefore: before.ok ? before.durationDays : null,
      durationAfter: before.ok ? before.durationDays : null,
      deltaDays: 0,
      newCriticalIds: [...before.criticalIds],
    };
  }
  const after = criticalPath(tasks, taskDeps, {
    extraFs: [{
      predecessorId: scenario.predecessorId,
      successorId: scenario.successorId, lagDays: scenario.lagDays,
    }],
  });
  // Deslocamento calculado (não "não estimável"): diferença de início
  // cedo antes × depois, incluindo a própria sucessora (profundidade 0).
  const beforeByTask = new Map(before.entries.map((e) => [e.taskId, e]));
  const afterByTask = new Map(after.entries.map((e) => [e.taskId, e]));
  const shiftOf = (taskId: string): number | null => {
    const b = beforeByTask.get(taskId);
    const a = afterByTask.get(taskId);
    return b && a ? Math.max(0, a.earlyStart - b.earlyStart) : null;
  };
  const succNode = byId.get(originId);
  return {
    ok: after.ok,
    notes: baseNotes,
    affected: [
      ...(succNode ? [{
        node: succNode, depth: 0,
        classification: 'confirmado' as ImpactClassification,
        shiftDays: shiftOf(succNode.entityId),
      }] : []),
      ...affectedFromImpact(originId, (e) => shiftOf(e.node.entityId)),
    ],
    durationBefore: before.ok ? before.durationDays : null,
    durationAfter: after.ok ? after.durationDays : null,
    deltaDays: before.ok && after.ok ? after.durationDays - before.durationDays : null,
    newCriticalIds: [...after.criticalIds],
  };
}
