// Portas e histórico do Mapa (P1 a P3 da revisão de portas,
// 2026-12-27): a porta "Ver no mapa" só aparece onde existe gargalo
// possível, e registro encerrado sai do desenho padrão. O Mapa
// responde tarefa e espera; história volta só com o filtro de
// histórico ligado e declarado, ou quando é ponta de relação manual
// de espera ainda cadastrada. Nada aqui apaga cadastro: o corte é de
// porta e de exibição padrão.

import { civilDateOf, civilToday } from './format';
import type { Graph, GraphNode } from './graph-base';
import { derivedProjectStatus } from './projects';
import {
  TASK_STATUS_LABELS, type GraphEntityType, type HubData,
} from './types';

/** Estados em que cada tipo ainda pode travar ou esperar alguém. */
export const MAP_DOOR_STATUSES: Partial<Record<GraphEntityType, string[]>> = {
  prototipo: ['Em projeto', 'Em construção', 'Em testes', 'Competindo'],
  tarefa: ['Backlog', 'A fazer', 'Em andamento', 'Em revisão', 'Bloqueado'],
  marco: ['Backlog', 'A fazer', 'Em andamento', 'Em revisão', 'Bloqueado'],
  compra: ['solicitada', 'em_cotacao', 'aprovada', 'comprada'],
  documento: ['Rascunho', 'Em revisão'],
  validacao: ['pendente', 'reprovado', 'parcial'],
};

export interface MapDoorInput {
  type: GraphEntityType;
  /** Status como a tela mostra (projeto: status derivado). */
  status?: string | null;
  /** Estoque: saldo e mínimo cadastrados. */
  quantity?: number | null;
  minQuantity?: number | null;
  /** Competição: futura ou em andamento, pela data civil. */
  timing?: 'futura' | 'andamento' | 'passada' | 'sem-data' | null;
  /** Competição: existe espera cadastrada apontando para ela. */
  hasWaiting?: boolean;
}

/**
 * A porta conversa com a proposta do Mapa neste estado? Subsistema
 * não tem porta própria: indicador de bloqueadas e seção embutida já
 * entregam o escopo, e entregam certo. Membro também não tem porta.
 */
export function mapDoorAllowed(input: MapDoorInput): boolean {
  if (input.type === 'subsistema' || input.type === 'membro') return false;
  if (input.type === 'item_estoque') {
    return input.quantity != null && input.minQuantity != null
      && input.quantity <= input.minQuantity;
  }
  if (input.type === 'competicao') {
    return (input.timing === 'futura' || input.timing === 'andamento')
      && input.hasWaiting === true;
  }
  if (input.type === 'projeto') {
    return input.status !== 'Arquivado' && input.status !== 'Concluído';
  }
  const allowed = MAP_DOOR_STATUSES[input.type];
  return allowed ? allowed.includes(input.status ?? '') : false;
}

/**
 * Registro encerrado para o desenho padrão: história, não gargalo.
 * Documento aprovado continua vigente e fica; obsoleto sai.
 * Competição passada sai pela data civil da Bahia ou por Encerrada.
 */
export function isHistoricalGraphNode(
  node: GraphNode, now: Date = new Date(),
): boolean {
  switch (node.type) {
    case 'prototipo':
      return ['Aposentado', 'Arquivado', 'Concluído'].includes(node.status);
    case 'subsistema':
      return node.status === 'Inativo';
    case 'projeto':
      return node.status === 'Arquivado' || node.status === 'Concluído';
    case 'tarefa':
    case 'marco':
      return node.status === 'Concluído';
    case 'compra':
      return ['rejeitada', 'cancelada', 'recebida'].includes(node.status);
    case 'documento':
      return node.status === 'Obsoleto';
    case 'validacao':
      return node.status === 'aprovado';
    case 'competicao': {
      if (node.status === 'Encerrada') return true;
      const end = civilDateOf(node.dueAt) ?? civilDateOf(node.startsAt);
      return end !== null && end < civilToday(now);
    }
    default:
      return false;
  }
}

/**
 * Pontas de relação manual de espera (BLOQUEIA ou DEPENDE_DE) ainda
 * cadastrada. Relação manual continua podendo apontar para registro
 * encerrado, e esse gargalo declarado não some do desenho padrão.
 */
export function manualWaitingEndpointIds(graph: Graph): Set<string> {
  const ids = new Set<string>();
  for (const edge of graph.edges) {
    if (edge.origin !== 'manual') continue;
    if (edge.type !== 'BLOQUEIA' && edge.type !== 'DEPENDE_DE') continue;
    ids.add(edge.source);
    ids.add(edge.target);
  }
  return ids;
}

/**
 * Grafo sem os nós históricos, salvo pedido explícito de histórico,
 * nós forçados (foco, seleção, expansão, resposta) e pontas de
 * relação manual de espera. Aresta só fica com as duas pontas.
 */
export function withoutHistoricalNodes(
  graph: Graph,
  opts: {
    includeHistory?: boolean;
    keepIds?: Set<string>;
    now?: Date;
  } = {},
): Graph {
  if (opts.includeHistory) return graph;
  const manual = manualWaitingEndpointIds(graph);
  const nodes = graph.nodes.filter((node) =>
    !isHistoricalGraphNode(node, opts.now)
    || manual.has(node.id)
    || opts.keepIds?.has(node.id));
  const visible = new Set(nodes.map((node) => node.id));
  return {
    nodes,
    edges: graph.edges.filter((edge) =>
      visible.has(edge.source) && visible.has(edge.target)),
  };
}

/** Entrada da porta a partir do cadastro real, para o botão cercar
 *  pelo estado sem cada tela reinventar a regra. Registro que não
 *  existe mais não ganha porta. */
export function mapDoorInput(
  data: HubData, type: GraphEntityType, id: string,
  now: Date = new Date(),
): MapDoorInput | null {
  switch (type) {
    case 'prototipo': {
      const row = data.prototypes.find((item) => item.id === id);
      return row ? { type, status: row.status } : null;
    }
    case 'projeto': {
      const row = data.projects.find((item) => item.id === id);
      return row
        ? { type, status: derivedProjectStatus(row, data.tasks).status }
        : null;
    }
    case 'tarefa':
    case 'marco': {
      const row = data.tasks.find((item) => item.id === id);
      return row ? { type, status: TASK_STATUS_LABELS[row.status] } : null;
    }
    case 'compra': {
      const row = data.purchase_requests.find((item) => item.id === id);
      return row ? { type, status: row.status } : null;
    }
    case 'documento': {
      const row = data.documents.find((item) => item.id === id);
      return row ? { type, status: row.status } : null;
    }
    case 'validacao': {
      const row = data.validation_records.find((item) => item.id === id);
      return row ? { type, status: row.result } : null;
    }
    case 'item_estoque': {
      const row = data.inventory_items.find((item) => item.id === id);
      return row && row.is_active
        ? { type, quantity: row.quantity, minQuantity: row.min_quantity }
        : null;
    }
    case 'competicao': {
      const row = data.competitions.find((item) => item.id === id);
      if (!row) return null;
      const start = civilDateOf(row.starts_at);
      const end = civilDateOf(row.ends_at) ?? start;
      const today = civilToday(now);
      const timing = !start && !end
        ? 'sem-data' as const
        : (end as string) < today
          ? 'passada' as const
          : (start ?? (end as string)) > today
            ? 'futura' as const
            : 'andamento' as const;
      const hasWaiting = (data.entity_relationships ?? []).some((rel) =>
        !rel.deleted_at
        && (rel.relation_type === 'BLOQUEIA'
          || rel.relation_type === 'DEPENDE_DE')
        && ((rel.source_type === 'competicao' && rel.source_id === id)
          || (rel.target_type === 'competicao' && rel.target_id === id)));
      return { type, timing, hasWaiting };
    }
    default:
      return { type };
  }
}

/** Porta liberada para este registro, pelo estado dele agora. */
export function mapDoorAllowedFor(
  data: HubData, type: GraphEntityType, id: string,
  now: Date = new Date(),
): boolean {
  const input = mapDoorInput(data, type, id, now);
  return input !== null && mapDoorAllowed(input);
}
