// Quem trava quem (OR7: separado de lib/graph.ts): relações de
// espera, recorte embutido e frases de resposta em lista.


import { Graph, GraphEdge, GraphNode, mapHref, plural } from './graph-base';
import { indexGraph } from './graph-montagem';
import { CpmResult, ImpactResult, SimulationResult } from './graph-analise';

// ---------------------------------------------------------------------------
// MP1/MP2: recorte de espera e bloqueio, resposta em lista e resumo
// embutido. Estrutura óbvia (pertence, contém, responsável) só entra se a
// pessoa pedir; o padrão é quem espera quem e o que está travando agora.
// ---------------------------------------------------------------------------

export interface WaitingRelation {
  edge: GraphEdge;
  /** Quem segura: precisa terminar ou chegar antes. */
  blocker: GraphNode;
  /** Quem espera pelo bloqueador. */
  waiting: GraphNode;
  /** Bloqueio acontecendo agora (predecessora aberta, sucessora aberta). */
  active: boolean;
}

/**
 * Lê uma aresta como espera, quando ela é espera. Direções do cadastro:
 * temporal derivada é predecessora para sucessora; BLOQUEIA manual é
 * bloqueador para bloqueado; REQUER derivada é projeto para compra (a
 * compra segura o projeto); DEPENDE_DE manual é quem depende para de
 * quem depende. Estrutura e referência não são espera.
 */
export function waitingRelation(
  graph: Graph, edge: GraphEdge,
): WaitingRelation | null {
  const byId = indexGraph(graph);
  const source = byId.get(edge.source);
  const target = byId.get(edge.target);
  if (!source || !target) return null;
  if (edge.origin === 'temporal' || edge.type === 'BLOQUEIA') {
    return { edge, blocker: source, waiting: target, active: edge.activeBlock };
  }
  if (edge.type === 'REQUER' || edge.type === 'DEPENDE_DE') {
    return { edge, blocker: target, waiting: source, active: edge.activeBlock };
  }
  return null;
}

export function waitingRelations(graph: Graph): WaitingRelation[] {
  return graph.edges
    .map((edge) => waitingRelation(graph, edge))
    .filter((rel): rel is WaitingRelation => rel !== null);
}

const PRIORITY_ORDER: Record<string, number> = {
  critica: 0, alta: 1, media: 2, baixa: 3,
};

/** Ordem de decisão da lista: travado, atrasado, prazo, prioridade. */
export function sortAnswerNodes(nodes: GraphNode[]): GraphNode[] {
  return [...nodes].sort((a, b) =>
    Number(b.blocked) - Number(a.blocked)
    || Number(b.overdue) - Number(a.overdue)
    || String(a.dueAt ?? '9999').localeCompare(String(b.dueAt ?? '9999'))
    || (PRIORITY_ORDER[a.priority ?? ''] ?? 4)
      - (PRIORITY_ORDER[b.priority ?? ''] ?? 4)
    || a.label.localeCompare(b.label, 'pt-BR'));
}

export type WaitingScope =
  | { kind: 'prototipo'; id: string }
  | { kind: 'subsistema'; id: string }
  | null;

function nodeInWaitingScope(node: GraphNode, scope: WaitingScope): boolean {
  if (!scope) return true;
  if (scope.kind === 'prototipo') return node.prototypeId === scope.id;
  return node.subsystemIds.includes(scope.id);
}

/**
 * Recorte padrão do desenho: protótipo atual (ou o escopo pedido) só com
 * espera e bloqueio. Entra quem espera, quem segura e quem está
 * bloqueado no escopo, mesmo sem dependência cadastrada. Estrutura
 * óbvia fica fora até a pessoa pedir (`includeStructure`).
 */
export function waitingGraph(
  graph: Graph,
  opts: { scope?: WaitingScope; includeStructure?: boolean } = {},
): Graph {
  const scope = opts.scope ?? null;
  const keep = new Set<string>();
  for (const rel of waitingRelations(graph)) {
    if (nodeInWaitingScope(rel.blocker, scope)
      || nodeInWaitingScope(rel.waiting, scope)) {
      keep.add(rel.blocker.id);
      keep.add(rel.waiting.id);
    }
  }
  for (const node of graph.nodes) {
    if (node.blocked && nodeInWaitingScope(node, scope)) keep.add(node.id);
    if (scope && node.type === scope.kind && node.entityId === scope.id) {
      keep.add(node.id);
    }
  }
  const waitingEdgeIds = new Set(
    waitingRelations(graph).map((rel) => rel.edge.id));
  return {
    nodes: graph.nodes.filter((n) => keep.has(n.id)),
    edges: graph.edges.filter((e) => keep.has(e.source)
      && keep.has(e.target)
      && (opts.includeStructure || waitingEdgeIds.has(e.id))),
  };
}

/**
 * Poda o desenho para espera e bloqueio: ficam quem espera, quem segura,
 * bloqueados e os itens forçados (foco, seleção, expansão). Estrutura
 * óbvia só volta quando a pessoa pede.
 */
export function pruneToWaiting(
  graph: Graph, keepIds: Set<string> = new Set(),
): Graph {
  const rels = waitingRelations(graph);
  const keep = new Set<string>(keepIds);
  for (const rel of rels) {
    keep.add(rel.blocker.id);
    keep.add(rel.waiting.id);
  }
  for (const node of graph.nodes) if (node.blocked) keep.add(node.id);
  const waitingEdgeIds = new Set(rels.map((rel) => rel.edge.id));
  return {
    nodes: graph.nodes.filter((n) => keep.has(n.id)),
    edges: graph.edges.filter((e) => waitingEdgeIds.has(e.id)
      && keep.has(e.source) && keep.has(e.target)),
  };
}

export interface EmbeddedWaitingEntry {
  blocker: GraphNode;
  waiting: GraphNode;
  edge: GraphEdge;
  active: boolean;
  /** Os dois lados são do mesmo escopo (espera interna). */
  internal: boolean;
}

export interface EmbeddedWaitingSummary {
  /** Coisas do escopo que outros esperam: o escopo travando. */
  travando: EmbeddedWaitingEntry[];
  /** Coisas do escopo esperando por alguém: o escopo travado por. */
  travadoPor: EmbeddedWaitingEntry[];
  /** Bloqueados do escopo, na ordem de decisão. */
  blocked: GraphNode[];
  /** Link para a cadeia completa na aba, já recortado no escopo. */
  href: string;
}

/**
 * Resumo embutido "Travando / travado por" da página do subsistema e do
 * legado do protótipo, do mesmo motor da aba, sem desenho novo. Espera
 * interna aparece nos dois lados de propósito: quem trava e quem é
 * travado são perguntas diferentes sobre a mesma fila.
 */
export function embeddedWaitingSummary(
  graph: Graph, scope: { kind: 'subsistema' | 'prototipo'; id: string },
): EmbeddedWaitingSummary {
  const seen = new Set<string>();
  const travando: EmbeddedWaitingEntry[] = [];
  const travadoPor: EmbeddedWaitingEntry[] = [];
  for (const rel of waitingRelations(graph)) {
    const key = `${rel.blocker.id}|${rel.waiting.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const blockerIn = nodeInWaitingScope(rel.blocker, scope);
    const waitingIn = nodeInWaitingScope(rel.waiting, scope);
    if (!blockerIn && !waitingIn) continue;
    const entry: EmbeddedWaitingEntry = {
      blocker: rel.blocker, waiting: rel.waiting, edge: rel.edge,
      active: rel.active, internal: blockerIn && waitingIn,
    };
    if (blockerIn) travando.push(entry);
    if (waitingIn) travadoPor.push(entry);
  }
  const byUrgency = (a: EmbeddedWaitingEntry, b: EmbeddedWaitingEntry) =>
    Number(b.active) - Number(a.active)
    || Number(a.internal) - Number(b.internal)
    || String(a.waiting.dueAt ?? '9999')
      .localeCompare(String(b.waiting.dueAt ?? '9999'))
    || a.waiting.label.localeCompare(b.waiting.label, 'pt-BR');
  travando.sort(byUrgency);
  travadoPor.sort(byUrgency);
  return {
    travando,
    travadoPor,
    blocked: sortAnswerNodes(graph.nodes.filter(
      (n) => n.blocked && nodeInWaitingScope(n, scope))),
    href: mapHref(scope.kind, scope.id),
  };
}

/** Frase da sequência que não pode atrasar, quando há cálculo. */
export function criticalPathSentence(
  cpm: CpmResult, graph: Graph,
): string {
  if (!cpm.ok) {
    return 'Sequência que não pode atrasar ainda não calculável: faltam '
      + 'dependências e datas cadastradas nas tarefas do caminho. '
      + 'Sem esse cadastro, qualquer sequência seria inventada.';
  }
  const byId = indexGraph(graph);
  const chain = cpm.pathIds
    .map((id) => byId.get(id)?.label).filter(Boolean) as string[];
  const critical = cpm.entries.filter((e) => e.critical).length;
  const head = chain.length
    ? `Sequência que não pode atrasar: ${chain.join(' → ')}.`
    : 'Há itens sem folga, mas nenhuma cadeia completa cadastrada.';
  return `${head} Duração estimada de ${plural(cpm.durationDays, 'dia', 'dias')}, `
    + `folga zero em ${plural(critical, 'item', 'itens')}: `
    + 'se um deles atrasar, o fim atrasa junto.';
}

/** Frase do impacto: se atrasar, o que atrasa junto. */
export function impactSentence(impact: ImpactResult): string {
  if (!impact.origin) return 'Escolha um item para ver quem espera por ele.';
  if (impact.entries.length === 0) {
    return `Nada cadastrado espera por "${impact.origin.label}". `
      + 'Se algo depende dele e não aparece, a dependência não foi cadastrada.';
  }
  const names = impact.entries.slice(0, 4)
    .map((e) => e.node.label).join(', ');
  const rest = impact.entries.length > 4
    ? ` e mais ${impact.entries.length - 4}` : '';
  const milestones = impact.milestoneIds.length
    ? ` Inclui ${plural(impact.milestoneIds.length, 'marco', 'marcos')}.`
    : '';
  return `Se "${impact.origin.label}" atrasar, `
    + `${plural(impact.entries.length, 'item espera', 'itens esperam')} por ele: `
    + `${names}${rest}.${milestones}`;
}

/** Frase da simulação de atraso, com o efeito no fim quando calculável. */
export function simulationSentence(
  simulation: SimulationResult, targetLabel: string, days: number,
): string {
  if (!simulation.ok && simulation.error) return simulation.error;
  const affected = simulation.affected.length;
  if (simulation.deltaDays !== null
    && simulation.durationBefore !== null
    && simulation.durationAfter !== null) {
    if (simulation.deltaDays === 0) {
      return `Se "${targetLabel}" atrasar ${plural(days, 'dia', 'dias')}, `
        + 'o fim não atrasa: há folga no caminho. '
        + `${plural(affected, 'item é afetado', 'itens são afetados')} no caminho.`;
    }
    return `Se "${targetLabel}" atrasar ${plural(days, 'dia', 'dias')}, `
      + `a sequência que não pode atrasar passa de ${simulation.durationBefore} `
      + `para ${simulation.durationAfter} dias `
      + `(+${simulation.deltaDays}). `
      + `${plural(affected, 'item atrasa junto', 'itens atrasam junto')}.`;
  }
  return `Se "${targetLabel}" atrasar ${plural(days, 'dia', 'dias')}, `
    + `${plural(affected, 'item espera', 'itens esperam')} por ele. `
    + 'O efeito no fim não é estimável sem datas e dependências completas.';
}
