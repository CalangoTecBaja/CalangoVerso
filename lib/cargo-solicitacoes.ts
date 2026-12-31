// Solicitações de mudança de cargo (migrations 0037 e 0038): camada pura de
// apresentação e validação, espelho das regras do banco.
//
// Regra: administrador ativo (selo técnico) edita o próprio cargo e o
// dos outros diretamente. Quem não é administrador e não tem
// autoridade direta H2 sobre a mudança solicita e aguarda um
// administrador autorizar. A concessão direta H2 de Capitania, Vice e
// Gerente continua: solicitação é o caminho de quem não tem
// autoridade direta, não substitui a concessão de quem tem.
//
// Nada aqui amplia acesso no servidor: quem decide é o banco (RPCs
// request_role_change, decide_role_change_request,
// cancel_role_change_request e assign_member_roles_subsystems).
// Autoridade direta aqui não é garantia de gravação: as proteções de
// últimos (Capitania, Vice, aprovador, gestor, selo, gerente de
// subsistema) e o selo caindo ao virar trainee só o banco enxerga,
// porque dependem das contagens da equipe inteira.

import {
  HIERARCHY_ROLES, canGrantHierarchyRole, isCommand,
  isHierarchyRole, isSubsystemGerente, normalizeRoleSlug, normalizedRoles, primarySubsystemIdOf,
  roleLabel, singleRoleOf, validateGestaoNucleoSelection,
  type GestaoNucleo, type HierarchyRoleSlug, type MemberLike,
  type SubsystemLike,
} from './hierarquia';

export type { HierarchyRoleSlug, MemberLike };

export type RoleChangeRequestStatus =
  | 'pendente' | 'aprovada' | 'recusada' | 'cancelada';

export const ROLE_CHANGE_REQUEST_STATUSES: RoleChangeRequestStatus[] = [
  'pendente', 'aprovada', 'recusada', 'cancelada',
];

export const ROLE_CHANGE_REQUEST_STATUS_LABELS:
  Record<RoleChangeRequestStatus, string> = {
    pendente: 'Pendente',
    aprovada: 'Aprovada',
    recusada: 'Recusada',
    cancelada: 'Cancelada',
  };

export function roleChangeRequestStatusLabel(status: string): string {
  return ROLE_CHANGE_REQUEST_STATUS_LABELS[
    status as RoleChangeRequestStatus] ?? status;
}

/** Linha de public.role_change_requests como o banco entrega.
 *  requested_subsystem_ids nulo significa manter os subsistemas
 *  atuais do alvo na aprovação; lista enviada, inclusive vazia, é o
 *  conjunto desejado exato. */
export interface RoleChangeRequest {
  id: string;
  member_id: string;
  requested_by: string;
  current_role_slugs: string[];
  requested_role_slugs: string[];
  requested_subsystem_ids: string[] | null;
  requested_primary_subsystem_id: string | null;
  /** Núcleo de Gestão pedido junto (migration 0038). Ausente
   *  ou nulo em solicitação antiga ou quando não é exigido. */
  requested_nucleo_id?: string | null;
  justification: string;
  status: RoleChangeRequestStatus;
  decided_by: string | null;
  decision_note: string | null;
  created_at: string;
  decided_at: string | null;
}

/** Pessoa com id, como ator ou alvo das regras abaixo. */
export type RoleChangePerson = MemberLike & { id: string };

/** Cargos que podem solicitar mudança para outra pessoa. Para si,
 *  qualquer pessoa ativa pode solicitar. */
export const THIRD_PARTY_REQUESTER_ROLES: HierarchyRoleSlug[] = [
  'capitania', 'vice-capitania', 'gerente', 'lider_subsistema',
];

/** Administrador ativo no sentido do banco: selo vindo de
 *  system_admins (isSystemAdmin ou is_system_admin), perfil ativo e
 *  sem cargo trainee. Slug legado administrador sozinho não conta,
 *  igual à função is_active_system_admin da 0037. */
export function isActiveSystemAdmin(
  actor: MemberLike | null | undefined,
): boolean {
  if (!actor || actor.status !== 'ativo') return false;
  if (!actor.isSystemAdmin && !actor.is_system_admin) return false;
  return singleRoleOf(actor) !== 'trainee';
}

function isActivePerson(
  person: MemberLike | null | undefined,
): boolean {
  return Boolean(person && person.status === 'ativo');
}

/** Recusa clara para solicitar, ou null quando pode solicitar.
 *  Administrador não solicita: edita direto. */
export function roleChangeRequestRefusal(
  actor: RoleChangePerson | null | undefined,
  target: RoleChangePerson | null | undefined,
): string | null {
  if (!isActivePerson(actor)) {
    return 'Solicitação de cargo só para pessoa ativa na equipe.';
  }
  if (!target || target.status !== 'ativo') {
    return 'Solicitação de cargo só para pessoa ativa na equipe.';
  }
  if (isActiveSystemAdmin(actor)) {
    return 'Administrador não solicita mudança de cargo: edite o cargo diretamente na ficha da pessoa.';
  }
  if (actor!.id === target.id) return null;
  const actorRole = singleRoleOf(actor);
  const canAskForOthers = actorRole !== null
    && THIRD_PARTY_REQUESTER_ROLES.includes(actorRole);
  if (!canAskForOthers) {
    return 'Solicitação para outra pessoa só pode ser feita por Capitania, Vice-capitania, Gerente ou Líder. Para o seu próprio cargo, você pode solicitar.';
  }
  return null;
}

/** Pode abrir solicitação de mudança de cargo para este alvo? */
export function canRequestRoleChange(
  actor: RoleChangePerson | null | undefined,
  target: RoleChangePerson | null | undefined,
): boolean {
  return roleChangeRequestRefusal(actor, target) === null;
}

export interface DirectRoleAuthorityOptions {
  /** Subsistemas atuais do alvo. Sem informar, usa target.subsystem_ids. */
  currentSubsystemIds?: readonly string[] | null;
  /** Subsistemas desejados. Sem informar, considera sem mudança de
   *  subsistema; lista enviada é o conjunto desejado exato. */
  nextSubsystemIds?: readonly string[] | null;
  currentPrimarySubsystemId?: string | null;
  nextPrimarySubsystemId?: string | null;
}

function sameIdSet(
  a: readonly string[] | null | undefined,
  b: readonly string[] | null | undefined,
): boolean {
  const left = [...new Set(a ?? [])].sort();
  const right = [...new Set(b ?? [])].sort();
  return left.length === right.length
    && left.every((value, index) => value === right[index]);
}

/**
 * O ator pode aplicar esta mudança direto, sem solicitação?
 * Espelha a RPC assign_member_roles_subsystems da 0037:
 * administrador ativo pode qualquer cargo, inclusive o próprio;
 * Capitania e Vice podem conforme a autoridade por cargo, sem se
 * elevar; Gerente sem comando só concede ou remove Líder de outra
 * pessoa do próprio subsistema, sem mexer em subsistema nem
 * principal. Cargo desejado fora dos sete da hierarquia nunca é
 * autoridade direta. As proteções de últimos continuam no banco.
 */
export function hasDirectRoleAuthority(
  actor: RoleChangePerson | null | undefined,
  target: RoleChangePerson | null | undefined,
  currentRoles: readonly string[] | null | undefined,
  nextRoles: readonly string[] | null | undefined,
  options: DirectRoleAuthorityOptions = {},
): boolean {
  if (!actor || !target || actor.status !== 'ativo') return false;
  const current: string[] = normalizedRoles(currentRoles ?? []);
  const next: string[] = normalizedRoles(nextRoles ?? []);
  if (next.length > 1) return false;
  if (!next.every((slug) => isHierarchyRole(slug))) return false;

  if (isActiveSystemAdmin(actor)) return true;

  const currentSet = new Set<string>(current);
  const nextSet = new Set<string>(next);
  const added = next.filter((slug) => !currentSet.has(slug));
  const changed = [
    ...added,
    ...current.filter((slug) => !nextSet.has(slug)),
  ];
  const currentSubsystems = options.currentSubsystemIds
    ?? target.subsystem_ids ?? [];
  const subsystemsChanged = options.nextSubsystemIds != null
    && !sameIdSet(currentSubsystems, options.nextSubsystemIds);
  const primaryChanged = options.nextPrimarySubsystemId !== undefined
    && (options.nextPrimarySubsystemId ?? null)
      !== (options.currentPrimarySubsystemId
        ?? target.primary_subsystem_id ?? null);

  if (isCommand(actor)) {
    if (actor.id === target.id && added.length > 0) return false;
    return changed.every(
      (slug) => canGrantHierarchyRole(actor.roles ?? [], slug));
  }

  if (singleRoleOf(actor) === 'gerente') {
    if (actor.id === target.id) return false;
    // Cargo único: Gerente troca o cargo entre Líder e Membro ou
    // Trainee no próprio subsistema, sem mexer em subsistema.
    const currentSingle = singleRoleOf(current);
    const nextSingle = singleRoleOf(next);
    const liderSwap = (nextSingle === 'lider_subsistema'
      && (currentSingle === 'membro' || currentSingle === 'trainee'
        || currentSingle === null))
      || (currentSingle === 'lider_subsistema'
        && (nextSingle === 'membro' || nextSingle === 'trainee'));
    if (!liderSwap) return false;
    if (subsystemsChanged || primaryChanged) return false;
    const targetPrimary = options.currentPrimarySubsystemId
      ?? primarySubsystemIdOf({
        ...target, subsystem_ids: currentSubsystems,
      });
    return isSubsystemGerente(actor, targetPrimary);
  }

  return false;
}

export interface RoleChangeRequestInput {
  actor: RoleChangePerson | null | undefined;
  target: RoleChangePerson | null | undefined;
  currentRoles: readonly string[] | null | undefined;
  requestedRoles: readonly string[] | null | undefined;
  /** Nulo ou ausente mantém os subsistemas atuais na aprovação. */
  requestedSubsystemIds?: readonly string[] | null;
  requestedPrimarySubsystemId?: string | null;
  /** Núcleo de Gestão pedido, quando exigido. */
  requestedNucleoId?: string | null;
  /** Subsistemas e núcleos para conferir a exigência de núcleo. Sem
   *  subsistemas, a conferência de núcleo fica para o banco. */
  subsystems?: readonly SubsystemLike[];
  nucleos?: readonly GestaoNucleo[];
  currentSubsystemIds?: readonly string[] | null;
  currentPrimarySubsystemId?: string | null;
  justification?: string | null;
}

/** Primeira recusa do pedido, nas mesmas palavras do banco, ou null
 *  quando o pedido pode ser enviado. Não confere solicitação
 *  pendente duplicada nem proteções de últimos: isso é do banco. */
export function validateRoleChangeRequestInput(
  input: RoleChangeRequestInput,
): string | null {
  const refusal = roleChangeRequestRefusal(input.actor, input.target);
  if (refusal) return refusal;
  if (!input.justification || input.justification.trim() === '') {
    return 'Justificativa obrigatória: explique o motivo da mudança de cargo solicitada.';
  }
  const requested = normalizedRoles(input.requestedRoles ?? []);
  if (requested.length === 0) {
    return 'Selecione o cargo para a solicitação.';
  }
  if (requested.length > 1) {
    return 'Cada pessoa tem apenas um cargo. Selecione um cargo só para a solicitação.';
  }
  if (!requested.every((slug) => isHierarchyRole(slug))) {
    return 'Cargo inválido na lista enviada.';
  }
  if (input.requestedSubsystemIds == null
      && input.requestedPrimarySubsystemId != null) {
    return 'Subsistema principal só pode ser solicitado junto com a lista de subsistemas.';
  }
  if (input.requestedPrimarySubsystemId != null
      && !(input.requestedSubsystemIds ?? [])
        .includes(input.requestedPrimarySubsystemId)) {
    return 'O subsistema principal precisa estar entre os subsistemas selecionados.';
  }
  if (input.subsystems) {
    const nucleoError = validateGestaoNucleoSelection({
      role: requested[0],
      subsystemIds: input.requestedSubsystemIds
        ?? input.currentSubsystemIds ?? input.target?.subsystem_ids ?? [],
      subsystems: input.subsystems,
      nucleoId: input.requestedNucleoId ?? null,
      nucleos: input.nucleos ? [...input.nucleos] : undefined,
    });
    if (nucleoError) return nucleoError;
  }
  const current = normalizedRoles(input.currentRoles ?? []);
  const rolesChanged = !sameIdSet(current, requested);
  const subsystemsChanged = input.requestedSubsystemIds != null
    && (!sameIdSet(
      input.currentSubsystemIds ?? input.target?.subsystem_ids ?? [],
      input.requestedSubsystemIds)
      || (input.requestedPrimarySubsystemId ?? null)
        !== (input.currentPrimarySubsystemId
          ?? input.target?.primary_subsystem_id ?? null));
  const nucleoChanged = input.requestedNucleoId != null
    && input.requestedNucleoId !== (input.target?.primary_nucleo_id ?? null);
  if (!rolesChanged && !subsystemsChanged && !nucleoChanged) {
    return 'A solicitação não muda nada: o cargo pedido já é o cargo atual desta pessoa.';
  }
  return null;
}

export interface RoleChangeSummary {
  added: string[];
  removed: string[];
  kept: string[];
  text: string;
}

/** Troca de cargo único em rótulos, com texto
 *  curto para a tela de decisão. */
export function roleChangeSummary(
  currentRoles: readonly string[] | null | undefined,
  requestedRoles: readonly string[] | null | undefined,
): RoleChangeSummary {
  const current = normalizedRoles(currentRoles ?? []);
  const requested = normalizedRoles(requestedRoles ?? []);
  const currentSingle = singleRoleOf(current);
  const requestedSingle = singleRoleOf(requested);
  const added = requestedSingle && requestedSingle !== currentSingle
    ? [roleLabel(requestedSingle)] : [];
  const removed = currentSingle && currentSingle !== requestedSingle
    ? [roleLabel(currentSingle)] : [];
  const kept = currentSingle && currentSingle === requestedSingle
    ? [roleLabel(currentSingle)] : [];
  const text = currentSingle === requestedSingle
    ? 'Sem mudança de cargo.'
    : `De ${currentSingle ? roleLabel(currentSingle) : 'sem cargo'} `
      + `para ${requestedSingle ? roleLabel(requestedSingle) : 'sem cargo'}.`;
  return { added, removed, kept, text };
}

/** Resumo direto da linha da solicitação, snapshot contra pedido. */
export function roleChangeRequestSummary(
  request: Pick<RoleChangeRequest,
    'current_role_slugs' | 'requested_role_slugs'>,
): RoleChangeSummary {
  return roleChangeSummary(
    request.current_role_slugs, request.requested_role_slugs);
}

/** Slugs pedidos canonizados e sem duplicata, prontos para a RPC.
 *  Alias de interface entra e slug do banco sai. */
export function normalizeRequestedRoleSlugs(
  slugs: readonly string[] | null | undefined,
): string[] {
  const single = singleRoleOf(
    (slugs ?? []).map((slug) => normalizeRoleSlug(slug)));
  return single ? [single] : [];
}
