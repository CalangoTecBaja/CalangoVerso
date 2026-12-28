// Carga e normalização do store (OR7: separado de lib/store.tsx).
// Leituras paginadas, hierarquia, membros do diretório, normalização
// do HubData e registros de histórico. Nenhuma função aplica estado:
// quem chama (provider) confere geração e dono antes de aplicar.

import { computeCompleteness } from './members';
import { birthdayFromBirthDate } from './birthdays';
import { fetchPagedRows, stableOrderColumns, type CollectionLoadInfo } from './collection-load';
import { HIERARCHY_MIGRATION_NOTICE, isSystemAdmin, normalizeNucleoMemberRow, normalizeNucleoRow } from './hierarquia';
import { type RoleChangeRequest } from './cargo-solicitacoes';
import { EMPTY_SCOPE_FENCE, SCOPE_FENCE_MISSING_NOTICE, normalizeScopeFenceSettings, normalizeScopeFenceWarning, type ScopeFenceState } from './escopo';
import { mapLegacyIdeaStatus, nextRicNumber, RIC_ROLES } from './ric';
import { TASK_STATUS_LABELS, type Collection, type HubData, type Member, type MemberHistoryEvent, type RoleSlug, type SensitiveAccessLog, type TaskHistoryEvent } from './types';
import {
  DIRECTORY_COLUMNS, EMPTY, MANAGER_ROLES,
  ROLE_CHANGE_REQUESTS_MISSING_NOTICE, TABLE_OF, uid,
  type HierarchyState, type Rec, type RoleChangeRequestsState,
  type SensitiveCategoryInput,
  type SupabaseBrowserClient,
} from './store-tabelas';

/** RPC auditada de leitura sensível. Ambiente ainda sem a 0048 tem a
 *  assinatura antiga de 3 argumentos (0018): repete sem p_action, com
 *  a mesma conferência de permissão e log de terceiro no servidor. */
export async function rpcGetMemberSensitive(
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
export function splitLoginEmail(row: unknown): {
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
export async function fetchCollectionPaged(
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

export type PagedRows = Awaited<ReturnType<typeof fetchCollectionPaged>>;

export async function fetchLinksPaged(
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
export async function fetchDirectoryPaged(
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

export interface HierarchyBundle {
  hierarchy: HierarchyState;
  nucleoRows: Record<string, unknown>[];
  nucleoMemberRows: Record<string, unknown>[];
  systemAdminIds: string[];
}

/** Hierarquia H1+H2: selo técnico, núcleos de Gestão e vínculos,
 *  com colunas nomeadas. Sem as migrations, degrada declarando. */
export async function fetchHierarchyBundle(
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
export function buildMembersFromRows(input: {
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
      rh_leader: links.some((link) => link.is_leader
        && input.nucleoRows.some((row) => row.id === link.nucleo_id
          && row.slug === 'recursos-humanos')),
    } as Member;
  });
}

export async function fetchScopeFenceState(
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

export async function fetchRoleChangeRequestsState(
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

export function normalizeData(input: HubData): HubData {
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
    member_trajectory: (input.member_trajectory ?? []).map((entry) => ({
      ...entry, is_current: Boolean(entry.is_current),
      // Marco antigo só de Piloto, lido antes da 0059, já entra
      // com a função marcada, sem cargo inventado.
      is_pilot: Boolean(entry.is_pilot)
        || entry.role_label?.trim().toLowerCase() === 'piloto',
    })),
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
    ai_knowledge_extractions: input.ai_knowledge_extractions ?? [],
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
    sponsorship_plans: input.sponsorship_plans ?? [],
    sponsorship_plan_amounts: input.sponsorship_plan_amounts ?? [],
    sponsorship_plan_counterparties:
      input.sponsorship_plan_counterparties ?? [],
    sponsor_plan_history: input.sponsor_plan_history ?? [],
    sponsor_plan_counterparties: input.sponsor_plan_counterparties ?? [],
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
export const SENSITIVE_COLLECTION_CATEGORY: Partial<Record<Collection, 'dados_pessoais' | 'saude' | 'emergencia'>> = {
  member_personal_data: 'dados_pessoais',
  member_health_data: 'saude',
  member_emergency_contacts: 'emergencia',
};

export function sensitiveLogRecord(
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

export function memberHistoryRecord(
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
export function demoHistoryEvents(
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

export function withDemoHistory(
  next: HubData, events: TaskHistoryEvent[],
): HubData {
  if (events.length === 0) return next;
  return { ...next, task_history: [...events, ...next.task_history] };
}

// undefined é removido (campo não tocado); null EXPLÍCITO é preservado — é
// assim que reabrir tarefa limpa completed_at/completed_by de verdade.
export function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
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
export function mirrorDependencyMembership(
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
