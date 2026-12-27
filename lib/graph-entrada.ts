// Entrada e interação do grafo (OR7: separado de lib/graph.ts):
// histórico, clusters, presets de pergunta, estado na URL, busca
// agrupada, hover e escopo da visualização salva.

import { fmtDate } from './format';
import { normalizeText } from './projects';
import { type GraphEntityType, type RelationType } from './types';
import { ENTITY_COLORS, ENTITY_LABELS, Graph, GraphEdge, GraphNode, HasPermission, MapScopeKind, RELATION_LABELS, fmtDay, nodeId, parseNodeId, plural } from './graph-base';
import { degreeMap, dependencies, indexGraph } from './graph-montagem';
import { criticalPathSentence, sortAnswerNodes } from './graph-espera';
import { Bottleneck, CpmResult, EMPTY_GRAPH_FILTERS, FocusDirection, GRAPH_VIEW_LABELS, GraphFilters, GraphViewMode, SimulationScenario, applyGraphFilters, bottleneckRadar, impactAnalysis } from './graph-analise';
import { NodePosition } from './graph-layout';

export interface LayoutSnapshot {
  positions: Record<string, NodePosition>;
  pinned: string[];
}

export class LayoutHistory {
  private past: LayoutSnapshot[] = [];
  private future: LayoutSnapshot[] = [];
  private current: LayoutSnapshot;

  constructor(initial: LayoutSnapshot) {
    this.current = initial;
  }

  get snapshot(): LayoutSnapshot {
    return this.current;
  }

  /** Reinicia o histórico (primeiro layout, visualização salva aplicada). */
  reset(snapshot: LayoutSnapshot): LayoutSnapshot {
    this.past = [];
    this.future = [];
    this.current = snapshot;
    return this.current;
  }

  get canUndo(): boolean { return this.past.length > 0; }
  get canRedo(): boolean { return this.future.length > 0; }

  push(next: LayoutSnapshot): LayoutSnapshot {
    this.past.push(this.current);
    if (this.past.length > 60) this.past.shift();
    this.future = [];
    this.current = next;
    return this.current;
  }

  undo(): LayoutSnapshot {
    const previous = this.past.pop();
    if (!previous) return this.current;
    this.future.push(this.current);
    this.current = previous;
    return this.current;
  }

  redo(): LayoutSnapshot {
    const next = this.future.pop();
    if (!next) return this.current;
    this.past.push(this.current);
    this.current = next;
    return this.current;
  }
}

// ---------------------------------------------------------------------------
// M1+M2+M3 (revisão 2026-12-23) — navegação, estética e função.
// Lógica pura: clusters por subsistema, membros agrupados, entrada leve,
// presets de pergunta, estado na URL, hierarquia/LOD, busca agrupada,
// histórico de seleção, aresta curva e mini-cartão de hover. A tela
// (components/modules/mapa-dependencias.tsx) só renderiza/interage.
// ---------------------------------------------------------------------------

export const GRAPH_VIEW_META: Record<GraphViewMode, {
  short: string; description: string; icon: string;
}> = {
  global: { short: 'Ver tudo', icon: 'Network', description: 'Tudo que você pode ver, sem recorte' },
  hierarquica: { short: 'Do carro à tarefa', icon: 'ListTree', description: 'Protótipo, subsistemas, projetos e tarefas em camadas' },
  organica: { short: 'Espalhado', icon: 'Sparkles', description: 'Mais respiro entre os itens' },
  radial: { short: 'Ao redor do foco', icon: 'Crosshair', description: 'Anéis pela distância do item em foco' },
  fluxo: { short: 'Quem espera quem', icon: 'Workflow', description: 'A seta aponta para quem espera' },
  subsistema: { short: 'Por subsistema', icon: 'Cog', description: 'Um agrupamento por subsistema' },
  bloqueios: { short: 'Travando agora', icon: 'AlertTriangle', description: 'Bloqueados, quem trava e quem é afetado' },
  'caminho-critico': { short: 'Não pode atrasar', icon: 'Route', description: 'Sequência sem folga, calculada das datas e dependências' },
};

/** Protótipo ativo = não aposentado/arquivado/concluído (status livre do
 *  cadastro; na dúvida, o primeiro protótipo visível). */
export function activePrototypeNode(graph: Graph): GraphNode | null {
  const protos = graph.nodes.filter((n) => n.type === 'prototipo');
  return protos.find((n) => /constru|andamento|ativo/i.test(n.status))
    ?? protos.find((n) => !/aposent|arquiv|conclu/i.test(n.status))
    ?? null;
}

export interface GraphEntry {
  kind: 'pergunta' | 'vazio';
  /** Pergunta pronta que a aba responde ao abrir. */
  questionId: GraphPresetId;
  viewMode: GraphViewMode;
  focusId: string | null;
  /** Protótipo atual do recorte padrão, quando existe. */
  prototypeId: string | null;
  explanation: string;
}

/**
 * Entrada da aba (MP1): abre respondendo "O que está travando o carro?"
 * em lista, com o desenho do protótipo atual só de espera e bloqueio
 * como apoio. Ver tudo nunca é a tela inicial, nem com o cadastro vazio.
 */
export function initialGraphEntry(graph: Graph): GraphEntry {
  const proto = activePrototypeNode(graph);
  const blocked = graph.nodes.filter((n) => n.blocked
    && (!proto || n.prototypeId === proto.entityId)).length;
  if (graph.nodes.length === 0) {
    return {
      kind: 'vazio', questionId: 'bloqueando-carro', viewMode: 'fluxo',
      focusId: null, prototypeId: null,
      explanation: 'Nada cadastrado para responder ainda. '
        + 'A pergunta fica aqui para quando houver cadastro.',
    };
  }
  return {
    kind: 'pergunta', questionId: 'bloqueando-carro',
    viewMode: blocked > 0 ? 'bloqueios' : 'fluxo',
    focusId: null, prototypeId: proto?.entityId ?? null,
    explanation: blocked > 0
      ? `${plural(blocked, 'item travado', 'itens travados')}`
        + `${proto ? ` em "${proto.label}"` : ''}: resposta em lista, desenho depois.`
      : `Nada travado${proto ? ` em "${proto.label}"` : ''} no cadastro visível. `
        + 'O desenho mostra só quem espera quem.',
  };
}

export interface GraphCluster {
  key: string;
  label: string;
  nodeIds: string[];
  count: number;
  blockedCount: number;
  overdueCount: number;
  expanded: boolean;
}

function clusterKeyOf(node: GraphNode): string {
  if (node.type === 'subsistema') return node.entityId;
  return node.subsystemId ?? 'geral';
}

function remapEdges(graph: Graph, mapId: (id: string) => string): GraphEdge[] {
  const seen = new Set<string>();
  const out: GraphEdge[] = [];
  for (const e of graph.edges) {
    const source = mapId(e.source);
    const target = mapId(e.target);
    if (source === target) continue;
    const key = `${source}|${target}|${e.type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...e, id: `e:${key}`, source, target });
  }
  return out;
}

/**
 * Clusters recolhíveis por subsistema (M1.3), substituindo o corte
 * invisível de 120 nós: cluster recolhido vira UM nó sintético com a
 * contagem (e bloqueados/atrasados) — nenhum nó some sem explicação.
 * `keepIds` (foco/selecionado/busca) nunca é escondido pelo cluster.
 * Grupo de 1 nó não vira cluster.
 */
export function clusterGraph(
  graph: Graph, expandedKeys: Set<string>,
  subsystemName: (id: string | null) => string,
  opts: { keepIds?: Set<string> } = {},
): { graph: Graph; clusters: GraphCluster[]; hiddenCount: number } {
  const groups = new Map<string, GraphNode[]>();
  for (const node of graph.nodes) {
    const key = clusterKeyOf(node);
    groups.set(key, [...(groups.get(key) ?? []), node]);
  }
  const clusters: GraphCluster[] = [];
  const nodes: GraphNode[] = [];
  const remap = new Map<string, string>();
  let hiddenCount = 0;
  for (const [key, members] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const kept = members.filter((n) => opts.keepIds?.has(n.id));
    const collapsible = members.filter((n) => !opts.keepIds?.has(n.id));
    const expanded = expandedKeys.has(key) || collapsible.length <= 1;
    const label = key === 'geral' ? 'Geral (sem subsistema)' : subsystemName(key);
    clusters.push({
      key, label, nodeIds: members.map((n) => n.id), count: members.length,
      blockedCount: members.filter((n) => n.blocked).length,
      overdueCount: members.filter((n) => n.overdue).length,
      expanded,
    });
    nodes.push(...kept);
    if (expanded) {
      nodes.push(...collapsible);
    } else {
      hiddenCount += collapsible.length;
      const clusterId = `cluster:${key}`;
      const subNode = members.find((n) => n.type === 'subsistema');
      for (const n of collapsible) remap.set(n.id, clusterId);
      nodes.push({
        id: clusterId, type: 'subsistema', entityId: key,
        label: `${label} · ${collapsible.length} itens`,
        status: 'Recolhido',
        subtitle: `${collapsible.length} de ${members.length} recolhidos`
          + (clusters[clusters.length - 1].blockedCount
            ? ` · ${clusters[clusters.length - 1].blockedCount} bloqueados` : ''),
        color: subNode?.color ?? ENTITY_COLORS.subsistema,
        icon: 'Cog', href: subNode?.href ?? '/engenharia?aba=mapa-dependencias',
        subsystemId: key === 'geral' ? null : key,
        subsystemIds: key === 'geral' ? [] : [key],
        prototypeId: null, projectId: null, priority: null, assigneeIds: [],
        startsAt: null, dueAt: null,
        overdue: collapsible.some((n) => n.overdue),
        blocked: collapsible.some((n) => n.blocked),
        critical: collapsible.some((n) => n.critical),
        demo: collapsible.some((n) => n.demo),
        clusterKey: key, clusterCount: collapsible.length,
        createdAt: null,
        details: [
          { label: 'Itens recolhidos', value: String(collapsible.length) },
          { label: 'Bloqueados', value: String(collapsible.filter((n) => n.blocked).length) },
          { label: 'Em atraso', value: String(collapsible.filter((n) => n.overdue).length) },
        ],
      });
    }
  }
  return {
    clusters, hiddenCount,
    graph: { nodes, edges: remapEdges(graph, (id) => remap.get(id) ?? id) },
  };
}

/**
 * Membros agrupados por padrão (M3.16): um nó sintético por subsistema
 * ("Membros · N") em vez de dezenas de nós de membro. `keepIds` (busca,
 * responsável filtrado, selecionado) fica visível individualmente.
 */
export function groupMembers(
  graph: Graph, grouped: boolean,
  subsystemName: (id: string | null) => string,
  opts: { keepIds?: Set<string> } = {},
): { graph: Graph; hiddenCount: number } {
  if (!grouped) return { graph, hiddenCount: 0 };
  const members = graph.nodes.filter(
    (n) => n.type === 'membro' && !n.memberGroupKey && !opts.keepIds?.has(n.id));
  if (members.length <= 1) return { graph, hiddenCount: 0 };
  const groups = new Map<string, GraphNode[]>();
  for (const m of members) {
    const key = m.subsystemId ?? 'geral';
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  const remap = new Map<string, string>();
  const synthetic: GraphNode[] = [];
  let hiddenCount = 0;
  for (const [key, list] of groups) {
    if (list.length <= 1) continue;
    const groupId = `membros:${key}`;
    hiddenCount += list.length;
    for (const m of list) remap.set(m.id, groupId);
    const label = key === 'geral' ? 'Geral' : subsystemName(key);
    synthetic.push({
      id: groupId, type: 'membro', entityId: key,
      label: `Membros de ${label} · ${list.length}`,
      status: 'Agrupados',
      subtitle: `${list.length} membros agrupados`,
      color: ENTITY_COLORS.membro, icon: 'Users', href: '/equipe?aba=membros',
      subsystemId: key === 'geral' ? null : key,
      subsystemIds: key === 'geral' ? [] : [key],
      prototypeId: null, projectId: null, priority: null, assigneeIds: [],
      startsAt: null, dueAt: null, overdue: false, blocked: false,
      critical: false, demo: list.some((n) => n.demo),
      memberGroupKey: key, clusterCount: list.length, createdAt: null,
      details: [{ label: 'Membros agrupados', value: list.map((n) => n.label).join(', ') }],
    });
  }
  if (!synthetic.length) return { graph, hiddenCount: 0 };
  return {
    hiddenCount,
    graph: {
      nodes: [...graph.nodes.filter((n) => !remap.has(n.id)), ...synthetic],
      edges: remapEdges(graph, (id) => remap.get(id) ?? id),
    },
  };
}

// ---- Presets de pergunta (M3.13) -------------------------------------------

export type GraphPresetId =
  | 'bloqueando-carro' | 'vence-semana' | 'sobrecarregado'
  | 'bloqueia-proximo-marco' | 'caminho-critico-prototipo'
  | 'gargalos-subsistema' | 'impacto-atrasar-5d'
  | 'critico-sem-responsavel';

/**
 * Perguntas prontas — só entra pergunta respondível com o cadastro real
 * VISÍVEL para quem pergunta (o preset roda sobre o grafo já filtrado por
 * permissão; registro restrito não aparece nem na resposta). Sem dado
 * para responder, a resposta declara isso em vez de inventar.
 */
export const GRAPH_PRESETS: { id: GraphPresetId; label: string; hint: string }[] = [
  { id: 'bloqueando-carro', label: 'O que está travando o carro?', hint: 'Bloqueados do protótipo atual, em lista, com quem trava cada um' },
  { id: 'bloqueia-proximo-marco', label: 'O que trava o próximo marco?', hint: 'Quem precisa terminar antes do próximo marco' },
  { id: 'caminho-critico-prototipo', label: 'Qual sequência não pode atrasar?', hint: 'Sequência sem folga do protótipo atual, com o que ficou fora do cálculo' },
  { id: 'gargalos-subsistema', label: 'Quem trava quem?', hint: 'Quem mais segura os outros, por subsistema. Pontuação do cadastro, não é previsão' },
  { id: 'impacto-atrasar-5d', label: 'Se atrasar 5 dias, o que atrasa junto?', hint: 'Simulação isolada: nada é aplicado ao cadastro' },
  { id: 'critico-sem-responsavel', label: 'Crítico sem responsável?', hint: 'Itens da sequência que não pode atrasar e estão sem responsável' },
  { id: 'vence-semana', label: 'O que vence esta semana?', hint: 'Prazo em até 7 dias, ainda aberto' },
  { id: 'sobrecarregado', label: 'Quem está sobrecarregado?', hint: 'Carga das tarefas abertas; não é avaliação de desempenho' },
];

export interface MemberLoad {
  node: GraphNode;
  openTasks: number;
  blockedTasks: number;
  overdueTasks: number;
  score: number;
}

/** Carga DERIVADA do cadastro (rotulada como tal): tarefas abertas sob
 *  responsabilidade do membro, com peso para bloqueadas/atrasadas. */
export function memberLoad(graph: Graph): MemberLoad[] {
  const byId = indexGraph(graph);
  return graph.nodes
    .filter((n) => n.type === 'membro' && !n.memberGroupKey)
    .map((node) => {
      const tasks = graph.edges
        .filter((e) => e.source === node.id && e.type === 'RESPONSAVEL_POR')
        .map((e) => byId.get(e.target))
        .filter((n): n is GraphNode => n !== undefined
          && (n.type === 'tarefa' || n.type === 'marco')
          && n.status !== 'Concluído');
      const blockedTasks = tasks.filter((t) => t.blocked).length;
      const overdueTasks = tasks.filter((t) => t.overdue).length;
      return {
        node, openTasks: tasks.length, blockedTasks, overdueTasks,
        score: tasks.length + blockedTasks * 2 + overdueTasks * 2,
      };
    })
    .sort((a, b) => b.score - a.score || b.openTasks - a.openTasks
      || a.node.label.localeCompare(b.node.label));
}

export interface GraphPresetResult {
  viewMode: GraphViewMode;
  filters: GraphFilters;
  focusId: string | null;
  focusDirection?: FocusDirection;
  focusDepth?: number;
  bottomTab: 'radar' | 'impacto' | 'whatif' | 'cpm';
  expandAllClusters: boolean;
  membersGrouped: boolean;
  selectedId?: string | null;
  explanation: string;
  /** Resposta curta derivada do grafo visível (linhas p/ a tela listar). */
  answer: string[];
  /** Itens da resposta, em lista clicável antes do desenho (MP1). */
  answerNodes: GraphNode[];
  /** Estrutura óbvia entra no desenho só quando a pergunta pede. */
  showStructure: boolean;
  /** Impacto a rodar ao aplicar (origem + direção). */
  impact?: { originId: string; direction: 'downstream' | 'upstream' | 'ambos' };
  /** Simulação What If? a rodar ao aplicar (isolada, sem gravar). */
  simulation?: SimulationScenario;
  load?: MemberLoad[];
}

export interface GraphPresetOptions {
  /** CPM já calculado sobre tarefas visíveis (presets de caminho crítico). */
  cpm?: CpmResult;
  /** Nó selecionado na tela (preset "e se atrasar?"). */
  selectedId?: string | null;
  now?: number;
  subsystemName?: (id: string | null) => string;
}

/** Próximo marco = marco aberto de prazo mais próximo (vencido conta:
 *  é o mais urgente). Sem prazo cadastrado, não é "próximo" estimável. */
export function nextMilestoneNode(
  graph: Graph,
): GraphNode | null {
  const open = graph.nodes.filter((n) => n.type === 'marco'
    && n.status !== 'Concluído' && n.dueAt
    && !Number.isNaN(new Date(n.dueAt).getTime()));
  if (!open.length) return null;
  return [...open].sort((a, b) =>
    new Date(a.dueAt as string).getTime() - new Date(b.dueAt as string).getTime()
    || a.label.localeCompare(b.label))[0];
}

export interface SubsystemBottlenecks {
  subsystemId: string | null;
  label: string;
  items: Bottleneck[];
  topScore: number;
}

/** Radar agrupado por subsistema do nó (sem subsistema = "Geral"). */
export function bottlenecksBySubsystem(
  graph: Graph,
  subsystemName: (id: string | null) => string = () => 'Geral',
  limit = 24,
): SubsystemBottlenecks[] {
  const groups = new Map<string, SubsystemBottlenecks>();
  for (const item of bottleneckRadar(graph, limit)) {
    const id = item.node.type === 'subsistema'
      ? item.node.entityId : item.node.subsystemId;
    const key = id ?? 'geral';
    const label = id
      ? (graph.nodes.find((n) => n.type === 'subsistema' && n.entityId === id)?.label
        ?? subsystemName(id))
      : 'Geral (sem subsistema)';
    const group = groups.get(key) ?? {
      subsystemId: id, label, items: [], topScore: 0,
    };
    group.items.push(item);
    group.topScore = Math.max(group.topScore, item.score);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.topScore - a.topScore
    || a.label.localeCompare(b.label));
}

const fmtDue = (node: GraphNode) => (node.dueAt
  ? `prazo ${fmtDate(node.dueAt)}`
  : 'sem prazo cadastrado');

export function applyGraphPreset(
  preset: GraphPresetId, graph: Graph, opts: GraphPresetOptions = {},
): GraphPresetResult {
  const now = opts.now ?? Date.now();
  const byId = indexGraph(graph);
  if (preset === 'bloqueando-carro') {
    const proto = activePrototypeNode(graph);
    const blocked = graph.nodes.filter((n) => n.blocked
      && (!proto || n.prototypeId === proto.entityId));
    return {
      viewMode: 'bloqueios', focusId: null, bottomTab: 'radar',
      expandAllClusters: true, membersGrouped: true,
      filters: {
        ...EMPTY_GRAPH_FILTERS,
        prototypeId: proto?.entityId ?? '',
      },
      explanation: proto
        ? `Travando "${proto.label}" agora, em lista. Desenho depois.`
        : 'Travando agora, em lista. Desenho depois.',
      answer: blocked.length
        ? sortAnswerNodes(blocked).slice(0, 6).map((n) =>
          `${n.label}: bloqueado (${fmtDue(n)})`)
        : ['Nada travado visível neste recorte. Se algo trava e não '
          + 'aparece, a dependência não foi cadastrada.'],
      answerNodes: sortAnswerNodes(blocked),
      showStructure: false,
    };
  }
  if (preset === 'bloqueia-proximo-marco') {
    const marco = nextMilestoneNode(graph);
    if (!marco) {
      return {
        viewMode: 'fluxo', focusId: null, bottomTab: 'radar',
        expandAllClusters: true, membersGrouped: true,
        filters: { ...EMPTY_GRAPH_FILTERS, entityTypes: ['marco'] },
        explanation: 'Sem marco aberto com prazo visível.',
        answer: ['Cadastre prazo nos marcos e tente de novo.'],
        answerNodes: [], showStructure: false,
      };
    }
    const upstream = impactAnalysis(graph, marco.id, { direction: 'upstream' });
    const blockers = upstream.entries.filter((e) =>
      (e.node.type === 'tarefa' || e.node.type === 'marco')
      && e.node.status !== 'Concluído');
    const direct = dependencies(graph, marco.id)
      .filter((n) => n.status !== 'Concluído');
    return {
      viewMode: 'fluxo', focusId: marco.id, focusDirection: 'predecessores',
      focusDepth: Infinity, selectedId: marco.id, bottomTab: 'impacto',
      expandAllClusters: true, membersGrouped: true,
      filters: { ...EMPTY_GRAPH_FILTERS },
      impact: { originId: marco.id, direction: 'upstream' },
      explanation: `Próximo marco: "${marco.label}" (${fmtDue(marco)}${marco.overdue ? ', em atraso' : ''}).`,
      answer: blockers.length
        ? [
          `${plural(direct.length, 'predecessora direta aberta', 'predecessoras diretas abertas')}; ${plural(blockers.length, 'item aberto', 'itens abertos')} a montante.`,
          ...blockers.slice(0, 6).map((e) =>
            `${e.node.label}: ${e.node.status}${e.node.blocked ? ', bloqueado' : ''}${e.node.overdue ? ', em atraso' : ''} (${fmtDue(e.node)})`),
        ]
        : [`Nada aberto travando "${marco.label}" no cadastro visível.`],
      answerNodes: sortAnswerNodes(blockers.map((e) => e.node)),
      showStructure: false,
    };
  }
  if (preset === 'caminho-critico-prototipo'
    || preset === 'critico-sem-responsavel') {
    const proto = activePrototypeNode(graph);
    const cpm = opts.cpm;
    const base: GraphPresetResult = {
      viewMode: 'caminho-critico', focusId: null, bottomTab: 'cpm',
      expandAllClusters: true, membersGrouped: true,
      filters: {
        ...EMPTY_GRAPH_FILTERS,
        prototypeId: preset === 'caminho-critico-prototipo'
          ? proto?.entityId ?? '' : '',
      },
      explanation: '',
      answer: [],
      answerNodes: [], showStructure: false,
    };
    if (!cpm || !cpm.ok) {
      return {
        ...base,
        explanation: 'Sequência que não pode atrasar ainda não calculável.',
        answer: [criticalPathSentence(
          cpm ?? { ok: false } as CpmResult, graph)],
        answerNodes: [],
      };
    }
    const pathLabels = cpm.pathIds
      .map((id) => byId.get(id)?.label).filter(Boolean) as string[];
    if (preset === 'caminho-critico-prototipo') {
      return {
        ...base,
        explanation: proto
          ? `Sequência que não pode atrasar em "${proto.label}".`
          : 'Sequência que não pode atrasar.',
        answer: [
          criticalPathSentence(cpm, graph),
          ...(cpm.excludedNonFs
            ? [`${plural(cpm.excludedNonFs, 'dependência', 'dependências')} de outro tipo fora do cálculo.`]
            : []),
          ...(cpm.missingDateTaskIds.length
            ? [`${plural(cpm.missingDateTaskIds.length, 'tarefa', 'tarefas')} sem início e prazo fora do cálculo, sem inventar duração.`]
            : []),
        ],
        answerNodes: cpm.pathIds
          .map((id) => byId.get(id))
          .filter((n): n is GraphNode => Boolean(n)),
      };
    }
    const unassignedCritical = cpm.entries
      .filter((e) => e.critical)
      .map((e) => byId.get(e.nodeId))
      .filter((n): n is GraphNode => Boolean(n)
        && n?.assigneeIds.length === 0 && n?.status !== 'Concluído');
    return {
      ...base,
      selectedId: unassignedCritical[0]?.id ?? null,
      explanation: unassignedCritical.length
        ? `${plural(unassignedCritical.length, 'item crítico', 'itens críticos')} sem responsável.`
        : 'Sequência que não pode atrasar toda com responsável.',
      answer: unassignedCritical.length
        ? unassignedCritical.slice(0, 8).map((n) =>
          `${n.label}: não pode atrasar e está sem responsável (${fmtDue(n)})`)
        : ['Toda a sequência visível tem responsável cadastrado.'],
      answerNodes: sortAnswerNodes(unassignedCritical),
    };
  }
  if (preset === 'gargalos-subsistema') {
    const groups = bottlenecksBySubsystem(graph, opts.subsystemName);
    const top = groups[0]?.items[0];
    return {
      viewMode: 'subsistema', focusId: null,
      selectedId: top?.node.id ?? null, bottomTab: 'radar',
      expandAllClusters: true, membersGrouped: true,
      filters: { ...EMPTY_GRAPH_FILTERS },
      explanation: 'Quem mais segura os outros, por subsistema. '
        + 'Pontuação do cadastro atual, não é previsão.',
      answer: groups.length
        ? groups.slice(0, 7).map((group) =>
          `${group.label}: quem mais trava é ${group.items[0].node.label} (${group.items[0].reasons[0]})`)
        : ['Ninguém segurando os outros acima do limiar neste cadastro.'],
      answerNodes: groups.flatMap((group) => group.items.map((i) => i.node)),
      showStructure: false,
    };
  }
  if (preset === 'impacto-atrasar-5d') {
    const selected = opts.selectedId ? byId.get(opts.selectedId) : undefined;
    const fallback = bottleneckRadar(graph)
      .map((item) => item.node)
      .find((n) => (n.type === 'tarefa' || n.type === 'marco'
        || n.type === 'compra') && n.status !== 'Concluído');
    const target = (selected && !selected.clusterKey
      && !selected.memberGroupKey) ? selected : fallback;
    if (!target) {
      return {
        viewMode: 'fluxo', focusId: null, bottomTab: 'whatif',
        expandAllClusters: true, membersGrouped: true,
        filters: { ...EMPTY_GRAPH_FILTERS },
        explanation: 'Sem item aberto visível para simular atraso.',
        answer: ['Sem alvo visível, nenhuma simulação foi rodada.'],
        answerNodes: [], showStructure: false,
      };
    }
    return {
      viewMode: 'fluxo', focusId: target.id, focusDirection: 'sucessores',
      focusDepth: 2, selectedId: target.id, bottomTab: 'whatif',
      expandAllClusters: true, membersGrouped: true,
      filters: { ...EMPTY_GRAPH_FILTERS },
      simulation: {
        kind: target.type === 'compra' ? 'compra_atrasada' : 'atraso',
        nodeId: target.id, days: 5,
      },
      explanation: `Simulação isolada: "${target.label}" atrasando 5 dias. Nada aplicado.`,
      answer: [`Alvo da simulação: ${target.label} (${ENTITY_LABELS[target.type]}, ${target.status}).`],
      answerNodes: [target], showStructure: false,
    };
  }
  if (preset === 'vence-semana') {
    const dueSoon = applyGraphFilters(
      graph, { ...EMPTY_GRAPH_FILTERS, dueWithinDays: 7 }, { now }).nodes;
    return {
      viewMode: 'fluxo', focusId: null, bottomTab: 'radar',
      expandAllClusters: true, membersGrouped: true,
      filters: { ...EMPTY_GRAPH_FILTERS, dueWithinDays: 7 },
      explanation: 'Abertos com prazo em até 7 dias.',
      answer: dueSoon.length
        ? [...dueSoon]
          .sort((a, b) => String(a.dueAt).localeCompare(String(b.dueAt)))
          .slice(0, 6)
          .map((n) => `${n.label}: ${fmtDue(n)}${n.overdue ? ' (em atraso)' : ''}`)
        : ['Nada vencendo em até 7 dias no cadastro visível.'],
      answerNodes: sortAnswerNodes(dueSoon), showStructure: false,
    };
  }
  const load = memberLoad(graph);
  return {
    viewMode: 'subsistema', focusId: null, selectedId: load[0]?.node.id ?? null,
    bottomTab: 'radar',
    expandAllClusters: true, membersGrouped: false,
    filters: { ...EMPTY_GRAPH_FILTERS, entityTypes: ['membro'] },
    explanation: 'Carga das tarefas abertas. Não é avaliação de desempenho.',
    answer: load.length && load[0].openTasks > 0
      ? load.filter((item) => item.openTasks > 0).slice(0, 5).map((item) =>
        `${item.node.label}: ${item.openTasks} abertas, ${item.blockedTasks} bloqueadas, ${item.overdueTasks} atrasadas`)
      : ['Nenhum membro visível com tarefa aberta sob responsabilidade.'],
    answerNodes: load.filter((item) => item.openTasks > 0)
      .map((item) => item.node),
    showStructure: true,
    load,
  };
}

// ---- Estado na URL compartilhável (M3.14) -----------------------------------

export interface MapUrlState {
  viewMode: GraphViewMode;
  filters: GraphFilters;
  focusId: string | null;
  focusDepth: number;
  focusDirection: FocusDirection;
  selectedId: string | null;
  zoom: number;
  expandedClusters: string[];
  membersGrouped: boolean;
  showAll: boolean;
  /** Estrutura óbvia visível no desenho (padrão: só espera e bloqueio). */
  showStructure?: boolean;
  /** Recorte de escopo da cadeia completa (seção embutida). */
  scope?: { kind: MapScopeKind; id: string } | null;
}

const FLAG_PARAMS: [keyof GraphFilters, string][] = [
  ['onlyOverdue', 'atrasadas'], ['onlyBlocked', 'bloqueadas'],
  ['onlyOverdueOrBlocked', 'atrasadas-ou-bloqueadas'],
  ['includeHistory', 'historico'],
  ['onlyCritical', 'criticas'], ['onlyUnassigned', 'sem-responsavel'],
  ['onlyIsolated', 'sem-conexoes'],
  ['onlyPendingPurchases', 'compras-pendentes'],
  ['onlyLowStock', 'estoque-baixo'],
];

/** Codifica o estado exato do mapa em query params (link compartilhável).
 *  `foco` mantém compatibilidade com o atalho "Ver no mapa". */
export function encodeMapUrlState(state: MapUrlState): URLSearchParams {
  const params = new URLSearchParams();
  params.set('aba', 'mapa-dependencias');
  params.set('visao', state.viewMode);
  const f = state.filters;
  if (f.q.trim()) params.set('q', f.q.trim());
  if (f.prototypeId) params.set('proto', f.prototypeId);
  if (f.subsystemId) params.set('sub', f.subsystemId);
  if (f.projectId) params.set('proj', f.projectId);
  if (f.entityTypes.length) params.set('tipos', f.entityTypes.join(','));
  if (f.relationTypes.length) params.set('rel', f.relationTypes.join(','));
  if (f.status) params.set('status', f.status);
  if (f.priority) params.set('prio', f.priority);
  if (f.assigneeId) params.set('resp', f.assigneeId);
  const flags = FLAG_PARAMS.filter(([key]) => f[key]).map(([, name]) => name);
  if (flags.length) params.set('flags', flags.join(','));
  if (f.dueWithinDays > 0) params.set('vence', String(f.dueWithinDays));
  if (state.focusId) params.set('foco', state.focusId);
  if (state.focusDepth !== 2) {
    params.set('prof', state.focusDepth === Infinity ? 'todos' : String(state.focusDepth));
  }
  if (state.focusDirection !== 'ambos') params.set('dir', state.focusDirection);
  if (state.selectedId) params.set('sel', state.selectedId);
  params.set('zoom', state.zoom.toFixed(2));
  if (state.expandedClusters.length) {
    params.set('clusters', state.expandedClusters.join(','));
  }
  if (!state.membersGrouped) params.set('membros', 'expandidos');
  if (state.showAll) params.set('tudo', '1');
  if (state.showStructure) params.set('estrutura', '1');
  if (state.scope) params.set('escopo', nodeId(state.scope.kind, state.scope.id));
  return params;
}

export function decodeMapUrlState(params: URLSearchParams): Partial<MapUrlState> {
  const out: Partial<MapUrlState> = {};
  const visao = params.get('visao');
  if (visao && visao in GRAPH_VIEW_LABELS) out.viewMode = visao as GraphViewMode;
  const filters: GraphFilters = { ...EMPTY_GRAPH_FILTERS };
  let hasFilters = false;
  const take = (name: string, apply: (value: string) => void) => {
    const value = params.get(name);
    if (value) { apply(value); hasFilters = true; }
  };
  take('q', (v) => { filters.q = v; });
  take('proto', (v) => { filters.prototypeId = v; });
  take('sub', (v) => { filters.subsystemId = v; });
  take('proj', (v) => { filters.projectId = v; });
  take('tipos', (v) => {
    filters.entityTypes = v.split(',')
      .filter((t): t is GraphEntityType => t in ENTITY_LABELS);
  });
  take('rel', (v) => {
    filters.relationTypes = v.split(',')
      .filter((t): t is RelationType => t in RELATION_LABELS);
  });
  take('status', (v) => { filters.status = v; });
  take('prio', (v) => {
    if (['critica', 'alta', 'media', 'baixa'].includes(v)) {
      filters.priority = v as GraphFilters['priority'];
    }
  });
  take('resp', (v) => { filters.assigneeId = v; });
  take('flags', (v) => {
    const names = new Set(v.split(','));
    for (const [key, name] of FLAG_PARAMS) {
      if (names.has(name)) (filters as unknown as Record<string, unknown>)[key] = true;
    }
  });
  take('vence', (v) => {
    const days = Number(v);
    if (Number.isFinite(days) && days > 0 && days <= 365) filters.dueWithinDays = days;
  });
  if (hasFilters) out.filters = filters;
  const foco = params.get('foco');
  if (foco) out.focusId = foco;
  const prof = params.get('prof');
  if (prof === 'todos') out.focusDepth = Infinity;
  else if (prof && [1, 2, 3].includes(Number(prof))) out.focusDepth = Number(prof);
  const dir = params.get('dir');
  if (dir === 'predecessores' || dir === 'sucessores' || dir === 'ambos') {
    out.focusDirection = dir;
  }
  const sel = params.get('sel');
  if (sel) out.selectedId = sel;
  const zoom = Number(params.get('zoom'));
  if (Number.isFinite(zoom) && zoom > 0) {
    out.zoom = Math.min(2.5, Math.max(0.12, zoom));
  }
  const clusters = params.get('clusters');
  if (clusters) out.expandedClusters = clusters.split(',').filter(Boolean);
  if (params.get('membros') === 'expandidos') out.membersGrouped = false;
  if (params.get('tudo') === '1') out.showAll = true;
  if (params.get('estrutura') === '1') out.showStructure = true;
  const escopo = parseNodeId(params.get('escopo') ?? '');
  if (escopo && (escopo.type === 'prototipo'
    || escopo.type === 'subsistema' || escopo.type === 'projeto')) {
    out.scope = { kind: escopo.type, id: escopo.entityId };
  }
  return out;
}

/** O link traz estado do mapa (além da aba)? Decide entrada leve × link. */
export function hasMapUrlState(params: URLSearchParams): boolean {
  return ['visao', 'foco', 'escopo', 'sel', 'q', 'proto', 'sub', 'proj',
    'tipos', 'rel', 'status', 'prio', 'resp', 'flags', 'vence', 'tudo',
    'estrutura']
    .some((name) => params.has(name));
}

// ---- Hierarquia visual e LOD (M2.7) ------------------------------------------

export interface NodeHierarchy {
  /** Multiplicador de largura do cartão (0,82–1,28). */
  scale: number;
  tier: 'destaque' | 'normal' | 'discreto';
}

export function nodeHierarchy(
  node: GraphNode, degree: number, criticalIds: Set<string> = new Set(),
): NodeHierarchy {
  let score = Math.min(10, degree);
  if (node.type === 'prototipo' || node.type === 'marco') score += 5;
  if (node.type === 'subsistema' && !node.clusterKey) score += 3;
  if (node.clusterKey || node.memberGroupKey) score += 4;
  if (node.blocked) score += 5;
  if (node.critical || criticalIds.has(node.id)) score += 4;
  if (node.overdue) score += 2;
  if (score >= 12) return { scale: 1.28, tier: 'destaque' };
  if (score >= 6) return { scale: 1.08, tier: 'normal' };
  if (score <= 1) return { scale: 0.82, tier: 'discreto' };
  return { scale: 0.95, tier: 'normal' };
}

export type LodLevel = 'icone' | 'compacto' | 'detalhado';

/** LOD de rótulo por zoom: longe = ícone + nome curto; perto = detalhado. */
export function lodForZoom(zoom: number, detailedToggle = false): LodLevel {
  if (detailedToggle || zoom > 1.15) return 'detalhado';
  if (zoom < 0.42) return 'icone';
  return 'compacto';
}

export function showEdgeLabel(zoom: number, selected: boolean, toggle = true): boolean {
  return selected || (toggle && zoom >= 0.55);
}

// ---- Busca agrupada (Ctrl+K, M1.5) --------------------------------------------

export interface SearchGroup {
  type: GraphEntityType;
  label: string;
  nodes: GraphNode[];
}

/** Busca sobre o grafo JÁ filtrado por permissão, agrupada por tipo. */
export function searchGrouped(
  graph: Graph, query: string, limitPerGroup = 6,
): SearchGroup[] {
  const q = normalizeText(query.trim());
  if (!q) return [];
  const groups = new Map<GraphEntityType, GraphNode[]>();
  for (const node of graph.nodes) {
    if (node.clusterKey || node.memberGroupKey) continue;
    const haystack = normalizeText(
      `${node.label} ${ENTITY_LABELS[node.type]} ${node.status} ${node.subtitle}`);
    if (!haystack.includes(q)) continue;
    groups.set(node.type, [...(groups.get(node.type) ?? []), node]);
  }
  return [...groups.entries()]
    .map(([type, nodes]) => ({
      type, label: ENTITY_LABELS[type],
      nodes: [...nodes].sort((a, b) => a.label.localeCompare(b.label))
        .slice(0, limitPerGroup),
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

// ---- Histórico de seleção / breadcrumb (M1.4) ----------------------------------

export class SelectionHistory {
  private stack: string[] = [];
  private index = -1;

  get current(): string | null {
    return this.index >= 0 ? this.stack[this.index] : null;
  }

  /** Caminho percorrido até o atual (breadcrumb). */
  get breadcrumb(): string[] {
    return this.stack.slice(0, this.index + 1);
  }

  get canBack(): boolean { return this.index > 0; }
  get canForward(): boolean { return this.index < this.stack.length - 1; }

  push(id: string): string {
    if (this.current === id) return id;
    this.stack = this.stack.slice(0, this.index + 1);
    this.stack.push(id);
    if (this.stack.length > 40) this.stack.shift();
    this.index = this.stack.length - 1;
    return id;
  }

  back(): string | null {
    if (!this.canBack) return this.current;
    this.index -= 1;
    return this.current;
  }

  forward(): string | null {
    if (!this.canForward) return this.current;
    this.index += 1;
    return this.current;
  }

  jumpTo(id: string): string | null {
    const at = this.stack.indexOf(id);
    if (at < 0) return this.push(id);
    this.index = at;
    return this.current;
  }
}

// ---- Aresta curva e mini-cartão (M2.8/M2.11) ------------------------------------

/** Curva cúbica suave entre dois nós + ponto médio p/ rótulo. A curvatura
 *  é proporcional à distância (teto), sempre para o mesmo lado. */
export function edgePath(
  a: NodePosition, b: NodePosition,
): { d: string; midX: number; midY: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.max(1, Math.hypot(dx, dy));
  const bend = Math.min(46, dist * 0.14);
  const nx = -dy / dist;
  const ny = dx / dist;
  const c1 = { x: a.x + dx * 0.33 + nx * bend, y: a.y + dy * 0.33 + ny * bend };
  const c2 = { x: a.x + dx * 0.67 + nx * bend, y: a.y + dy * 0.67 + ny * bend };
  return {
    d: `M ${a.x} ${a.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${b.x} ${b.y}`,
    midX: (a.x + b.x) / 2 + nx * bend * 0.75,
    midY: (a.y + b.y) / 2 + ny * bend * 0.75,
  };
}

export interface HoverCard {
  title: string;
  typeLabel: string;
  status: string;
  dueLabel: string | null;
  assigneesLabel: string;
  connections: number;
  blocked: boolean;
  overdue: boolean;
}

export function hoverCard(
  graph: Graph, node: GraphNode, memberName: (id: string) => string,
): HoverCard {
  return {
    title: node.label,
    typeLabel: ENTITY_LABELS[node.type],
    status: node.status,
    dueLabel: node.dueAt ? fmtDay(node.dueAt) : null,
    assigneesLabel: node.assigneeIds.length
      ? node.assigneeIds.map(memberName).join(', ')
      : 'Sem responsável',
    connections: degreeMap(graph).get(node.id) ?? 0,
    blocked: node.blocked,
    overdue: node.overdue,
  };
}

// ---- Visualização salva: escopo pessoal × equipe (M3.14) ------------------------

export type GraphViewScope = 'pessoal' | 'equipe';

/** Espelho da RLS da migration 0011 para o demo: pessoal só o dono;
 *  equipe quem tem engineering.view lê; editar/excluir, só o dono. A
 *  config pode citar ids restritos — quem protege o dado é o grafo já
 *  filtrado por permissão (nó sem leitura não entra nem via view salva). */
export function canSeeGraphView(
  view: { owner_id?: string | null; scope?: GraphViewScope | null },
  userId: string | null | undefined, has: HasPermission,
): boolean {
  if (!view.owner_id || view.owner_id === userId) return true;
  return view.scope === 'equipe' && has('engineering.view');
}

export function canEditGraphView(
  view: { owner_id?: string | null },
  userId: string | null | undefined,
): boolean {
  return !view.owner_id || view.owner_id === userId;
}

/** Criar visualização da equipe exige engineering.manage (0011). */
export function canCreateTeamGraphView(has: HasPermission): boolean {
  return has('engineering.manage');
}
