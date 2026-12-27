// Layout e exportação do grafo (OR7: separado de lib/graph.ts):
// posições por visão, indicadores, CSV/JSON/SVG e visualização salva.

import { toCsv } from './csv';
import { type GraphEntityType } from './types';
import { ENTITY_COLORS, ENTITY_LABELS, Graph, GraphEdge, GraphNode, plural } from './graph-base';
import { degreeMap, indexGraph } from './graph-montagem';
import { EMPTY_GRAPH_FILTERS, GRAPH_VIEW_LABELS, GraphFilters, GraphViewMode, applyGraphFilters, focusSubgraph, isLowStock, isPendingPurchase } from './graph-analise';
import { withoutHistoricalNodes } from './graph-portas';

// ---------------------------------------------------------------------------
// Layouts próprios (sem biblioteca de grafo — decisão no README)
// ---------------------------------------------------------------------------

export interface NodePosition { x: number; y: number }

const TYPE_RANK: Record<GraphEntityType, number> = {
  prototipo: 0, competicao: 0, subsistema: 1, projeto: 2,
  tarefa: 3, marco: 3, item_estoque: 4, documento: 4, compra: 4,
  validacao: 4, membro: 5,
};

function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function layoutHierarchical(graph: Graph): Record<string, NodePosition> {
  const rows = new Map<number, GraphNode[]>();
  for (const node of graph.nodes) {
    const rank = TYPE_RANK[node.type];
    rows.set(rank, [...(rows.get(rank) ?? []), node]);
  }
  const positions: Record<string, NodePosition> = {};
  for (const [rank, row] of rows) {
    const sorted = [...row].sort((a, b) =>
      (a.subsystemId ?? '').localeCompare(b.subsystemId ?? '')
      || a.label.localeCompare(b.label));
    sorted.forEach((node, i) => {
      positions[node.id] = {
        x: (i - (sorted.length - 1) / 2) * 240,
        y: rank * 180,
      };
    });
  }
  return positions;
}

/** Camadas por caminho mais longo (fluxo predecessora → sucessora). */
function layoutFlow(graph: Graph): Record<string, NodePosition> {
  const layer = new Map<string, number>(graph.nodes.map((n) => [n.id, 0]));
  // Relaxamento limitado: funciona mesmo com ciclo informativo.
  for (let i = 0; i < graph.nodes.length; i += 1) {
    let changed = false;
    for (const e of graph.edges) {
      if (e.category === 'informativa') continue;
      const candidate = (layer.get(e.source) ?? 0) + 1;
      if (candidate > (layer.get(e.target) ?? 0) && candidate <= graph.nodes.length) {
        layer.set(e.target, candidate);
        changed = true;
      }
    }
    if (!changed) break;
  }
  const columns = new Map<number, GraphNode[]>();
  for (const node of graph.nodes) {
    const col = layer.get(node.id) ?? 0;
    columns.set(col, [...(columns.get(col) ?? []), node]);
  }
  const positions: Record<string, NodePosition> = {};
  for (const [col, column] of columns) {
    const sorted = [...column].sort((a, b) =>
      TYPE_RANK[a.type] - TYPE_RANK[b.type] || a.label.localeCompare(b.label));
    sorted.forEach((node, i) => {
      positions[node.id] = {
        x: col * 280,
        y: (i - (sorted.length - 1) / 2) * 150,
      };
    });
  }
  return positions;
}

function layoutRadial(graph: Graph, focusId?: string | null): Record<string, NodePosition> {
  const degree = degreeMap(graph);
  const center = (focusId && graph.nodes.some((n) => n.id === focusId))
    ? focusId
    : [...graph.nodes].sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0))[0]?.id;
  const positions: Record<string, NodePosition> = {};
  if (!center) return positions;
  const { depthById } = focusSubgraph(graph, center, Infinity, 'ambos');
  const rings = new Map<number, GraphNode[]>();
  for (const node of graph.nodes) {
    const depth = depthById.get(node.id) ?? 99;
    rings.set(depth, [...(rings.get(depth) ?? []), node]);
  }
  for (const [depth, ring] of rings) {
    if (depth === 0) {
      positions[ring[0].id] = { x: 0, y: 0 };
      continue;
    }
    const radius = depth === 99 ? 720 : depth * 260;
    ring.forEach((node, i) => {
      const angle = (i / Math.max(1, ring.length)) * Math.PI * 2
        + hashId(node.id) * 0.35;
      positions[node.id] = {
        x: Math.cos(angle) * radius,
        y: Math.sin(angle) * radius,
      };
    });
  }
  return positions;
}

function layoutBySubsystem(graph: Graph): Record<string, NodePosition> {
  const groups = new Map<string, GraphNode[]>();
  for (const node of graph.nodes) {
    const key = node.type === 'subsistema' ? node.entityId : (node.subsystemId ?? 'geral');
    groups.set(key, [...(groups.get(key) ?? []), node]);
  }
  const keys = [...groups.keys()].sort();
  const positions: Record<string, NodePosition> = {};
  keys.forEach((key, gi) => {
    const angle = (gi / Math.max(1, keys.length)) * Math.PI * 2;
    const centerX = keys.length === 1 ? 0 : Math.cos(angle) * 620;
    const centerY = keys.length === 1 ? 0 : Math.sin(angle) * 460;
    const group = [...(groups.get(key) ?? [])].sort((a, b) =>
      TYPE_RANK[a.type] - TYPE_RANK[b.type] || a.label.localeCompare(b.label));
    const cols = Math.max(1, Math.ceil(Math.sqrt(group.length)));
    group.forEach((node, i) => {
      positions[node.id] = {
        x: centerX + ((i % cols) - (cols - 1) / 2) * 230,
        y: centerY + (Math.floor(i / cols) - (Math.ceil(group.length / cols) - 1) / 2) * 150,
      };
    });
  });
  return positions;
}

/**
 * Força simples determinística (repulsão + molas + centro), sem d3-force.
 * Semente pelo hash do id: mesmo grafo, mesmo desenho. Nós fixados
 * (pinned) não se movem. Acima de 220 nós as iterações caem para não
 * travar a tela (o limite de nós da tela é a primeira defesa).
 */
function layoutForce(
  graph: Graph, pinned: Record<string, NodePosition>, organic: boolean,
): Record<string, NodePosition> {
  const nodes = graph.nodes;
  const positions: Record<string, NodePosition> = {};
  nodes.forEach((node, i) => {
    if (pinned[node.id]) {
      positions[node.id] = { ...pinned[node.id] };
      return;
    }
    const angle = (i / Math.max(1, nodes.length)) * Math.PI * 2 + hashId(node.id);
    const radius = 180 + Math.sqrt(nodes.length) * (organic ? 95 : 80);
    positions[node.id] = { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
  });
  const iterations = nodes.length > 220 ? 35 : organic ? 140 : 100;
  const restLength = organic ? 230 : 200;
  for (let iter = 0; iter < iterations; iter += 1) {
    const force = new Map<string, NodePosition>(
      nodes.map((n) => [n.id, { x: 0, y: 0 }]));
    for (let i = 0; i < nodes.length; i += 1) {
      for (let j = i + 1; j < nodes.length; j += 1) {
        const a = positions[nodes[i].id];
        const b = positions[nodes[j].id];
        let dx = a.x - b.x;
        let dy = a.y - b.y;
        let distSq = dx * dx + dy * dy;
        if (distSq < 1) { dx = hashId(nodes[i].id) - 0.5; dy = 0.5; distSq = 1; }
        const dist = Math.sqrt(distSq);
        const repulsion = Math.min(60, 26000 / distSq);
        const fx = (dx / dist) * repulsion;
        const fy = (dy / dist) * repulsion;
        const fa = force.get(nodes[i].id) as NodePosition;
        const fb = force.get(nodes[j].id) as NodePosition;
        fa.x += fx; fa.y += fy; fb.x -= fx; fb.y -= fy;
      }
    }
    for (const e of graph.edges) {
      const a = positions[e.source];
      const b = positions[e.target];
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.max(1, Math.hypot(dx, dy));
      const spring = (dist - restLength) * 0.012;
      const fx = (dx / dist) * spring;
      const fy = (dy / dist) * spring;
      const fa = force.get(e.source) as NodePosition;
      const fb = force.get(e.target) as NodePosition;
      fa.x += fx; fa.y += fy; fb.x -= fx; fb.y -= fy;
    }
    const cooling = 1 - iter / (iterations + 1);
    for (const node of nodes) {
      if (pinned[node.id]) continue;
      const p = positions[node.id];
      const f = force.get(node.id) as NodePosition;
      p.x += (f.x - p.x * 0.004) * cooling;
      p.y += (f.y - p.y * 0.004) * cooling;
    }
  }
  return positions;
}

export function layoutGraph(
  graph: Graph, mode: GraphViewMode,
  opts: { focusId?: string | null; pinned?: Record<string, NodePosition> } = {},
): Record<string, NodePosition> {
  const pinned = opts.pinned ?? {};
  let positions: Record<string, NodePosition>;
  switch (mode) {
    case 'hierarquica': positions = layoutHierarchical(graph); break;
    case 'radial': positions = layoutRadial(graph, opts.focusId); break;
    case 'fluxo':
    case 'bloqueios':
    case 'caminho-critico': positions = layoutFlow(graph); break;
    case 'subsistema': positions = layoutBySubsystem(graph); break;
    case 'organica': positions = layoutForce(graph, pinned, true); break;
    case 'global':
    default: positions = layoutForce(graph, pinned, false); break;
  }
  // Fixado vence qualquer layout automático.
  for (const [id, pos] of Object.entries(pinned)) {
    if (positions[id]) positions[id] = { ...pos };
  }
  return positions;
}

// ---------------------------------------------------------------------------
// Indicadores, exportação, visualização salva, mascote, histórico de layout
// ---------------------------------------------------------------------------

export interface GraphIndicator {
  key: string;
  label: string;
  value: number;
  hint?: string;
  /** Filtro aplicado ao clicar. Sem filtro, indicador só de leitura. */
  filter?: Partial<GraphFilters>;
}

/**
 * Indicadores clicáveis: `value` é EXATAMENTE quantos nós o filtro do
 * clique deixa no recorte (applyGraphFilters com esse filtro sobre o
 * mesmo grafo). `criticalIds` (CPM) entra na conta de "Críticas" porque
 * o filtro onlyCritical também aceita crítico do CPM — sem isso o clique
 * mostrava nós a mais que o número. Compras/estoque usam filtros
 * próprios (antes filtravam só o tipo e mostravam todas).
 */
export function graphIndicators(
  fullGraph: Graph, criticalIds: Set<string> = new Set(),
  opts: { includeHistory?: boolean } = {},
): GraphIndicator[] {
  // Mesmo recorte do desenho padrão: histórico fora, salvo filtro
  // ligado. Número do indicador e clique entregam a mesma conta.
  const graph = withoutHistoricalNodes(fullGraph, {
    includeHistory: opts.includeHistory,
  });
  const degree = degreeMap(graph);
  const openTasks = graph.nodes.filter(
    (n) => (n.type === 'tarefa' || n.type === 'marco') && n.status !== 'Concluído');
  return [
    { key: 'nos', label: 'Entidades', value: graph.nodes.length, hint: 'visíveis para você', filter: {} },
    { key: 'relacoes', label: 'Relações', value: graph.edges.length, hint: `${graph.edges.filter((e) => e.origin === 'manual').length} manuais, ${graph.edges.filter((e) => e.origin === 'temporal').length} de espera` },
    { key: 'bloqueadas', label: 'Bloqueadas', value: graph.nodes.filter((n) => n.blocked).length, hint: 'dependência ou status', filter: { onlyBlocked: true } },
    { key: 'atrasadas', label: 'Em atraso', value: graph.nodes.filter((n) => n.overdue).length, hint: 'prazo passado, abertas', filter: { onlyOverdue: true } },
    { key: 'criticas', label: 'Críticas', value: graph.nodes.filter((n) => n.critical || criticalIds.has(n.id)).length, hint: 'crítica, zerado, reprovada ou sem folga', filter: { onlyCritical: true } },
    { key: 'sem-responsavel', label: 'Sem responsável', value: openTasks.filter((n) => n.assigneeIds.length === 0).length, hint: 'tarefas/marcos abertos', filter: { onlyUnassigned: true } },
    { key: 'sem-conexoes', label: 'Sem conexões', value: graph.nodes.filter((n) => (degree.get(n.id) ?? 0) === 0).length, filter: { onlyIsolated: true } },
    { key: 'compras-pendentes', label: 'Compras pendentes', value: graph.nodes.filter(isPendingPurchase).length, hint: 'decisão/cotação', filter: { onlyPendingPurchases: true } },
    { key: 'estoque-baixo', label: 'Estoque no mínimo', value: graph.nodes.filter(isLowStock).length, filter: { onlyLowStock: true } },
  ];
}

/** CSV das relações visíveis (respeita permissão: sai do grafo já
 *  filtrado). Geração única com antifórmula em lib/csv.ts. */
export function graphToCsv(graph: Graph): string {
  const byId = indexGraph(graph);
  return toCsv(
    ['origem_tipo', 'origem', 'destino_tipo', 'destino', 'relacao',
      'categoria', 'origem_relacao', 'temporal', 'lag_dias',
      'bloqueio_ativo'],
    graph.edges.map((e) => [
      ENTITY_LABELS[byId.get(e.source)?.type as GraphEntityType] ?? '',
      byId.get(e.source)?.label ?? e.source,
      ENTITY_LABELS[byId.get(e.target)?.type as GraphEntityType] ?? '',
      byId.get(e.target)?.label ?? e.target,
      e.type, e.category, e.origin, e.temporalType ?? '',
      e.lagDays ?? '', e.activeBlock ? 'sim' : 'não',
    ]));
}

export function graphToJson(
  graph: Graph, meta: { title: string; exportedAt: string; filters: string },
): string {
  return JSON.stringify({
    titulo: meta.title,
    exportado_em: meta.exportedAt,
    filtros: meta.filters,
    convencao: 'Aresta temporal: predecessora → sucessora (a sucessora depende da predecessora).',
    nos: graph.nodes.map((n) => ({
      id: n.id, tipo: n.type, rotulo: n.label, status: n.status,
      subsistema_id: n.subsystemId, projeto_id: n.projectId,
      prazo: n.dueAt, bloqueado: n.blocked, atrasado: n.overdue,
    })),
    relacoes: graph.edges.map((e) => ({
      origem: e.source, destino: e.target, tipo: e.type,
      categoria: e.category, origem_relacao: e.origin,
      temporal: e.temporalType ?? null, lag_dias: e.lagDays ?? null,
      bloqueio_ativo: e.activeBlock,
    })),
  }, null, 2);
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/** SVG autônomo do mapa visível, com título, legenda, data e filtros.
 *  É também a fonte do PNG (desenhado em canvas na tela) e do PDF via
 *  impressão do navegador (declarado na interface). */
export function graphToSvg(
  graph: Graph, positions: Record<string, NodePosition>,
  meta: { title: string; exportedAt: string; filters: string; dark?: boolean },
): string {
  const placed = graph.nodes.filter((n) => positions[n.id]);
  const xs = placed.map((n) => positions[n.id].x);
  const ys = placed.map((n) => positions[n.id].y);
  const minX = Math.min(0, ...xs) - 160;
  const maxX = Math.max(0, ...xs) + 160;
  const minY = Math.min(0, ...ys) - 150;
  const maxY = Math.max(0, ...ys) + 130;
  const width = Math.max(640, maxX - minX);
  const height = Math.max(480, maxY - minY + 90);
  const bg = meta.dark ? '#111111' : '#FFFFFF';
  const fg = meta.dark ? '#F5F5F5' : '#171717';
  const muted = meta.dark ? '#A3A3A3' : '#525252';
  const dash = (e: GraphEdge) => e.category === 'temporal'
    ? ' stroke-dasharray="7 5"'
    : e.category === 'informativa' ? ' stroke-dasharray="2 5"' : '';
  const edgeSvg = graph.edges.map((e) => {
    const a = positions[e.source];
    const b = positions[e.target];
    if (!a || !b) return '';
    const color = e.activeBlock ? '#EF4444' : muted;
    return `<line x1="${a.x - minX}" y1="${a.y - minY + 70}" x2="${b.x - minX}" y2="${b.y - minY + 70}" stroke="${color}" stroke-width="${e.activeBlock ? 2.4 : 1.4}"${dash(e)} marker-end="url(#seta)"/>`;
  }).join('\n');
  const nodeSvg = placed.map((n) => {
    const p = positions[n.id];
    const label = n.label.length > 34 ? `${n.label.slice(0, 33)}…` : n.label;
    return `<g><rect x="${p.x - minX - 86}" y="${p.y - minY + 70 - 26}" width="172" height="52" rx="10" fill="${meta.dark ? '#171717' : '#FAFAFA'}" stroke="${n.color}" stroke-width="2"/>`
      + `<text x="${p.x - minX}" y="${p.y - minY + 70 - 4}" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="12" font-weight="700" fill="${fg}">${escapeXml(label)}</text>`
      + `<text x="${p.x - minX}" y="${p.y - minY + 70 + 14}" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="10" fill="${muted}">${escapeXml(ENTITY_LABELS[n.type])} · ${escapeXml(n.status)}</text></g>`;
  }).join('\n');
  const legend = (Object.keys(ENTITY_LABELS) as GraphEntityType[])
    .filter((type) => graph.nodes.some((n) => n.type === type))
    .map((type, i) => `<circle cx="${24 + i * 128}" cy="${height - 24}" r="6" fill="${ENTITY_COLORS[type]}"/><text x="${36 + i * 128}" y="${height - 20}" font-family="Inter, Arial, sans-serif" font-size="11" fill="${fg}">${ENTITY_LABELS[type]}</text>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`
    + `<rect width="100%" height="100%" fill="${bg}"/>`
    + `<defs><marker id="seta" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0,0 L7,3 L0,6 Z" fill="${muted}"/></marker></defs>`
    + `<text x="24" y="34" font-family="Inter, Arial, sans-serif" font-size="20" font-weight="800" fill="${fg}">${escapeXml(meta.title)}</text>`
    + `<text x="24" y="56" font-family="Inter, Arial, sans-serif" font-size="11" fill="${muted}">Exportado em ${escapeXml(meta.exportedAt)} · Filtros: ${escapeXml(meta.filters)} · Temporal: predecessora → sucessora</text>`
    + edgeSvg + nodeSvg + legend + '</svg>';
}

export interface SavedGraphViewConfig {
  /** pessoal = só o dono; equipe = quem tem engineering.view lê (0011). */
  scope?: 'pessoal' | 'equipe';
  expandedClusters?: string[];
  membersGrouped?: boolean;
  filters: GraphFilters;
  viewMode: GraphViewMode;
  viewport: { x: number; y: number; k: number };
  positions: Record<string, NodePosition>;
  pinned: string[];
  focusId: string | null;
  focusDepth: number;
}

export function serializeGraphView(config: SavedGraphViewConfig): string {
  return JSON.stringify(config);
}

/** Lê config salva tolerando lixo (visualização antiga/adulterada cai no
 *  padrão em vez de quebrar a tela). */
export function parseGraphView(raw: string): SavedGraphViewConfig | null {
  try {
    const parsed = JSON.parse(raw) as Partial<SavedGraphViewConfig>;
    if (!parsed || typeof parsed !== 'object') return null;
    const viewMode = (Object.keys(GRAPH_VIEW_LABELS) as GraphViewMode[])
      .includes(parsed.viewMode as GraphViewMode)
      ? parsed.viewMode as GraphViewMode : 'global';
    return {
      scope: parsed.scope === 'equipe' ? 'equipe' : 'pessoal',
      expandedClusters: Array.isArray(parsed.expandedClusters)
        ? parsed.expandedClusters.filter((c) => typeof c === 'string') : [],
      membersGrouped: parsed.membersGrouped !== false,
      filters: { ...EMPTY_GRAPH_FILTERS, ...(parsed.filters ?? {}) },
      viewMode,
      viewport: {
        x: Number(parsed.viewport?.x) || 0,
        y: Number(parsed.viewport?.y) || 0,
        k: Math.min(2.5, Math.max(0.15, Number(parsed.viewport?.k) || 1)),
      },
      positions: parsed.positions && typeof parsed.positions === 'object'
        ? parsed.positions : {},
      pinned: Array.isArray(parsed.pinned) ? parsed.pinned.filter((p) => typeof p === 'string') : [],
      focusId: typeof parsed.focusId === 'string' ? parsed.focusId : null,
      focusDepth: [1, 2, 3].includes(Number(parsed.focusDepth))
        ? Number(parsed.focusDepth) : 2,
    };
  } catch {
    return null;
  }
}

/** Eventos do mapa para as dicas do mascote (sem fingir IA: texto fixo
 *  contextual, fechável e com "não mostrar de novo"). */
export const GRAPH_EVENTS = [
  'GRAPH_OPENED', 'GRAPH_NODE_SELECTED', 'GRAPH_FOCUS_MODE', 'GRAPH_BLOCKED_VIEW',
  'GRAPH_CRITICAL_PATH', 'GRAPH_IMPACT_RUN', 'GRAPH_WHAT_IF_RUN',
  'GRAPH_RELATION_CREATED', 'GRAPH_FILTERS_APPLIED', 'GRAPH_EXPORTED',
  'GRAPH_BOTTLENECK_FOUND', 'GRAPH_CYCLE_PREVENTED',
] as const;
export type GraphEvent = typeof GRAPH_EVENTS[number];

export function mascotTip(event: GraphEvent, context: { count?: number; label?: string } = {}): string {
  switch (event) {
    case 'GRAPH_OPENED':
      return 'Pergunte no topo: a resposta vem em lista, o desenho confirma.';
    case 'GRAPH_NODE_SELECTED':
      return context.label
        ? `"${context.label}" selecionado. Detalhes no painel.`
        : 'Detalhes no painel lateral.';
    case 'GRAPH_FOCUS_MODE':
      return 'Foco: só a vizinhança escolhida.';
    case 'GRAPH_BLOCKED_VIEW':
      return context.count
        ? `${plural(context.count, 'item bloqueado', 'itens bloqueados')}. Vermelho = bloqueio ativo.`
        : 'Nada bloqueado aqui.';
    case 'GRAPH_CRITICAL_PATH':
      return 'Sequência sem folga: atrasar um item empurra o fim.';
    case 'GRAPH_IMPACT_RUN':
      return 'Se atrasar, a lista mostra quem atrasa junto.';
    case 'GRAPH_WHAT_IF_RUN':
      return 'Simulação isolada: nada altera o cadastro.';
    case 'GRAPH_RELATION_CREATED':
      return 'Relação criada.';
    case 'GRAPH_FILTERS_APPLIED':
      return 'Filtros combinam e ficam na troca de visão.';
    case 'GRAPH_EXPORTED':
      return 'Exportação só do que você pode ver.';
    case 'GRAPH_BOTTLENECK_FOUND':
      return 'Pontuação do cadastro atual, não é previsão.';
    case 'GRAPH_CYCLE_PREVENTED':
      return 'Ciclo recusado: tarefa não depende dela mesma.';
    default:
      return 'Toda equipe tem uma história. A nossa tem um verso.';
  }
}

/** Histórico de layout (desfazer/refazer posição/fixar/arrastar). */
