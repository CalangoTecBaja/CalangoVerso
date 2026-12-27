// Base do grafo (OR7: separado de lib/graph.ts): rótulos, cores,
// permissões por tipo de entidade, links e tipos do nó/aresta.

import { civilDateOf, fmtDate } from './format';
import { type GraphEntityType, type Permission, type RelationType, type Task, type TaskDependency, type TemporalDependencyType } from './types';

export const plural = (n: number, singular: string, pluralForm: string) =>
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

/** Porta do indicador "Em atraso / bloqueadas" do detalhe do
 *  subsistema: abre a união dos dois recortes declarados, em lista,
 *  em vez de prometer os dois e entregar só as bloqueadas. */
export function subsystemAttentionHref(subsystemId: string): string {
  const params = new URLSearchParams({
    aba: 'mapa-dependencias', visao: 'bloqueios',
    flags: 'atrasadas-ou-bloqueadas', sub: subsystemId,
  });
  return `/engenharia?${params.toString()}`;
}

/** Escopo recipiente do Mapa: quem tem a espera são as tarefas dentro
 *  dele, então a cadeia completa abre o recorte do escopo, não o foco
 *  do nó recipiente. */
export type MapScopeKind = 'prototipo' | 'subsistema' | 'projeto';

export function scopeMapHref(kind: MapScopeKind, entityId: string): string {
  const params = new URLSearchParams({
    aba: 'mapa-dependencias',
    escopo: nodeId(kind, entityId),
  });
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

export const DAY = 24 * 60 * 60 * 1000;

export function isDemo(label: string): boolean {
  return label.includes('[DEMO]');
}

export function fmtDay(iso?: string | null): string {
  // Data civil da Bahia (lib/format.ts), nunca o fuso do aparelho.
  return civilDateOf(iso) ? fmtDate(iso) : '–';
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
