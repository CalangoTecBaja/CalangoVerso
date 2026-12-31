// Montagem do grafo (OR7: separado de lib/graph.ts): nós e arestas
// reais com permissão aplicada antes, vizinhos e bloqueados.

import { derivedProjectStatus, PRIORITY_LABELS } from './projects';
import { subsystemLeadersOf } from './hierarquia';
import { visibleMembers } from './conta-oculta';
import { dependencyState, isTaskOverdue, subsystemColor } from './schedule';
import { TASK_STATUS_LABELS, type GraphEntityType, type HubData, type RelationType, type Task, type TaskDependency } from './types';
import { ENTITY_COLORS, ENTITY_ICONS, ENTITY_LABELS, Graph, GraphContext, GraphEdge, GraphNode, RELATION_CATEGORY, RELATION_LABELS, canViewEntityType, entityHref, fmtDay, isDemo, nodeId } from './graph-base';

export function getGraph(data: HubData, ctx: GraphContext): Graph {
  const now = ctx.now ?? Date.now();
  const { has } = ctx;
  const nodes: GraphNode[] = [];
  const byId = new Map<string, GraphNode>();
  const subById = new Map(data.subsystems.map((s) => [s.id, s]));
  // Nome/contagem de área sem permissão de leitura não entra no nó
  // visível: o mapa não é atalho para ler membro/subsistema/protótipo/
  // projeto que a pessoa não pode abrir no módulo.
  const canMembers = canViewEntityType('membro', has);
  const canSubsystems = canViewEntityType('subsistema', has);
  const canPrototypes = canViewEntityType('prototipo', has);
  const canProjects = canViewEntityType('projeto', has);
  // Conta oculta (0084) fora do mapa para os outros: sem nó, sem
  // nome e sem contagem. A própria pessoa continua no mapa dela.
  const teamMembers = visibleMembers(data.members, ctx.userId);
  const memberName = (id?: string | null) => (canMembers
    ? teamMembers.find((m) => m.id === id)?.full_name ?? '–'
    : '–');
  const assigneeLabel = (ids: string[]) => {
    if (!ids.length) return 'Sem responsável';
    return canMembers
      ? ids.map(memberName).join(', ')
      : `${ids.length} responsável(is) (sem permissão de membros)`;
  };
  const subName = (id?: string | null) => {
    if (!id) return 'Geral';
    return canSubsystems ? subById.get(id)?.name ?? '–' : '–';
  };
  const protoName = (id?: string | null) => (canPrototypes
    ? data.prototypes.find((p) => p.id === id)?.name ?? '–'
    : '–');
  const projectName = (id?: string | null) => (canProjects
    ? data.projects.find((p) => p.id === id)?.name ?? '–'
    : '–');

  const addNode = (node: GraphNode) => {
    if (byId.has(node.id)) return;
    byId.set(node.id, node);
    nodes.push(node);
  };
  const base = (
    type: GraphEntityType, entityId: string, label: string, status: string,
  ): GraphNode => ({
    id: nodeId(type, entityId), type, entityId, label, status,
    subtitle: ENTITY_LABELS[type], color: ENTITY_COLORS[type],
    icon: ENTITY_ICONS[type], href: entityHref(type, entityId),
    subsystemId: null, subsystemIds: [], prototypeId: null, projectId: null,
    priority: null, assigneeIds: [], startsAt: null, dueAt: null,
    overdue: false, blocked: false, critical: false, demo: isDemo(label),
    createdAt: null, details: [],
  });

  if (canViewEntityType('prototipo', has)) {
    for (const p of data.prototypes) {
      addNode({
        ...base('prototipo', p.id, p.name, p.status),
        prototypeId: p.id, startsAt: p.started_at ?? null, createdAt: p.created_at,
        subtitle: `Protótipo · ${p.status}`,
        details: [
          { label: 'Status', value: p.status },
          { label: 'Início', value: fmtDay(p.started_at) },
          ...(canProjects
            ? [{ label: 'Projetos ligados', value: String(data.projects.filter((x) => x.prototype_id === p.id).length) }]
            : []),
          ...(p.description ? [{ label: 'Descrição', value: p.description }] : []),
        ],
      });
    }
  }

  if (canViewEntityType('subsistema', has)) {
    for (const s of data.subsystems) {
      const open = data.tasks.filter((t) => t.subsystem_id === s.id && t.status !== 'concluido').length;
      const leaders = subsystemLeadersOf(s, teamMembers);
      addNode({
        ...base('subsistema', s.id, s.name, s.is_active ? 'Ativo' : 'Inativo'),
        color: subsystemColor(s), subsystemId: s.id, subsystemIds: [s.id],
        assigneeIds: leaders.map((m) => m.id),
        subtitle: canProjects
          ? `Subsistema · ${open} abertas`
          : 'Subsistema',
        details: [
          { label: 'Líder', value: leaders.length ? leaders.map((m) => memberName(m.id)).join(', ') : '–' },
          ...(canMembers
            ? [{ label: 'Membros ativos', value: String(teamMembers.filter((m) => m.status === 'ativo' && m.subsystem_ids.includes(s.id)).length) }]
            : []),
          ...(canProjects
            ? [{ label: 'Tarefas abertas', value: String(open) }]
            : []),
          ...(s.description ? [{ label: 'Descrição', value: s.description }] : []),
        ],
      });
    }
  }

  if (canViewEntityType('projeto', has)) {
    for (const p of data.projects) {
      const derived = derivedProjectStatus(p, data.tasks);
      const own = data.tasks.filter((t) => t.project_id === p.id);
      addNode({
        ...base('projeto', p.id, p.name, derived.status),
        color: p.subsystem_id ? subsystemColor(subById.get(p.subsystem_id)) : ENTITY_COLORS.projeto,
        subsystemId: p.subsystem_id ?? null,
        subsystemIds: p.subsystem_id ? [p.subsystem_id] : [],
        prototypeId: p.prototype_id ?? null, projectId: p.id,
        assigneeIds: p.owner_id ? [p.owner_id] : [],
        startsAt: p.starts_at ?? null, dueAt: p.ends_at ?? null,
        overdue: Boolean(p.ends_at && derived.status !== 'Concluído'
          && derived.status !== 'Arquivado' && new Date(p.ends_at).getTime() < now),
        subtitle: `Projeto · ${derived.status} · ${own.filter((t) => t.status === 'concluido').length}/${own.length} tarefas`,
        createdAt: p.created_at,
        details: [
          { label: 'Status', value: `${derived.status}${derived.manual ? ' (manual)' : ''}` },
          { label: 'Subsistema', value: subName(p.subsystem_id) },
          { label: 'Protótipo', value: protoName(p.prototype_id) },
          { label: 'Responsável', value: memberName(p.owner_id) },
          { label: 'Prazo', value: fmtDay(p.ends_at) },
        ],
      });
    }
  }

  if (canViewEntityType('tarefa', has)) {
    for (const t of data.tasks) {
      const type: GraphEntityType = t.is_milestone ? 'marco' : 'tarefa';
      const dep = dependencyState(t, data.tasks);
      const project = data.projects.find((p) => p.id === t.project_id);
      addNode({
        ...base(type, t.id, t.title, TASK_STATUS_LABELS[t.status]),
        color: t.subsystem_id
          ? subsystemColor(subById.get(t.subsystem_id))
          : ENTITY_COLORS[type],
        subsystemId: t.subsystem_id ?? null,
        subsystemIds: t.subsystem_id ? [t.subsystem_id] : [],
        prototypeId: project?.prototype_id ?? null,
        projectId: t.project_id ?? null,
        priority: t.priority, assigneeIds: [...t.assignee_ids],
        startsAt: t.starts_at ?? null, dueAt: t.due_at ?? null,
        overdue: isTaskOverdue(t, now),
        blocked: t.status !== 'concluido' && (dep.blocked || t.status === 'bloqueado'),
        critical: t.priority === 'critica',
        subtitle: `${ENTITY_LABELS[type]} · ${TASK_STATUS_LABELS[t.status]} · ${PRIORITY_LABELS[t.priority]}`,
        createdAt: t.created_at,
        details: [
          { label: 'Status', value: TASK_STATUS_LABELS[t.status] },
          { label: 'Prioridade', value: PRIORITY_LABELS[t.priority] },
          { label: 'Projeto', value: projectName(t.project_id) },
          { label: 'Subsistema', value: subName(t.subsystem_id) },
          { label: 'Responsáveis', value: assigneeLabel(t.assignee_ids) },
          { label: 'Início', value: fmtDay(t.starts_at) },
          { label: 'Prazo', value: fmtDay(t.due_at) },
          { label: 'Dependências', value: dep.total ? `${dep.pending.length} de ${dep.total} pendentes` : 'Nenhuma' },
        ],
      });
    }
  }

  if (canViewEntityType('item_estoque', has)) {
    for (const i of data.inventory_items) {
      if (!i.is_active) continue;
      const low = i.quantity <= i.min_quantity;
      addNode({
        ...base('item_estoque', i.id, i.name, low ? 'Abaixo do mínimo' : 'Em estoque'),
        subsystemId: i.subsystem_id ?? null,
        subsystemIds: i.subsystem_id ? [i.subsystem_id] : [],
        critical: i.quantity <= 0,
        subtitle: `Estoque · ${i.quantity} ${i.unit} · ${i.location}`,
        createdAt: i.created_at,
        details: [
          { label: 'Saldo', value: `${i.quantity} ${i.unit} (mínimo ${i.min_quantity})` },
          { label: 'Localização física', value: i.location },
          { label: 'Categoria', value: i.category },
          { label: 'Subsistema', value: subName(i.subsystem_id) },
          ...(i.sku ? [{ label: 'SKU', value: i.sku }] : []),
        ],
      });
    }
  }

  if (canViewEntityType('documento', has)) {
    for (const d of data.documents) {
      addNode({
        ...base('documento', d.id, d.title, d.status),
        subsystemId: d.subsystem_id ?? null,
        subsystemIds: d.subsystem_id ? [d.subsystem_id] : [],
        prototypeId: d.prototype_id ?? null, projectId: d.project_id ?? null,
        subtitle: `Documento · ${d.doc_type} · ${d.version} · ${d.status}`,
        createdAt: d.created_at,
        details: [
          { label: 'Tipo', value: d.doc_type },
          { label: 'Versão', value: d.version },
          { label: 'Status', value: d.status },
          { label: 'Subsistema', value: subName(d.subsystem_id) },
          { label: 'Projeto', value: projectName(d.project_id) },
        ],
      });
    }
  }

  // Compra: purchases.view/approve veem todas; quem só solicita vê as suas.
  const canSeeAllPurchases = canViewEntityType('compra', has);
  const canRequestPurchases = has('purchases.request');
  if (canSeeAllPurchases || canRequestPurchases) {
    for (const c of data.purchase_requests) {
      if (!canSeeAllPurchases && c.requested_by !== ctx.userId) continue;
      const project = data.projects.find((p) => p.id === c.project_id);
      addNode({
        ...base('compra', c.id, c.title, c.status),
        subsystemId: c.subsystem_id ?? null,
        subsystemIds: c.subsystem_id ? [c.subsystem_id] : [],
        prototypeId: project?.prototype_id ?? null,
        projectId: c.project_id ?? null,
        assigneeIds: c.requested_by ? [c.requested_by] : [],
        subtitle: `Compra · ${c.status.replaceAll('_', ' ')}`,
        createdAt: c.created_at,
        details: [
          { label: 'Status', value: c.status.replaceAll('_', ' ') },
          { label: 'Subsistema', value: subName(c.subsystem_id) },
          { label: 'Projeto', value: projectName(c.project_id) },
          { label: 'Solicitado por', value: memberName(c.requested_by) },
          // Valor estimado NÃO entra no nó/painel/exportação do mapa:
          // é dado financeiro e o mapa não precisa dele para dependência.
        ],
      });
    }
  }

  if (canViewEntityType('membro', has)) {
    for (const m of teamMembers) {
      if (m.status !== 'ativo') continue;
      const open = data.tasks.filter(
        (t) => t.assignee_ids.includes(m.id) && t.status !== 'concluido').length;
      addNode({
        ...base('membro', m.id, m.full_name, 'Ativo'),
        subsystemId: m.subsystem_ids[0] ?? null,
        subsystemIds: [...m.subsystem_ids],
        assigneeIds: [m.id],
        subtitle: canProjects
          ? `Membro · ${open} abertas`
          : 'Membro',
        createdAt: m.created_at,
        details: [
          { label: 'Subsistemas', value: m.subsystem_ids.map(subName).join(', ') || '–' },
          ...(canProjects
            ? [{ label: 'Tarefas abertas', value: String(open) }]
            : []),
          // E-mail/telefone NÃO entram no mapa (dado pessoal sem uso aqui).
        ],
      });
    }
  }

  if (canViewEntityType('competicao', has)) {
    for (const c of data.competitions) {
      addNode({
        ...base('competicao', c.id, c.name, c.status),
        startsAt: c.starts_at ?? null, dueAt: c.ends_at ?? c.starts_at ?? null,
        subtitle: `Competição · ${c.status}${c.location ? ` · ${c.location}` : ''}`,
        createdAt: c.created_at,
        details: [
          { label: 'Status', value: c.status },
          { label: 'Local', value: c.location ?? '–' },
          { label: 'Início', value: fmtDay(c.starts_at) },
          { label: 'Fim', value: fmtDay(c.ends_at) },
        ],
      });
    }
  }

  if (canViewEntityType('validacao', has)) {
    for (const v of data.validation_records) {
      addNode({
        ...base('validacao', v.id, v.title, v.result),
        subsystemId: v.subsystem_id ?? null,
        subsystemIds: v.subsystem_id ? [v.subsystem_id] : [],
        prototypeId: v.prototype_id ?? null,
        dueAt: v.scheduled_at ?? null,
        critical: v.result === 'reprovado',
        subtitle: `Validação · ${v.result}`,
        createdAt: v.created_at,
        details: [
          { label: 'Resultado', value: v.result },
          { label: 'Subsistema', value: subName(v.subsystem_id) },
          { label: 'Protótipo', value: protoName(v.prototype_id) },
          { label: 'Data', value: fmtDay(v.scheduled_at) },
        ],
      });
    }
  }

  // ---- arestas -------------------------------------------------------------
  const edges: GraphEdge[] = [];
  const edgeKeys = new Set<string>();
  const addEdge = (edge: Omit<GraphEdge, 'id' | 'category' | 'activeBlock'> & {
    activeBlock?: boolean;
  }) => {
    if (!byId.has(edge.source) || !byId.has(edge.target)) return;
    if (edge.source === edge.target) return;
    const key = `${edge.source}|${edge.target}|${edge.type}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({
      ...edge,
      id: `e:${key}`,
      category: RELATION_CATEGORY[edge.type],
      activeBlock: Boolean(edge.activeBlock),
    });
  };
  const derived = (
    source: string, target: string, type: RelationType, label?: string,
  ) => addEdge({
    source, target, type, origin: 'derivada',
    label: label ?? RELATION_LABELS[type],
  });

  for (const p of data.projects) {
    if (p.prototype_id) derived(nodeId('prototipo', p.prototype_id), nodeId('projeto', p.id), 'CONTEM');
    if (p.subsystem_id) derived(nodeId('subsistema', p.subsystem_id), nodeId('projeto', p.id), 'CONTEM');
    if (p.owner_id) derived(nodeId('membro', p.owner_id), nodeId('projeto', p.id), 'RESPONSAVEL_POR');
  }
  for (const s of data.subsystems) {
    for (const leader of subsystemLeadersOf(s, teamMembers)) {
      derived(nodeId('membro', leader.id), nodeId('subsistema', s.id), 'RESPONSAVEL_POR', 'Líder de');
    }
  }
  for (const m of teamMembers) {
    for (const sid of m.subsystem_ids) {
      derived(nodeId('subsistema', sid), nodeId('membro', m.id), 'CONTEM', 'Tem como membro');
    }
  }
  const taskNode = (t: Task) => nodeId(t.is_milestone ? 'marco' : 'tarefa', t.id);
  const taskById = new Map(data.tasks.map((t) => [t.id, t]));
  for (const t of data.tasks) {
    if (t.project_id) derived(nodeId('projeto', t.project_id), taskNode(t), 'CONTEM');
    if (t.subsystem_id) derived(nodeId('subsistema', t.subsystem_id), taskNode(t), 'CONTEM');
    for (const assignee of t.assignee_ids) {
      derived(nodeId('membro', assignee), taskNode(t), 'RESPONSAVEL_POR');
    }
  }
  for (const i of data.inventory_items) {
    if (i.subsystem_id) derived(nodeId('subsistema', i.subsystem_id), nodeId('item_estoque', i.id), 'CONTEM');
  }
  for (const d of data.documents) {
    if (d.project_id) derived(nodeId('projeto', d.project_id), nodeId('documento', d.id), 'DOCUMENTADO_POR');
    if (d.prototype_id) derived(nodeId('prototipo', d.prototype_id), nodeId('documento', d.id), 'DOCUMENTADO_POR');
    if (d.subsystem_id) derived(nodeId('subsistema', d.subsystem_id), nodeId('documento', d.id), 'DOCUMENTADO_POR');
  }
  for (const c of data.purchase_requests) {
    if (c.subsystem_id) derived(nodeId('subsistema', c.subsystem_id), nodeId('compra', c.id), 'CONTEM');
    if (c.project_id) derived(nodeId('projeto', c.project_id), nodeId('compra', c.id), 'REQUER', 'Requer compra');
    if (c.requested_by) derived(nodeId('membro', c.requested_by), nodeId('compra', c.id), 'RESPONSAVEL_POR', 'Solicitou');
  }
  for (const v of data.validation_records) {
    if (v.prototype_id) derived(nodeId('prototipo', v.prototype_id), nodeId('validacao', v.id), 'VALIDADO_POR');
    if (v.subsystem_id) derived(nodeId('subsistema', v.subsystem_id), nodeId('validacao', v.id), 'VALIDADO_POR');
  }
  // CP1: participação liga competição e protótipo. O rótulo carrega
  // status e colocação cadastrados, sem inventar resultado.
  for (const entry of data.competition_entries ?? []) {
    const label = entry.overall_position
      ? `Competiu com este carro · ${entry.overall_position}º`
      : entry.status === 'Competiu'
        ? 'Competiu com este carro'
        : `Participação: ${entry.status}`;
    derived(
      nodeId('competicao', entry.competition_id),
      nodeId('prototipo', entry.prototype_id),
      'ASSOCIADO_A', label);
  }

  // Temporais: união depends_on_ids (membresia) + task_dependencies
  // (metadados). Uma aresta por par, predecessora → sucessora.
  const temporalMeta = new Map<string, TaskDependency>();
  for (const dep of data.task_dependencies ?? []) {
    temporalMeta.set(`${dep.predecessor_id}|${dep.successor_id}`, dep);
  }
  const temporalPairs = new Set<string>(temporalMeta.keys());
  for (const t of data.tasks) {
    for (const predId of t.depends_on_ids ?? []) {
      temporalPairs.add(`${predId}|${t.id}`);
    }
  }
  for (const pair of temporalPairs) {
    const [predId, succId] = pair.split('|');
    const pred = taskById.get(predId);
    const succ = taskById.get(succId);
    if (!pred || !succ) continue;
    const meta = temporalMeta.get(pair);
    const temporalType = meta?.dependency_type ?? 'FS';
    const lag = meta?.lag_days ?? 0;
    addEdge({
      source: taskNode(pred), target: taskNode(succ), type: 'DEPENDE_DE',
      origin: 'temporal',
      label: lag ? `espera ${lag > 0 ? '+' : ''}${lag}d` : 'espera',
      activeBlock: pred.status !== 'concluido' && succ.status !== 'concluido',
      taskDependencyId: meta?.id,
      temporalType, lagDays: lag,
      justification: meta?.justification ?? null,
      criticality: meta?.criticality,
    });
  }

  // Manuais (não excluídas logicamente; pontas precisam ser visíveis).
  for (const rel of data.entity_relationships ?? []) {
    if (rel.deleted_at) continue;
    // Marco/tarefa são o mesmo registro: normaliza a ponta para o nó real.
    const resolve = (type: GraphEntityType, id: string): string => {
      if (type === 'tarefa' || type === 'marco') {
        const task = taskById.get(id);
        if (task) return taskNode(task);
      }
      return nodeId(type, id);
    };
    addEdge({
      source: resolve(rel.source_type, rel.source_id),
      target: resolve(rel.target_type, rel.target_id),
      type: rel.relation_type, origin: 'manual',
      label: RELATION_LABELS[rel.relation_type],
      manualId: rel.id, notes: rel.notes ?? null,
      activeBlock: rel.relation_type === 'BLOQUEIA',
    });
  }

  return { nodes, edges };
}

export function indexGraph(graph: Graph): Map<string, GraphNode> {
  return new Map(graph.nodes.map((n) => [n.id, n]));
}

export function degreeMap(graph: Graph): Map<string, number> {
  const degree = new Map<string, number>(graph.nodes.map((n) => [n.id, 0]));
  for (const e of graph.edges) {
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
  }
  return degree;
}

/** Vizinhos diretos (qualquer direção), com a aresta que liga. */
export function neighbors(graph: Graph, id: string): { node: GraphNode; edge: GraphEdge; direction: 'saida' | 'entrada' }[] {
  const byId = indexGraph(graph);
  const out: { node: GraphNode; edge: GraphEdge; direction: 'saida' | 'entrada' }[] = [];
  for (const edge of graph.edges) {
    if (edge.source === id && byId.has(edge.target)) {
      out.push({ node: byId.get(edge.target) as GraphNode, edge, direction: 'saida' });
    } else if (edge.target === id && byId.has(edge.source)) {
      out.push({ node: byId.get(edge.source) as GraphNode, edge, direction: 'entrada' });
    }
  }
  return out;
}

/** Predecessoras temporais diretas (quem precisa vir antes). */
export function dependencies(graph: Graph, id: string): GraphNode[] {
  const byId = indexGraph(graph);
  return graph.edges
    .filter((e) => e.origin === 'temporal' && e.target === id)
    .map((e) => byId.get(e.source))
    .filter((n): n is GraphNode => Boolean(n));
}

/** Sucessoras temporais diretas (quem espera por este nó). */
export function dependents(graph: Graph, id: string): GraphNode[] {
  const byId = indexGraph(graph);
  return graph.edges
    .filter((e) => e.origin === 'temporal' && e.source === id)
    .map((e) => byId.get(e.target))
    .filter((n): n is GraphNode => Boolean(n));
}

export function blockedNodes(graph: Graph): GraphNode[] {
  return graph.nodes.filter((n) => n.blocked);
}
