// Tabelas, constantes e mensagens do store (OR7: separado de
// lib/store.tsx). Módulo puro, sem React: mapa coleção para tabela,
// colunas nomeadas, estado vazio, mensagens de migration ausente e
// tipos compartilhados entre provider e telas.

import { GESTAO_NUCLEO_NAMES, isSystemAdmin, type GestaoNucleo, type NucleoMember } from './hierarquia';
import { type RoleChangeRequest } from './cargo-solicitacoes';
import { ROLE_PERMISSIONS } from './permissions';
import { type ScopeFenceState } from './escopo';
import { getSupabaseBrowserClient } from './supabase/client';
import { type Collection, type HubData, type Member, type Permission, type RoleSlug } from './types';

export type SupabaseBrowserClient = NonNullable<
  ReturnType<typeof getSupabaseBrowserClient>>;
export type SensitiveCategoryInput =
  'dados_pessoais' | 'saude' | 'emergencia';

export type Rec = Record<string, unknown> & { id: string };

export const TABLE_OF: Partial<Record<Collection, string>> = {
  seasons: 'seasons',
  prototypes: 'prototypes',
  subsystems: 'subsystems',
  projects: 'projects',
  tasks: 'tasks',
  task_comments: 'task_comments',
  task_checklist_items: 'task_checklist_items',
  task_links: 'task_links',
  task_history: 'task_history',
  announcements: 'announcements',
  events: 'events',
  inventory_items: 'inventory_items',
  inventory_transactions: 'inventory_transactions',
  tools: 'tools',
  purchase_requests: 'purchase_requests',
  financial_transactions: 'financial_transactions',
  finance_goals: 'finance_goals',
  finance_goal_history: 'finance_goal_history',
  sponsors: 'sponsors',
  sponsor_contacts: 'sponsor_contacts',
  sponsorship_contributions: 'sponsorship_contributions',
  sponsorship_financial_amounts: 'sponsorship_financial_amounts',
  sponsor_status_history: 'sponsor_status_history',
  sponsorship_plans: 'sponsorship_plans',
  sponsorship_plan_amounts: 'sponsorship_plan_amounts',
  sponsorship_plan_counterparties: 'sponsorship_plan_counterparties',
  sponsor_plan_history: 'sponsor_plan_history',
  sponsor_plan_counterparties: 'sponsor_plan_counterparties',
  competitions: 'competitions',
  // CP1/CP2 (0039/0040): participação, resultado por prova e premiação.
  competition_entries: 'competition_entries',
  competition_results: 'competition_results',
  competition_awards: 'competition_awards',
  prototype_photos: 'prototype_photos',
  competition_checklists: 'competition_checklists',
  competition_participants: 'competition_participants',
  driver_records: 'driver_records',
  recruitment_processes: 'recruitment_processes',
  candidates: 'candidates',
  knowledge_articles: 'knowledge_articles',
  documents: 'documents',
  suppliers: 'suppliers',
  validation_records: 'validation_records',
  nonconformities: 'nonconformities',
  notifications: 'notifications',
  ideas: 'ideas',
  // Cronogramas C1 a C5 (0060 a 0064)
  schedule_milestone_catalog: 'schedule_milestone_catalog',
  project_baselines: 'project_baselines',
  subsystem_wip_limits: 'subsystem_wip_limits',
  schedule_settings: 'schedule_settings',
  idea_votes: 'idea_votes',
  idea_events: 'idea_events',
  idea_attachments: 'idea_attachments',
  reminders: 'reminders',
  entity_relationships: 'entity_relationships',
  task_dependencies: 'task_dependencies',
  graph_views: 'graph_views',
  graph_node_positions: 'graph_node_positions',
  impact_simulations: 'impact_simulations',
  // Membros (0012): categorias sensíveis em tabelas próprias. Desde a
  // 0048 o conteúdo só sai pela RPC auditada get_member_sensitive, por
  // alvo e categoria, para estado local de quem abriu a ficha: nunca
  // entra nestas coleções globais, exceto a própria linha na carga
  // inicial (autocadastro e completude). As entradas aqui servem à
  // escrita genérica, que continua com RLS e trigger de auditoria.
  member_personal_data: 'member_personal_data',
  member_health_data: 'member_health_data',
  member_emergency_contacts: 'member_emergency_contacts',
  member_history: 'member_history',
  member_trajectory: 'member_trajectory_entries',
  sensitive_access_logs: 'sensitive_data_access_logs',
  member_data_requests: 'member_data_requests',
  // View derivada (só percentual/status/categorias genéricas).
  member_completeness: 'member_directory_completeness',
  // View de aniversários (0026): só dia/mês para quem tem
  // members.view_directory. O ano nunca sai de member_personal_data.
  member_birthdays: 'member_birthdays',
  // CalangoGPT (0013): conversa/memória/rascunho são do dono (RLS); auditoria e
  // uso são gerados pelo sistema; chunks são o retrato da base indexada.
  ai_conversations: 'ai_conversations',
  ai_messages: 'ai_messages',
  ai_memories: 'ai_memories',
  ai_action_runs: 'ai_action_runs',
  ai_audit_logs: 'ai_audit_logs',
  ai_usage_records: 'ai_usage_records',
  ai_knowledge_chunks: 'ai_knowledge_chunks',
  ai_knowledge_extractions: 'ai_knowledge_extractions',
  ai_drafts: 'ai_drafts',
  ai_settings: 'ai_settings',
};

// Coleções sensíveis fora da carga inicial: na carga inicial entra só
// a própria linha, pela RPC auditada. Terceiro é sempre por alvo e
// categoria (loadMemberSensitive), fora do estado global, com log
// antes de revelar e limpeza ao fechar a tela ou trocar de conta.
export const LAZY_SENSITIVE_COLLECTIONS: Collection[] = [
  'member_personal_data', 'member_health_data',
  'member_emergency_contacts', 'sensitive_access_logs',
];
export const SENSITIVE_VIEW_PERMISSION: Record<string, Permission> = {
  dados_pessoais: 'members.view_personal_data',
  saude: 'members.view_health_data',
  emergencia: 'members.view_emergency_contacts',
};

// Diretório institucional (0048): sem e-mail de login e sem telefone
// legado. A view member_directory expõe só estas colunas; o fallback
// para profiles usa a mesma lista, nunca select('*').
export const DIRECTORY_COLUMNS = 'id, full_name, display_name, photo_url, status, '
  + 'course, entry_year, entry_date, entry_season_id, '
  + 'primary_subsystem_id, skills, is_pilot, created_at, updated_at';

export const EMPTY: HubData = {
  seasons: [], members: [], prototypes: [], subsystems: [], projects: [], tasks: [],
  task_comments: [], task_checklist_items: [], task_links: [], task_history: [],
  announcements: [], events: [], inventory_items: [], inventory_transactions: [],
  tools: [], purchase_requests: [], financial_transactions: [],
  finance_goals: [], finance_goal_history: [], sponsors: [],
  sponsor_contacts: [], sponsorship_contributions: [],
  sponsorship_financial_amounts: [], sponsor_status_history: [],
  sponsorship_plans: [], sponsorship_plan_amounts: [],
  sponsorship_plan_counterparties: [], sponsor_plan_history: [],
  sponsor_plan_counterparties: [],
  competitions: [], competition_entries: [],
  competition_results: [], competition_awards: [],
  prototype_photos: [], competition_checklists: [],
  competition_participants: [],
  driver_records: [], recruitment_processes: [], candidates: [],
  knowledge_articles: [], documents: [], suppliers: [], validation_records: [],
  nonconformities: [], notifications: [], ideas: [], idea_votes: [], idea_events: [], idea_attachments: [],
  schedule_milestone_catalog: [], project_baselines: [],
  subsystem_wip_limits: [], schedule_settings: [],
  reminders: [],
  entity_relationships: [], task_dependencies: [], graph_views: [],
  graph_node_positions: [], impact_simulations: [],
  member_personal_data: [], member_health_data: [],
  member_emergency_contacts: [], member_history: [],
  member_trajectory: [],
  sensitive_access_logs: [], member_data_requests: [],
  member_completeness: [], member_birthdays: [],
  ai_conversations: [], ai_messages: [], ai_memories: [],
  ai_action_runs: [], ai_audit_logs: [], ai_usage_records: [],
  ai_knowledge_chunks: [], ai_knowledge_extractions: [],
  ai_drafts: [], ai_settings: [],
};

// v6: Membros (2026-12-23) — categorias sensíveis [DEMO] separadas no seed;
// o demo antigo em localStorage é descartado e o seed novo entra.
// v7: CalangoGPT (2026-12-23) — coleções ai_* no seed; demo antigo descartado.
// v8: aniversários (2026-12-24) — datas de nascimento [DEMO] no seed para
// calendário/dashboard; demo antigo descartado e o seed novo entra.
// Cargos com members.manage na matriz vigente (lib/permissions.ts):
// base da trava de último gestor no cliente/demo (0029). Na hierarquia
// nova quem aprova cadastro é o comando (members.approve); Gerente
// mantém members.manage só para a ficha do subsistema dele.
export const MANAGER_ROLES = (Object.keys(ROLE_PERMISSIONS) as RoleSlug[])
  .filter((slug) => ROLE_PERMISSIONS[slug].includes('members.manage'));

// v10: cargo único e núcleo principal de Gestão (2026-12-25); demo
// antigo descartado para ninguém ficar com cargos acumulados no seed.
// v11: participações, resultados e premiações [DEMO] (CP1/CP2,
// 2026-12-25); demo antigo descartado para o seed novo entrar.
// v12: fornecedores por subsistema no modelo comum (PT1, 2026-12-25).
// v13: galeria, checklist de box e fontes do legado (PT2/CP3).
// v14: catálogo das sete provas no seed.
// v15: participantes da etapa (R4).
// v16: Patrocínios na Gestão com contribuições e histórico (0046).
// v17: Financeiro restrito com meta de captação (0047).
// v18: planos de patrocínio Diamante a Bronze (0051).
// v19: arrecadação como tipo de lançamento (0053).
// v20: lembretes individuais com dono (0054).
// v21: trajetória na equipe no perfil (0056).
// v22: plano Platina e tipos de patrocínio da empresa (0057).
// v23: RIC fonte única com categorias, histórico e materiais (0058).
// v24: cronogramas micro e macro (0060 a 0064).
export const DEMO_KEY = 'calangoverso-demo-v24';

/** Pessoa atual com o selo técnico resolvido (system_admins). Cargo,
// função Piloto (is_pilot) e selo são coisas separadas na interface. */
export type CurrentUser = Member & {
  isSystemAdmin: boolean;
  is_pilot?: boolean;
};

export interface HierarchyState {
  gestaoNucleos: GestaoNucleo[];
  nucleoMembers: NucleoMember[];
  systemAdminIds: string[];
  /** false quando as tabelas novas ainda não existem neste ambiente:
   *  a interface declara a falta em vez de fingir selo, função ou núcleo. */
  available: boolean;
  notice: string | null;
}

export interface RoleChangeRequestsState {
  requests: RoleChangeRequest[];
  available: boolean;
  notice: string | null;
}

export const EMPTY_ROLE_CHANGE_REQUESTS: RoleChangeRequestsState = {
  requests: [], available: false, notice: null,
};

export const ROLE_CHANGE_REQUESTS_MISSING_NOTICE =
  'Solicitações de cargo ainda não ativas neste ambiente: falta aplicar a migration 0037_solicitacoes_cargo.sql. Nada foi fingido.';

export const MISSING_0039_MESSAGE =
  'Participações e foto de capa indisponíveis neste ambiente: falta aplicar a migration 0039 (participação competição e protótipo) no Supabase. Nada foi gravado.';

export const MISSING_0042_MESSAGE =
  'Página de subsistema indisponível neste ambiente: falta aplicar a migration 0042 (acervo de subsistema e fornecedores) no Supabase. Nada foi gravado.';
export const MISSING_0040_MESSAGE =
  'Resultados por prova e premiações indisponíveis neste ambiente: falta aplicar a migration 0040 no Supabase. Nada foi gravado.';
export const MISSING_0043_MESSAGE =
  'Legado PT2/CP3 indisponível neste ambiente: falta aplicar a migration 0043 (fontes, galeria, especificações e checklist de box) no Supabase. Nada foi gravado.';
export const MISSING_0044_MESSAGE =
  'Catálogo das sete provas indisponível neste ambiente: falta aplicar a migration 0044 (event_key das provas) no Supabase. Nada foi gravado.';
export const MISSING_0045_MESSAGE =
  'Participantes da etapa indisponíveis neste ambiente: falta aplicar a migration 0045 (participantes da competição) no Supabase. Nada foi gravado.';
export const MISSING_0046_MESSAGE =
  'Patrocínios na Gestão indisponível neste ambiente: falta aplicar a migration 0046 (patrocínios na Gestão) no Supabase. Nada foi gravado.';
export const MISSING_0047_MESSAGE =
  'Dashboard do Financeiro indisponível neste ambiente: falta aplicar a migration 0047 (financeiro restrito e meta de arrecadação) no Supabase. Nada foi gravado.';
export const MISSING_0051_MESSAGE =
  'Planos de patrocínio indisponíveis neste ambiente: falta aplicar a migration 0051 (planos de patrocínio) no Supabase. Nada foi gravado.';
export const MISSING_0057_MESSAGE =
  'Plano Platina e tipos de patrocínio indisponíveis neste ambiente: falta aplicar a migration 0057 (Platina e tipos de patrocínio) no Supabase. Nada foi gravado.';
export const MISSING_0056_MESSAGE =
  'Trajetória na equipe indisponível neste ambiente: falta aplicar a migration 0056 (trajetória na equipe) no Supabase. Nada foi gravado.';
export const MISSING_0059_MESSAGE =
  'Piloto como função na trajetória indisponível neste ambiente: falta aplicar a migration 0059 (Piloto combinável ao cargo no marco) no Supabase, depois da 0056. Nada foi gravado.';
export const MISSING_CRONOGRAMAS_MESSAGE =
  'Cronogramas micro e macro indisponíveis neste ambiente: faltam as migrations 0060 a 0064 (cronogramas) no Supabase, nesta ordem. Nada foi gravado.';
export const MISSING_0048_MESSAGE =
  'Leitura sensível auditada indisponível neste ambiente: falta aplicar a migration 0048 (leitura sensível auditada) no Supabase. Nada foi revelado.';

/** Tabela/coluna das CP1/CP2 ausente neste ambiente (0039/0040 ainda
 *  não aplicadas): a escrita degrada declarando a falta, nunca finge
 *  sucesso nem grava sem o vínculo. */
export function missingCompetitionMigrationMessage(
  collection: Collection,
  error: { code?: string; message?: string },
  patch?: Record<string, unknown> | null,
): string | null {
  const message = error.message ?? '';
  const missingTable = error.code === '42P01' || error.code === 'PGRST205'
    || /relation .* does not exist|Could not find the table/i.test(message);
  const missingColumn = error.code === '42703' || error.code === 'PGRST204'
    || /column .* does not exist|Could not find the .* column/i.test(message);
  if ((collection === 'schedule_milestone_catalog'
    || collection === 'project_baselines'
    || collection === 'subsystem_wip_limits'
    || collection === 'schedule_settings') && missingTable) {
    return MISSING_CRONOGRAMAS_MESSAGE;
  }
  if (missingColumn && patch
    && ((collection === 'ideas' && 'project_id' in patch)
      || (collection === 'prototypes'
        && ('target_date' in patch || 'target_competition_id' in patch
          || 'target_source' in patch))
      || (collection === 'tasks'
        && ('integration_key' in patch
          || 'committed_week_start' in patch))
      || (collection === 'purchase_requests'
        && ('needed_by' in patch || 'expected_delivery_at' in patch)))) {
    return MISSING_CRONOGRAMAS_MESSAGE;
  }
  if (collection === 'competition_entries' && missingTable) {
    return MISSING_0039_MESSAGE;
  }
  if ((collection === 'competition_results'
    || collection === 'competition_awards') && missingTable) {
    return MISSING_0040_MESSAGE;
  }
  if ((collection === 'prototype_photos'
    || collection === 'competition_checklists') && missingTable) {
    return MISSING_0043_MESSAGE;
  }
  if (collection === 'competition_participants' && missingTable) {
    return MISSING_0045_MESSAGE;
  }
  if (missingColumn && patch
    && collection === 'competition_results' && 'event_key' in patch) {
    return MISSING_0044_MESSAGE;
  }
  if (missingColumn && patch && (
    ((collection === 'competitions' || collection === 'competition_entries'
      || collection === 'competition_results')
      && ('source_url' in patch || 'source_label' in patch
        || 'measure_value' in patch || 'measure_unit' in patch))
    || (collection === 'prototypes'
      && ('traction' in patch || 'engine' in patch
        || 'weight_kg' in patch || 'dimensions' in patch))
    || (collection === 'competition_checklists'
      && ('template_key' in patch || 'completed_at' in patch)))) {
    return MISSING_0043_MESSAGE;
  }
  if ((collection === 'finance_goals'
    || collection === 'finance_goal_history') && missingTable) {
    return MISSING_0047_MESSAGE;
  }
  if ((collection === 'sponsorship_plans'
    || collection === 'sponsorship_plan_amounts'
    || collection === 'sponsorship_plan_counterparties'
    || collection === 'sponsor_plan_history'
    || collection === 'sponsor_plan_counterparties') && missingTable) {
    return MISSING_0051_MESSAGE;
  }
  if (missingColumn && patch && collection === 'sponsors'
    && 'sponsorship_types' in patch) {
    return MISSING_0057_MESSAGE;
  }
  if (missingColumn && patch && collection === 'sponsors'
    && 'plan_id' in patch) {
    return MISSING_0051_MESSAGE;
  }
  if ((collection === 'sponsor_contacts'
    || collection === 'sponsorship_contributions'
    || collection === 'sponsorship_financial_amounts'
    || collection === 'sponsor_status_history') && missingTable) {
    return MISSING_0046_MESSAGE;
  }
  if (missingColumn && patch
    && ((collection === 'sponsors'
      && ('status' in patch || 'starts_at' in patch
        || 'ends_at' in patch || 'renewal_at' in patch))
      || (collection === 'financial_transactions'
        && ('sponsor_id' in patch
          || 'sponsorship_contribution_id' in patch)))) {
    return MISSING_0046_MESSAGE;
  }
  if (collection === 'prototypes' && missingColumn
    && patch && 'cover_photo_path' in patch) {
    return MISSING_0039_MESSAGE;
  }
  if (missingColumn && patch
    && ((collection === 'documents' && 'external_url' in patch)
      || (collection === 'knowledge_articles' && 'external_url' in patch)
      || (collection === 'suppliers'
        && ('subsystem_id' in patch || 'website_url' in patch)))) {
    return MISSING_0042_MESSAGE;
  }
  return null;
}

export const MISSING_0038_MESSAGE =
  'Alteração indisponível: falta aplicar a migration 0038 (cargo único e núcleo principal de Gestão) no Supabase. Nada foi gravado.';

/** RPC recusando o parâmetro p_nucleo_id é a 0038 ausente neste
 *  ambiente: degrada declarando, nunca finge sucesso nem volta a
 *  gravar sem o núcleo. */
export function isMissingNucleoRpc(
  error: { code?: string; message?: string },
): boolean {
  const message = error.message ?? '';
  return /p_nucleo_id/i.test(message)
    || (error.code === 'PGRST202'
      && /approve_registration|assign_member_roles_subsystems|request_role_change/i
        .test(message));
}


/** Liderança do núcleo Financeiro (0047) a partir dos vínculos. */
export function financeLeaderOf(
  memberId: string, hierarchy: HierarchyState,
): boolean {
  const nucleo = hierarchy.gestaoNucleos.find(
    (n) => n.slug === 'financeiro-compras-logistica');
  return Boolean(nucleo && hierarchy.nucleoMembers.some(
    (link) => link.user_id === memberId
      && link.nucleo_id === nucleo.id && link.is_leader));
}

/** Liderança atual de Recursos Humanos (0055, 0076), responsável
 *  pelo NAAB: pessoa ativa, não trainee, com liderança nomeada no
 *  núcleo ou cargo Líder com esse núcleo como principal. Vínculo
 *  secundário não basta, e outro cargo ou selo não entra. Na
 *  demonstração o slug é fictício e o nome oficial decide. */
export function rhLeaderOf(
  member: Pick<Member, 'id' | 'roles' | 'status'>,
  hierarchy: HierarchyState,
): boolean {
  if (member.status !== 'ativo' || member.roles.includes('trainee')) {
    return false;
  }
  const nucleo = hierarchy.gestaoNucleos.find(
    (n) => n.slug === 'recursos-humanos'
      || n.name === 'Recursos Humanos');
  if (!nucleo || nucleo.is_active === false) return false;
  return hierarchy.nucleoMembers.some(
    (link) => link.user_id === member.id
      && link.nucleo_id === nucleo.id
      && (link.is_leader
        || (link.is_primary
          && member.roles.includes('lider_subsistema'))));
}

export const EMPTY_HIERARCHY: HierarchyState = {
  gestaoNucleos: [], nucleoMembers: [], systemAdminIds: [],
  available: false, notice: null,
};

/** Núcleos [DEMO] do modo demonstração: os seis nomes oficiais, com
 *  vínculos fictícios das pessoas fictícias de Gestão. */
export function demoHierarchy(): HierarchyState {
  const gestaoNucleos = GESTAO_NUCLEO_NAMES.map((name, index) => ({
    id: `nuc-demo-${index + 1}`, name, slug: `nucleo-demo-${index + 1}`,
    sort_order: index, is_active: true,
  }));
  const link = (
    user_id: string, nucleo: number, is_primary: boolean, is_leader = false,
  ): NucleoMember => ({
    user_id,
    nucleo_id: gestaoNucleos[nucleo].id, is_primary, is_leader,
  });
  return {
    gestaoNucleos,
    nucleoMembers: [
      link('m-vice', 0, true, true),
      link('m-admin', 2, true, true),
      link('m-gerente', 3, true),
      link('m-lider', 3, true, true),
      link('m-gerente', 0, false),
      link('m-capitania', 4, true),
    ],
    systemAdminIds: ['m-admin', 'm-capitania'],
    available: true,
    notice: null,
  };
}
/** Cerca de escopo [DEMO]: modo aviso com avisos fictícios marcados,
 *  para a conferência da Administração existir na demonstração. */
export function demoScopeFence(): ScopeFenceState {
  return {
    mode: 'aviso',
    available: true,
    notice: null,
    warnings: [
      {
        id: 'cerca-demo-1', actorId: 'm-lider', area: 'tarefa',
        action: 'editar', recordId: 't-2',
        recordLabel: 'Revisar cálculo de bias de frenagem [DEMO]',
        subsystemId: 'sub-freios', nucleoId: null,
        createdAt: new Date(Date.now() - 86400000).toISOString(),
      },
      {
        id: 'cerca-demo-2', actorId: 'm-membro', area: 'compra',
        action: 'criar', recordId: null,
        recordLabel: 'Sensor de rotação [DEMO]',
        subsystemId: 'sub-powertrain', nucleoId: null,
        createdAt: new Date(Date.now() - 2 * 86400000).toISOString(),
      },
    ],
    updatedBy: 'm-capitania',
    updatedAt: new Date(Date.now() - 3 * 86400000).toISOString(),
  };
}
export const PREF_KEY = 'calangoverso-prefs-v1';

export function uid(prefix = 'id'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export interface PendingRegistration {
  id: string;
  full_name: string;
  email: string;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Fases de leitura compartilhadas (OR4): carga inicial em paralelo e
// recarga escopada usam os mesmos carregadores, com colunas nomeadas
// onde a tabela é larga ou guarda vetor. Nenhuma fase aplica estado
// sozinha: quem chama confere geração e dono antes de aplicar.
// ---------------------------------------------------------------------------

/** Escopo de recarga pontual após escrita (OR4): coleção do HubData
 *  ou fase fora dele. refresh() completo continua existindo para o
 *  botão manual; escrita pontual recarrega só o que ela tocou. */
export type RefreshScope = Collection
  | 'pending_registrations' | 'hierarchy' | 'scope_fence'
  | 'role_change_requests' | 'finance_dashboard';

/** Colunas nomeadas das tabelas largas do CalangoGPT: o vetor de
 *  embedding nunca desce para o navegador e uso/auditoria/config
 *  trazem só o que a interface lê. */
export const COLUMNS_BY_TABLE: Record<string, string> = {
  ai_knowledge_chunks: 'id, source_type, source_id, title, section, '
    + 'version, content, required_permission, subsystem_id, '
    + 'embedding_model, embedding_dimensions, embedded_at, '
    + 'created_at, updated_at',
  ai_knowledge_extractions: 'id, kind, is_regulamento, document_id, '
    + 'source_title, source_url, source_version, section, page_label, '
    + 'extracted_text, required_permission, subsystem_id, status, '
    + 'created_by, checked_by, checked_at, check_note, '
    + 'created_at, updated_at',
  ai_usage_records: 'id, actor_id, mode, provider, model, '
    + 'input_tokens, output_tokens, estimated_cost_usd, usage_source, '
    + 'created_at',
  ai_audit_logs: 'id, actor_id, action, tool, detail, created_at',
  ai_settings: 'id, external_search_enabled, daily_message_limit, '
    + 'monthly_budget_usd, retention_days, retention_last_run_at, '
    + 'retention_last_deleted, created_at, updated_at',
  ai_memories: 'id, scope, scope_id, content, status, origin, '
    + 'owner_id, proposed_by, approved_by, valid_until, '
    + 'decision_reason, decided_by, decided_at, reopen_reason, '
    + 'reopened_by, reopened_at, created_at, updated_at',
};

export function columnsForTable(table: string): string {
  return COLUMNS_BY_TABLE[table] ?? '*';
}
