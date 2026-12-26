'use client';

import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState,
  type ReactNode,
} from 'react';
import {
  canAccessCategory, canGrantRole, computeCompleteness, diffAssignment,
  friendlyMemberSaveError, isMissingGovernanceRpc,
  isMissingIdentityModelColumn, MISSING_0029_MESSAGE, MISSING_0032_MESSAGE,
  MISSING_0037_MESSAGE,
  sanitizeSelfMemberPatch, validateMemberArchive, validateRoleGovernance,
  withoutIdentityModel,
} from './members';
// Fase 10: nada de lib/cali.ts nem lib/demo-data.ts estáticos aqui — o
// provider roda em toda rota (inclusive login) e arrastava o motor do
// CalangoGPT (+ grafo) e o seed [DEMO] para qualquer tela. A guarda de
// memória é a regra pura de lib/cali-guard.ts; o seed demo entra por
// import dinâmico, só no modo demonstração e só quando precisa nascer.
import { birthdayFromBirthDate } from './birthdays';
import { canApproveAiMemory } from './cali-guard';
import {
  fetchPagedRows, stableOrderColumns,
  type CollectionLoadInfo, type CollectionLoadState,
} from './collection-load';
import { normalizeFinanceDashboard } from './financeiro';
import { isMissingDeleteRpc, MISSING_0025_MESSAGE } from './inventory-delete';
import {
  canTransitionPurchase, isMissing0030Rpc, MISSING_0030_MESSAGE,
  newIdempotencyKey, type PurchaseStatus,
} from './integracao-operacional';
import { isLazyCollection, LAZY_COLLECTIONS } from './lazy-collections';
import { LoadGuard } from './load-guard';
import { exactlyOneAffected } from './escritas-seguras';
import {
  GESTAO_NUCLEO_NAMES, HIERARCHY_MIGRATION_NOTICE,
  canHierarquia as can, canManageNucleos,
  effectiveMemberPermissions as memberPermissions, grantRefusalMessage,
  isCommand, isPilot, isSystemAdmin,
  normalizeNucleoMemberRow, normalizeNucleoRow, normalizeRoleSlug,
  roleLabel, singleRoleOf, validateGestaoNucleoSelection,
  validatePilotChange, validateSystemAdminChange,
  type GestaoNucleo, type NucleoMember,
} from './hierarquia';
import {
  isActiveSystemAdmin, roleChangeSummary,
  validateRoleChangeRequestInput, type RoleChangeRequest,
} from './cargo-solicitacoes';
import { ROLE_PERMISSIONS } from './permissions';
import {
  EMPTY_SCOPE_FENCE, SCOPE_FENCE_MISSING_NOTICE, canToggleScopeFence,
  evaluateScope, normalizeScopeFenceSettings, normalizeScopeFenceWarning,
  scopeFenceErrorText, scopeFenceToggleRefusal, scopeRefusalText,
  type ScopeArea, type ScopeFenceMode, type ScopeFenceState,
  type ScopeTarget,
} from './escopo';
import { adoptRicIdeaPatch, canAdoptRicIdea, mapLegacyIdeaStatus, nextRicNumber, RIC_ROLES } from './ric';
import {
  getSupabaseBrowserClient, IS_DEMO_MODE, SUPABASE_CONFIG_ERROR,
} from './supabase/client';
import {
  TASK_STATUS_LABELS,
  ROLE_LABELS,
  type Collection, type HubData, type InventoryMoveType, type Member,
  type MemberEmergencyContact, type MemberHealthData,
  type MemberPersonalData, type Permission,
  type MemberHistoryEvent, type RicRole, type RoleSlug,
  type SensitiveAccessLog, type TaskHistoryEvent,
} from './types';

// ---------------------------------------------------------------------------
// Fonte de dados única da interface.
// - Modo demonstração (sem NEXT_PUBLIC_SUPABASE_URL/ANON_KEY): dados [DEMO] em
//   memória + localStorage, entrada por seleção de perfil (NÃO é login real).
// - Modo Supabase: Auth real + leituras/escritas nas tabelas das migrations.
//   A autorização é decidida por RLS e pelas server actions; a UI só reflete.
// ---------------------------------------------------------------------------

type Rec = Record<string, unknown> & { id: string };

const TABLE_OF: Partial<Record<Collection, string>> = {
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
  idea_votes: 'idea_votes',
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
  ai_drafts: 'ai_drafts',
  ai_settings: 'ai_settings',
};

// Coleções sensíveis fora da carga inicial: na carga inicial entra só
// a própria linha, pela RPC auditada. Terceiro é sempre por alvo e
// categoria (loadMemberSensitive), fora do estado global, com log
// antes de revelar e limpeza ao fechar a tela ou trocar de conta.
const LAZY_SENSITIVE_COLLECTIONS: Collection[] = [
  'member_personal_data', 'member_health_data',
  'member_emergency_contacts', 'sensitive_access_logs',
];
const SENSITIVE_VIEW_PERMISSION: Record<string, Permission> = {
  dados_pessoais: 'members.view_personal_data',
  saude: 'members.view_health_data',
  emergencia: 'members.view_emergency_contacts',
};

// Diretório institucional (0048): sem e-mail de login e sem telefone
// legado. A view member_directory expõe só estas colunas; o fallback
// para profiles usa a mesma lista, nunca select('*').
const DIRECTORY_COLUMNS = 'id, full_name, display_name, photo_url, status, '
  + 'course, entry_year, entry_date, entry_season_id, '
  + 'primary_subsystem_id, skills, is_pilot, created_at, updated_at';

type SupabaseBrowserClient = NonNullable<
  ReturnType<typeof getSupabaseBrowserClient>>;

/** RPC auditada de leitura sensível. Ambiente ainda sem a 0048 tem a
 *  assinatura antiga de 3 argumentos (0018): repete sem p_action, com
 *  a mesma conferência de permissão e log de terceiro no servidor. */
async function rpcGetMemberSensitive(
  supabase: SupabaseBrowserClient,
  memberId: string,
  category: SensitiveCategoryInput,
  purpose: string | null,
  action: 'consulta' | 'modo_emergencia',
): Promise<{ data: unknown; error: { message: string } | null }> {
  const first = await supabase.rpc('get_member_sensitive', {
    p_member: memberId, p_category: category,
    p_purpose: purpose, p_action: action,
  });
  if (!first.error) return { data: first.data, error: null };
  const missing = first.error.code === 'PGRST202'
    || /get_member_sensitive|p_action/i.test(first.error.message);
  if (!missing) return { data: null, error: first.error };
  const retry = await supabase.rpc('get_member_sensitive', {
    p_member: memberId, p_category: category, p_purpose: purpose,
  });
  return { data: retry.data, error: retry.error };
}

/** Linha sensível vinda da RPC: login_email sai do objeto guardado e
 *  volta separado, só para quem pediu a categoria dados_pessoais. */
function splitLoginEmail(row: unknown): {
  row: Record<string, unknown> | null; loginEmail?: string;
} {
  if (!row || typeof row !== 'object' || Array.isArray(row)) {
    return { row: null };
  }
  const { login_email: loginEmail, ...rest } =
    row as Record<string, unknown>;
  return {
    row: rest,
    loginEmail: typeof loginEmail === 'string' ? loginEmail : undefined,
  };
}

/** Leitura paginada de uma tabela ou view (OR3): páginas por range
 *  com ordenação estável e contagem exata, até esgotar ou bater no
 *  teto de segurança com estado parcial declarado. Substitui o teto
 *  silencioso de 500 sem ordem. A RLS continua decidindo o que volta:
 *  tabela restrita volta vazia ou com erro para quem não pode lê-la,
 *  e o estado registrado distingue os dois casos. */
async function fetchCollectionPaged(
  supabase: SupabaseBrowserClient,
  table: string,
  columns = '*',
): Promise<{
  rows: Record<string, unknown>[];
  info: CollectionLoadInfo;
  error: { message: string } | null;
}> {
  const order = stableOrderColumns(table);
  const result = await fetchPagedRows<Record<string, unknown>>(
    async (from, to) => {
      let query = supabase.from(table)
        .select(columns, { count: 'exact' });
      for (const column of order) {
        query = query.order(column, { ascending: true });
      }
      const { data: rows, error, count } = await query.range(from, to);
      return {
        rows: (rows ?? null) as Record<string, unknown>[] | null,
        count: count ?? null,
        error,
      };
    },
  );
  return { rows: result.rows, info: result.info, error: result.error };
}

const EMPTY: HubData = {
  seasons: [], members: [], prototypes: [], subsystems: [], projects: [], tasks: [],
  task_comments: [], task_checklist_items: [], task_links: [], task_history: [],
  announcements: [], events: [], inventory_items: [], inventory_transactions: [],
  tools: [], purchase_requests: [], financial_transactions: [],
  finance_goals: [], finance_goal_history: [], sponsors: [],
  sponsor_contacts: [], sponsorship_contributions: [],
  sponsorship_financial_amounts: [], sponsor_status_history: [],
  competitions: [], competition_entries: [],
  competition_results: [], competition_awards: [],
  prototype_photos: [], competition_checklists: [],
  competition_participants: [],
  driver_records: [], recruitment_processes: [], candidates: [],
  knowledge_articles: [], documents: [], suppliers: [], validation_records: [],
  nonconformities: [], notifications: [], ideas: [], idea_votes: [], reminders: [],
  entity_relationships: [], task_dependencies: [], graph_views: [],
  graph_node_positions: [], impact_simulations: [],
  member_personal_data: [], member_health_data: [],
  member_emergency_contacts: [], member_history: [],
  sensitive_access_logs: [], member_data_requests: [],
  member_completeness: [], member_birthdays: [],
  ai_conversations: [], ai_messages: [], ai_memories: [],
  ai_action_runs: [], ai_audit_logs: [], ai_usage_records: [],
  ai_knowledge_chunks: [], ai_drafts: [], ai_settings: [],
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
const MANAGER_ROLES = (Object.keys(ROLE_PERMISSIONS) as RoleSlug[])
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
const DEMO_KEY = 'calangoverso-demo-v17';

/** Pessoa atual com o selo técnico resolvido (system_admins). Cargo,
// função Piloto (is_pilot) e selo são coisas separadas na interface. */
export type CurrentUser = Member & {
  isSystemAdmin: boolean;
  is_pilot?: boolean;
};

interface HierarchyState {
  gestaoNucleos: GestaoNucleo[];
  nucleoMembers: NucleoMember[];
  systemAdminIds: string[];
  /** false quando as tabelas novas ainda não existem neste ambiente:
   *  a interface declara a falta em vez de fingir selo, função ou núcleo. */
  available: boolean;
  notice: string | null;
}

interface RoleChangeRequestsState {
  requests: RoleChangeRequest[];
  available: boolean;
  notice: string | null;
}

const EMPTY_ROLE_CHANGE_REQUESTS: RoleChangeRequestsState = {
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
  'Dashboard do Financeiro indisponível neste ambiente: falta aplicar a migration 0047 (financeiro restrito e meta de captação) no Supabase. Nada foi gravado.';
export const MISSING_0048_MESSAGE =
  'Leitura sensível auditada indisponível neste ambiente: falta aplicar a migration 0048 (leitura sensível auditada) no Supabase. Nada foi revelado.';

/** Tabela/coluna das CP1/CP2 ausente neste ambiente (0039/0040 ainda
 *  não aplicadas): a escrita degrada declarando a falta, nunca finge
 *  sucesso nem grava sem o vínculo. */
function missingCompetitionMigrationMessage(
  collection: Collection,
  error: { code?: string; message?: string },
  patch?: Record<string, unknown> | null,
): string | null {
  const message = error.message ?? '';
  const missingTable = error.code === '42P01' || error.code === 'PGRST205'
    || /relation .* does not exist|Could not find the table/i.test(message);
  const missingColumn = error.code === '42703' || error.code === 'PGRST204'
    || /column .* does not exist|Could not find the .* column/i.test(message);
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
function isMissingNucleoRpc(
  error: { code?: string; message?: string },
): boolean {
  const message = error.message ?? '';
  return /p_nucleo_id/i.test(message)
    || (error.code === 'PGRST202'
      && /approve_registration|assign_member_roles_subsystems|request_role_change/i
        .test(message));
}


/** Liderança do núcleo Financeiro (0047) a partir dos vínculos. */
function financeLeaderOf(
  memberId: string, hierarchy: HierarchyState,
): boolean {
  const nucleo = hierarchy.gestaoNucleos.find(
    (n) => n.slug === 'financeiro-compras-logistica');
  return Boolean(nucleo && hierarchy.nucleoMembers.some(
    (link) => link.user_id === memberId
      && link.nucleo_id === nucleo.id && link.is_leader));
}

const EMPTY_HIERARCHY: HierarchyState = {
  gestaoNucleos: [], nucleoMembers: [], systemAdminIds: [],
  available: false, notice: null,
};

/** Núcleos [DEMO] do modo demonstração: os seis nomes oficiais, com
 *  vínculos fictícios das pessoas fictícias de Gestão. */
function demoHierarchy(): HierarchyState {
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
function demoScopeFence(): ScopeFenceState {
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
const PREF_KEY = 'calangoverso-prefs-v1';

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
const COLUMNS_BY_TABLE: Record<string, string> = {
  ai_knowledge_chunks: 'id, source_type, source_id, title, section, '
    + 'version, content, required_permission, subsystem_id, '
    + 'created_at, updated_at',
  ai_usage_records: 'id, actor_id, mode, provider, model, '
    + 'input_tokens, output_tokens, estimated_cost_usd, usage_source, '
    + 'created_at',
  ai_audit_logs: 'id, actor_id, action, tool, detail, created_at',
  ai_settings: 'id, external_search_enabled, daily_message_limit, '
    + 'monthly_budget_usd, retention_days, created_at, updated_at',
  ai_memories: 'id, scope, scope_id, content, status, origin, '
    + 'owner_id, proposed_by, approved_by, valid_until, created_at, '
    + 'updated_at',
};

function columnsForTable(table: string): string {
  return COLUMNS_BY_TABLE[table] ?? '*';
}

type PagedRows = Awaited<ReturnType<typeof fetchCollectionPaged>>;

async function fetchLinksPaged(
  supabase: SupabaseBrowserClient,
  table: string, columns: string, order: string[],
): Promise<PagedRows> {
  const result = await fetchPagedRows<Record<string, unknown>>(
    async (from, to) => {
      let query = supabase.from(table)
        .select(columns, { count: 'exact' });
      for (const column of order) {
        query = query.order(column, { ascending: true });
      }
      const { data: rows, error, count } = await query.range(from, to);
      return {
        rows: (rows ?? null) as Record<string, unknown>[] | null,
        count: count ?? null, error,
      };
    },
  );
  return { rows: result.rows, info: result.info, error: result.error };
}

/** Diretório institucional sem e-mail de login (view da 0048), com
 *  fallback para profiles nas mesmas colunas nomeadas. */
async function fetchDirectoryPaged(
  supabase: SupabaseBrowserClient,
): Promise<PagedRows> {
  const fetchDirectory = (table: string) =>
    fetchPagedRows<Record<string, unknown>>(async (from, to) => {
      const { data: rows, error, count } = await supabase.from(table)
        .select(DIRECTORY_COLUMNS, { count: 'exact' })
        .order('full_name', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to);
      return {
        rows: (rows ?? null) as Record<string, unknown>[] | null,
        count: count ?? null, error,
      };
    });
  const directory = await fetchDirectory('member_directory');
  const result = directory.error
    ? await fetchDirectory('profiles')
    : directory;
  return { rows: result.rows, info: result.info, error: result.error };
}

interface HierarchyBundle {
  hierarchy: HierarchyState;
  nucleoRows: Record<string, unknown>[];
  nucleoMemberRows: Record<string, unknown>[];
  systemAdminIds: string[];
}

/** Hierarquia H1+H2: selo técnico, núcleos de Gestão e vínculos,
 *  com colunas nomeadas. Sem as migrations, degrada declarando. */
async function fetchHierarchyBundle(
  supabase: SupabaseBrowserClient,
): Promise<HierarchyBundle> {
  const [adminResult, nucleoResult, nucleoMemberResult] =
    await Promise.all([
      fetchLinksPaged(supabase, 'system_admins',
        'user_id, granted_by, approved_by, created_at', ['user_id']),
      fetchLinksPaged(supabase, 'gestao_nucleos',
        'id, slug, name, sort_order, is_active', ['id']),
      fetchLinksPaged(supabase, 'nucleo_members',
        'user_id, nucleo_id, is_primary, is_leader',
        ['user_id', 'nucleo_id']),
    ]);
  const systemAdminIds = adminResult.rows
    .map((row) => String(row.user_id ?? ''))
    .filter(Boolean);
  const missing = Boolean(
    adminResult.error || nucleoResult.error || nucleoMemberResult.error);
  return {
    hierarchy: {
      gestaoNucleos: nucleoResult.rows
        .map(normalizeNucleoRow)
        .sort((a, b) => (a.sort_order ?? 99) - (b.sort_order ?? 99)
          || a.name.localeCompare(b.name, 'pt-BR')),
      nucleoMembers: nucleoMemberResult.rows
        .map(normalizeNucleoMemberRow)
        .filter((link) => link.user_id && link.nucleo_id),
      systemAdminIds,
      available: !missing,
      notice: missing ? HIERARCHY_MIGRATION_NOTICE : null,
    },
    nucleoRows: nucleoResult.rows,
    nucleoMemberRows: nucleoMemberResult.rows,
    systemAdminIds,
  };
}

/** Membros do diretório com cargos, subsistemas, selo, função e
 *  núcleos resolvidos. E-mail de login só da própria pessoa, vindo
 *  da sessão ou preservado do estado atual na recarga escopada. */
function buildMembersFromRows(input: {
  profiles: Record<string, unknown>[];
  userRoles: Record<string, unknown>[];
  subMembers: Record<string, unknown>[];
  hierarchy: HierarchyState;
  nucleoRows: Record<string, unknown>[];
  uid: string;
  authEmail: string;
}): Member[] {
  const rolesByUser = new Map<string, RoleSlug[]>();
  for (const row of input.userRoles as unknown as
    { user_id: string; roles: { slug: RoleSlug } | null }[]) {
    if (!row.roles) continue;
    rolesByUser.set(row.user_id,
      [...(rolesByUser.get(row.user_id) ?? []), row.roles.slug]);
  }
  const subsByUser = new Map<string, string[]>();
  const primaryByUser = new Map<string, string>();
  for (const row of input.subMembers as
    { user_id: string; subsystem_id: string; is_primary?: boolean }[]) {
    subsByUser.set(row.user_id,
      [...(subsByUser.get(row.user_id) ?? []), row.subsystem_id]);
    if (row.is_primary) primaryByUser.set(row.user_id, row.subsystem_id);
  }
  const nucleoLinks = input.hierarchy.nucleoMembers;
  return input.profiles.map((p) => {
    const links = nucleoLinks.filter((link) => link.user_id === p.id);
    return {
      ...(p as unknown as Member),
      email: p.id === input.uid ? input.authEmail : '',
      phone: undefined,
      roles: rolesByUser.get(p.id as string) ?? [],
      subsystem_ids: subsByUser.get(p.id as string) ?? [],
      primary_subsystem_id: (p.primary_subsystem_id as string | undefined)
        ?? primaryByUser.get(p.id as string),
      is_pilot: Boolean(p.is_pilot),
      is_system_admin: input.hierarchy.systemAdminIds.includes(
        p.id as string),
      isSystemAdmin: input.hierarchy.systemAdminIds.includes(
        p.id as string),
      nucleo_ids: links.map((link) => link.nucleo_id),
      primary_nucleo_id: links.find((link) => link.is_primary)?.nucleo_id,
      nucleo_leader_ids: links.filter((link) => link.is_leader)
        .map((link) => link.nucleo_id),
      finance_leader: links.some((link) => link.is_leader
        && input.nucleoRows.some((row) => row.id === link.nucleo_id
          && row.slug === 'financeiro-compras-logistica')),
    } as Member;
  });
}

async function fetchScopeFenceState(
  supabase: SupabaseBrowserClient,
): Promise<ScopeFenceState> {
  const [
    { data: fenceRows, error: fenceError },
    { data: warningRows, error: warningError },
  ] = await Promise.all([
    supabase.from('scope_fence_settings')
      .select('id, mode, updated_by, updated_at').limit(1),
    // Lista de recentes com sonda: 101 prova truncamento e o aviso
    // declara, em vez de fingir que são todos (OR3).
    supabase.from('scope_fence_warnings')
      .select('id, actor_id, area, action, table_name, record_id, record_label, subsystem_id, nucleo_id, mode, created_at')
      .order('created_at', { ascending: false })
      .order('id', { ascending: false }).limit(101),
  ]);
  const fenceSettings = normalizeScopeFenceSettings(
    ((fenceRows ?? []) as Record<string, unknown>[])[0]);
  if (fenceError || !fenceSettings.mode) {
    return { ...EMPTY_SCOPE_FENCE, notice: SCOPE_FENCE_MISSING_NOTICE };
  }
  return {
    mode: fenceSettings.mode,
    available: true,
    notice: warningError
      ? 'Avisos de cerca são conferidos pela Capitania e pela Vice-capitania.'
      : (warningRows ?? []).length > 100
        ? 'Mostrando os 100 avisos de cerca mais recentes. Há avisos mais antigos fora desta lista.'
        : null,
    warnings: warningError
      ? []
      : ((warningRows ?? []) as Record<string, unknown>[])
        .slice(0, 100)
        .map(normalizeScopeFenceWarning)
        .filter((warning) => warning.id),
    updatedBy: fenceSettings.updatedBy,
    updatedAt: fenceSettings.updatedAt,
  };
}

async function fetchRoleChangeRequestsState(
  supabase: SupabaseBrowserClient,
): Promise<RoleChangeRequestsState> {
  const { data: rows, error } = await supabase
    .from('role_change_requests')
    .select('id, member_id, requested_by, current_role_slugs, requested_role_slugs, requested_subsystem_ids, requested_primary_subsystem_id, requested_nucleo_id, justification, status, decided_by, decision_note, created_at, decided_at')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(101);
  if (error) {
    return {
      requests: [], available: false,
      notice: ROLE_CHANGE_REQUESTS_MISSING_NOTICE,
    };
  }
  return {
    requests: (rows ?? []).slice(0, 100) as unknown as RoleChangeRequest[],
    available: true,
    notice: (rows ?? []).length > 100
      ? 'Mostrando as 100 solicitações de cargo mais recentes. Há solicitações mais antigas fora desta lista.'
      : null,
  };
}


/** Estado de leitura de uma coleção nesta sessão (OR3, definido em
 *  lib/collection-load.ts). Ausente no mapa = ainda não buscada
 *  (preguiçosa esperando o hub, ou carga inicial em andamento).
 *  'carregada' inclui vazio conferido; 'parcial' é teto de segurança
 *  com registro fora da leitura, declarado na interface; 'erro' é
 *  falha de leitura, nunca prova de "nenhum registro". */
export type { CollectionLoadInfo, CollectionLoadState };

export type SensitiveCategoryInput =
  'dados_pessoais' | 'saude' | 'emergencia';

/** Sensível de UMA pessoa, carregado sob demanda e guardado só no
 *  estado local de quem abriu. Campo ausente (undefined) é categoria
 *  não pedida ou sem permissão; null é categoria lida e sem cadastro. */
export interface MemberSensitiveData {
  memberId: string;
  personal?: MemberPersonalData | null;
  health?: MemberHealthData | null;
  emergency?: MemberEmergencyContact[];
  /** E-mail de login, só junto da categoria dados_pessoais auditada. */
  loginEmail?: string;
}

interface HubContextValue {
  mode: 'demo' | 'supabase';
  data: HubData;
  loading: boolean;
  loadError: string | null;
  currentUser: CurrentUser | null;
  /** Núcleos de Gestão e vínculos (gestao_nucleos + nucleo_members). */
  gestaoNucleos: GestaoNucleo[];
  nucleoMembers: NucleoMember[];
  /** Quem tem o selo técnico de Administrador (system_admins). */
  systemAdminIds: string[];
  /** false sem as migrations H1/H2 neste ambiente: selo, função e
   *  núcleos aparecem como indisponíveis, com aviso, sem fingir. */
  hierarchyAvailable: boolean;
  hierarchyNotice: string | null;
  /** Cerca de escopo H3: modo aviso ou trava dura, avisos para o
   *  comando conferir e degradação honesta sem a tabela da cerca. */
  scopeFence: ScopeFenceState;
  /** Troca o modo da cerca. Só Capitania com selo técnico, com a
   *  consequência confirmada na tela antes de chamar. */
  setScopeFenceMode: (mode: ScopeFenceMode) => Promise<boolean>;
  /** Solicitações de mudança de cargo (0037) visíveis para esta pessoa:
   *  as próprias, as sobre si e, para administrador, todas. */
  roleChangeRequests: RoleChangeRequest[];
  /** false sem a migration 0037 neste ambiente: a fila aparece como
   *  indisponível, com aviso, sem fingir lista vazia conferida. */
  roleChangeRequestsAvailable: boolean;
  roleChangeRequestsNotice: string | null;
  /** Não administrador sem autoridade direta solicita e aguarda um
   *  administrador autorizar. Não aplica cargo nenhum. */
  requestRoleChange: (
    memberId: string, roles: RoleSlug[], subsystemIds: string[] | null,
    primarySubsystemId: string | null, justification: string,
    nucleoId?: string | null,
  ) => Promise<boolean>;
  /** Só administrador ativo autoriza ou recusa, nunca a própria
   *  solicitação nem solicitação sobre si mesmo. */
  decideRoleChangeRequest: (
    requestId: string, approve: boolean, decisionNote?: string,
  ) => Promise<boolean>;
  cancelRoleChangeRequest: (requestId: string) => Promise<boolean>;
  /** Concede ou remove o selo técnico. Só quem já é administrador,
   *  nunca para si mesmo nem para trainee, último selo protegido. */
  setSystemAdmin: (memberId: string, grant: boolean) => Promise<boolean>;
  /** Concede ou remove a função Piloto. Só Capitania e Vice-capitania. */
  setPilotFunction: (memberId: string, grant: boolean) => Promise<boolean>;
  /** Vincula ou desvincula pessoa de núcleo de Gestão, com principal
   *  e liderança. Capitania, Vice ou Gerente de Gestão. */
  setNucleoMembership: (
    memberId: string, nucleoId: string,
    patch: { member: boolean; isPrimary?: boolean; isLeader?: boolean },
  ) => Promise<boolean>;
  /** Nomeia a liderança de um núcleo, trocando a anterior na mesma
   *  operação para o núcleo não ficar sem líder no meio. */
  setNucleoLeader: (nucleoId: string, memberId: string) => Promise<boolean>;
  /** Id autenticado no Supabase, mesmo sem perfil (cadastro aguardando
   *  aprovação: perfil só surge depois de aprovado na Administração). */
  authUserId: string | null;
  pendingRegistrations: PendingRegistration[];
  approveRegistration: (
    userId: string, roleSlug: RoleSlug, subsystemId?: string | null,
    nucleoId?: string | null,
  ) => Promise<boolean>;
  rejectRegistration: (userId: string) => Promise<boolean>;
  selectedSeasonId: string | null;
  selectedPrototypeId: string | null;
  setSelectedSeasonId: (id: string | null) => void;
  setSelectedPrototypeId: (id: string | null) => void;
  selectDemoProfile: (memberId: string) => void;
  signOut: () => Promise<void>;
  resetDemo: () => void;
  addRecord: <C extends Collection>(collection: C, record: Partial<HubData[C][number]> & Record<string, unknown>) => Promise<boolean>;
  /** Como addRecord, devolvendo o id gravado (CalangoGPT: conversa/mensagem/prévia
   *  precisam do id real nos dois modos; no Supabase o id vem do banco). */
  addRecordReturning: <C extends Collection>(collection: C, record: Partial<HubData[C][number]> & Record<string, unknown>) => Promise<string | null>;
  updateRecord: <C extends Collection>(collection: C, id: string, patch: Partial<HubData[C][number]>) => Promise<boolean>;
  removeRecord: (collection: Collection, id: string) => Promise<boolean>;
  inventoryMove: (itemId: string, type: InventoryMoveType, quantity: number, reason?: string) => Promise<{ ok: boolean; message: string }>;
  /** Exclui item + movimentações/reservas/recebimentos ligados (0025).
   *  Supabase: RPC transacional delete_inventory_item (inventory.manage
   *  conferida no servidor, auditoria gravada). Demo: espelho local,
   *  incluindo o estado do fluxo operacional em localStorage. */
  deleteInventoryItem: (itemId: string) => Promise<{ ok: boolean; message: string }>;
  adoptIdea: (ideaId: string, adopterName: string, adopterRole: RicRole) => Promise<boolean>;
  assignRoles: (
    memberId: string, roles: RoleSlug[], subsystemIds: string[],
    primarySubsystemId?: string | null, nucleoId?: string | null,
  ) => Promise<boolean>;
  /** Temporada atual (0029): Supabase pela RPC set_current_season
   *  (admin.access, transacional); sem a RPC, recusa declarada, nunca
   *  dois updates soltos. Demo: espelho local com a mesma permissão. */
  setCurrentSeason: (seasonId: string) => Promise<boolean>;
  /** Auditoria de acesso sensível (consulta/revelação/exportação/emergência):
   *  grava categoria/ação/finalidade, nunca o valor. Supabase: RPC
   *  log_sensitive_access (confere permissão no servidor); demo: log local.
   *  sensitiveExport distingue exportação com campo sensível (só
   *  Capitania ou ficha própria) da institucional (Capitania e Vice). */
  logSensitiveAccess: (input: {
    targetMemberId?: string;
    category: SensitiveAccessLog['category'];
    action: SensitiveAccessLog['action'];
    purpose?: string;
    sensitiveExport?: boolean;
  }) => Promise<boolean>;
  /** Leitura sensível por alvo e categoria (0048), pela RPC auditada
   *  get_member_sensitive: log antes de revelar terceiro, finalidade
   *  obrigatória. O resultado NÃO entra no estado global: quem chamou
   *  guarda local e limpa ao fechar. Categoria sem permissão volta
   *  ausente (undefined), nunca vazia fingida. Null em falha ou se a
   *  conta trocou no meio da leitura. Demo: lê do seed fictício. */
  loadMemberSensitive: (
    targetMemberId: string,
    categories: readonly SensitiveCategoryInput[],
    opts?: { purpose?: string; action?: 'consulta' | 'modo_emergencia' },
  ) => Promise<MemberSensitiveData | null>;
  /** Exportação com campo sensível (0048): leitura em lote pela RPC
   *  auditada, só Capitania ou a própria ficha. O log de exportação é
   *  gravado na mesma transação; quem chama não loga antes. */
  loadMembersSensitiveForExport: (
    memberIds: readonly string[],
    categories: readonly SensitiveCategoryInput[],
    purpose: string,
  ) => Promise<Map<string, MemberSensitiveData> | null>;
  /** Logs de acesso sensível sob demanda, para estado local de quem
   *  abriu a auditoria. Sem alvo: exportações e consultas visíveis
   *  para quem tem members.view_access_logs (RLS decide). */
  loadSensitiveAccessLogs: (
    targetMemberId?: string,
  ) => Promise<SensitiveAccessLog[] | null>;
  /** Duplicidade da importação sem baixar e-mail nem CPF de ninguém
   *  (0048). Null quando a conferência no servidor está indisponível:
   *  quem chama declara e usa só o que já tem em memória. */
  checkImportDuplicates: (
    emails: readonly string[], cpfs: readonly string[],
  ) => Promise<{ emails: Set<string>; cpfs: Set<string> } | null>;
  toast: (message: string, kind?: 'ok' | 'erro') => void;
  refresh: () => Promise<void>;
  /** Recarga escopada após escrita pontual (OR4): relê só as
   *  coleções e fases pedidas, em paralelo, com a mesma geração,
   *  dono e estado parcial ou erro da carga inicial. Coleção que
   *  falha mantém as linhas atuais e declara erro, nunca vira
   *  vazia. Devolve false se algo falhou. Demo: estado local já é
   *  a fonte, devolve true sem rede. */
  refreshCollections: (
    scopes: readonly RefreshScope[],
  ) => Promise<boolean>;
  /** Coleções preguiçosas já carregadas nesta sessão (Fase 10): a casca
   *  do hub só renderiza o módulo quando as dele estão aqui — coleção
   *  ainda não buscada nunca aparece como "nenhum registro". Demo: o
   *  seed inteiro já está em memória, todas constam como carregadas. */
  loadedCollections: readonly Collection[];
  /** Busca sob demanda as coleções preguiçosas pedidas (lib/
   *  lazy-collections.ts), uma vez por sessão/usuário; chamadas
   *  simultâneas dividem a mesma busca. Erro de leitura é visível
   *  (banner loadError) e NÃO marca como carregada — a próxima
   *  entrada tenta de novo. Devolve false se algo falhou. */
  ensureCollections: (collections: readonly Collection[]) => Promise<boolean>;
  /** Sinal honesto por coleção (carga inicial e preguiçosas), para
   *  ninguém afirmar "nada pendente" sobre coleção não lida ou com erro
   *  de leitura (vazio honesto do mascote). Quem consome só deve olhar
   *  as coleções cuja permissão a pessoa tem: tabela restrita pode
   *  voltar 'erro' por RLS para quem não pode abri-la, e isso não é
   *  pendência nem falha para essa pessoa. Demo: tudo 'carregada',
   *  o seed inteiro está em memória. Sensíveis de terceiro seguem fora:
   *  carga própria por alvo (loadMemberSensitive), sem sinal aqui. */
  collectionLoadState: Readonly<Partial<Record<Collection, CollectionLoadState>>>;
  /** Contagem por coleção (OR3): linhas em memória e total visível,
   *  para indicador e relatório declararem parcial com número em
   *  vez de apresentar subconjunto como total. */
  collectionLoadInfo: Readonly<Partial<Record<Collection, CollectionLoadInfo>>>;
}

const HubContext = createContext<HubContextValue | null>(null);

export function useHub(): HubContextValue {
  const ctx = useContext(HubContext);
  if (!ctx) throw new Error('useHub fora do HubProvider');
  return ctx;
}

/** Garante os campos do cronograma (0006) mesmo vindos de banco/demo antigo:
 *  depends_on_ids/is_milestone sempre presentes, cor do subsistema pelo slug. */
function normalizeData(input: HubData): HubData {
  return {
    ...EMPTY,
    ...input,
    subsystems: (input.subsystems ?? []).map((sub) => ({
      ...sub,
      color: sub.color ?? undefined,
    })),
    tasks: (input.tasks ?? []).map((t) => ({
      ...t,
      is_milestone: Boolean(t.is_milestone),
      depends_on_ids: Array.isArray(t.depends_on_ids) ? t.depends_on_ids : [],
      assignee_ids: Array.isArray(t.assignee_ids) ? t.assignee_ids : [],
    })),
    // RIC (0007): status genérico antigo é mapeado, Nº do RIC ausente é
    // atribuído em ordem de criação e waiting_since cai para created_at.
    ideas: (() => {
      const sorted = [...(input.ideas ?? [])].sort((a, b) =>
        a.created_at.localeCompare(b.created_at));
      let next = nextRicNumber(sorted);
      const numberById = new Map<string, number>();
      for (const idea of sorted) {
        numberById.set(idea.id, idea.ric_number ?? next++);
      }
      return (input.ideas ?? []).map((idea) => ({
        ...idea,
        ric_number: numberById.get(idea.id),
        status: mapLegacyIdeaStatus(idea.status as string),
        author_role: idea.author_role && RIC_ROLES.includes(idea.author_role)
          ? idea.author_role : undefined,
        adopter_role: idea.adopter_role && RIC_ROLES.includes(idea.adopter_role)
          ? idea.adopter_role : undefined,
        waiting_since: idea.waiting_since ?? idea.created_at,
      }));
    })(),
    task_comments: input.task_comments ?? [],
    task_checklist_items: (input.task_checklist_items ?? []).map((i) => ({
      ...i, is_done: Boolean(i.is_done), sort_order: i.sort_order ?? 0,
    })),
    task_links: input.task_links ?? [],
    task_history: input.task_history ?? [],
    idea_votes: input.idea_votes ?? [],
    reminders: (input.reminders ?? []).map((r) => ({ ...r, is_done: Boolean(r.is_done) })),
    entity_relationships: input.entity_relationships ?? [],
    task_dependencies: (input.task_dependencies ?? []).map((d) => ({
      ...d, lag_days: Number(d.lag_days ?? 0),
    })),
    graph_views: input.graph_views ?? [],
    graph_node_positions: input.graph_node_positions ?? [],
    impact_simulations: input.impact_simulations ?? [],
    // identity_model (0032) só trafega 'novo'/'antigo'; valor fora disso
    // (ou coluna ainda ausente) vira ausente, nunca modelo presumido.
    member_personal_data: (input.member_personal_data ?? []).map((x) => ({
      ...x,
      identity_model: x.identity_model === 'novo'
        || x.identity_model === 'antigo' ? x.identity_model : undefined,
    })),
    // Aniversários: no Supabase vêm da view (dia/mês). Sem linhas (demo
    // ou migration 0026 ainda não aplicada) derivam das linhas de dados
    // pessoais já presentes na memória, expondo só dia/mês.
    member_birthdays: (input.member_birthdays?.length
      ? input.member_birthdays
      : (input.member_personal_data ?? [])
        .map((x) => birthdayFromBirthDate(x.member_id, x.birth_date))
        .filter((x): x is NonNullable<typeof x> => x !== null)),
    member_health_data: input.member_health_data ?? [],
    member_emergency_contacts: (input.member_emergency_contacts ?? []).map((c) => ({
      ...c, is_primary: Boolean(c.is_primary), sort_order: c.sort_order ?? 0,
    })),
    member_history: input.member_history ?? [],
    sensitive_access_logs: input.sensitive_access_logs ?? [],
    member_data_requests: input.member_data_requests ?? [],
    ai_conversations: (input.ai_conversations ?? []).map((c) => ({
      ...c, is_archived: Boolean(c.is_archived),
      is_favorite: Boolean(c.is_favorite), context: c.context ?? '[]',
    })),
    ai_messages: input.ai_messages ?? [],
    ai_memories: input.ai_memories ?? [],
    ai_action_runs: input.ai_action_runs ?? [],
    ai_audit_logs: input.ai_audit_logs ?? [],
    ai_usage_records: input.ai_usage_records ?? [],
    ai_knowledge_chunks: input.ai_knowledge_chunks ?? [],
    ai_drafts: input.ai_drafts ?? [],
    ai_settings: input.ai_settings ?? [],
    competition_entries: input.competition_entries ?? [],
    competition_results: input.competition_results ?? [],
    competition_awards: input.competition_awards ?? [],
    prototype_photos: input.prototype_photos ?? [],
    competition_checklists: (input.competition_checklists ?? []).map((i) => ({
      ...i, is_done: Boolean(i.is_done), sort_order: i.sort_order ?? 0,
    })),
    competition_participants: input.competition_participants ?? [],
    sponsor_contacts: input.sponsor_contacts ?? [],
    sponsorship_contributions: input.sponsorship_contributions ?? [],
    sponsorship_financial_amounts: input.sponsorship_financial_amounts ?? [],
    sponsor_status_history: input.sponsor_status_history ?? [],
    finance_goals: input.finance_goals ?? [],
    finance_goal_history: input.finance_goal_history ?? [],
    // Completude: no Supabase vem da view; sem linhas (demo ou migration
    // ainda não aplicada) é derivada localmente das coleções presentes.
    member_completeness: (input.member_completeness?.length
      ? input.member_completeness
      : (input.members ?? []).map((m) => computeCompleteness(
        m,
        (input.member_personal_data ?? []).find((x) => x.member_id === m.id),
        (input.member_health_data ?? []).find((x) => x.member_id === m.id),
        (input.member_emergency_contacts ?? []).filter((x) => x.member_id === m.id).length,
        Date.now(),
        { subsystems: input.subsystems ?? [] },
      ))),
  };
}

// ---------------------------------------------------------------------------
// Membros (0012) — regras equivalentes no demo e no Supabase.
// Demo não tem servidor: o store aplica as MESMAS regras da RLS (categoria
// sensível só própria pessoa ou permissão granular; autocadastro sem elevar
// privilégio) para o comportamento testado ser o comportamento real.
// ---------------------------------------------------------------------------
const SENSITIVE_COLLECTION_CATEGORY: Partial<Record<Collection, 'dados_pessoais' | 'saude' | 'emergencia'>> = {
  member_personal_data: 'dados_pessoais',
  member_health_data: 'saude',
  member_emergency_contacts: 'emergencia',
};

function sensitiveLogRecord(
  actorId: string | null,
  targetMemberId: string | undefined,
  category: SensitiveAccessLog['category'],
  action: SensitiveAccessLog['action'],
  purpose?: string,
): SensitiveAccessLog {
  return {
    id: uid('sal'), actor_id: actorId ?? undefined,
    target_member_id: targetMemberId, category, action, purpose,
    created_at: new Date().toISOString(),
  };
}

function memberHistoryRecord(
  memberId: string,
  eventType: MemberHistoryEvent['event_type'],
  detail: string,
  actorId: string | null,
): MemberHistoryEvent {
  return {
    id: uid('mh'), member_id: memberId, event_type: eventType, detail,
    actor_id: actorId ?? undefined, created_at: new Date().toISOString(),
  };
}

// Histórico da tarefa no DEMO (P2 item 11): equivalente local do trigger da
// migration 0009 — cada escrita em tarefa/comentário/checklist/link gera o
// evento com ator e data. No Supabase quem grava é o trigger (o cliente não
// tem insert em task_history). Nada de passado inventado: só o que acontece
// a partir da escrita.
function demoHistoryEvents(
  collection: Collection,
  action: 'add' | 'update' | 'remove',
  before: Rec | null,
  after: Rec | null,
  actorId: string | null,
): TaskHistoryEvent[] {
  const rec = after ?? before;
  if (!rec) return [];
  const at = new Date().toISOString();
  const event = (
    taskId: string, eventType: TaskHistoryEvent['event_type'], detail: string,
  ): TaskHistoryEvent => ({
    id: uid('hist'), task_id: taskId, actor_id: actorId,
    event_type: eventType, detail, created_at: at,
  });
  if (collection === 'tasks') {
    if (action === 'add') return [event(rec.id, 'criada', 'Tarefa criada.')];
    if (action === 'update' && before && after) {
      const events: TaskHistoryEvent[] = [];
      if (before.status !== after.status) {
        const from = TASK_STATUS_LABELS[before.status as keyof typeof TASK_STATUS_LABELS] ?? String(before.status);
        const to = TASK_STATUS_LABELS[after.status as keyof typeof TASK_STATUS_LABELS] ?? String(after.status);
        const type = after.status === 'concluido' ? 'concluida'
          : before.status === 'concluido' ? 'reaberta' : 'status';
        events.push(event(rec.id, type, `Status: ${from} → ${to}.`));
      }
      const watched: [string, string][] = [
        ['title', 'título'], ['priority', 'prioridade'], ['due_at', 'prazo'],
        ['starts_at', 'início'], ['project_id', 'projeto'],
        ['subsystem_id', 'subsistema'], ['assignee_ids', 'responsáveis'],
        ['depends_on_ids', 'dependências'], ['is_milestone', 'marco'],
      ];
      const changed = watched
        .filter(([key]) => JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null))
        .map(([, label]) => label);
      if (changed.length) {
        events.push(event(rec.id, 'editada', `Editou: ${changed.join(', ')}.`));
      }
      return events;
    }
    return [];
  }
  const taskId = String(rec.task_id ?? '');
  if (!taskId) return [];
  if (collection === 'task_comments') {
    return [event(taskId, 'comentario',
      action === 'remove' ? 'Comentário excluído.' : 'Comentário adicionado.')];
  }
  if (collection === 'task_checklist_items') {
    if (action === 'add') return [event(taskId, 'checklist', `Checklist: item "${String(rec.title)}" adicionado.`)];
    if (action === 'remove') return [event(taskId, 'checklist', `Checklist: item "${String(rec.title)}" removido.`)];
    if (before && after && before.is_done !== after.is_done) {
      return [event(taskId, 'checklist',
        `Checklist: "${String(after.title)}" ${after.is_done ? 'concluído' : 'reaberto'}.`)];
    }
    return [];
  }
  if (collection === 'task_links') {
    return [event(taskId, 'link',
      action === 'remove'
        ? `Link de evidência "${String(rec.label)}" removido.`
        : `Link de evidência "${String(rec.label)}" adicionado.`)];
  }
  return [];
}

function withDemoHistory(
  next: HubData, events: TaskHistoryEvent[],
): HubData {
  if (events.length === 0) return next;
  return { ...next, task_history: [...events, ...next.task_history] };
}

// undefined é removido (campo não tocado); null EXPLÍCITO é preservado — é
// assim que reabrir tarefa limpa completed_at/completed_by de verdade.
function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) if (v !== undefined) out[k] = v;
  return out as T;
}

/** Espelho LOCAL de tasks.depends_on_ids a partir de task_dependencies.
 *  No Supabase quem grava o array é o trigger
 *  sync_task_dependency_membership (0010), na mesma transação da
 *  dependência: o cliente nunca faz a segunda escrita por snapshot
 *  (snapshot velho apagava dependência criada por outra pessoa entre
 *  a leitura e a escrita). Aqui só a memória da tela acompanha, para
 *  bloqueio e mapa refletirem na hora; recarregar traz o array do
 *  banco. No demo, este espelho é a própria fonte local coerente. */
function mirrorDependencyMembership(
  next: HubData,
  change: {
    remove?: { predecessorId: string; successorId: string };
    add?: { predecessorId: string; successorId: string };
  },
): HubData {
  if (!change.remove && !change.add) return next;
  return {
    ...next,
    tasks: next.tasks.map((t) => {
      let deps = t.depends_on_ids;
      if (change.remove && t.id === change.remove.successorId) {
        deps = deps.filter((d) => d !== change.remove!.predecessorId);
      }
      if (change.add && t.id === change.add.successorId
        && !deps.includes(change.add.predecessorId)) {
        deps = [...deps, change.add.predecessorId];
      }
      return deps === t.depends_on_ids ? t : { ...t, depends_on_ids: deps };
    }),
  };
}

export function HubProvider({ children }: { children: ReactNode }) {
  const mode = IS_DEMO_MODE ? 'demo' : 'supabase';
  const [data, setData] = useState<HubData>(EMPTY);
  const [loading, setLoading] = useState(!SUPABASE_CONFIG_ERROR);
  const [loadError, setLoadError] = useState<string | null>(SUPABASE_CONFIG_ERROR);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [pendingRegistrations, setPendingRegistrations] = useState<PendingRegistration[]>([]);
  const [selectedSeasonId, setSelectedSeasonId] = useState<string | null>(null);
  const [selectedPrototypeId, setSelectedPrototypeId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<{ id: number; message: string; kind: 'ok' | 'erro' }[]>([]);
  // Hierarquia H1+H2: selo técnico, núcleos de Gestão e vínculos vivem
  // fora de HubData (tabelas próprias), com degradação declarada sem
  // as migrations novas.
  const [hierarchy, setHierarchy] = useState<HierarchyState>(EMPTY_HIERARCHY);
  const hierarchyRef = useRef(hierarchy);
  hierarchyRef.current = hierarchy;
  const [scopeFence, setScopeFence] = useState<ScopeFenceState>(EMPTY_SCOPE_FENCE);
  const scopeFenceRef = useRef(scopeFence);
  scopeFenceRef.current = scopeFence;
  const [roleChangeRequestsState, setRoleChangeRequestsState] =
    useState<RoleChangeRequestsState>(EMPTY_ROLE_CHANGE_REQUESTS);
  const roleChangeRequestsRef = useRef(roleChangeRequestsState);
  roleChangeRequestsRef.current = roleChangeRequestsState;
  const dataRef = useRef(data);
  dataRef.current = data;
  const userRef = useRef(currentUserId);
  userRef.current = currentUserId;
  // Fase 10: coleções preguiçosas já buscadas (por usuário — troca de
  // conta limpa, dado de um login nunca vaza para o próximo) e buscas
  // em voo para deduplicar chamadas simultâneas da casca do hub.
  const [loadedCollections, setLoadedCollections] = useState<readonly Collection[]>(
    () => (mode === 'demo' ? LAZY_COLLECTIONS : []));
  const loadedLazyRef = useRef<Set<Collection>>(
    new Set(mode === 'demo' ? LAZY_COLLECTIONS : []));
  const lazyInFlightRef = useRef(new Map<Collection, Promise<boolean>>());
  const lazyOwnerRef = useRef<string | null>(null);
  const [collectionLoadState, setCollectionLoadState] = useState<
    Readonly<Partial<Record<Collection, CollectionLoadState>>>
  >(() => (mode === 'demo'
    ? Object.fromEntries(
      (Object.keys(EMPTY) as Collection[]).map((c) => [c, 'carregada' as const]),
    )
    : {}));
  const [collectionLoadInfo, setCollectionLoadInfo] = useState<
    Readonly<Partial<Record<Collection, CollectionLoadInfo>>>
  >({});
  const markCollectionState = useCallback((
    entries: Partial<Record<Collection, CollectionLoadState>>,
    infos?: Partial<Record<Collection, CollectionLoadInfo>>,
  ) => {
    setCollectionLoadState((prev) => {
      const changed = (Object.entries(entries) as [Collection, CollectionLoadState][])
        .some(([collection, state]) => prev[collection] !== state);
      return changed ? { ...prev, ...entries } : prev;
    });
    if (infos) {
      setCollectionLoadInfo((prev) => ({ ...prev, ...infos }));
    }
  }, []);
  const markLazyLoaded = useCallback((collections: readonly Collection[]) => {
    let changed = false;
    for (const c of collections) {
      if (!loadedLazyRef.current.has(c)) {
        loadedLazyRef.current.add(c);
        changed = true;
      }
    }
    if (changed) setLoadedCollections([...loadedLazyRef.current]);
  }, []);
  const clearLazyLoaded = useCallback(() => {
    loadedLazyRef.current = new Set();
    lazyInFlightRef.current.clear();
    lazyOwnerRef.current = null;
    setLoadedCollections([]);
    // Sinal de leitura é da sessão de quem leu: troca de conta ou saída
    // apaga, para o próximo login não herdar "carregada" de outro.
    setCollectionLoadState({});
    setCollectionLoadInfo({});
  }, []);
  // Geração e dono da carga (OR1): loadGuard decide qual loadSupabase
  // pode aplicar resultado; sessionGuard vence qualquer leitura em voo
  // quando a conta troca ou a pessoa sai. Resposta vencida é
  // descartada sem tocar estado, erro ou loading.
  const loadGuardRef = useRef(new LoadGuard());
  const sessionGuardRef = useRef(new LoadGuard());
  /** Limpeza síncrona de tudo que é da sessão anterior: dado sensível
   *  próprio, diretório, fila de aprovação, hierarquia, cerca e
   *  solicitações saem da memória antes de qualquer leitura nova. */
  const clearSessionState = useCallback(() => {
    sessionGuardRef.current.invalidate();
    dataRef.current = EMPTY;
    setData(EMPTY);
    setPendingRegistrations([]);
    setCurrentUserId(null);
    userRef.current = null;
    clearLazyLoaded();
    hierarchyRef.current = EMPTY_HIERARCHY;
    setHierarchy(EMPTY_HIERARCHY);
    scopeFenceRef.current = EMPTY_SCOPE_FENCE;
    setScopeFence(EMPTY_SCOPE_FENCE);
    roleChangeRequestsRef.current = EMPTY_ROLE_CHANGE_REQUESTS;
    setRoleChangeRequestsState(EMPTY_ROLE_CHANGE_REQUESTS);
  }, [clearLazyLoaded]);

  const toast = useCallback((message: string, kind: 'ok' | 'erro' = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, message, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  const persistDemo = useCallback((
    next: HubData, userId: string | null, nextHierarchy?: HierarchyState,
    nextFence?: ScopeFenceState,
    nextRoleChangeRequests?: RoleChangeRequestsState,
  ) => {
    try {
      localStorage.setItem(DEMO_KEY, JSON.stringify({
        data: next, userId,
        hierarchy: nextHierarchy ?? hierarchyRef.current,
        scopeFence: nextFence ?? scopeFenceRef.current,
        roleChangeRequests:
          nextRoleChangeRequests ?? roleChangeRequestsRef.current,
      }));
    } catch { /* armazenamento cheio/indisponível: segue em memória */ }
  }, []);

  const applyScopeFence = useCallback((next: ScopeFenceState) => {
    scopeFenceRef.current = next;
    setScopeFence(next);
    if (mode === 'demo') {
      persistDemo(dataRef.current, userRef.current, undefined, next);
    }
  }, [mode, persistDemo]);

  const applyRoleChangeRequests = useCallback((
    next: RoleChangeRequestsState,
  ) => {
    roleChangeRequestsRef.current = next;
    setRoleChangeRequestsState(next);
    if (mode === 'demo') {
      persistDemo(
        dataRef.current, userRef.current, undefined, undefined, next);
    }
  }, [mode, persistDemo]);

  const applyHierarchy = useCallback((next: HierarchyState) => {
    hierarchyRef.current = next;
    setHierarchy(next);
    if (mode === 'demo') {
      persistDemo(dataRef.current, userRef.current, next);
    }
  }, [mode, persistDemo]);

  const applyData = useCallback((next: HubData, userId?: string | null) => {
    // Espelho síncrono: escritas em sequência no mesmo salvamento
    // (situação + cargos, importação) leem o estado já atualizado,
    // sem esperar o próximo render.
    dataRef.current = next;
    setData(next);
    if (mode === 'demo') persistDemo(next, userId === undefined ? userRef.current : userId);
  }, [mode, persistDemo]);

  // ---- carga inicial -------------------------------------------------------
  const loadSupabase = useCallback(async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      // Produção sem env: indisponibilidade explícita (nunca demo).
      if (SUPABASE_CONFIG_ERROR) {
        setLoadError(SUPABASE_CONFIG_ERROR);
        setLoading(false);
      }
      return;
    }
    // Geração e dono (OR1): esta carga só aplica resultado enquanto
    // for a mais recente e da mesma conta. Resposta vencida, inclusive
    // depois de troca de conta, é descartada sem tocar estado.
    const token = loadGuardRef.current.begin(null);
    const stale = () => !loadGuardRef.current.isCurrent(token);
    setLoading(true);
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (stale()) return;
      const uidAuth = auth.user?.id ?? null;
      const authEmail = auth.user?.email ?? '';
      if (!uidAuth) {
        loadGuardRef.current.invalidate();
        clearSessionState();
        setLoading(false);
        return;
      }
      const previousOwner = sessionGuardRef.current.currentOwner
        ?? userRef.current;
      if (previousOwner && previousOwner !== uidAuth) {
        // Troca de conta no mesmo aparelho: limpeza síncrona de tudo
        // que era da sessão anterior, antes de qualquer leitura nova.
        clearSessionState();
      }
      if (sessionGuardRef.current.currentOwner !== uidAuth) {
        sessionGuardRef.current.begin(uidAuth);
      }
      if (!loadGuardRef.current.claimOwner(token, uidAuth)) return;
      setCurrentUserId(uidAuth);
      userRef.current = uidAuth;
      lazyOwnerRef.current = uidAuth;
      // Recarga completa relê também as preguiçosas JÁ carregadas,
      // nunca apaga coleção que a tela está mostrando. Na carga
      // inicial o conjunto é vazio e só entra o essencial.
      const lazyToRefetch = new Set(loadedLazyRef.current);
      const initialCollections = (
        Object.entries(TABLE_OF) as [Collection, string][]
      ).filter(([collection]) =>
        !LAZY_SENSITIVE_COLLECTIONS.includes(collection)
        && (!isLazyCollection(collection)
          || lazyToRefetch.has(collection)));

      // Fases em paralelo (OR4): nenhuma fase depende do resultado
      // de outra para BUSCAR; a montagem de membros e a aplicação
      // de estado esperam todas e conferem geração e dono uma vez.
      // Estado parcial e erro por coleção seguem os da OR3.
      const [
        pending, profilesResult, userRolesResult, subMembersResult,
        hierarchyBundle, fenceState, roleRequestsState,
        collectionResults, financeResult, sensitiveResults,
      ] = await Promise.all([
        fetchCollectionPaged(
          supabase, 'pending_registrations',
          'id, full_name, email, created_at'),
        fetchDirectoryPaged(supabase),
        fetchLinksPaged(
          supabase, 'user_roles', 'user_id, roles(slug)', ['user_id']),
        fetchLinksPaged(
          supabase, 'subsystem_members',
          'user_id, subsystem_id, is_primary',
          ['user_id', 'subsystem_id']),
        fetchHierarchyBundle(supabase),
        fetchScopeFenceState(supabase),
        fetchRoleChangeRequestsState(supabase),
        Promise.all(initialCollections.map(
          async ([collection, table]) => ({
            collection,
            result: await fetchCollectionPaged(
              supabase, table, columnsForTable(table)),
          }))),
        (async () => {
          const year = new Date().getFullYear();
          const { data: dashboardRow, error: dashboardError } =
            await supabase.rpc('finance_dashboard', { p_year: year });
          return { year, dashboardRow, dashboardError };
        })(),
        Promise.all(
          ([
            ['dados_pessoais', 'member_personal_data'],
            ['saude', 'member_health_data'],
            ['emergencia', 'member_emergency_contacts'],
          ] as [SensitiveCategoryInput, Collection][]).map(
            async ([category, collection]) => ({
              category, collection,
              result: await rpcGetMemberSensitive(
                supabase, uidAuth, category, null, 'consulta'),
            }))),
      ]);
      if (stale()) return;

      const loadErrors: string[] = [];
      if (pending.error) {
        loadErrors.push(
          `Fila de cadastros pendentes: ${pending.error.message}`);
      } else if (pending.info.state === 'parcial') {
        loadErrors.push(
          `Fila de cadastros pendentes parcial: mostrando ${pending.info.loaded}`
          + `${pending.info.total ? ` de ${pending.info.total}` : ''}.`);
      }

      const next: HubData = { ...EMPTY };
      const loadState: Partial<Record<Collection, CollectionLoadState>> = {};
      const loadInfo: Partial<Record<Collection, CollectionLoadInfo>> = {};
      loadState.members = profilesResult.error || userRolesResult.error
        || subMembersResult.error
        ? 'erro'
        : profilesResult.info.state === 'parcial'
          || userRolesResult.info.state === 'parcial'
          || subMembersResult.info.state === 'parcial'
          ? 'parcial' : 'carregada';
      loadInfo.members = {
        state: loadState.members,
        loaded: profilesResult.rows.length,
        total: profilesResult.info.total,
      };
      applyHierarchy(hierarchyBundle.hierarchy);
      applyScopeFence(fenceState);
      applyRoleChangeRequests(roleRequestsState);
      next.members = buildMembersFromRows({
        profiles: profilesResult.rows,
        userRoles: userRolesResult.rows,
        subMembers: subMembersResult.rows,
        hierarchy: hierarchyBundle.hierarchy,
        nucleoRows: hierarchyBundle.nucleoRows,
        uid: uidAuth,
        authEmail,
      });
      // Fila de aprovação é do comando: sem members.approve ela nem
      // fica em memória nesta sessão.
      const actor = next.members.find((m) => m.id === uidAuth) ?? null;
      setPendingRegistrations(can(actor, 'members.approve')
        ? pending.rows as unknown as PendingRegistration[]
        : []);

      for (const { collection, result } of collectionResults) {
        loadState[collection] = result.info.state;
        loadInfo[collection] = result.info;
        if (!result.error) {
          (next[collection] as unknown[]) = result.rows as unknown[];
        }
        // Erro de permissão numa tabela restrita é coleção vazia na
        // UI, não falha geral; o sinal 'erro' fica registrado e quem
        // consome só olha as coleções cuja permissão a pessoa tem.
      }
      // Fonte financeira única (OR3): agregado da RPC na carga para
      // Financeiro, Início, Relatórios e CalangoGPT lerem o mesmo
      // número. Erro vira indisponível declarado, nunca zero.
      if (financeResult.dashboardError) {
        next.finance_dashboard = null;
        next.finance_dashboard_error =
          'Resumo financeiro indisponível agora. '
          + 'Nenhum valor foi estimado.';
      } else {
        next.finance_dashboard = normalizeFinanceDashboard(
          financeResult.dashboardRow, financeResult.year);
        next.finance_dashboard_error = next.finance_dashboard
          ? null
          : 'Resumo financeiro indisponível agora. '
            + 'Nenhum valor foi estimado.';
      }
      // Sensível inicial: só a própria linha de cada categoria, pela
      // RPC auditada. Terceiro nunca entra aqui.
      for (const { category, collection, result } of sensitiveResults) {
        const { data: row, error } = result;
        loadState[collection] = error ? 'erro' : 'carregada';
        loadInfo[collection] = {
          state: loadState[collection],
          loaded: error ? 0 : 1,
          total: error ? null : 1,
        };
        if (error) {
          loadErrors.push(`Seus dados (${category}): ${error.message}`);
        } else if (category === 'emergencia') {
          (next[collection] as unknown[]) =
            Array.isArray(row) ? row : [];
        } else {
          const { row: clean } = splitLoginEmail(row);
          (next[collection] as unknown[]) = clean ? [clean] : [];
        }
      }
      // Preguiçosa buscada enquanto esta recarga corria não pode ser
      // apagada pelo retrato mais antigo.
      for (const collection of loadedLazyRef.current) {
        if (!lazyToRefetch.has(collection)) {
          (next[collection] as unknown[]) =
            dataRef.current[collection] as unknown[];
        }
      }
      if (stale()) return;
      dataRef.current = normalizeData(next);
      setData(dataRef.current);
      markCollectionState(loadState, loadInfo);
      setLoadError(loadErrors.length ? loadErrors.join(' | ') : null);
    } catch (err) {
      if (!stale()) {
        setLoadError(err instanceof Error
          ? err.message
          : 'Falha ao carregar dados do Supabase.');
      }
    } finally {
      if (!stale()) setLoading(false);
    }
  }, [clearSessionState, markCollectionState, applyHierarchy,
    applyScopeFence, applyRoleChangeRequests]);


  // ---- carga sob demanda por módulo (Fase 10) ------------------------------
  // A casca do hub pede as coleções da aba antes de renderizar o módulo.
  // Mesma paginação da carga inicial (OR3) e mesma RLS: quem não pode
  // ler recebe zero linhas do banco, nunca dado de terceiro. Erro de
  // leitura (grant/tabela/rede) é visível e não marca carregada;
  // parcial marca carregada com estado parcial declarado.
  const ensureCollections = useCallback<HubContextValue['ensureCollections']>(
    async (collections) => {
      const wanted = collections.filter((c) => isLazyCollection(c));
      if (mode === 'demo' || wanted.length === 0) return true;
      const supabase = getSupabaseBrowserClient();
      if (!supabase || !userRef.current) return false;
      const owner = userRef.current;
      const sessionToken = sessionGuardRef.current.tokenFor(owner);
      const sessionStale = () =>
        !sessionGuardRef.current.isCurrent(sessionToken)
        || userRef.current !== owner;
      const jobs = wanted.map((collection) => {
        if (loadedLazyRef.current.has(collection)) return Promise.resolve(true);
        const inFlight = lazyInFlightRef.current.get(collection);
        if (inFlight) return inFlight;
        const job = (async (): Promise<boolean> => {
          try {
            const { rows, info, error } = await fetchCollectionPaged(
              supabase, TABLE_OF[collection]!,
              columnsForTable(TABLE_OF[collection]!));
            if (sessionStale()) return false;
            if (error) {
              // Só o banner (loadError): toast duplicaria o mesmo erro.
              setLoadError(`Erro ao carregar ${collection}: ${error.message}`);
              markCollectionState(
                { [collection]: 'erro' }, { [collection]: info });
              return false;
            }
            applyData(normalizeData({
              ...dataRef.current,
              [collection]: rows as unknown[],
            } as HubData));
            markLazyLoaded([collection]);
            markCollectionState(
              { [collection]: info.state }, { [collection]: info });
            return true;
          } finally {
            lazyInFlightRef.current.delete(collection);
          }
        })();
        lazyInFlightRef.current.set(collection, job);
        return job;
      });
      const results = await Promise.all(jobs);
      return results.every(Boolean);
    }, [mode, applyData, markLazyLoaded, markCollectionState]);

  // ---- recarga escopada após escrita (OR4) ---------------------------------
  // Escrita pontual relê só o que tocou, em paralelo, em vez das
  // cerca de 48 requisições da recarga completa. Mesma proteção da
  // carga inicial: dono da sessão conferido antes de aplicar, estado
  // parcial e erro por coleção declarados, coleção que falha mantém
  // as linhas atuais em vez de virar vazia.
  const refreshCollections = useCallback<
    HubContextValue['refreshCollections']
  >(async (scopes) => {
    const wanted = [...new Set(scopes)];
    if (mode === 'demo' || wanted.length === 0) return true;
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !userRef.current) return false;
    const owner = userRef.current;
    const sessionToken = sessionGuardRef.current.tokenFor(owner);
    const sessionStale = () =>
      !sessionGuardRef.current.isCurrent(sessionToken)
      || userRef.current !== owner;

    const patch: Partial<HubData> = {};
    const loadState: Partial<Record<Collection, CollectionLoadState>> = {};
    const loadInfo: Partial<Record<Collection, CollectionLoadInfo>> = {};
    const errors: string[] = [];
    let hierarchyBundle: HierarchyBundle | null = null;
    let fenceState: ScopeFenceState | null = null;
    let roleRequestsState: RoleChangeRequestsState | null = null;
    let pendingRows: PendingRegistration[] | null = null;

    // Hierarquia buscada uma vez; membros pedidos junto esperam ela
    // para nascer com selo e núcleos novos, sem serializar o resto.
    const hierarchyPromise = wanted.includes('hierarchy')
      ? fetchHierarchyBundle(supabase).then((bundle) => {
        hierarchyBundle = bundle;
        return bundle;
      })
      : null;
    const jobs: Promise<void>[] = hierarchyPromise
      ? [hierarchyPromise.then(() => undefined)] : [];
    for (const scope of wanted) {
      if (scope === 'hierarchy') {
        continue;
      } else if (scope === 'scope_fence') {
        jobs.push((async () => {
          fenceState = await fetchScopeFenceState(supabase);
        })());
      } else if (scope === 'role_change_requests') {
        jobs.push((async () => {
          roleRequestsState =
            await fetchRoleChangeRequestsState(supabase);
        })());
      } else if (scope === 'pending_registrations') {
        jobs.push((async () => {
          const pending = await fetchCollectionPaged(
            supabase, 'pending_registrations',
            'id, full_name, email, created_at');
          if (pending.error) {
            errors.push(
              `Fila de cadastros pendentes: ${pending.error.message}`);
          } else {
            pendingRows =
              pending.rows as unknown as PendingRegistration[];
            if (pending.info.state === 'parcial') {
              errors.push(
                'Fila de cadastros pendentes parcial: mostrando '
                + `${pending.info.loaded}`
                + `${pending.info.total ? ` de ${pending.info.total}` : ''}.`);
            }
          }
        })());
      } else if (scope === 'finance_dashboard') {
        jobs.push((async () => {
          const year = new Date().getFullYear();
          const { data: dashboardRow, error: dashboardError } =
            await supabase.rpc('finance_dashboard', { p_year: year });
          if (dashboardError) {
            patch.finance_dashboard = null;
            patch.finance_dashboard_error =
              'Resumo financeiro indisponível agora. '
              + 'Nenhum valor foi estimado.';
          } else {
            patch.finance_dashboard = normalizeFinanceDashboard(
              dashboardRow, year);
            patch.finance_dashboard_error = patch.finance_dashboard
              ? null
              : 'Resumo financeiro indisponível agora. '
                + 'Nenhum valor foi estimado.';
          }
        })());
      } else if (scope === 'members') {
        jobs.push((async () => {
          if (hierarchyPromise) await hierarchyPromise;
          const [profilesResult, userRolesResult, subMembersResult] =
            await Promise.all([
              fetchDirectoryPaged(supabase),
              fetchLinksPaged(supabase, 'user_roles',
                'user_id, roles(slug)', ['user_id']),
              fetchLinksPaged(supabase, 'subsystem_members',
                'user_id, subsystem_id, is_primary',
                ['user_id', 'subsystem_id']),
            ]);
          const failed = profilesResult.error || userRolesResult.error
            || subMembersResult.error;
          loadState.members = failed
            ? 'erro'
            : profilesResult.info.state === 'parcial'
              || userRolesResult.info.state === 'parcial'
              || subMembersResult.info.state === 'parcial'
              ? 'parcial' : 'carregada';
          loadInfo.members = {
            state: loadState.members,
            loaded: profilesResult.rows.length,
            total: profilesResult.info.total,
          };
          if (failed) {
            errors.push(`Membros: ${failed.message}`);
            return;
          }
          // Hierarquia nova quando pedida junto; senão a vigente.
          const bundle = hierarchyBundle as HierarchyBundle | null;
          const hierarchy = bundle?.hierarchy
            ?? hierarchyRef.current;
          const nucleoRows = bundle?.nucleoRows
            ?? hierarchy.gestaoNucleos.map((n) => ({
              id: n.id, slug: n.slug,
            }));
          const ownEmail = dataRef.current.members
            .find((m) => m.id === owner)?.email ?? '';
          patch.members = buildMembersFromRows({
            profiles: profilesResult.rows,
            userRoles: userRolesResult.rows,
            subMembers: subMembersResult.rows,
            hierarchy, nucleoRows, uid: owner, authEmail: ownEmail,
          });
        })());
      } else if (LAZY_SENSITIVE_COLLECTIONS.includes(scope)
        && scope !== 'sensitive_access_logs') {
        const category = SENSITIVE_COLLECTION_CATEGORY[scope];
        if (category) {
          jobs.push((async () => {
            const { data: row, error } = await rpcGetMemberSensitive(
              supabase, owner, category, null, 'consulta');
            loadState[scope] = error ? 'erro' : 'carregada';
            loadInfo[scope] = {
              state: loadState[scope],
              loaded: error ? 0 : 1,
              total: error ? null : 1,
            };
            if (error) {
              errors.push(`Seus dados (${category}): ${error.message}`);
            } else if (category === 'emergencia') {
              (patch[scope] as unknown[]) =
                Array.isArray(row) ? row : [];
            } else {
              const { row: clean } = splitLoginEmail(row);
              (patch[scope] as unknown[]) = clean ? [clean] : [];
            }
          })());
        }
      } else if (TABLE_OF[scope]) {
        // Preguiçosa ainda não aberta não entra: quem abrir busca
        // na hora com o dado já gravado, sem custo agora.
        if (isLazyCollection(scope)
          && !loadedLazyRef.current.has(scope)) continue;
        const collection = scope;
        const table = TABLE_OF[scope]!;
        jobs.push((async () => {
          const { rows, info, error } = await fetchCollectionPaged(
            supabase, table, columnsForTable(table));
          loadState[collection] = info.state;
          loadInfo[collection] = info;
          if (error) {
            errors.push(
              `Erro ao recarregar ${collection}: ${error.message}`);
            return;
          }
          (patch[collection] as unknown[]) = rows as unknown[];
          if (isLazyCollection(collection)) {
            markLazyLoaded([collection]);
          }
        })());
      }
    }
    await Promise.all(jobs);
    if (sessionStale()) return false;

    const bundle = hierarchyBundle as HierarchyBundle | null;
    if (bundle) {
      applyHierarchy(bundle.hierarchy);
      // Selo e núcleos vivem também nos membros em memória: sem
      // reler o diretório, atualiza só esses campos derivados.
      if (!patch.members) {
        const { hierarchy } = bundle;
        patch.members = dataRef.current.members.map((member) => {
          const links = hierarchy.nucleoMembers
            .filter((link) => link.user_id === member.id);
          return {
            ...member,
            is_system_admin: hierarchy.systemAdminIds.includes(member.id),
            isSystemAdmin: hierarchy.systemAdminIds.includes(member.id),
            nucleo_ids: links.map((link) => link.nucleo_id),
            primary_nucleo_id:
              links.find((link) => link.is_primary)?.nucleo_id,
            nucleo_leader_ids: links.filter((link) => link.is_leader)
              .map((link) => link.nucleo_id),
          };
        });
      }
    }
    if (fenceState) applyScopeFence(fenceState);
    if (roleRequestsState) applyRoleChangeRequests(roleRequestsState);
    if (pendingRows) {
      const members = patch.members ?? dataRef.current.members;
      const actor = members.find((m) => m.id === owner) ?? null;
      setPendingRegistrations(
        can(actor, 'members.approve') ? pendingRows : []);
    }
    if (Object.keys(patch).length) {
      applyData(normalizeData({
        ...dataRef.current, ...patch,
      } as HubData));
    }
    if (Object.keys(loadState).length) {
      markCollectionState(loadState, loadInfo);
    }
    if (errors.length) setLoadError(errors.join(' | '));
    return errors.length === 0;
  }, [mode, applyData, markLazyLoaded, markCollectionState,
    applyHierarchy, applyScopeFence, applyRoleChangeRequests]);

  useEffect(() => {
    // Preferências (temporada/protótipo selecionados) — não são dado sensível.
    try {
      const prefs = JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') as {
        seasonId?: string; prototypeId?: string;
      };
      if (prefs.seasonId) setSelectedSeasonId(prefs.seasonId);
      if (prefs.prototypeId) setSelectedPrototypeId(prefs.prototypeId);
    } catch { /* ignora */ }

    if (mode === 'demo') {
      // Seed [DEMO] por import dinâmico (Fase 10): produção nunca baixa
      // o seed; demo com dados salvos também não — só nasce na primeira
      // vez ou se o salvo estiver ilegível. `loading` segura a tela até lá.
      void (async () => {
        try {
          const raw = localStorage.getItem(DEMO_KEY);
          if (raw) {
            const parsed = JSON.parse(raw) as {
              data: HubData; userId: string | null; hierarchy?: HierarchyState;
              scopeFence?: ScopeFenceState;
              roleChangeRequests?: RoleChangeRequestsState;
            };
            setData(normalizeData(parsed.data));
            setCurrentUserId(parsed.userId ?? null);
            applyHierarchy(parsed.hierarchy ?? demoHierarchy());
            applyScopeFence(parsed.scopeFence ?? demoScopeFence());
            applyRoleChangeRequests(parsed.roleChangeRequests
              ?? { requests: [], available: true, notice: null });
          } else {
            const { buildDemoData } = await import('./demo-data');
            const seed = buildDemoData();
            const seedHierarchy = demoHierarchy();
            const seedFence = demoScopeFence();
            setData(seed);
            applyHierarchy(seedHierarchy);
            applyScopeFence(seedFence);
            const seedRequests: RoleChangeRequestsState = {
              requests: [], available: true, notice: null,
            };
            applyRoleChangeRequests(seedRequests);
            persistDemo(seed, null, seedHierarchy, seedFence, seedRequests);
          }
        } catch {
          const { buildDemoData } = await import('./demo-data');
          setData(buildDemoData());
          applyHierarchy(demoHierarchy());
          applyScopeFence(demoScopeFence());
          applyRoleChangeRequests(
            { requests: [], available: true, notice: null });
        } finally {
          setLoading(false);
        }
      })();
    } else {
      void loadSupabase();
      const supabase = getSupabaseBrowserClient();
      const { data: sub } = supabase?.auth.onAuthStateChange(() => { void loadSupabase(); }) ?? { data: null };
      return () => sub?.subscription.unsubscribe();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify({
        seasonId: selectedSeasonId, prototypeId: selectedPrototypeId,
      }));
    } catch { /* ignora */ }
  }, [selectedSeasonId, selectedPrototypeId]);

  const currentUser = useMemo<CurrentUser | null>(() => {
    const member = data.members.find((m) => m.id === currentUserId) ?? null;
    if (!member) return null;
    return {
      ...member,
      is_pilot: isPilot(member),
      finance_leader: financeLeaderOf(member.id, hierarchy),
      is_system_admin: hierarchy.systemAdminIds.includes(member.id)
        || isSystemAdmin(member),
      isSystemAdmin: hierarchy.systemAdminIds.includes(member.id)
        || isSystemAdmin(member),
    };
  }, [data.members, currentUserId, hierarchy]);

  // ---- guardas de membros/sensível (mesmas regras da RLS, também no demo) --
  const actorMember = useCallback((): CurrentUser | null => {
    const member = dataRef.current.members
      .find((m) => m.id === userRef.current) ?? null;
    if (!member) return null;
    return {
      ...member,
      is_pilot: isPilot(member),
      finance_leader: financeLeaderOf(member.id, hierarchyRef.current),
      is_system_admin: hierarchyRef.current.systemAdminIds.includes(member.id)
        || isSystemAdmin(member),
      isSystemAdmin: hierarchyRef.current.systemAdminIds.includes(member.id)
        || isSystemAdmin(member),
    };
  }, []);

  // ---- cerca de escopo H3 ---------------------------------------------------
  // A interface declara escopo onde a pessoa escreve (ScopeNotice) e o
  // store espelha a mesma regra na escrita: em modo aviso a ação fora
  // de escopo continua e fica registrada (no demo, aqui; no Supabase,
  // pelo banco na mesma transação). Na trava dura a recusa chega em
  // português, sem nome de tabela, antes de qualquer escrita. Sem a
  // cerca neste ambiente, vale só a permissão do cargo.
  const scopeTargetFor = useCallback((
    collection: Collection,
    action: 'criar' | 'editar' | 'excluir',
    record: Record<string, unknown> | null,
    existing: Rec | null,
  ): ScopeTarget | null => {
    const area: Partial<Record<Collection, ScopeArea>> = {
      projects: 'projeto', tasks: 'tarefa',
      purchase_requests: 'compra', inventory_items: 'estoque',
      documents: 'engenharia', validation_records: 'engenharia',
      nonconformities: 'qualidade', members: 'membros',
      member_personal_data: 'membros', member_health_data: 'membros',
      member_emergency_contacts: 'membros', sponsors: 'patrocinio',
      sponsor_contacts: 'patrocinio',
      sponsorship_contributions: 'patrocinio',
      announcements: 'comunicado', knowledge_articles: 'conhecimento',
      financial_transactions: 'financeiro', tools: 'oficina',
      candidates: 'seletivo', recruitment_processes: 'seletivo',
      events: 'calendario', prototypes: 'prototipo',
    };
    const found = area[collection];
    if (!found) return null;
    const merged: Record<string, unknown> = { ...(existing ?? {}), ...(record ?? {}) };
    const dataNow = dataRef.current;
    const targetMember = collection.startsWith('member_')
      ? dataNow.members.find((m) => m.id === merged.member_id)
      : collection === 'members'
        ? dataNow.members.find((m) => m.id === (existing?.id ?? merged.id))
        : undefined;
    const linkedTask = typeof merged.task_id === 'string'
      ? dataNow.tasks.find((t) => t.id === merged.task_id)
      : undefined;
    const linkedProject = typeof merged.project_id === 'string'
      ? dataNow.projects.find((pr) => pr.id === merged.project_id)
      : undefined;
    const candidateSubsystem = typeof merged.subsystem_interest === 'string'
      ? dataNow.subsystems.find((sub) =>
        sub.name.toLowerCase() === String(merged.subsystem_interest).toLowerCase()
        || sub.slug === merged.subsystem_interest)?.id
      : undefined;
    return {
      area: found,
      action: collection === 'purchase_requests' && action === 'editar'
        && (merged.status === 'aprovada' || merged.status === 'rejeitada')
        && existing?.status !== merged.status
        ? 'aprovar'
        : action,
      subsystemId: (merged.subsystem_id as string | null | undefined)
        ?? candidateSubsystem
        ?? targetMember?.primary_subsystem_id
        ?? null,
      nucleoId: (merged.nucleo_id as string | null | undefined) ?? null,
      targetSubsystemIds: targetMember?.subsystem_ids
        ?? (Array.isArray(merged.subsystem_ids)
          ? merged.subsystem_ids as string[] : undefined),
      ownerId: (merged.owner_id as string | undefined)
        ?? (merged.author_id as string | undefined)
        ?? (merged.requested_by as string | undefined)
        ?? (merged.member_id as string | undefined)
        ?? (collection === 'members' ? existing?.id : undefined)
        ?? null,
      assigneeIds: Array.isArray(merged.assignee_ids)
        ? merged.assignee_ids as string[]
        : linkedTask?.assignee_ids,
      linkedSubsystemId: linkedTask?.subsystem_id
        ?? linkedProject?.subsystem_id ?? null,
    };
  }, []);

  const scopeEvaluationFor = useCallback((
    collection: Collection,
    action: 'criar' | 'editar' | 'excluir',
    record: Record<string, unknown> | null,
    existing: Rec | null,
  ) => {
    const target = scopeTargetFor(collection, action, record, existing);
    if (!target) return null;
    const evaluation = evaluateScope(actorMember(), target, {
      subsystems: dataRef.current.subsystems,
      nucleos: hierarchyRef.current.gestaoNucleos,
      nucleoMembers: hierarchyRef.current.nucleoMembers,
    });
    return { target, evaluation };
  }, [actorMember, scopeTargetFor]);

  /** Trava dura: recusa clara antes de escrever. Modo aviso e cerca
   *  ausente não bloqueiam nada aqui. */
  const guardScopeFence = useCallback((
    collection: Collection,
    action: 'criar' | 'editar' | 'excluir',
    record: Record<string, unknown> | null,
    existing: Rec | null,
  ): string | null => {
    const fence = scopeFenceRef.current;
    if (!fence.available || fence.mode !== 'trava') return null;
    const scoped = scopeEvaluationFor(collection, action, record, existing);
    if (!scoped || scoped.evaluation.inScope) return null;
    return scopeRefusalText(scoped.evaluation);
  }, [scopeEvaluationFor]);

  /** Depois da escrita fora de escopo em modo aviso: no demo o aviso
   *  nasce aqui, marcado; no Supabase quem grava é o banco e a lista
   *  da Administração recarrega na próxima carga. */
  const recordScopeWarning = useCallback((
    collection: Collection,
    action: 'criar' | 'editar' | 'excluir',
    record: Record<string, unknown> | null,
    existing: Rec | null,
  ) => {
    const fence = scopeFenceRef.current;
    if (mode !== 'demo' || !fence.available || fence.mode !== 'aviso') return;
    const scoped = scopeEvaluationFor(collection, action, record, existing);
    if (!scoped || scoped.evaluation.inScope) return;
    const label = record?.title ?? record?.name ?? record?.full_name
      ?? existing?.title ?? existing?.name ?? existing?.full_name;
    applyScopeFence({
      ...fence,
      warnings: [{
        id: uid('cerca'),
        actorId: userRef.current,
        area: scoped.target.area,
        action: scoped.target.action ?? action,
        recordId: (record?.id as string | undefined) ?? existing?.id ?? null,
        recordLabel: label ? `${String(label)} [DEMO]` : 'Registro [DEMO]',
        subsystemId: scoped.target.subsystemId ?? null,
        nucleoId: scoped.target.nucleoId ?? null,
        createdAt: new Date().toISOString(),
      }, ...fence.warnings],
    });
  }, [mode, scopeEvaluationFor, applyScopeFence]);

  const guardSensitiveWrite = useCallback(
    (collection: Collection, memberId: string | undefined): string | null => {
      const category = SENSITIVE_COLLECTION_CATEGORY[collection];
      if (!category) return null;
      const actor = actorMember();
      if (!actor) return 'Sessão necessária.';
      const allowed = canAccessCategory(
        memberPermissions(actor), category, actor.id === memberId, 'edit');
      return allowed ? null
        : 'Sem permissão para editar estes dados do membro.';
    }, [actorMember]);


  // CalangoGPT (0013) — guardas equivalentes à RLS, também no demo: conversa,
  // mensagem, memória individual, rascunho e prévia são do dono; auditoria
  // e uso são gerados pelo sistema (sem edição/exclusão manual); settings
  // exige ai.manage_settings; chunks exigem ai.manage_knowledge. Admin do
  // Control Center NÃO lê conversa privada alheia por aqui.
  const guardAiWrite = useCallback((
    collection: Collection,
    action: 'add' | 'update' | 'remove',
    record: Record<string, unknown> | null,
    existing: Rec | null,
  ): string | null => {
    const actor = actorMember();
    const me = userRef.current;
    if (collection === 'ai_audit_logs' || collection === 'ai_usage_records') {
      return action === 'add' ? null
        : 'Registro de auditoria/uso do CalangoGPT não é editável nem excluível manualmente.';
    }
    if (collection === 'ai_settings') {
      return can(actor, 'ai.manage_settings') ? null
        : 'Sem ai.manage_settings para alterar a configuração do CalangoGPT.';
    }
    if (collection === 'ai_knowledge_chunks') {
      return can(actor, 'ai.manage_knowledge') ? null
        : 'Sem ai.manage_knowledge para alterar a base indexada.';
    }
    const ownerCollections: Collection[] = [
      'ai_conversations', 'ai_messages', 'ai_drafts', 'ai_action_runs',
    ];
    if (ownerCollections.includes(collection)) {
      const owner = (existing?.owner_id ?? record?.owner_id) as string | undefined;
      if (owner && owner !== me) return 'Registro do CalangoGPT de outra pessoa.';
      return null;
    }
    if (collection === 'ai_memories') {
      const scope = String(existing?.scope ?? record?.scope ?? '');
      const owner = (existing?.owner_id ?? record?.owner_id) as string | undefined;
      if ((scope === 'individual' || scope === 'conversa') && owner && owner !== me) {
        return 'Memória individual de outra pessoa.';
      }
      const nextStatus = record?.status as string | undefined;
      if (action === 'update' && existing && nextStatus
        && nextStatus !== existing.status
        && (nextStatus === 'aprovada' || nextStatus === 'rejeitada')) {
        const ok = canApproveAiMemory(actor, {
          scope: scope as never, owner_id: owner ?? null,
          proposed_by: (existing.proposed_by as string | undefined) ?? null,
        });
        if (!ok) return 'Sem permissão para aprovar/rejeitar esta memória.';
      }
      return null;
    }
    return null;
  }, [actorMember]);

  // Participações, resultados e premiações (0039/0040): escrita é
  // competitions.manage na RLS, dos dois lados da tela; capa do carro
  // é prototypes.manage. Espelho no cliente e no demo, para a recusa
  // chegar em português antes da escrita. Leitura segue as view.
  const guardCompetitionWrite = useCallback((
    collection: Collection,
    record: Record<string, unknown> | null,
  ): string | null => {
    const actor = actorMember();
    if (collection === 'competition_entries'
      || collection === 'competition_results'
      || collection === 'competition_awards'
      || collection === 'competition_checklists'
      || collection === 'competition_participants') {
      return can(actor, 'competitions.manage') ? null
        : 'Sem competitions.manage para registrar participação, resultado, premiação, checklist de box ou participantes da etapa. Capitania, Vice-capitania e Gerente registram.';
    }
    if (collection === 'prototype_photos') {
      return can(actor, 'prototypes.manage') ? null
        : 'Sem prototypes.manage para alterar a galeria do carro.';
    }
    if (collection === 'prototypes' && record
      && ('cover_photo_path' in record || 'traction' in record
        || 'engine' in record || 'weight_kg' in record
        || 'dimensions' in record)) {
      return can(actor, 'prototypes.manage') ? null
        : 'Sem prototypes.manage para alterar capa ou especificações do carro.';
    }
    return null;
  }, [actorMember]);

  // ---- CRUD genérico -------------------------------------------------------
  // Efeitos automáticos de membros: histórico institucional (ingresso) e
  // auditoria de escrita sensível (categoria/ação, nunca o valor). No
  // Supabase os triggers da 0012 gravam o mesmo; aqui é o espelho local
  // imediato (recarregar substitui pelo que está no banco).
  const withMemberSideEffects = useCallback((
    next: HubData,
    collection: Collection,
    action: 'criacao' | 'alteracao' | 'exclusao',
    rec: Rec,
    before?: Rec | null,
  ): HubData => {
    let out = next;
    if (collection === 'member_personal_data') {
      // Espelho imediato da view member_birthdays (0026): salvar a data
      // de nascimento atualiza calendário/dashboard sem recarregar.
      // Só dia/mês entram aqui, nunca o ano.
      const memberId = rec.member_id as string;
      const entry = birthdayFromBirthDate(
        memberId, rec.birth_date as string | undefined);
      out = {
        ...out,
        member_birthdays: [
          ...out.member_birthdays.filter((b) => b.member_id !== memberId),
          ...(entry ? [entry] : []),
        ],
      };
    }
    const category = SENSITIVE_COLLECTION_CATEGORY[collection];
    if (category) {
      out = {
        ...out,
        sensitive_access_logs: [
          sensitiveLogRecord(userRef.current, rec.member_id as string, category, action),
          ...out.sensitive_access_logs,
        ],
      };
    }
    if (collection === 'members' && action === 'criacao') {
      out = {
        ...out,
        member_history: [
          memberHistoryRecord(rec.id, 'ingresso', 'Ingresso na equipe.', userRef.current),
          ...out.member_history,
        ],
      };
    }
    if (collection === 'members' && action === 'alteracao' && before
      && before.status !== rec.status) {
      const label = rec.status === 'arquivado' ? 'Inativo (arquivado)'
        : rec.status === 'ativo' ? 'Ativo' : 'Pendente';
      out = {
        ...out,
        member_history: [
          memberHistoryRecord(rec.id, 'situacao', `Situação alterada para ${label}.`, userRef.current),
          ...out.member_history,
        ],
      };
    }
    return out;
  }, []);

  const addRecordInternal = useCallback(async (collection: Collection, record: Record<string, unknown>): Promise<string | null> => {
    const input = record as Record<string, unknown>;
    if (collection === 'member_history' || collection === 'sensitive_access_logs'
      || collection === 'member_completeness'
      || collection === 'member_birthdays') {
      toast('Registro do sistema: sem cadastro manual.', 'erro');
      return null;
    }
    if (collection === 'members') {
      if (mode === 'supabase') {
        toast('Novo membro entra por convite e aguarda aprovação na Administração.', 'erro');
        return null;
      }
      if (!can(actorMember(), 'members.manage')) {
        toast('Sem permissão para cadastrar membros.', 'erro');
        return null;
      }
    }
    const sensitiveError = guardSensitiveWrite(
      collection, input.member_id as string | undefined);
    if (sensitiveError) { toast(sensitiveError, 'erro'); return null; }
    const aiError = guardAiWrite(collection, 'add', input, null);
    if (aiError) { toast(aiError, 'erro'); return null; }
    const competitionError = guardCompetitionWrite(collection, input);
    if (competitionError) { toast(competitionError, 'erro'); return null; }
    const scopeError = guardScopeFence(collection, 'criar', input, null);
    if (scopeError) { toast(scopeError, 'erro'); return null; }
    if (collection === 'member_data_requests') {
      const actor = actorMember();
      if (!actor || (input.member_id !== actor.id && !can(actor, 'members.manage'))) {
        toast('Solicitação só para o próprio cadastro ou para quem gerencia membros.', 'erro');
        return null;
      }
    }
    const rec = stripUndefined({
      id: uid(collection.slice(0, 4)),
      created_at: new Date().toISOString(),
      ...(record as Record<string, unknown>),
    }) as Rec;
    // Travas da 0030 espelhadas no cliente (o banco repete por trigger):
    // item nasce com saldo zero, compra avulsa nasce solicitada e
    // ferramenta fora de uso não guarda responsável.
    if (collection === 'inventory_items') rec.quantity = 0;
    if (collection === 'purchase_requests' && !rec.material_need_id) {
      rec.status = 'solicitada';
      delete rec.approved_by;
      delete rec.approved_at;
      delete rec.purchased_at;
    }
    if (collection === 'tools' && rec.status !== 'em_uso') {
      rec.responsible_id = null;
    }
    if (collection === 'ideas') {
      // Nº do RIC sequencial: demo atribui max+1 aqui; no Supabase quem
      // atribui é a sequence da migration 0007 (valor do cliente é ignorado).
      if (mode === 'demo' && typeof rec.ric_number !== 'number') {
        rec.ric_number = nextRicNumber(dataRef.current.ideas);
      }
      if (!rec.waiting_since) rec.waiting_since = rec.created_at;
    }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      if (collection === 'ai_audit_logs' || collection === 'ai_usage_records') {
        // 0028: auditoria e uso só o servidor grava, com ator da sessão
        // validada. O cliente nunca grava token, custo ou ação: a
        // consulta local e a de provedor já registram pela rota.
        toast('Auditoria e uso do CalangoGPT são gravados pelo servidor.', 'erro');
        return null;
      }
      const table = TABLE_OF[collection];
      if (!table) { toast('Coleção sem tabela correspondente.', 'erro'); return null; }
      // UUID e created_at vêm do banco (default), não do cliente.
      const { id: _id, created_at: _created, ric_number: _ric, ...dbRec } = rec;
      // Sensível (0048): returning só id e member_id, que é o select
      // que restou. Conteúdo não volta pela escrita nem entra no
      // estado global quando é de terceiro.
      const sensitiveCollection = Boolean(
        SENSITIVE_COLLECTION_CATEGORY[collection]);
      const insertReturning = (payload: Record<string, unknown>) =>
        sensitiveCollection
          ? supabase.from(table).insert(payload)
            .select('id, member_id').single()
          : supabase.from(table).insert(payload).select().single();
      let { data: insertedRow, error } = await insertReturning(dbRec);
      // Degradação declarada sem a 0032: identity_model ainda não tem
      // coluna; regrava sem ela e avisa, em vez de perder a ficha toda.
      if (error && collection === 'member_personal_data'
        && 'identity_model' in dbRec && isMissingIdentityModelColumn(error)) {
        ({ data: insertedRow, error } = await insertReturning(
          withoutIdentityModel(dbRec)));
        if (!error) toast(MISSING_0032_MESSAGE, 'erro');
      }
      const inserted = sensitiveCollection && insertedRow
        ? {
          ...dbRec,
          id: (insertedRow as Rec).id,
          member_id: (insertedRow as Rec).member_id,
          created_at: new Date().toISOString(),
        } as Rec
        : insertedRow as Rec;
      if (error) {
        toast(missingCompetitionMigrationMessage(collection, error, dbRec)
          ?? scopeFenceErrorText(error.message)
          ?? `Erro ao salvar: ${friendlyMemberSaveError(error.message)}`, 'erro');
        return null;
      }
      recordScopeWarning(collection, 'criar', inserted as Rec, null);
      // Sensível de terceiro não mora no estado global: quem editou
      // guarda local e limpa ao fechar. Própria linha continua.
      const keepInGlobal = !sensitiveCollection
        || (inserted as Rec).member_id === userRef.current;
      let next = keepInGlobal
        ? { ...dataRef.current, [collection]: [inserted as Rec, ...(dataRef.current[collection] as unknown as Rec[])] } as HubData
        : { ...dataRef.current } as HubData;
      if (collection === 'task_dependencies') {
        const dep = inserted as Rec;
        next = mirrorDependencyMembership(next, {
          add: {
            predecessorId: String(dep.predecessor_id),
            successorId: String(dep.successor_id),
          },
        });
      }
      next = withMemberSideEffects(next, collection, 'criacao', inserted as Rec);
      applyData(next);
      return String((inserted as Rec).id);
    }
    let next = { ...dataRef.current, [collection]: [rec, ...(dataRef.current[collection] as unknown as Rec[])] } as HubData;
    if (collection === 'task_dependencies') {
      next = mirrorDependencyMembership(next, {
        add: {
          predecessorId: String(rec.predecessor_id),
          successorId: String(rec.successor_id),
        },
      });
    }
    next = withMemberSideEffects(next, collection, 'criacao', rec);
    if (collection === 'sponsors') {
      next = {
        ...next,
        sponsor_status_history: [{
          id: uid('sponhist'), sponsor_id: rec.id,
          from_status: null,
          to_status: String(rec.status ?? 'negociacao'),
          changed_by: userRef.current,
          created_at: new Date().toISOString(),
        }, ...next.sponsor_status_history],
      };
    }
    recordScopeWarning(collection, 'criar', rec, null);
    applyData(withDemoHistory(next,
      demoHistoryEvents(collection, 'add', null, rec, userRef.current)));
    return rec.id;
  }, [mode, applyData, toast, actorMember, guardSensitiveWrite, guardAiWrite, guardCompetitionWrite, withMemberSideEffects, guardScopeFence, recordScopeWarning]);


  const addRecord = useCallback<HubContextValue['addRecord']>(
    async (collection, record) =>
      (await addRecordInternal(collection, record as Record<string, unknown>)) !== null,
    [addRecordInternal]);
  const addRecordReturning = useCallback<HubContextValue['addRecordReturning']>(
    async (collection, record) =>
      addRecordInternal(collection, record as Record<string, unknown>),
    [addRecordInternal]);

  const updateRecord = useCallback<HubContextValue['updateRecord']>(async (collection, id, patch) => {
    if (collection === 'member_history' || collection === 'sensitive_access_logs'
      || collection === 'member_completeness'
      || collection === 'member_birthdays') {
      toast('Registro do sistema: sem edição manual.', 'erro');
      return false;
    }
    const existing = (dataRef.current[collection] as unknown as Rec[])
      .find((r) => r.id === id) ?? null;
    // Sensível de terceiro não está no estado global: o alvo vem do
    // patch quando quem edita informa member_id (formulário e perfil).
    const sensitiveError = guardSensitiveWrite(
      collection,
      (existing?.member_id
        ?? (patch as Record<string, unknown>).member_id) as
        string | undefined);
    if (sensitiveError) { toast(sensitiveError, 'erro'); return false; }
    const aiError = guardAiWrite(
      collection, 'update', patch as Record<string, unknown>, existing);
    if (aiError) { toast(aiError, 'erro'); return false; }
    const competitionError = guardCompetitionWrite(
      collection, patch as Record<string, unknown>);
    if (competitionError) { toast(competitionError, 'erro'); return false; }
    const scopeError = guardScopeFence(
      collection, 'editar', patch as Record<string, unknown>, existing);
    if (scopeError) { toast(scopeError, 'erro'); return false; }
    let clean = stripUndefined(patch as Record<string, unknown>);
    // Patch vazio (só undefined) não é sucesso com zero linhas: é
    // chamador sem campo para gravar, recusado de forma explícita.
    // Nenhum fluxo legítimo depende de atualizar sem campo algum.
    if (!Object.keys(clean).length) {
      toast('Nada para salvar: nenhum campo informado.', 'erro');
      return false;
    }
    if (mode === 'demo' && !existing) {
      toast('Registro não encontrado. Recarregue a página e tente de novo.', 'erro');
      return false;
    }
    // Ferramenta fora de uso limpa o responsável com null explícito
    // (0030; o trigger do banco repete).
    if (collection === 'tools' && typeof clean.status === 'string'
      && clean.status !== 'em_uso') {
      clean = { ...clean, responsible_id: null };
    }
    // Máquina de estados da compra (0030) no demo: compra ligada muda
    // pelo painel do fluxo, que já segue as transições; aqui a recusa
    // é para o CRUD genérico não saltar etapa nem reabrir compra.
    if (mode === 'demo' && collection === 'purchase_requests' && existing
      && typeof clean.status === 'string'
      && clean.status !== existing.status
      && !canTransitionPurchase(
        existing.status as PurchaseStatus, clean.status as PurchaseStatus)
      && !(existing.status === 'comprada' && clean.status === 'cancelada')) {
      toast(`Transição de compra inválida: ${String(existing.status)} para ${clean.status}. Siga o fluxo solicitada, aprovada, comprada, recebida.`, 'erro');
      return false;
    }
    if (collection === 'members' && !can(actorMember(), 'members.manage')) {
      // Autocadastro: só os próprios dados exibíveis, sem elevar privilégio
      // (cargo/subsistema/situação/e-mail de autenticação são removidos).
      if (userRef.current !== id) {
        toast('Sem permissão para editar outro membro.', 'erro');
        return false;
      }
      clean = sanitizeSelfMemberPatch(clean);
      if (!Object.keys(clean).length) {
        toast('Nenhum campo editável informado.', 'erro');
        return false;
      }
    }
    if (collection === 'members' && existing && typeof clean.status === 'string'
      && clean.status !== existing.status) {
      // Situação com trava de governança (0029), antes de qualquer
      // escrita: pendente é só cadastro aguardando aprovação (sem
      // perfil), ativo exige cargo e sair de ativo não zera gestor,
      // administrador nem capitania. O trigger do banco repete a
      // última parte; aqui a recusa chega antes e em português.
      if (clean.status === 'pendente') {
        toast('Situação Pendente é só para cadastro aguardando aprovação, sem perfil. Para tirar o acesso, arquive.', 'erro');
        return false;
      }
      if (clean.status === 'ativo'
        && !(existing.roles as RoleSlug[] | undefined)?.length) {
        toast('Membro ativo precisa de um cargo. Atribua o cargo antes de reativar.', 'erro');
        return false;
      }
      if (existing.status === 'ativo' && clean.status !== 'ativo') {
        const archiveError = validateMemberArchive({
          memberId: id,
          members: dataRef.current.members,
          managerRoles: MANAGER_ROLES,
        });
        if (archiveError) { toast(archiveError, 'erro'); return false; }
      }
    }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      // Falso sucesso sob RLS: update sem permissão ou sobre registro
      // excluído volta sem erro e com zero linhas. Só exatamente 1
      // linha confirmada (.select('id')) aplica estado local; zero
      // linhas é erro claro, sem toast de sucesso de quem chamou.
      if (collection === 'members') {
        // Cargos/subsistemas vão por assignRoles; aqui só campos do
        // perfil. Selo técnico mora em system_admins, nunca em
        // profiles; função Piloto só muda pelo comando
        // (setPilotFunction), não por patch genérico de ficha.
        const {
          roles: _r, subsystem_ids: _s, isSystemAdmin: _selo,
          is_system_admin: _selo2, ...restPatch
        } = clean;
        const profilePatch = isCommand(actorMember())
          ? restPatch
          : (({ is_pilot: _p, isPilot: _p2, ...semFuncao }) => semFuncao)(restPatch);
        if (!Object.keys(profilePatch).length) {
          toast('Nada para salvar no perfil: cargo e subsistema mudam pela atribuição de cargos.', 'erro');
          return false;
        }
        const { data: rows, error } = await supabase
          .from('profiles').update(profilePatch).eq('id', id).select('id');
        if (error) {
          toast(missingCompetitionMigrationMessage(collection, error, clean)
            ?? scopeFenceErrorText(error.message)
            ?? `Erro ao salvar: ${friendlyMemberSaveError(error.message)}`, 'erro');
          return false;
        }
        const zeroError = exactlyOneAffected(rows, 'salvar');
        if (zeroError) { toast(zeroError, 'erro'); return false; }
      } else {
        const table = TABLE_OF[collection];
        if (!table) return false;
        let { data: rows, error } = await supabase
          .from(table).update(clean).eq('id', id).select('id');
        // Degradação declarada sem a 0032 (ver insert): regrava sem
        // identity_model, tira do estado local e avisa.
        if (error && collection === 'member_personal_data'
          && 'identity_model' in clean
          && isMissingIdentityModelColumn(error)) {
          clean = withoutIdentityModel(clean);
          if (!Object.keys(clean).length) {
            toast(MISSING_0032_MESSAGE, 'erro');
            return false;
          }
          ({ data: rows, error } = await supabase
            .from(table).update(clean).eq('id', id).select('id'));
          if (!error) toast(MISSING_0032_MESSAGE, 'erro');
        }
        if (error) {
          toast(missingCompetitionMigrationMessage(collection, error, clean)
            ?? scopeFenceErrorText(error.message)
            ?? `Erro ao salvar: ${friendlyMemberSaveError(error.message)}`, 'erro');
          return false;
        }
        const zeroError = exactlyOneAffected(rows, 'salvar');
        if (zeroError) { toast(zeroError, 'erro'); return false; }
      }
    }
    const before = existing;
    const stamped = collection === 'members'
      || SENSITIVE_COLLECTION_CATEGORY[collection]
      ? { ...clean, updated_at: new Date().toISOString() }
      : clean;
    const list = (dataRef.current[collection] as unknown as Rec[]).map((r) => (r.id === id ? { ...r, ...stamped } : r));
    const after = list.find((r) => r.id === id) ?? null;
    let next = { ...dataRef.current, [collection]: list } as HubData;
    if (collection === 'task_dependencies' && before && after) {
      next = mirrorDependencyMembership(next, {
        remove: {
          predecessorId: String(before.predecessor_id),
          successorId: String(before.successor_id),
        },
        add: {
          predecessorId: String(after.predecessor_id),
          successorId: String(after.successor_id),
        },
      });
    }
    if (after) next = withMemberSideEffects(next, collection, 'alteracao', after, before);
    recordScopeWarning(
      collection, 'editar', patch as Record<string, unknown>, before);
    if (mode === 'demo' && collection === 'sponsors' && before && after
      && before.status !== after.status) {
      next = {
        ...next,
        sponsor_status_history: [{
          id: uid('sponhist'), sponsor_id: id,
          from_status: String(before.status ?? 'negociacao'),
          to_status: String(after.status ?? 'negociacao'),
          changed_by: userRef.current,
          created_at: new Date().toISOString(),
        }, ...next.sponsor_status_history],
      };
    }
    // No Supabase o histórico é do trigger da 0009; aqui só o demo registra.
    applyData(mode === 'demo'
      ? withDemoHistory(next,
        demoHistoryEvents(collection, 'update', before, after, userRef.current))
      : next);
    return true;
  }, [mode, applyData, toast, actorMember, guardSensitiveWrite, guardAiWrite, guardCompetitionWrite, withMemberSideEffects, guardScopeFence, recordScopeWarning]);

  const removeRecord = useCallback(async (collection: Collection, id: string) => {
    if (collection === 'members') {
      toast('Membro não é excluído: arquive para preservar o histórico.', 'erro');
      return false;
    }
    if (collection === 'member_history' || collection === 'sensitive_access_logs'
      || collection === 'member_completeness'
      || collection === 'member_birthdays') {
      toast('Registro do sistema: sem exclusão manual.', 'erro');
      return false;
    }
    const existingRec = (dataRef.current[collection] as unknown as Rec[])
      .find((r) => r.id === id) ?? null;
    const sensitiveError = guardSensitiveWrite(
      collection, existingRec?.member_id as string | undefined);
    if (sensitiveError) { toast(sensitiveError, 'erro'); return false; }
    const aiError = guardAiWrite(collection, 'remove', null, existingRec);
    if (aiError) { toast(aiError, 'erro'); return false; }
    const competitionError = guardCompetitionWrite(collection, null);
    if (competitionError) { toast(competitionError, 'erro'); return false; }
    // Protótipo com participação não some em silêncio (FK restrict da
    // 0039): histórico esportivo não é apagado junto com o carro.
    if (collection === 'prototypes'
      && dataRef.current.competition_entries
        .some((e) => e.prototype_id === id)) {
      toast('Este protótipo tem participação em competição registrada. Exclua as participações antes, ou aposente o carro para preservar o histórico.', 'erro');
      return false;
    }
    const scopeError = guardScopeFence(collection, 'excluir', null, existingRec);
    if (scopeError) { toast(scopeError, 'erro'); return false; }
    if (mode === 'demo' && !existingRec) {
      toast('Registro não encontrado. Recarregue a página e tente de novo.', 'erro');
      return false;
    }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      if (collection === 'tasks') {
        // Excluir tarefa é só pela RPC delete_task (0030), que recusa
        // com necessidade, reserva ou compra aberta ligada. Sem a
        // RPC, recusa declarada: nunca delete genérico de reserva.
        const { error } = await supabase.rpc('delete_task', { p_task_id: id });
        if (error) {
          toast(scopeFenceErrorText(error.message)
            ?? (isMissing0030Rpc(error)
              ? MISSING_0030_MESSAGE
              : `Erro ao excluir: ${error.message}`), 'erro');
          return false;
        }
      } else {
        const table = TABLE_OF[collection];
        if (!table) return false;
        // Mesmo falso sucesso do update: delete barrado pela RLS ou
        // sobre registro já excluído volta sem erro e zero linhas.
        const { data: rows, error } = await supabase
          .from(table).delete().eq('id', id).select('id');
        if (error) {
          toast(missingCompetitionMigrationMessage(collection, error)
            ?? scopeFenceErrorText(error.message)
            ?? `Erro ao excluir: ${error.message}`, 'erro');
          return false;
        }
        const zeroError = exactlyOneAffected(rows, 'excluir');
        if (zeroError) { toast(zeroError, 'erro'); return false; }
      }
    }
    const removed = (dataRef.current[collection] as unknown as Rec[])
      .find((r) => r.id === id) ?? null;
    let next = {
      ...dataRef.current,
      [collection]: (dataRef.current[collection] as unknown as Rec[]).filter((r) => r.id !== id),
    } as HubData;
    if (collection === 'tasks') {
      // Espelho das FKs cascade/set null do banco: comentários, checklist,
      // links e histórico somem com a tarefa; dependentes perdem a referência.
      next = {
        ...next,
        tasks: next.tasks.map((t) => ({
          ...t, depends_on_ids: t.depends_on_ids.filter((d) => d !== id),
        })),
        task_comments: next.task_comments.filter((c) => c.task_id !== id),
        task_checklist_items: next.task_checklist_items.filter((i) => i.task_id !== id),
        task_links: next.task_links.filter((l) => l.task_id !== id),
        task_history: next.task_history.filter((h) => h.task_id !== id),
      };
    }
    if (collection === 'projects') {
      // FK on delete set null: tarefas/compras/documentos são desvinculados,
      // nunca apagados junto com o projeto.
      next = {
        ...next,
        tasks: next.tasks.map((t) => (t.project_id === id ? { ...t, project_id: null } : t)),
        purchase_requests: next.purchase_requests.map((p) =>
          (p.project_id === id ? { ...p, project_id: null } : p)),
        documents: next.documents.map((d) =>
          (d.project_id === id ? { ...d, project_id: null } : d)),
      };
    }
    if (mode === 'demo' && removed
      && (collection === 'task_comments' || collection === 'task_checklist_items'
        || collection === 'task_links')) {
      next = withDemoHistory(next,
        demoHistoryEvents(collection, 'remove', removed, null, userRef.current));
    }
    if (collection === 'ideas') {
      next = { ...next, idea_votes: next.idea_votes.filter((v) => v.idea_id !== id) };
    }
    if (collection === 'sponsors' || collection === 'sponsorship_contributions') {
      const removedContributionIds = new Set(
        next.sponsorship_contributions
          .filter((c) => collection === 'sponsorship_contributions'
            ? c.id === id
            : c.sponsor_id === id)
          .map((c) => c.id));
      next = {
        ...next,
        sponsorship_contributions: next.sponsorship_contributions
          .filter((c) => !removedContributionIds.has(c.id)),
        sponsorship_financial_amounts: next.sponsorship_financial_amounts
          .filter((a) => !removedContributionIds.has(a.contribution_id)),
        financial_transactions: next.financial_transactions
          .filter((t) => !t.sponsorship_contribution_id
            || !removedContributionIds.has(t.sponsorship_contribution_id)),
        ...(collection === 'sponsors' ? {
          sponsor_contacts: next.sponsor_contacts
            .filter((c) => c.sponsor_id !== id),
          sponsor_status_history: next.sponsor_status_history
            .filter((h) => h.sponsor_id !== id),
        } : {}),
      };
    }
    // CP1/CP2: excluir competição apaga participações dela e, com
    // elas, resultados e premiações (cascade 0039/0040). Excluir a
    // participação apaga provas e prêmios dela. Protótipo com
    // participação é recusado antes (restrict), nunca cascata.
    if (collection === 'competitions') {
      next = {
        ...next,
        competition_checklists: next.competition_checklists
          .filter((i) => i.competition_id !== id),
        competition_participants: next.competition_participants
          .filter((i) => i.competition_id !== id),
      };
    }
    if (collection === 'prototypes') {
      next = {
        ...next,
        prototype_photos: next.prototype_photos
          .filter((photo) => photo.prototype_id !== id),
      };
    }
    if (collection === 'competitions' || collection === 'competition_entries') {
      const removedEntryIds = new Set(
        next.competition_entries
          .filter((e) => collection === 'competition_entries'
            ? e.id === id
            : e.competition_id === id)
          .map((e) => e.id));
      next = {
        ...next,
        competition_entries: next.competition_entries
          .filter((e) => !removedEntryIds.has(e.id)),
        competition_results: next.competition_results
          .filter((r) => !removedEntryIds.has(r.entry_id)),
        competition_awards: next.competition_awards
          .filter((a) => !removedEntryIds.has(a.entry_id)),
      };
    }
    if (collection === 'ai_conversations') {
      // Excluir conversa apaga as mensagens dela (LGPD; FK cascade no banco).
      next = {
        ...next,
        ai_messages: next.ai_messages.filter((m) => m.conversation_id !== id),
      };
    }
    // Mapa de Dependências: excluir entidade limpa relações manuais e
    // metadados temporais dela (espelho dos triggers/FKs da migration 0010;
    // relação órfã nunca vira nó fantasma).
    const graphTypes: Partial<Record<Collection, string[]>> = {
      prototypes: ['prototipo'], subsystems: ['subsistema'],
      projects: ['projeto'], tasks: ['tarefa', 'marco'],
      inventory_items: ['item_estoque'], documents: ['documento'],
      purchase_requests: ['compra'], members: ['membro'],
      competitions: ['competicao'], validation_records: ['validacao'],
    };
    const deletedTypes = graphTypes[collection];
    if (deletedTypes) {
      next = {
        ...next,
        entity_relationships: next.entity_relationships.filter((r) =>
          !(deletedTypes.includes(r.source_type) && r.source_id === id)
          && !(deletedTypes.includes(r.target_type) && r.target_id === id)),
        graph_node_positions: next.graph_node_positions.filter((pos) =>
          !(deletedTypes.includes(pos.entity_type) && pos.entity_id === id)),
      };
    }
    if (collection === 'tasks') {
      next = {
        ...next,
        task_dependencies: next.task_dependencies.filter(
          (d) => d.predecessor_id !== id && d.successor_id !== id),
      };
    }
    if (collection === 'graph_views') {
      next = {
        ...next,
        graph_node_positions: next.graph_node_positions.filter(
          (pos) => pos.view_id !== id),
      };
    }
    if (collection === 'task_dependencies' && removed) {
      next = mirrorDependencyMembership(next, {
        remove: {
          predecessorId: String(removed.predecessor_id),
          successorId: String(removed.successor_id),
        },
      });
    }
    if (removed) next = withMemberSideEffects(next, collection, 'exclusao', removed);
    recordScopeWarning(collection, 'excluir', null, removed);
    applyData(next);
    return true;
  }, [mode, applyData, toast, guardSensitiveWrite, guardAiWrite, guardCompetitionWrite, withMemberSideEffects, guardScopeFence, recordScopeWarning]);

  // ---- estoque: movimentação transacional, nunca negativa ------------------
  const inventoryMove = useCallback(async (
    itemId: string, type: InventoryMoveType, quantity: number, reason?: string,
  ): Promise<{ ok: boolean; message: string }> => {
    if (type === 'reserva') {
      return {
        ok: false,
        message: 'Reserva de estoque é pelo fluxo operacional (necessidade de material da atividade), não por movimentação avulsa.',
      };
    }
    if (!Number.isFinite(quantity) || quantity < 0 || (type !== 'ajuste' && quantity === 0)) {
      return { ok: false, message: 'Informe uma quantidade válida maior que zero.' };
    }
    // Cerca H3: retirada, devolução e entrada são livres entre
    // subsistemas. Ajuste de saldo segue o escopo do item.
    const moveItem = dataRef.current.inventory_items.find((i) => i.id === itemId);
    const fence = scopeFenceRef.current;
    if (fence.available && fence.mode === 'trava' && moveItem) {
      const evaluation = evaluateScope(actorMember(), {
        area: 'estoque', action: 'registrar',
        subsystemId: moveItem.subsystem_id ?? null,
        inventoryMoveType: type,
      }, {
        subsystems: dataRef.current.subsystems,
        nucleos: hierarchyRef.current.gestaoNucleos,
        nucleoMembers: hierarchyRef.current.nucleoMembers,
      });
      if (!evaluation.inScope) {
        return { ok: false, message: scopeRefusalText(evaluation) };
      }
    }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      // RPC transacional com lock: impede saldo negativo, grava a
      // transação com responsável e data do servidor e, desde a
      // 0030, aceita chave de idempotência. Uma chave nova por envio:
      // retry de rede da mesma chamada não duplica a movimentação.
      const { error } = await supabase.rpc('inventory_move', {
        p_item_id: itemId, p_type: type, p_quantity: quantity,
        p_reason: reason ?? null,
        p_idempotency_key: newIdempotencyKey(),
      });
      if (error) {
        return {
          ok: false,
          message: scopeFenceErrorText(error.message)
            ?? (isMissing0030Rpc(error) ? MISSING_0030_MESSAGE : error.message),
        };
      }
      await refreshCollections([
        'inventory_items', 'inventory_transactions',
      ]);
      return { ok: true, message: 'Movimentação registrada.' };
    }
    const item = dataRef.current.inventory_items.find((i) => i.id === itemId);
    if (!item) return { ok: false, message: 'Item não encontrado.' };
    let balance = item.quantity;
    if (type === 'entrada' || type === 'devolucao') balance += quantity;
    else if (type === 'retirada') balance -= quantity;
    else if (type === 'ajuste') balance = quantity;
    if (balance < 0) {
      return { ok: false, message: `Saldo insuficiente: há ${item.quantity} ${item.unit} em estoque.` };
    }
    const tx = {
      id: uid('tx'), item_id: itemId, type, quantity,
      balance_after: balance, reason, performed_by: userRef.current ?? undefined,
      created_at: new Date().toISOString(),
    };
    const next: HubData = {
      ...dataRef.current,
      inventory_items: dataRef.current.inventory_items.map((i) =>
        i.id === itemId ? { ...i, quantity: balance } : i),
      inventory_transactions: [tx, ...dataRef.current.inventory_transactions],
    };
    applyData(next);
    return { ok: true, message: 'Movimentação registrada.' };
  }, [mode, applyData, refreshCollections, actorMember]);

  // ---- estoque: excluir item (0025) ---------------------------------------
  const deleteInventoryItem = useCallback(async (
    itemId: string,
  ): Promise<{ ok: boolean; message: string }> => {
    const item = dataRef.current.inventory_items.find((i) => i.id === itemId);
    if (!item) return { ok: false, message: 'Item não encontrado (pode já ter sido excluído).' };
    const deleteScopeError = guardScopeFence(
      'inventory_items', 'excluir', null, item as unknown as Rec);
    if (deleteScopeError) return { ok: false, message: deleteScopeError };
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      const { error } = await supabase.rpc('delete_inventory_item', { p_item_id: itemId });
      if (error) {
        return {
          ok: false,
          message: scopeFenceErrorText(error.message)
            ?? (isMissingDeleteRpc(error)
              ? MISSING_0025_MESSAGE
              : `Erro ao excluir: ${error.message}`),
        };
      }
      await refreshCollections([
        'inventory_items', 'inventory_transactions',
        'purchase_requests',
      ]);
      return { ok: true, message: `Item "${item.name}" excluído com seu histórico.` };
    }
    if (mode === 'demo' && item.quantity > 0) {
      return {
        ok: false,
        message: `Item não pode ser excluído: há saldo de ${item.quantity} ${item.unit} em estoque. Zere o saldo por movimentação antes de excluir.`,
      };
    }
    // Demo: espelho das FKs, movimentações somem, compras desvinculam,
    // relações/posições do mapa somem (trigger da 0010 no banco).
    const next: HubData = {
      ...dataRef.current,
      inventory_items: dataRef.current.inventory_items.filter((i) => i.id !== itemId),
      inventory_transactions: dataRef.current.inventory_transactions
        .filter((tx) => tx.item_id !== itemId),
      purchase_requests: dataRef.current.purchase_requests.map((p) =>
        (p.inventory_item_id === itemId ? { ...p, inventory_item_id: null } : p)),
      entity_relationships: dataRef.current.entity_relationships.filter((r) =>
        !(r.source_type === 'item_estoque' && r.source_id === itemId)
        && !(r.target_type === 'item_estoque' && r.target_id === itemId)),
      graph_node_positions: dataRef.current.graph_node_positions.filter((pos) =>
        !(pos.entity_type === 'item_estoque' && pos.entity_id === itemId)),
    };
    applyData(next);
    // Fluxo operacional demo vive em localStorage próprio (painel da
    // 0020): reservas/recebimentos do item somem, necessidades e eventos
    // desvinculam — mesmo efeito das FKs no banco.
    try {
      const raw = localStorage.getItem('calangoverso-integracao-demo-v1');
      if (raw) {
        const ops = JSON.parse(raw) as {
          needs?: Array<Record<string, unknown>>;
          reservations?: Array<Record<string, unknown>>;
          receipts?: Array<Record<string, unknown>>;
          events?: Array<Record<string, unknown>>;
        };
        localStorage.setItem('calangoverso-integracao-demo-v1', JSON.stringify({
          ...ops,
          needs: (ops.needs ?? []).map((n) =>
            (n.inventory_item_id === itemId ? { ...n, inventory_item_id: null } : n)),
          reservations: (ops.reservations ?? []).filter((r) => r.item_id !== itemId),
          receipts: (ops.receipts ?? []).filter((r) => r.item_id !== itemId),
          events: (ops.events ?? []).map((e) =>
            (e.item_id === itemId ? { ...e, item_id: null } : e)),
        }));
      }
    } catch { /* estado demo do fluxo segue como está */ }
    return { ok: true, message: `Item "${item.name}" excluído com seu histórico.` };
  }, [mode, applyData, refreshCollections, guardScopeFence]);

  // ---- adoção de ideia do RIC ------------------------------------------------
  // Registra adotante (nome + cargo + data) e move para “Desenvolvimento”.
  // Demo: patch local (lib/ric.ts). Supabase: RPC adopt_idea (migration
  // 0007, security definer + is_member), pois quem adota em geral não é o
  // autor e a RLS de update de ideas é autor/knowledge.manage.
  const adoptIdea = useCallback(async (ideaId: string, adopterName: string, adopterRole: RicRole) => {
    const idea = dataRef.current.ideas.find((i) => i.id === ideaId);
    if (!idea) { toast('Ideia não encontrada.', 'erro'); return false; }
    if (!canAdoptRicIdea(idea)) {
      toast('Ideia indisponível para adoção: já adotada, em execução ou implementada.', 'erro');
      return false;
    }
    let patch: ReturnType<typeof adoptRicIdeaPatch>;
    try {
      patch = adoptRicIdeaPatch(adopterName, adopterRole);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Dados de adoção inválidos.', 'erro');
      return false;
    }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      const { data: updated, error } = await supabase.rpc('adopt_idea', {
        p_idea_id: ideaId,
        p_adopter_name: patch.adopter_name,
        p_adopter_role: patch.adopter_role,
      });
      if (error) { toast(`Erro ao adotar: ${error.message}`, 'erro'); return false; }
      const row = (Array.isArray(updated) ? updated[0] : updated) as Record<string, unknown> | null;
      const ideas = dataRef.current.ideas.map((i) =>
        i.id === ideaId ? { ...i, ...(row ?? patch) } : i);
      applyData({ ...dataRef.current, ideas });
      return true;
    }
    const ideas = dataRef.current.ideas.map((i) => (i.id === ideaId ? { ...i, ...patch } : i));
    applyData({ ...dataRef.current, ideas });
    return true;
  }, [mode, applyData, toast]);

  // ---- cargos/subsistemas de um membro --------------------------------------
  // Só members.manage (demo e Supabase). Hierarquia de cargo e último
  // gestor (0029) são validados aqui antes de gravar e repetidos no
  // servidor: no Supabase quem grava é a RPC transacional
  // assign_member_roles_subsystems, por diferença e com as travas no
  // banco. Sem a RPC (migration 0029 não aplicada) a alteração é
  // recusada com declaração, nunca volta a gravar direto nas tabelas.
  // Demo aplica a mesma validação pura e grava local. Mudanças geram
  // histórico institucional automático: no Supabase quem grava é o
  // trigger da 0012, aqui fica o espelho local imediato.
  const assignRoles = useCallback(async (
    memberId: string, rolesInput: RoleSlug[], subsystemIds: string[],
    primarySubsystemId?: string | null, nucleoId?: string | null,
  ) => {
    const actor = actorMember();
    // Só cargos da hierarquia nova são gravados: Administrador virou
    // selo, Piloto virou função e Conselheiro saiu. Slug antigo com
    // sublinhado é canonizado antes de qualquer comparação.
    const roles = [...new Set(rolesInput.map(normalizeRoleSlug))]
      .filter((role) => [
        'capitania', 'vice-capitania', 'gerente', 'lider_subsistema',
        'membro', 'trainee', 'orientador',
      ].includes(role)) as RoleSlug[];
    if (roles.length > 1) {
      toast('Cada pessoa tem apenas um cargo. Selecione um cargo só.', 'erro');
      return false;
    }
    // Administrador ativo (selo, 0037) edita o próprio cargo e outros
    // diretamente. Sem selo, vale a autoridade H2: comando conforme o
    // cargo, Gerente só Líder do subsistema dele. Quem não tem
    // autoridade direta solicita e aguarda um administrador autorizar.
    const actorIsAdmin = isActiveSystemAdmin(actor);
    if (!actorIsAdmin && !isCommand(actor)
      && singleRoleOf(actor) !== 'gerente') {
      toast('Sem autoridade direta para alterar cargos. Solicite a mudança na etapa Equipe da ficha e aguarde um administrador autorizar.', 'erro');
      return false;
    }
    const current = dataRef.current.members.find((m) => m.id === memberId);
    if (!current) {
      toast('Perfil do membro não encontrado. Cargo e subsistema só são definidos depois da aprovação do cadastro.', 'erro');
      return false;
    }
    const primary = primarySubsystemId === undefined
      ? (subsystemIds[0] ?? null)
      : primarySubsystemId;
    const governanceError = validateRoleGovernance({
      actorId: userRef.current,
      actorRoles: actor?.roles ?? [],
      memberId,
      currentRoles: current.roles,
      nextRoles: roles,
      nextStatus: current.status,
      // Selo e liderança de núcleo entram para as travas de último
      // administrador e de núcleo sem líder enxergarem a troca.
      members: dataRef.current.members.map((m) => ({
        ...m,
        is_system_admin: hierarchyRef.current.systemAdminIds.includes(m.id)
          || isSystemAdmin(m),
        nucleo_leader_ids: hierarchyRef.current.nucleoMembers
          .filter((link) => link.user_id === m.id && link.is_leader)
          .map((link) => link.nucleo_id),
      })),
      managerRoles: MANAGER_ROLES,
      actorSubsystemIds: actor?.subsystem_ids ?? [],
      memberSubsystemIds: current.subsystem_ids,
      nextSubsystemIds: subsystemIds,
      actorIsSystemAdmin: actorIsAdmin,
    });
    if (governanceError) { toast(governanceError, 'erro'); return false; }
    // Núcleo principal de Gestão: exigido de quem é de Gestão sem ser
    // Gerente, Capitania ou Vice-capitania. Sem seleção nova, o
    // vínculo principal atual conta; seleção nova precisa ser um dos
    // seis núcleos ativos do banco.
    const currentPrimaryNucleoId = hierarchyRef.current.nucleoMembers
      .find((link) => link.user_id === memberId && link.is_primary)
      ?.nucleo_id ?? current.primary_nucleo_id ?? null;
    const effectiveNucleoId = nucleoId ?? currentPrimaryNucleoId;
    const nucleoError = validateGestaoNucleoSelection({
      role: roles[0] ?? null,
      subsystemIds,
      subsystems: dataRef.current.subsystems,
      nucleoId: effectiveNucleoId,
      nucleos: hierarchyRef.current.gestaoNucleos.length
        ? hierarchyRef.current.gestaoNucleos : undefined,
    });
    if (nucleoError) { toast(nucleoError, 'erro'); return false; }
    // Sem mudança de cargo, subsistema, principal ou núcleo, nada é tocado:
    // salvar a ficha sem mexer nisso não depende da RPC nem da RLS.
    const hasPrimaryLink = !effectiveNucleoId
      || hierarchyRef.current.nucleoMembers.some(
        (link) => link.user_id === memberId
          && link.nucleo_id === effectiveNucleoId && link.is_primary);
    const unchanged = diffAssignment(current.roles, roles).unchanged
      && diffAssignment(current.subsystem_ids, subsystemIds).unchanged
      && primary === (current.primary_subsystem_id ?? null)
      && effectiveNucleoId === currentPrimaryNucleoId
      && hasPrimaryLink;
    if (unchanged) return true;
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      // Contrato 0038: p_nucleo_id opcional no fim. Null quando não
      // exigido e sem seleção; nunca omitido, para a integração
      // conferir a assinatura exata.
      const { error } = await supabase.rpc(
        'assign_member_roles_subsystems', {
          p_member_id: memberId,
          p_role_slugs: roles,
          p_subsystem_ids: subsystemIds,
          p_primary_subsystem_id: primary,
          p_nucleo_id: effectiveNucleoId,
        });
      if (error) {
        toast(isMissingNucleoRpc(error)
          ? MISSING_0038_MESSAGE
          : isMissingGovernanceRpc(error)
            ? (actorIsAdmin ? MISSING_0037_MESSAGE : MISSING_0029_MESSAGE)
            : friendlyMemberSaveError(error.message), 'erro');
        return false;
      }
    }
    const before = dataRef.current.members.find((m) => m.id === memberId);
    const history: MemberHistoryEvent[] = [];
    if (before) {
      const beforeRole = singleRoleOf(before.roles);
      const nextRole = singleRoleOf(roles);
      if (beforeRole !== nextRole || before.roles.length > 1) {
        history.push(memberHistoryRecord(
          memberId, 'cargo',
          `Cargo alterado: de ${beforeRole ? roleLabel(beforeRole) : 'sem cargo'} `
          + `para ${nextRole ? roleLabel(nextRole) : 'sem cargo'}.`,
          userRef.current));
      }
      if (effectiveNucleoId
        && effectiveNucleoId !== currentPrimaryNucleoId) {
        const nucleoName = hierarchyRef.current.gestaoNucleos
          .find((n) => n.id === effectiveNucleoId)?.name ?? effectiveNucleoId;
        history.push(memberHistoryRecord(
          memberId, 'subsistema',
          `Núcleo principal de Gestão: ${nucleoName}.`, userRef.current));
      }
      const subName = (id: string) =>
        dataRef.current.subsystems.find((x) => x.id === id)?.name ?? id;
      for (const sid of subsystemIds.filter((x) => !before.subsystem_ids.includes(x))) {
        history.push(memberHistoryRecord(
          memberId, 'subsistema', `Entrou no subsistema ${subName(sid)}.`, userRef.current));
      }
      for (const sid of before.subsystem_ids.filter((x) => !subsystemIds.includes(x))) {
        history.push(memberHistoryRecord(
          memberId, 'subsistema', `Saiu do subsistema ${subName(sid)}.`, userRef.current));
      }
      if (primary && primary !== before.primary_subsystem_id
        && before.subsystem_ids.includes(primary)) {
        history.push(memberHistoryRecord(
          memberId, 'subsistema',
          `Subsistema principal: ${subName(primary)}.`, userRef.current));
      }
    }
    const members = dataRef.current.members.map((m) =>
      m.id === memberId
        ? {
          ...m, roles, subsystem_ids: subsystemIds,
          primary_subsystem_id: primary ?? undefined,
          primary_nucleo_id: effectiveNucleoId ?? undefined,
          nucleo_ids: [...new Set([
            ...(m.nucleo_ids ?? []),
            ...(effectiveNucleoId ? [effectiveNucleoId] : []),
          ])],
          updated_at: new Date().toISOString(),
        }
        : m);
    applyData({
      ...dataRef.current, members,
      member_history: [...history, ...dataRef.current.member_history],
    });
    if (effectiveNucleoId && !hasPrimaryLink) {
      const links = hierarchyRef.current.nucleoMembers;
      const hasLink = links.some((link) => link.user_id === memberId
        && link.nucleo_id === effectiveNucleoId);
      applyHierarchy({
        ...hierarchyRef.current,
        nucleoMembers: [
          ...links.map((link) => (link.user_id === memberId
            ? { ...link, is_primary: link.nucleo_id === effectiveNucleoId }
            : link)),
          ...(hasLink ? [] : [{
            user_id: memberId, nucleo_id: effectiveNucleoId,
            is_primary: true, is_leader: false,
          }]),
        ],
      });
    }
    return true;
  }, [mode, applyData, applyHierarchy, toast, actorMember]);

  // ---- solicitações de mudança de cargo (0037) ----------------------------
  // Não administrador sem autoridade direta solicita e aguarda um
  // administrador autorizar. A concessão direta H2 continua em
  // assignRoles. No Supabase quem decide é a RPC; no demo, o espelho
  // local aplica as mesmas recusas e notificações.
  const demoNotify = useCallback((
    userIds: string[], title: string, body: string, href: string,
  ) => {
    const at = new Date().toISOString();
    const rows = [...new Set(userIds)].filter(Boolean).map((userId) => ({
      id: uid('notif'), title, body, href, user_id: userId,
      is_read: false, created_at: at,
    }));
    if (rows.length) {
      applyData({
        ...dataRef.current,
        notifications: [...rows, ...dataRef.current.notifications],
      });
    }
  }, [applyData]);

  const requestRoleChange = useCallback(async (
    memberId: string, rolesInput: RoleSlug[],
    subsystemIds: string[] | null, primarySubsystemId: string | null,
    justification: string, nucleoId?: string | null,
  ): Promise<boolean> => {
    const actor = actorMember();
    const target = dataRef.current.members.find((m) => m.id === memberId);
    if (!actor || !target) {
      toast('Pessoa não encontrada. Recarregue a página.', 'erro');
      return false;
    }
    const roles = [...new Set(rolesInput.map(normalizeRoleSlug))]
      .filter((role) => [
        'capitania', 'vice-capitania', 'gerente', 'lider_subsistema',
        'membro', 'trainee', 'orientador',
      ].includes(role)) as RoleSlug[];
    const refusal = validateRoleChangeRequestInput({
      actor, target,
      currentRoles: target.roles, requestedRoles: roles,
      requestedSubsystemIds: subsystemIds,
      requestedPrimarySubsystemId: primarySubsystemId,
      requestedNucleoId: nucleoId ?? null,
      subsystems: dataRef.current.subsystems,
      nucleos: hierarchyRef.current.gestaoNucleos.length
        ? hierarchyRef.current.gestaoNucleos : undefined,
      currentSubsystemIds: target.subsystem_ids,
      currentPrimarySubsystemId: target.primary_subsystem_id ?? null,
      justification,
    });
    if (refusal) { toast(refusal, 'erro'); return false; }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      // Contrato 0038: p_nucleo_id opcional no fim, null sem seleção.
      const { error } = await supabase.rpc('request_role_change', {
        p_member_id: memberId,
        p_role_slugs: roles,
        p_subsystem_ids: subsystemIds,
        p_primary_subsystem_id: primarySubsystemId,
        p_justification: justification.trim(),
        p_nucleo_id: nucleoId ?? null,
      });
      if (error) {
        toast(isMissingNucleoRpc(error)
          ? MISSING_0038_MESSAGE
          : isMissingGovernanceRpc(error)
            ? MISSING_0037_MESSAGE
            : friendlyMemberSaveError(error.message), 'erro');
        return false;
      }
      await refreshCollections([
        'role_change_requests', 'notifications',
      ]);
    } else {
      const state = roleChangeRequestsRef.current;
      if (state.requests.some(
        (r) => r.member_id === memberId && r.status === 'pendente')) {
        toast('Já existe uma solicitação de cargo pendente para esta pessoa. Aguarde a decisão de um administrador ou cancele a anterior.', 'erro');
        return false;
      }
      const request: RoleChangeRequest = {
        id: uid('cargo-req'),
        member_id: memberId,
        requested_by: actor.id,
        current_role_slugs: [...target.roles],
        requested_role_slugs: roles,
        requested_subsystem_ids: subsystemIds,
        requested_primary_subsystem_id: primarySubsystemId,
        requested_nucleo_id: nucleoId ?? null,
        justification: justification.trim(),
        status: 'pendente',
        decided_by: null, decision_note: null,
        created_at: new Date().toISOString(), decided_at: null,
      };
      applyRoleChangeRequests({
        ...state, available: true, notice: null,
        requests: [request, ...state.requests],
      });
      const adminIds = hierarchyRef.current.systemAdminIds.filter((id) => {
        const m = dataRef.current.members.find((x) => x.id === id);
        return m && m.status === 'ativo' && singleRoleOf(m.roles) !== 'trainee'
          && id !== actor.id;
      });
      demoNotify(adminIds,
        'Solicitação de mudança de cargo aguardando autorização',
        `${actor.full_name} solicitou mudança de cargo de ${target.full_name}. ${roleChangeSummary(target.roles, roles).text}`,
        '/administracao?aba=administracao');
    }
    toast('Solicitação enviada. Um administrador precisa autorizar para o cargo mudar.');
    return true;
  }, [mode, actorMember, toast, refreshCollections, applyRoleChangeRequests, demoNotify]);

  const decideRoleChangeRequest = useCallback(async (
    requestId: string, approve: boolean, decisionNote = '',
  ): Promise<boolean> => {
    const actor = actorMember();
    if (!isActiveSystemAdmin(actor)) {
      toast('Só um administrador ativo autoriza ou recusa solicitação de cargo.', 'erro');
      return false;
    }
    if (!approve && !decisionNote.trim()) {
      toast('Recusa exige uma nota explicando o motivo.', 'erro');
      return false;
    }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      const { error } = await supabase.rpc('decide_role_change_request', {
        p_request_id: requestId,
        p_approve: approve,
        p_decision_note: decisionNote.trim() || null,
      });
      if (error) {
        toast(isMissingGovernanceRpc(error)
          ? MISSING_0037_MESSAGE
          : friendlyMemberSaveError(error.message), 'erro');
        return false;
      }
      await refreshCollections([
        'role_change_requests', 'members', 'hierarchy',
        'notifications', 'member_history', 'member_completeness',
      ]);
    } else {
      const state = roleChangeRequestsRef.current;
      const request = state.requests.find((r) => r.id === requestId);
      if (!request || request.status !== 'pendente') {
        toast('Solicitação não encontrada ou já decidida. Recarregue a página.', 'erro');
        return false;
      }
      if (request.requested_by === actor!.id || request.member_id === actor!.id) {
        toast('Você não decide a própria solicitação nem solicitação sobre você. Edite o cargo diretamente ou outro administrador decide.', 'erro');
        return false;
      }
      const target = dataRef.current.members
        .find((m) => m.id === request.member_id);
      if (!target) { toast('Pessoa da solicitação não encontrada.', 'erro'); return false; }
      if (approve) {
        const sameSnapshot = [...target.roles].sort().join(',')
          === [...request.current_role_slugs].sort().join(',');
        if (!sameSnapshot) {
          toast('Os cargos atuais mudaram desde a solicitação. Nada foi sobrescrito: recuse com nota ou peça uma nova solicitação.', 'erro');
          return false;
        }
        const nextRoles = request.requested_role_slugs as RoleSlug[];
        const nextSubsystems = request.requested_subsystem_ids
          ?? target.subsystem_ids;
        const nextPrimary = request.requested_subsystem_ids === null
          ? (target.primary_subsystem_id ?? null)
          : request.requested_primary_subsystem_id;
        const nucleoError = validateGestaoNucleoSelection({
          role: nextRoles[0] ?? null,
          subsystemIds: nextSubsystems,
          subsystems: dataRef.current.subsystems,
          nucleoId: request.requested_nucleo_id
            ?? target.primary_nucleo_id ?? null,
          nucleos: hierarchyRef.current.gestaoNucleos.length
            ? hierarchyRef.current.gestaoNucleos : undefined,
        });
        if (nucleoError) { toast(nucleoError, 'erro'); return false; }
        const governanceError = validateRoleGovernance({
          actorId: actor!.id,
          actorRoles: actor!.roles,
          memberId: target.id,
          currentRoles: target.roles,
          nextRoles,
          nextStatus: target.status,
          members: dataRef.current.members.map((m) => ({
            ...m,
            is_system_admin: hierarchyRef.current.systemAdminIds.includes(m.id)
              || isSystemAdmin(m),
            nucleo_leader_ids: hierarchyRef.current.nucleoMembers
              .filter((link) => link.user_id === m.id && link.is_leader)
              .map((link) => link.nucleo_id),
          })),
          managerRoles: MANAGER_ROLES,
          actorSubsystemIds: actor!.subsystem_ids,
          memberSubsystemIds: target.subsystem_ids,
          nextSubsystemIds: nextSubsystems,
          actorIsSystemAdmin: true,
        });
        if (governanceError) { toast(governanceError, 'erro'); return false; }
        const history: MemberHistoryEvent[] = [];
        const beforeRole = singleRoleOf(target.roles);
        const nextRole = singleRoleOf(nextRoles);
        if (beforeRole !== nextRole || target.roles.length > 1) {
          history.push(memberHistoryRecord(
            target.id, 'cargo',
            `Cargo alterado: de ${beforeRole ? roleLabel(beforeRole) : 'sem cargo'} `
            + `para ${nextRole ? roleLabel(nextRole) : 'sem cargo'}.`,
            actor!.id));
        }
        const requestedNucleoId = request.requested_nucleo_id ?? null;
        if (requestedNucleoId) {
          const nucleoName = hierarchyRef.current.gestaoNucleos
            .find((n) => n.id === requestedNucleoId)?.name
            ?? requestedNucleoId;
          history.push(memberHistoryRecord(
            target.id, 'subsistema',
            `Núcleo principal de Gestão: ${nucleoName}.`, actor!.id));
          const links = hierarchyRef.current.nucleoMembers;
          const hasLink = links.some((link) => link.user_id === target.id
            && link.nucleo_id === requestedNucleoId);
          applyHierarchy({
            ...hierarchyRef.current,
            nucleoMembers: [
              ...links.map((link) => (link.user_id === target.id
                ? { ...link, is_primary: link.nucleo_id === requestedNucleoId }
                : link)),
              ...(hasLink ? [] : [{
                user_id: target.id, nucleo_id: requestedNucleoId,
                is_primary: true, is_leader: false,
              }]),
            ],
          });
        }
        applyData({
          ...dataRef.current,
          members: dataRef.current.members.map((m) => (m.id === target.id
            ? {
              ...m, roles: nextRoles, subsystem_ids: nextSubsystems,
              primary_subsystem_id: nextPrimary ?? undefined,
              primary_nucleo_id: requestedNucleoId
                ?? m.primary_nucleo_id,
              nucleo_ids: [...new Set([
                ...(m.nucleo_ids ?? []),
                ...(requestedNucleoId ? [requestedNucleoId] : []),
              ])],
              updated_at: new Date().toISOString(),
            }
            : m)),
          member_history: [...history, ...dataRef.current.member_history],
        });
        if (nextRole === 'trainee'
          && hierarchyRef.current.systemAdminIds.includes(target.id)) {
          applyHierarchy({
            ...hierarchyRef.current,
            systemAdminIds: hierarchyRef.current.systemAdminIds
              .filter((id) => id !== target.id),
          });
        }
      }
      applyRoleChangeRequests({
        ...state,
        requests: state.requests.map((r) => (r.id === requestId
          ? {
            ...r,
            status: approve ? 'aprovada' as const : 'recusada' as const,
            decided_by: actor!.id,
            decision_note: decisionNote.trim() || null,
            decided_at: new Date().toISOString(),
          }
          : r)),
      });
      demoNotify([request.requested_by, request.member_id],
        approve
          ? 'Solicitação de cargo aprovada'
          : 'Solicitação de cargo recusada',
        approve
          ? `A mudança de cargo de ${target.full_name} foi autorizada e aplicada.`
          : `A mudança de cargo de ${target.full_name} foi recusada. Motivo: ${decisionNote.trim()}`,
        `/equipe/membros/${target.id}`);
    }
    toast(approve
      ? 'Solicitação aprovada e cargo aplicado.'
      : 'Solicitação recusada com nota registrada.');
    return true;
  }, [mode, actorMember, toast, refreshCollections, applyData, applyHierarchy,
    applyRoleChangeRequests, demoNotify]);

  const cancelRoleChangeRequest = useCallback(async (
    requestId: string,
  ): Promise<boolean> => {
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      const { error } = await supabase.rpc('cancel_role_change_request', {
        p_request_id: requestId,
      });
      if (error) {
        toast(isMissingGovernanceRpc(error)
          ? MISSING_0037_MESSAGE
          : friendlyMemberSaveError(error.message), 'erro');
        return false;
      }
      await refreshCollections(['role_change_requests']);
    } else {
      const state = roleChangeRequestsRef.current;
      const request = state.requests.find((r) => r.id === requestId);
      if (!request || request.status !== 'pendente'
        || request.requested_by !== userRef.current) {
        toast('Só quem solicitou cancela uma solicitação pendente.', 'erro');
        return false;
      }
      applyRoleChangeRequests({
        ...state,
        requests: state.requests.map((r) => (r.id === requestId
          ? {
            ...r, status: 'cancelada' as const,
            decided_by: userRef.current,
            decided_at: new Date().toISOString(),
          }
          : r)),
      });
    }
    toast('Solicitação de cargo cancelada.');
    return true;
  }, [mode, toast, refreshCollections, applyRoleChangeRequests]);

  // ---- auditoria de acesso sensível -----------------------------------------
  const logSensitiveAccess = useCallback<HubContextValue['logSensitiveAccess']>(
    async ({ targetMemberId, category, action, purpose, sensitiveExport }) => {
      if (mode === 'supabase') {
        const supabase = getSupabaseBrowserClient()!;
        // A RPC confere sessão e permissão no servidor e grava só
        // categoria, ação e finalidade, nunca o valor acessado. A
        // assinatura de 5 argumentos distingue exportação com e sem
        // campo sensível (0048); sem ela neste ambiente, a antiga de
        // 4 trata exportação como sensível, que era a regra anterior.
        let { error } = await supabase.rpc('log_sensitive_access', {
          p_target_member_id: targetMemberId ?? null,
          p_category: category, p_action: action,
          p_purpose: purpose ?? null,
          p_sensitive: sensitiveExport ?? true,
        });
        if (error && (error.code === 'PGRST202'
          || /log_sensitive_access|p_sensitive/i.test(error.message))) {
          ({ error } = await supabase.rpc('log_sensitive_access', {
            p_target_member_id: targetMemberId ?? null,
            p_category: category, p_action: action,
            p_purpose: purpose ?? null,
          }));
        }
        if (error) {
          toast(`Acesso não autorizado ou não auditável: ${error.message}`, 'erro');
          return false;
        }
      } else {
        const actor = actorMember();
        if (!actor) { toast('Sessão necessária.', 'erro'); return false; }
        const perms = memberPermissions(actor);
        const isSelf = actor.id === targetMemberId;
        // Espelho da 0048: exportação sensível só Capitania ou ficha
        // própria; institucional, Capitania e Vice (members.manage).
        const allowed = category === 'exportacao'
          ? (sensitiveExport ?? true)
            ? perms.has('members.export_sensitive_data') || isSelf
            : perms.has('members.manage') || isSelf
          : action === 'modo_emergencia'
            ? perms.has('members.view_health_data')
              && perms.has('members.view_emergency_contacts')
            : canAccessCategory(perms, category, isSelf, 'view');
        if (!allowed) {
          toast('Sem permissão para este acesso a dado sensível.', 'erro');
          return false;
        }
        if ((action === 'exportacao' || action === 'modo_emergencia'
          || action === 'revelacao') && !purpose?.trim()) {
          toast('Informe a finalidade do acesso.', 'erro');
          return false;
        }
      }
      // Espelho local do log para a tela de auditoria não esperar
      // recarga. Sem valor, só categoria, ação e finalidade.
      applyData({
        ...dataRef.current,
        sensitive_access_logs: [
          sensitiveLogRecord(userRef.current, targetMemberId, category, action, purpose),
          ...dataRef.current.sensitive_access_logs,
        ],
      });
      return true;
    }, [mode, applyData, toast, actorMember]);

  // ---- leitura sensível por alvo e categoria (0048) -------------------------
  // Fim da carga coletiva ao abrir Equipe: diretório só com dado
  // institucional. Documento, saúde e emergência são por alvo e
  // categoria, pela RPC auditada, para estado local de quem abriu.
  // Nada de terceiro entra no estado global persistente.
  const loadMemberSensitive = useCallback<
    HubContextValue['loadMemberSensitive']>(
    async (targetMemberId, categories, opts) => {
      const me = userRef.current;
      if (!me) return null;
      const perms = memberPermissions(actorMember());
      const isSelf = targetMemberId === me;
      const allowed = categories.filter((category) =>
        canAccessCategory(perms, category, isSelf, 'view'));
      if (mode === 'demo') {
        // Seed fictício em memória, mesma regra de categoria do real.
        const out: MemberSensitiveData = { memberId: targetMemberId };
        for (const category of allowed) {
          if (category === 'dados_pessoais') {
            out.personal = dataRef.current.member_personal_data
              .find((x) => x.member_id === targetMemberId) ?? null;
            out.loginEmail = dataRef.current.members
              .find((m) => m.id === targetMemberId)?.email;
          } else if (category === 'saude') {
            out.health = dataRef.current.member_health_data
              .find((x) => x.member_id === targetMemberId) ?? null;
          } else {
            out.emergency = dataRef.current.member_emergency_contacts
              .filter((x) => x.member_id === targetMemberId);
          }
        }
        return out;
      }
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return null;
      const token = sessionGuardRef.current.tokenFor(me);
      const stale = () => !sessionGuardRef.current.isCurrent(token)
        || userRef.current !== me;
      const purpose = opts?.purpose?.trim()
        || 'Consulta sob demanda (Equipe/perfil do membro)';
      const out: MemberSensitiveData = { memberId: targetMemberId };
      for (const category of allowed) {
        const { data: row, error } = await rpcGetMemberSensitive(
          supabase, targetMemberId, category,
          isSelf ? null : purpose, opts?.action ?? 'consulta');
        // Trocou de conta no meio: descarta, não mistura nem revela.
        if (stale()) return null;
        if (error) {
          setLoadError(
            `Erro ao carregar dados sensíveis (${category}): ${error.message}`);
          return null;
        }
        if (category === 'dados_pessoais') {
          const split = splitLoginEmail(row);
          out.personal = split.row as MemberPersonalData | null;
          out.loginEmail = split.loginEmail;
        } else if (category === 'saude') {
          out.health = (row ?? null) as MemberHealthData | null;
        } else {
          out.emergency = (Array.isArray(row) ? row : []) as
            MemberEmergencyContact[];
        }
      }
      return stale() ? null : out;
    }, [mode, actorMember]);

  const loadMembersSensitiveForExport = useCallback<
    HubContextValue['loadMembersSensitiveForExport']>(
    async (memberIds, categories, purpose) => {
      const me = userRef.current;
      if (!me) return null;
      if (mode === 'demo') {
        const actor = actorMember();
        const canSensitive = can(actor, 'members.export_sensitive_data')
          || (memberIds.length === 1 && memberIds[0] === me);
        if (!canSensitive) {
          toast('Exportação com campo sensível exige a permissão de exportação sensível.', 'erro');
          return null;
        }
        const out = new Map<string, MemberSensitiveData>();
        for (const memberId of memberIds) {
          const entry = await loadMemberSensitive(memberId, categories, {
            purpose,
          });
          if (!entry) return null;
          out.set(memberId, entry);
        }
        applyData({
          ...dataRef.current,
          sensitive_access_logs: [
            sensitiveLogRecord(
              me,
              memberIds.length === 1 ? memberIds[0] : undefined,
              'exportacao', 'exportacao', purpose),
            ...dataRef.current.sensitive_access_logs,
          ],
        });
        return out;
      }
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return null;
      const token = sessionGuardRef.current.tokenFor(me);
      const { data: rows, error } = await supabase.rpc(
        'get_members_sensitive_for_export', {
          p_member_ids: [...memberIds],
          p_categories: [...categories],
          p_purpose: purpose,
        });
      if (!sessionGuardRef.current.isCurrent(token)
        || userRef.current !== me) return null;
      if (error) {
        toast(error.code === 'PGRST202'
          || /get_members_sensitive_for_export/i.test(error.message)
          ? MISSING_0048_MESSAGE
          : `Exportação sensível recusada: ${error.message}`, 'erro');
        return null;
      }
      const out = new Map<string, MemberSensitiveData>();
      const byMember = (rows ?? {}) as Record<string, {
        dados_pessoais?: unknown; saude?: unknown; emergencia?: unknown;
      }>;
      for (const memberId of memberIds) {
        const entry = byMember[memberId] ?? {};
        const split = splitLoginEmail(entry.dados_pessoais);
        out.set(memberId, {
          memberId,
          personal: categories.includes('dados_pessoais')
            ? split.row as MemberPersonalData | null : undefined,
          loginEmail: split.loginEmail,
          health: categories.includes('saude')
            ? (entry.saude ?? null) as MemberHealthData | null : undefined,
          emergency: categories.includes('emergencia')
            ? (Array.isArray(entry.emergencia)
              ? entry.emergencia : []) as MemberEmergencyContact[]
            : undefined,
        });
      }
      return out;
    }, [mode, actorMember, loadMemberSensitive, applyData, toast]);

  const loadSensitiveAccessLogs = useCallback<
    HubContextValue['loadSensitiveAccessLogs']>(
    async (targetMemberId) => {
      const me = userRef.current;
      if (!me) return null;
      if (mode === 'demo') {
        return dataRef.current.sensitive_access_logs.filter(
          (log) => !targetMemberId
            || log.target_member_id === targetMemberId);
      }
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return null;
      const token = sessionGuardRef.current.tokenFor(me);
      // Paginado do mais recente (OR3): auditoria não para em 500
      // sem aviso. Parcial no teto de segurança é declarado no
      // banner, com a contagem.
      const { rows, info, error } =
        await fetchPagedRows<SensitiveAccessLog>(async (from, to) => {
          let query = supabase
            .from('sensitive_data_access_logs')
            .select('*', { count: 'exact' })
            .order('created_at', { ascending: false })
            .order('id', { ascending: false });
          if (targetMemberId) {
            query = query.eq('target_member_id', targetMemberId);
          }
          const page = await query.range(from, to);
          return {
            rows: (page.data ?? null) as SensitiveAccessLog[] | null,
            count: page.count ?? null, error: page.error,
          };
        });
      if (!sessionGuardRef.current.isCurrent(token)
        || userRef.current !== me) return null;
      if (error) {
        setLoadError(`Erro ao carregar logs de acesso sensível: ${error.message}`);
        return null;
      }
      if (info.state === 'parcial') {
        setLoadError(
          `Logs de acesso sensível parciais: mostrando os ${info.loaded} `
          + `mais recentes${info.total ? ` de ${info.total}` : ''}.`);
      }
      return rows;
    }, [mode]);

  const checkImportDuplicates = useCallback<
    HubContextValue['checkImportDuplicates']>(
    async (emails, cpfs) => {
      if (mode === 'demo') {
        const existingEmails = new Set(dataRef.current.members
          .map((m) => m.email.toLowerCase()).filter(Boolean));
        const existingCpfs = new Set(dataRef.current.member_personal_data
          .map((x) => x.cpf).filter(Boolean) as string[]);
        return {
          emails: new Set(emails.map((e) => e.trim().toLowerCase())
            .filter((e) => existingEmails.has(e))),
          cpfs: new Set(cpfs.map((c) => c.replace(/\D/g, ''))
            .filter((c) => existingCpfs.has(c))),
        };
      }
      const supabase = getSupabaseBrowserClient();
      const me = userRef.current;
      if (!supabase || !me) return null;
      const token = sessionGuardRef.current.tokenFor(me);
      const { data: rows, error } = await supabase.rpc(
        'check_member_import_duplicates', {
          p_emails: [...emails], p_cpfs: [...cpfs],
        });
      if (!sessionGuardRef.current.isCurrent(token)
        || userRef.current !== me) return null;
      if (error) return null; // quem chama declara a indisponibilidade
      const result = (rows ?? {}) as { emails?: string[]; cpfs?: string[] };
      return {
        emails: new Set(result.emails ?? []),
        cpfs: new Set(result.cpfs ?? []),
      };
    }, [mode]);


  // ---- hierarquia H1+H2: selo, função Piloto e núcleos ---------------------
  // A interface recusa antes com mensagem clara e o banco repete a
  // trava (RLS, trigger e auditoria da outra frente). Sem as
  // migrations novas, a escrita falha declarando a falta: nada de
  // fingir selo, função ou vínculo só na tela.
  const hierarchyWriteError = useCallback((message: string): string => {
    if (/system_admins|gestao_nucleos|nucleo_members|is_pilot|grant_system_admin|revoke_system_admin|set_member_pilot|set_nucleo|schema cache|does not exist|42P01|PGRST|Could not find the function/i.test(message)) {
      return HIERARCHY_MIGRATION_NOTICE;
    }
    return friendlyMemberSaveError(message);
  }, []);

  const enrichMember = useCallback((memberId: string, patch: Record<string, unknown>) => {
    applyData({
      ...dataRef.current,
      members: dataRef.current.members.map((m) => (m.id === memberId
        ? { ...m, ...patch } as Member
        : m)),
    });
  }, [applyData]);

  const setSystemAdmin = useCallback(async (
    memberId: string, grant: boolean,
  ): Promise<boolean> => {
    const actor = actorMember();
    const target = dataRef.current.members.find((m) => m.id === memberId);
    if (!target) { toast('Pessoa não encontrada.', 'erro'); return false; }
    const refusal = validateSystemAdminChange({
      actor,
      target: {
        ...target,
        isSystemAdmin: hierarchyRef.current.systemAdminIds.includes(memberId)
          || isSystemAdmin(target),
      },
      systemAdminIds: hierarchyRef.current.systemAdminIds,
      grant,
    });
    if (refusal) { toast(refusal, 'erro'); return false; }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      // RPC auditada da 0034: outro administrador aprova, trainee
      // recusado e último selo protegido no banco também.
      const { error } = await supabase.rpc(
        grant ? 'grant_system_admin' : 'revoke_system_admin',
        { p_user_id: memberId });
      if (error) { toast(hierarchyWriteError(error.message), 'erro'); return false; }
    }
    const systemAdminIds = grant
      ? [...new Set([...hierarchyRef.current.systemAdminIds, memberId])]
      : hierarchyRef.current.systemAdminIds.filter((id) => id !== memberId);
    applyHierarchy({ ...hierarchyRef.current, systemAdminIds });
    enrichMember(memberId, { isSystemAdmin: grant, is_system_admin: grant });
    toast(grant
      ? 'Selo de Administrador concedido. É poder técnico: não dá comando nem dado sensível.'
      : 'Selo de Administrador removido. O cargo da pessoa não muda.');
    return true;
  }, [mode, actorMember, toast, applyHierarchy, enrichMember, hierarchyWriteError]);

  const setPilotFunction = useCallback(async (
    memberId: string, grant: boolean,
  ): Promise<boolean> => {
    const target = dataRef.current.members.find((m) => m.id === memberId);
    if (!target) { toast('Pessoa não encontrada.', 'erro'); return false; }
    const refusal = validatePilotChange({ actor: actorMember(), target, grant });
    if (refusal) { toast(refusal, 'erro'); return false; }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      const { error } = await supabase.rpc('set_member_pilot', {
        p_user_id: memberId, p_is_pilot: grant,
      });
      if (error) { toast(hierarchyWriteError(error.message), 'erro'); return false; }
    }
    enrichMember(memberId, { is_pilot: grant });
    toast(grant
      ? 'Função Piloto concedida, somada ao cargo da pessoa.'
      : 'Função Piloto removida. O cargo da pessoa não muda.');
    return true;
  }, [mode, actorMember, toast, enrichMember, hierarchyWriteError]);

  const setNucleoMembership = useCallback(async (
    memberId: string, nucleoId: string,
    patch: { member: boolean; isPrimary?: boolean; isLeader?: boolean },
  ): Promise<boolean> => {
    const actor = actorMember();
    if (!canManageNucleos(actor, dataRef.current.subsystems)) {
      toast('Vínculo de núcleo só é alterado pela Capitania, pela Vice-capitania ou pelo Gerente de Gestão.', 'erro');
      return false;
    }
    const nucleo = hierarchyRef.current.gestaoNucleos.find((n) => n.id === nucleoId);
    const target = dataRef.current.members.find((m) => m.id === memberId);
    if (!nucleo || !target) {
      toast('Núcleo ou pessoa não encontrada. Recarregue a página.', 'erro');
      return false;
    }
    const links = hierarchyRef.current.nucleoMembers;
    const existing = links.find(
      (link) => link.user_id === memberId && link.nucleo_id === nucleoId);
    const leaders = links.filter(
      (link) => link.nucleo_id === nucleoId && link.is_leader);
    // Núcleo que já teve líder não fica sem: trocar é nomear a próxima
    // liderança (setNucleoLeader), não tirar a atual no vazio.
    if (existing?.is_leader && leaders.length === 1
      && (!patch.member || patch.isLeader === false)) {
      toast(`O núcleo ${nucleo.name} ficaria sem liderança. Nomeie a próxima pessoa líder antes de tirar a atual.`, 'erro');
      return false;
    }
    let nextLinks = links;
    if (!patch.member) {
      nextLinks = links.filter((link) => link !== existing);
    } else {
      const next: NucleoMember = {
        user_id: memberId,
        nucleo_id: nucleoId,
        is_primary: patch.isPrimary ?? existing?.is_primary ?? false,
        is_leader: patch.isLeader ?? existing?.is_leader ?? false,
      };
      nextLinks = existing
        ? links.map((link) => (link === existing ? next : link))
        : [...links, next];
      if (next.is_primary) {
        nextLinks = nextLinks.map((link) => (link.user_id === memberId
          && link.nucleo_id !== nucleoId
          ? { ...link, is_primary: false }
          : link));
      }
    }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      const next = nextLinks.find(
        (link) => link.user_id === memberId && link.nucleo_id === nucleoId);
      const { error } = await supabase.rpc('set_nucleo_member', {
        p_user_id: memberId,
        p_nucleo_id: nucleoId,
        p_is_member: patch.member,
        p_is_primary: next?.is_primary ?? false,
        p_is_leader: next?.is_leader ?? false,
      });
      if (error) { toast(hierarchyWriteError(error.message), 'erro'); return false; }
    }
    applyHierarchy({ ...hierarchyRef.current, nucleoMembers: nextLinks });
    toast(patch.member
      ? `Vínculo com o núcleo ${nucleo.name} salvo.`
      : `Vínculo com o núcleo ${nucleo.name} removido.`);
    return true;
  }, [mode, actorMember, toast, applyHierarchy, hierarchyWriteError]);

  const setNucleoLeader = useCallback(async (
    nucleoId: string, memberId: string,
  ): Promise<boolean> => {
    const actor = actorMember();
    if (!canManageNucleos(actor, dataRef.current.subsystems)) {
      toast('Liderança de núcleo só é nomeada pela Capitania, pela Vice-capitania ou pelo Gerente de Gestão.', 'erro');
      return false;
    }
    if (actor?.id === memberId) {
      toast('Você não pode se nomear líder de núcleo. Peça a Capitania, à Vice-capitania ou ao Gerente de Gestão.', 'erro');
      return false;
    }
    const nucleo = hierarchyRef.current.gestaoNucleos.find((n) => n.id === nucleoId);
    const target = dataRef.current.members.find((m) => m.id === memberId);
    if (!nucleo || !target || target.status !== 'ativo') {
      toast('Nomeie uma pessoa ativa da equipe para liderar o núcleo.', 'erro');
      return false;
    }
    const links = hierarchyRef.current.nucleoMembers;
    const existing = links.find(
      (link) => link.user_id === memberId && link.nucleo_id === nucleoId);
    // Troca numa operação só: a nova liderança entra e a anterior sai
    // do papel, sem o núcleo passar por um estado sem líder.
    let nextLinks = links.map((link) => (link.nucleo_id === nucleoId
      ? { ...link, is_leader: link.user_id === memberId }
      : link));
    if (!existing) {
      nextLinks = [...nextLinks, {
        user_id: memberId, nucleo_id: nucleoId,
        is_primary: !links.some(
          (link) => link.user_id === memberId && link.is_primary),
        is_leader: true,
      }];
    }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      const { error } = await supabase.rpc('set_nucleo_leader', {
        p_nucleo_id: nucleoId, p_user_id: memberId,
      });
      if (error) { toast(hierarchyWriteError(error.message), 'erro'); return false; }
    }
    applyHierarchy({ ...hierarchyRef.current, nucleoMembers: nextLinks });
    toast(`Liderança do núcleo ${nucleo.name} atualizada.`);
    return true;
  }, [mode, actorMember, toast, applyHierarchy, hierarchyWriteError]);


  const selectDemoProfile = useCallback((memberId: string) => {
    setCurrentUserId(memberId);
    if (mode === 'demo') persistDemo(dataRef.current, memberId);
  }, [mode, persistDemo]);

  const setCurrentSeason = useCallback(async (
    seasonId: string,
  ): Promise<boolean> => {
    if (!can(actorMember(), 'members.approve')
      && !can(actorMember(), 'admin.access')) {
      toast('Sem permissão para definir a temporada atual. Temporadas são do comando e do selo técnico.', 'erro');
      return false;
    }
    if (!dataRef.current.seasons.some((s) => s.id === seasonId)) {
      toast('Temporada não encontrada.', 'erro');
      return false;
    }
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient()!;
      const { error } = await supabase.rpc('set_current_season', {
        p_season_id: seasonId,
      });
      if (error) {
        toast(isMissingGovernanceRpc(error)
          ? MISSING_0029_MESSAGE
          : friendlyMemberSaveError(error.message), 'erro');
        return false;
      }
    }
    applyData({
      ...dataRef.current,
      seasons: dataRef.current.seasons.map((s) => ({
        ...s, is_current: s.id === seasonId,
      })),
    });
    return true;
  }, [mode, applyData, toast, actorMember]);

  const approveRegistration = useCallback(async (
    userId: string, roleSlug: RoleSlug, subsystemId?: string | null,
    nucleoId?: string | null,
  ): Promise<boolean> => {
    if (mode !== 'supabase') {
      toast('Demo: aprovação exige Supabase conectado.', 'erro');
      return false;
    }
    // Aprovação é poder do comando (members.approve: Capitania e
    // Vice-capitania), nunca do selo técnico. A tela só oferece cargo
    // concedível e o servidor repete a trava na RPC.
    if (!can(actorMember(), 'members.approve')) {
      toast('Aprovar cadastro é poder da Capitania e da Vice-capitania. O selo de Administrador não aprova cadastro nem concede cargo.', 'erro');
      return false;
    }
    if (!canGrantRole(actorMember()?.roles ?? [], roleSlug)) {
      toast(grantRefusalMessage(roleSlug), 'erro');
      return false;
    }
    const nucleoError = validateGestaoNucleoSelection({
      role: roleSlug,
      subsystemIds: subsystemId ? [subsystemId] : [],
      subsystems: dataRef.current.subsystems,
      nucleoId: nucleoId ?? null,
      nucleos: hierarchyRef.current.gestaoNucleos.length
        ? hierarchyRef.current.gestaoNucleos : undefined,
    });
    if (nucleoError) { toast(nucleoError, 'erro'); return false; }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return false;
    // Contrato 0038: p_nucleo_id opcional no fim, null sem seleção.
    const { error } = await supabase.rpc('approve_registration', {
      p_user_id: userId, p_role_slug: normalizeRoleSlug(roleSlug),
      p_subsystem_id: subsystemId ?? null,
      p_nucleo_id: nucleoId ?? null,
    });
    if (error) {
      toast(isMissingNucleoRpc(error)
        ? MISSING_0038_MESSAGE
        : `Erro ao aprovar: ${friendlyMemberSaveError(error.message)}`,
      'erro');
      return false;
    }
    toast('Cadastro aprovado: perfil criado.');
    await refreshCollections([
      'members', 'hierarchy', 'pending_registrations',
      'member_completeness', 'member_birthdays', 'notifications',
    ]);
    return true;
  }, [mode, toast, refreshCollections, actorMember]);

  const rejectRegistration = useCallback(async (userId: string): Promise<boolean> => {
    if (mode !== 'supabase') {
      toast('Demo: recusa exige Supabase conectado.', 'erro');
      return false;
    }
    if (!can(actorMember(), 'members.approve')) {
      toast('Recusar cadastro é poder da Capitania e da Vice-capitania. O selo de Administrador não decide entrada na equipe.', 'erro');
      return false;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return false;
    const { error } = await supabase.rpc('reject_registration', { p_user_id: userId });
    if (error) { toast(`Erro ao recusar: ${error.message}`, 'erro'); return false; }
    toast('Cadastro recusado.');
    await refreshCollections(['pending_registrations']);
    return true;
  }, [mode, toast, refreshCollections, actorMember]);

  const signOut = useCallback(async () => {
    if (mode === 'supabase') {
      // Limpeza síncrona ANTES da rede: dado da sessão sai da memória
      // na hora e leitura em voo vence, mesmo se o signOut demorar.
      loadGuardRef.current.invalidate();
      clearSessionState();
      setLoading(false);
      await getSupabaseBrowserClient()?.auth.signOut();
    } else {
      setCurrentUserId(null);
      persistDemo(dataRef.current, null);
    }
  }, [mode, persistDemo, clearSessionState]);

  const resetDemo = useCallback(() => {
    // Seed por import dinâmico (Fase 10), como na primeira carga demo.
    void (async () => {
      const { buildDemoData } = await import('./demo-data');
      const seed = buildDemoData();
      const seedHierarchy = demoHierarchy();
      const seedFence = demoScopeFence();
      setCurrentUserId(null);
      setData(seed);
      applyHierarchy(seedHierarchy);
      applyScopeFence(seedFence);
      persistDemo(seed, null, seedHierarchy, seedFence);
      toast('Dados [DEMO] restaurados.');
    })();
  }, [persistDemo, toast, applyHierarchy, applyScopeFence]);

  // Troca do modo da cerca: só Capitania com selo técnico, confirmada
  // na tela com a consequência declarada. No Supabase quem grava é a
  // RPC do contrato, com auditoria; sem a RPC, recusa declarada.
  const setScopeFenceMode = useCallback(async (nextMode: ScopeFenceMode) => {
    const actor = actorMember();
    if (!canToggleScopeFence(actor)) {
      toast(scopeFenceToggleRefusal(actor), 'erro');
      return false;
    }
    const fence = scopeFenceRef.current;
    if (!fence.available || !fence.mode) {
      toast(SCOPE_FENCE_MISSING_NOTICE, 'erro');
      return false;
    }
    if (fence.mode === nextMode) return true;
    if (mode === 'supabase') {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) { toast('Supabase indisponível.', 'erro'); return false; }
      const { error } = await supabase.rpc('set_scope_fence_mode', {
        p_mode: nextMode,
      });
      if (error) {
        toast(/set_scope_fence_mode|scope_fence|schema cache|does not exist|42P01|PGRST|Could not find the function/i.test(error.message)
          ? SCOPE_FENCE_MISSING_NOTICE
          : scopeFenceErrorText(error.message)
            ?? `Não foi possível trocar o modo da cerca: ${error.message}`, 'erro');
        return false;
      }
      await refreshCollections(['scope_fence']);
    } else {
      applyScopeFence({
        ...fence,
        mode: nextMode,
        updatedBy: userRef.current,
        updatedAt: new Date().toISOString(),
      });
    }
    toast(nextMode === 'trava'
      ? 'Trava dura ligada. Escrita fora de escopo passa a ser recusada.'
      : 'Modo aviso ligado. Escrita fora de escopo volta a ser aceita e registrada.');
    return true;
  }, [mode, toast, actorMember, refreshCollections, applyScopeFence]);

  // Contexto memoizado (OR4): identidade estável entre renders que
  // não mudam dado nem função, para os consumidores não
  // re-renderizarem por objeto novo a cada render do provider.
  const value = useMemo<HubContextValue>(() => ({
    mode, data, loading, loadError, currentUser,
    gestaoNucleos: hierarchy.gestaoNucleos,
    nucleoMembers: hierarchy.nucleoMembers,
    systemAdminIds: hierarchy.systemAdminIds,
    hierarchyAvailable: hierarchy.available,
    hierarchyNotice: hierarchy.notice,
    scopeFence, setScopeFenceMode,
    roleChangeRequests: roleChangeRequestsState.requests,
    roleChangeRequestsAvailable: roleChangeRequestsState.available,
    roleChangeRequestsNotice: roleChangeRequestsState.notice,
    requestRoleChange, decideRoleChangeRequest, cancelRoleChangeRequest,
    setSystemAdmin, setPilotFunction, setNucleoMembership, setNucleoLeader,
    authUserId: mode === 'supabase' ? currentUserId : null,
    pendingRegistrations, approveRegistration, rejectRegistration,
    selectedSeasonId, selectedPrototypeId,
    setSelectedSeasonId, setSelectedPrototypeId,
    selectDemoProfile, signOut, resetDemo,
    addRecord, addRecordReturning, updateRecord, removeRecord, inventoryMove, deleteInventoryItem, adoptIdea, assignRoles, setCurrentSeason,
    logSensitiveAccess, loadMemberSensitive,
    loadMembersSensitiveForExport, loadSensitiveAccessLogs,
    checkImportDuplicates,
    toast, refresh: loadSupabase, refreshCollections,
    loadedCollections, ensureCollections, collectionLoadState,
    collectionLoadInfo,
  }), [
    mode, data, loading, loadError, currentUser, hierarchy, scopeFence,
    setScopeFenceMode, roleChangeRequestsState, requestRoleChange,
    decideRoleChangeRequest, cancelRoleChangeRequest, setSystemAdmin,
    setPilotFunction, setNucleoMembership, setNucleoLeader,
    currentUserId, pendingRegistrations, approveRegistration,
    rejectRegistration, selectedSeasonId, selectedPrototypeId,
    selectDemoProfile, signOut, resetDemo, addRecord,
    addRecordReturning, updateRecord, removeRecord, inventoryMove,
    deleteInventoryItem, adoptIdea, assignRoles, setCurrentSeason,
    logSensitiveAccess, loadMemberSensitive,
    loadMembersSensitiveForExport, loadSensitiveAccessLogs,
    checkImportDuplicates, toast, loadSupabase, refreshCollections,
    loadedCollections, ensureCollections, collectionLoadState,
    collectionLoadInfo,
  ]);

  return (
    <HubContext.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed bottom-4 left-1/2 z-[90] flex w-full max-w-md -translate-x-1/2 flex-col items-center gap-2 px-4">
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.kind === 'erro' ? 'alert' : 'status'}
            className={`pointer-events-auto w-full rounded-xl border px-4 py-3 text-sm shadow-lg ${
              t.kind === 'erro'
                ? 'border-red-500/50 bg-red-950 text-red-100'
                : 'border-calango/50 bg-carbon-850 text-neutral-100'
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </HubContext.Provider>
  );
}
