import { derivedProjectStatus, normalizeText, PRIORITY_LABELS } from './projects';
import { dependencyState, isTaskOverdue, subsystemColor } from './schedule';
import {
  TASK_STATUS_LABELS,
  type GraphEntityType, type HubData, type Permission, type RelationType,
  type Task, type TaskDependency, type TemporalDependencyType,
} from './types';

// ---------------------------------------------------------------------------
// Mapa de Dependências — lógica pura (sem React, sem Supabase).
//
// Convenções (documentadas também no README):
// * Nó = entidade REAL cadastrada (demo = [DEMO] no rótulo). Nada é
//   inventado: sem cadastro, sem nó; sem FK/depends_on_ids/relação manual,
//   sem aresta. Financeiro, pilotos, patrocínios e seletivos NÃO viram nós
//   (restrito não vaza por grafo, busca, impacto ou exportação).
// * Aresta derivada nasce de FK (project.subsystem_id etc.) ou de
//   tasks.depends_on_ids e NÃO é recadastrada em entity_relationships.
//   Aresta manual vive em entity_relationships (migration 0010).
// * Direção temporal: predecessora → sucessora. A seta aponta para quem
//   espera (a sucessora depende da predecessora). Estrutural: pai → filho
//   (CONTEM). RESPONSAVEL_POR: membro → registro. DOCUMENTADO_POR:
//   registro → documento. VALIDADO_POR: registro → validação.
// * Dependência temporal: tasks.depends_on_ids é a fonte da verdade da
//   membresia; task_dependencies guarda FS/SS/FF/SF + lag + justificativa +
//   criticidade do par. O mapa funde os dois sem duplicar aresta: par só em
//   depends_on_ids aparece como FS sem metadados.
// * Permissão é aplicada ANTES de montar o grafo: nó sem permissão de
//   leitura da área não entra (nem como vizinho, nem na busca/exportação).
//   Criar/editar/excluir relação manual exige permissão de GESTÃO de pelo
//   menos uma das áreas envolvidas (+ leitura das duas); dependência
//   temporal exige tasks.manage. No Supabase quem decide é a RLS da 0010.
// ---------------------------------------------------------------------------

/** Plural real para contagens de tela (sem "(s)"). */
const plural = (n: number, singular: string, pluralForm: string) =>
  `${n} ${n === 1 ? singular : pluralForm}`;

export const ENTITY_LABELS: Record<GraphEntityType, string> = {
  prototipo: 'Protótipo',
  subsistema: 'Subsistema',
  projeto: 'Projeto',
  tarefa: 'Tarefa',
  marco: 'Marco',
  item_estoque: 'Item de estoque',
  documento: 'Documento',
  compra: 'Compra',
  membro: 'Membro',
  competicao: 'Competição',
  validacao: 'Validação',
};

/** Ícone Lucide por tipo (resolvido no componente do mapa). */
export const ENTITY_ICONS: Record<GraphEntityType, string> = {
  prototipo: 'Car',
  subsistema: 'Cog',
  projeto: 'KanbanSquare',
  tarefa: 'CheckSquare',
  marco: 'Flag',
  item_estoque: 'Package',
  documento: 'FileCog',
  compra: 'ShoppingCart',
  membro: 'Users',
  competicao: 'Trophy',
  validacao: 'FlaskConical',
};

/** Cor base por tipo. Subsistema mantém a cor fixa dele (lib/schedule.ts);
 *  tarefa/marco/projeto herdam a cor do subsistema quando têm um. */
export const ENTITY_COLORS: Record<GraphEntityType, string> = {
  prototipo: '#FFCC00',
  subsistema: '#FFCC00',
  projeto: '#F5F5F5',
  tarefa: '#A3A3A3',
  marco: '#FFCC00',
  item_estoque: '#16A34A',
  documento: '#0284C7',
  compra: '#EA580C',
  membro: '#C026D3',
  competicao: '#CA8A04',
  validacao: '#059669',
};

export const RELATION_LABELS: Record<RelationType, string> = {
  PERTENCE_A: 'Pertence a',
  CONTEM: 'Contém',
  DEPENDE_DE: 'Depende de',
  BLOQUEIA: 'Bloqueia',
  RELACIONADO_A: 'Relacionado a',
  UTILIZA: 'Utiliza',
  REQUER: 'Requer',
  DOCUMENTADO_POR: 'Documentado por',
  VALIDADO_POR: 'Validado por',
  RESPONSAVEL_POR: 'Responsável por',
  FORNECIDO_POR: 'Fornecido por',
  FINANCIADO_POR: 'Financiado por',
  SUBSTITUI: 'Substitui',
  REVISA: 'Revisa',
  ASSOCIADO_A: 'Associado a',
  AFETADO_POR: 'Afetado por',
};

export type RelationCategory = 'estrutural' | 'temporal' | 'informativa' | 'bloqueio';

/** Estilo por categoria: estrutural contínua, temporal tracejada,
 *  informativa pontilhada, bloqueio vermelho com alerta. */
export const RELATION_CATEGORY: Record<RelationType, RelationCategory> = {
  PERTENCE_A: 'estrutural',
  CONTEM: 'estrutural',
  DEPENDE_DE: 'temporal',
  BLOQUEIA: 'bloqueio',
  RELACIONADO_A: 'informativa',
  UTILIZA: 'estrutural',
  REQUER: 'temporal',
  DOCUMENTADO_POR: 'informativa',
  VALIDADO_POR: 'informativa',
  RESPONSAVEL_POR: 'estrutural',
  FORNECIDO_POR: 'estrutural',
  FINANCIADO_POR: 'estrutural',
  SUBSTITUI: 'informativa',
  REVISA: 'informativa',
  ASSOCIADO_A: 'informativa',
  AFETADO_POR: 'informativa',
};

export const TEMPORAL_LABELS: Record<TemporalDependencyType, string> = {
  FS: 'Termina para o outro começar',
  SS: 'Começam juntos',
  FF: 'Terminam juntos',
  SF: 'Começa para o outro terminar',
};

/** Permissão de leitura por tipo de nó (espelho das abas/RLS existentes). */
export const ENTITY_VIEW_PERMISSIONS: Record<GraphEntityType, Permission[]> = {
  prototipo: ['prototypes.view'],
  subsistema: ['subsystems.view'],
  projeto: ['projects.view'],
  tarefa: ['projects.view'],
  marco: ['projects.view'],
  item_estoque: ['inventory.view'],
  documento: ['engineering.view'],
  compra: ['purchases.view', 'purchases.approve'],
  membro: ['members.view'],
  competicao: ['competitions.view'],
  validacao: ['quality.view'],
};

/** Permissão de gestão da área (criar/editar/excluir relação manual). */
export const ENTITY_MANAGE_PERMISSION: Record<GraphEntityType, Permission> = {
  prototipo: 'prototypes.manage',
  subsistema: 'subsystems.manage',
  projeto: 'projects.manage',
  tarefa: 'tasks.manage',
  marco: 'tasks.manage',
  item_estoque: 'inventory.manage',
  documento: 'engineering.manage',
  compra: 'purchases.approve',
  membro: 'members.manage',
  competicao: 'competitions.manage',
  validacao: 'quality.manage',
};

export type HasPermission = (permission: Permission) => boolean;

export function canViewEntityType(type: GraphEntityType, has: HasPermission): boolean {
  return ENTITY_VIEW_PERMISSIONS[type].some((p) => has(p));
}

/** Relação manual: leitura das duas pontas + gestão de pelo menos uma área
 *  (relação entre áreas é o caso principal; exigir as duas travaria o uso
 *  legítimo de um líder ligando o subsistema dele a outro). */
export function canManageRelation(
  has: HasPermission, sourceType: GraphEntityType, targetType: GraphEntityType,
): boolean {
  if (!canViewEntityType(sourceType, has) || !canViewEntityType(targetType, has)) {
    return false;
  }
  return has(ENTITY_MANAGE_PERMISSION[sourceType])
    || has(ENTITY_MANAGE_PERMISSION[targetType]);
}

export function nodeId(type: GraphEntityType, entityId: string): string {
  return `${type}:${entityId}`;
}

export function parseNodeId(id: string): { type: GraphEntityType; entityId: string } | null {
  const idx = id.indexOf(':');
  if (idx <= 0) return null;
  const type = id.slice(0, idx) as GraphEntityType;
  if (!(type in ENTITY_LABELS)) return null;
  return { type, entityId: id.slice(idx + 1) };
}

/** Rota do registro original (abrir a partir do mapa). */
export function entityHref(type: GraphEntityType, entityId: string): string {
  switch (type) {
    case 'prototipo': return '/prototipos';
    case 'subsistema': return `/subsistemas/${entityId}`;
    case 'projeto': return `/projetos/${entityId}`;
    case 'tarefa':
    case 'marco': return `/projetos?tarefa=${entityId}`;
    case 'item_estoque': return '/oficina-e-estoque?aba=estoque';
    case 'documento': return '/engenharia?aba=documentacao';
    case 'compra': return '/financeiro?aba=compras';
    case 'membro': return '/equipe?aba=membros';
    case 'competicao': return '/competicoes';
    case 'validacao': return '/engenharia?aba=testes';
    default: return '/engenharia?aba=mapa-dependencias';
  }
}

/** URL do mapa centrado/focado numa entidade (atalho "Ver no mapa").
 *  A porta já leva o recorte: a aba abre com a resposta em lista daquele
 *  registro (quem ele trava e quem o trava), desenho depois. */
export function mapHref(type: GraphEntityType, entityId: string): string {
  return `/engenharia?aba=mapa-dependencias&foco=${encodeURIComponent(nodeId(type, entityId))}`;
}

/** Porta do indicador "Bloqueadas" de um subsistema: abre a aba já
 *  filtrada naquele subsistema e só bloqueadas, para a lista responder
 *  exatamente o número que o indicador mostrou. Sem subsistema, é o
 *  recorte de bloqueadas da equipe inteira. */
export function blockedSubsystemHref(subsystemId?: string | null): string {
  const params = new URLSearchParams({
    aba: 'mapa-dependencias', visao: 'bloqueios', flags: 'bloqueadas',
  });
  if (subsystemId) params.set('sub', subsystemId);
  return `/engenharia?${params.toString()}`;
}

export interface GraphNode {
  id: string;
  type: GraphEntityType;
  entityId: string;
  label: string;
  status: string;
  subtitle: string;
  color: string;
  icon: string;
  href: string;
  subsystemId: string | null;
  subsystemIds: string[];
  prototypeId: string | null;
  projectId: string | null;
  priority: Task['priority'] | null;
  assigneeIds: string[];
  startsAt: string | null;
  dueAt: string | null;
  overdue: boolean;
  blocked: boolean;
  critical: boolean;
  /** Registro de demonstração ([DEMO] no rótulo cadastrado). */
  demo: boolean;
  /** Nó sintético de cluster recolhido (M1): representa clusterCount nós
   *  reais do subsistema clusterKey; não é entidade cadastrada. */
  clusterKey?: string;
  clusterCount?: number;
  /** Nó sintético de membros agrupados (M3): representa clusterCount
   *  membros reais; expandir mostra cada um. */
  memberGroupKey?: string;
  createdAt: string | null;
  details: { label: string; value: string }[];
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  type: RelationType;
  category: RelationCategory;
  origin: 'derivada' | 'manual' | 'temporal';
  label: string;
  /** Bloqueio ativo agora (predecessora aberta travando sucessora aberta). */
  activeBlock: boolean;
  manualId?: string;
  taskDependencyId?: string;
  temporalType?: TemporalDependencyType;
  lagDays?: number;
  justification?: string | null;
  criticality?: TaskDependency['criticality'];
  notes?: string | null;
}

export interface Graph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

const DAY = 24 * 60 * 60 * 1000;

function isDemo(label: string): boolean {
  return label.includes('[DEMO]');
}

function fmtDay(iso?: string | null): string {
  if (!iso) return '–';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '–' : d.toLocaleDateString('pt-BR');
}

export interface GraphContext {
  has: HasPermission;
  userId?: string | null;
  now?: number;
}

/**
 * Monta o grafo das entidades cadastradas que a pessoa pode ver.
 * Compra é o caso especial da RLS existente: quem só solicita
 * (purchases.request) vê no mapa apenas as próprias solicitações.
 */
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
  const memberName = (id?: string | null) => (canMembers
    ? data.members.find((m) => m.id === id)?.full_name ?? '–'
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
      addNode({
        ...base('subsistema', s.id, s.name, s.is_active ? 'Ativo' : 'Inativo'),
        color: subsystemColor(s), subsystemId: s.id, subsystemIds: [s.id],
        assigneeIds: s.leader_id ? [s.leader_id] : [],
        subtitle: canProjects
          ? `Subsistema · ${open} abertas`
          : 'Subsistema',
        details: [
          { label: 'Líder', value: memberName(s.leader_id) },
          ...(canMembers
            ? [{ label: 'Membros ativos', value: String(data.members.filter((m) => m.status === 'ativo' && m.subsystem_ids.includes(s.id)).length) }]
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
    for (const m of data.members) {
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
    if (s.leader_id) derived(nodeId('membro', s.leader_id), nodeId('subsistema', s.id), 'RESPONSAVEL_POR', 'Líder de');
  }
  for (const m of data.members) {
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
}

export const EMPTY_GRAPH_FILTERS: GraphFilters = {
  q: '', prototypeId: '', subsystemId: '', projectId: '',
  entityTypes: [], relationTypes: [], status: '', priority: '',
  assigneeId: '', onlyOverdue: false, onlyBlocked: false,
  onlyCritical: false, onlyUnassigned: false, onlyIsolated: false,
  onlyPendingPurchases: false, onlyLowStock: false,
  dueWithinDays: 0,
};

export function hasActiveGraphFilters(f: GraphFilters): boolean {
  return Boolean(
    f.q.trim() || f.prototypeId || f.subsystemId || f.projectId
    || f.entityTypes.length || f.relationTypes.length || f.status
    || f.priority || f.assigneeId || f.onlyOverdue || f.onlyBlocked
    || f.onlyCritical || f.onlyUnassigned || f.onlyIsolated
    || f.onlyPendingPurchases || f.onlyLowStock
    || f.dueWithinDays > 0,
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
  const degree = degreeMap(graph);
  let nodes = graph.nodes.filter((n) =>
    nodeMatches(n, filters, degree.get(n.id) ?? 0, opts.criticalIds, opts.now)
    || opts.keepIds?.has(n.id));
  let edges = graph.edges;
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
  for (const node of graph.nodes) {
    // Concluído não é gargalo: predecessora concluída já liberou quem
    // esperava (antes pontuava pelos dependentes abertos mesmo pronta).
    if ((node.type === 'tarefa' || node.type === 'marco'
      || node.type === 'projeto') && node.status === 'Concluído') continue;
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
  /** Filtro aplicado ao clicar (indicador clicável). */
  filter: Partial<GraphFilters>;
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
  graph: Graph, criticalIds: Set<string> = new Set(),
): GraphIndicator[] {
  const degree = degreeMap(graph);
  const openTasks = graph.nodes.filter(
    (n) => (n.type === 'tarefa' || n.type === 'marco') && n.status !== 'Concluído');
  return [
    { key: 'nos', label: 'Entidades', value: graph.nodes.length, hint: 'visíveis para você', filter: {} },
    { key: 'relacoes', label: 'Relações', value: graph.edges.length, hint: `${graph.edges.filter((e) => e.origin === 'manual').length} manuais, ${graph.edges.filter((e) => e.origin === 'temporal').length} de espera`, filter: {} },
    { key: 'bloqueadas', label: 'Bloqueadas', value: graph.nodes.filter((n) => n.blocked).length, hint: 'dependência ou status', filter: { onlyBlocked: true } },
    { key: 'atrasadas', label: 'Em atraso', value: graph.nodes.filter((n) => n.overdue).length, hint: 'prazo passado, abertas', filter: { onlyOverdue: true } },
    { key: 'criticas', label: 'Críticas', value: graph.nodes.filter((n) => n.critical || criticalIds.has(n.id)).length, hint: 'crítica, zerado, reprovada ou sem folga', filter: { onlyCritical: true } },
    { key: 'sem-responsavel', label: 'Sem responsável', value: openTasks.filter((n) => n.assigneeIds.length === 0).length, hint: 'tarefas/marcos abertos', filter: { onlyUnassigned: true } },
    { key: 'sem-conexoes', label: 'Sem conexões', value: graph.nodes.filter((n) => (degree.get(n.id) ?? 0) === 0).length, filter: { onlyIsolated: true } },
    { key: 'compras-pendentes', label: 'Compras pendentes', value: graph.nodes.filter(isPendingPurchase).length, hint: 'decisão/cotação', filter: { onlyPendingPurchases: true } },
    { key: 'estoque-baixo', label: 'Estoque no mínimo', value: graph.nodes.filter(isLowStock).length, filter: { onlyLowStock: true } },
  ];
}

function csvCell(value: unknown): string {
  return `"${String(value ?? '').replaceAll('"', '""')}"`;
}

/** CSV das relações visíveis (respeita permissão: sai do grafo já filtrado). */
export function graphToCsv(graph: Graph): string {
  const byId = indexGraph(graph);
  const header = 'origem_tipo;origem;destino_tipo;destino;relacao;categoria;origem_relacao;temporal;lag_dias;bloqueio_ativo';
  const lines = graph.edges.map((e) => [
    ENTITY_LABELS[byId.get(e.source)?.type as GraphEntityType] ?? '',
    byId.get(e.source)?.label ?? e.source,
    ENTITY_LABELS[byId.get(e.target)?.type as GraphEntityType] ?? '',
    byId.get(e.target)?.label ?? e.target,
    e.type, e.category, e.origin, e.temporalType ?? '',
    e.lagDays ?? '', e.activeBlock ? 'sim' : 'não',
  ].map(csvCell).join(';'));
  return [header, ...lines].join('\n');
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
  ? `prazo ${new Date(node.dueAt).toLocaleDateString('pt-BR')}`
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
}

const FLAG_PARAMS: [keyof GraphFilters, string][] = [
  ['onlyOverdue', 'atrasadas'], ['onlyBlocked', 'bloqueadas'],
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
  return out;
}

/** O link traz estado do mapa (além da aba)? Decide entrada leve × link. */
export function hasMapUrlState(params: URLSearchParams): boolean {
  return ['visao', 'foco', 'sel', 'q', 'proto', 'sub', 'proj', 'tipos', 'rel',
    'status', 'prio', 'resp', 'flags', 'vence', 'tudo', 'estrutura']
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
