// Privacidade, governança e formulário de membro (OR7: separado de
// lib/members.ts): solicitação do titular, política de privacidade,
// auditoria de exportação, cargos e campos da ficha por etapa.

import { validateBirthDate } from './birthdays';
import { type Member, type MemberDataRequest, type RoleSlug, type SensitiveAccessLog, type SensitiveCategory, type Subsystem } from './types';
import { ALLERGY_STATUSES, BLOOD_TYPES, ROLE_HIERARCHY, displayName, inferIdentityModel, isValidCpf, isValidEmail, isValidPhoneBR, memberFormRequirementCharges, normalizeCourse, normalizeCpf, normalizePhoneBR, validateCourse, validateRequiredHealth } from './members-validacao';
import { directorySearchText } from './members-diretorio';

export type DataRequestKind = MemberDataRequest['kind'];
/** 'em_analise' entra na 0023; lib/types.ts ainda declara o trio antigo. */
export type DataRequestStatus = MemberDataRequest['status'] | 'em_analise';

export interface MemberDataRequestDetail extends Omit<MemberDataRequest, 'status'> {
  status: DataRequestStatus;
  /** Justificativa da decisão (0023) — nunca contém o valor do dado. */
  decision_note?: string;
  decided_by?: string;
  decided_at?: string;
}

export const DATA_REQUEST_KIND_LABELS: Record<DataRequestKind, string> = {
  atualizacao: 'Atualização de cadastro',
  correcao: 'Correção de dados',
  exclusao: 'Exclusão de dados',
};

export const DATA_REQUEST_STATUS_LABELS: Record<DataRequestStatus, string> = {
  aberta: 'Aberta',
  em_analise: 'Em análise',
  atendida: 'Atendida',
  recusada: 'Recusada',
};

export function isDataRequestOpen(status: DataRequestStatus): boolean {
  return status === 'aberta' || status === 'em_analise';
}

export interface DataRequestActor {
  id?: string;
  /** members.manage (Administrador, Capitania, Gerente). */
  canManage: boolean;
  /** Cargo capitania: guardiã dos dados sensíveis; decide exclusão. */
  isCapitania: boolean;
}

/**
 * Transições permitidas (espelho do trigger da 0023):
 * - decidida (atendida/recusada) não muda mais;
 * - aberta → em_analise → atendida/recusada (ou aberta → decisão direta);
 * - o titular só conclui a PRÓPRIA solicitação de atualização (depois de
 *   atualizar o cadastro) — nunca decide a própria correção/exclusão;
 * - decisão de exclusão é só da Capitania (nem Administrador/Gerente);
 * - demais tratativas exigem members.manage.
 */
export function canTransitionDataRequest(
  req: Pick<MemberDataRequestDetail, 'member_id' | 'kind' | 'status'>,
  next: DataRequestStatus,
  actor: DataRequestActor,
): boolean {
  if (!isDataRequestOpen(req.status)) return false;
  if (next === 'aberta' || next === req.status) return false;
  const isSelf = Boolean(actor.id) && actor.id === req.member_id;
  if (isSelf && !actor.canManage) {
    return req.kind === 'atualizacao' && next === 'atendida';
  }
  if (!actor.canManage) return false;
  if (req.kind === 'exclusao' && next !== 'em_analise' && !actor.isCapitania) {
    return false;
  }
  return true;
}

/** Decisão sem justificativa não existe: retorna o erro ou null. */
export function validateDataRequestDecision(
  req: Pick<MemberDataRequestDetail, 'member_id' | 'kind' | 'status'>,
  next: DataRequestStatus,
  decisionNote: string,
  actor: DataRequestActor,
): string | null {
  if (!canTransitionDataRequest(req, next, actor)) {
    return 'Transição não permitida para o seu papel nesta solicitação.';
  }
  const isSelf = Boolean(actor.id) && actor.id === req.member_id;
  // Conclusão de atualização pelo próprio titular dispensa justificativa
  // (a UI grava a nota padrão); toda decisão da gestão exige justificativa.
  if (next !== 'em_analise' && !isSelf && !decisionNote.trim()) {
    return 'Registre a justificativa da decisão (sem incluir o valor de nenhum dado).';
  }
  return null;
}

/** Fila de tratativa: abertas primeiro (mais antigas antes), decididas por
 *  último (mais recentes antes). */
export function sortDataRequests<T extends MemberDataRequestDetail>(
  requests: T[],
): T[] {
  return [...requests].sort((a, b) => {
    const openA = isDataRequestOpen(a.status);
    const openB = isDataRequestOpen(b.status);
    if (openA !== openB) return openA ? -1 : 1;
    return openA
      ? a.created_at.localeCompare(b.created_at)
      : b.created_at.localeCompare(a.created_at);
  });
}

/**
 * Patch de tratativa no formato da 0023. lib/types.ts (arquivo compartilhado)
 * ainda não declara em_analise/decision_*; o cast fica concentrado aqui em
 * vez de espalhado pela UI.
 */
export function dataRequestPatch(patch: {
  status: DataRequestStatus;
  decision_note?: string;
  decided_by?: string;
  decided_at?: string;
}): Partial<MemberDataRequest> {
  return patch as Partial<MemberDataRequest>;
}

// ---------------------------------------------------------------------------
// Política de privacidade declarada (0023): finalidade, retenção e base
// legal VISÍVEIS para a equipe e configuráveis só pela Capitania. O texto
// padrão NÃO inventa base legal nem prazo: declara "a definir" até a equipe
// decidir (pendência de Marcelo/equipe). Sem base/prazo definidos, a tela
// diz isso em vez de fingir conformidade.
// ---------------------------------------------------------------------------

export interface MemberPrivacyPolicy {
  purpose_text: string;
  retention_text: string;
  legal_basis_text: string;
  updated_by?: string;
  updated_at?: string;
}

export const DEFAULT_PRIVACY_POLICY: MemberPrivacyPolicy = {
  purpose_text:
    'Gestão interna da equipe e segurança em oficina, viagem e competição: '
    + 'identificação, contato, e, só com permissão própria, documentos, '
    + 'saúde autodeclarada e contato de emergência.',
  retention_text:
    'Prazo de retenção ainda não definido pela equipe. Até a definição, '
    + 'nenhum dado é apagado automaticamente e toda exclusão exige decisão '
    + 'registrada da Capitania.',
  legal_basis_text:
    'Base legal ainda não definida pela equipe (a registrar aqui após a '
    + 'decisão, sem presumir enquadramento).',
};

/** true quando retenção/base legal ainda são o texto "a definir". */
export function privacyPolicyPending(policy: MemberPrivacyPolicy): boolean {
  return /ainda não definid|a definir/i.test(
    `${policy.retention_text} ${policy.legal_basis_text}`);
}

export function validatePrivacyPolicy(policy: MemberPrivacyPolicy): string | null {
  for (const [label, value] of [
    ['Finalidade', policy.purpose_text],
    ['Retenção', policy.retention_text],
    ['Base legal', policy.legal_basis_text],
  ] as const) {
    if (!value.trim()) return `${label} não pode ficar vazia (declare "a definir" se ainda não houver decisão).`;
    if (value.trim().length > 2000) return `${label} acima de 2000 caracteres.`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Auditoria de exportação: quem exportou o quê/quando. O log nunca guarda o
// valor exportado; a finalidade gravada já nomeia campos sensíveis, escopo e
// nº de registros (ExportMembersModal). Exportação geral tem alvo nulo —
// por isso ela só aparece nesta lista, não no perfil de uma pessoa.
// ---------------------------------------------------------------------------

export function exportAuditEntries(
  logs: SensitiveAccessLog[],
): SensitiveAccessLog[] {
  return logs
    .filter((l) => l.action === 'exportacao' || l.category === 'exportacao')
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export const SENSITIVE_CATEGORY_LABELS: Record<SensitiveCategory, string> = {
  dados_pessoais: 'Dados pessoais',
  saude: 'Saúde',
  emergencia: 'Emergência',
  exportacao: 'Exportação',
};

export const SENSITIVE_ACTION_LABELS: Record<SensitiveAccessLog['action'], string> = {
  consulta: 'Consulta',
  revelacao: 'Revelação',
  criacao: 'Criação',
  alteracao: 'Alteração',
  exclusao: 'Exclusão',
  exportacao: 'Exportação',
  modo_emergencia: 'Modo emergência',
};

// ---------------------------------------------------------------------------
// Emergência rápida: lista de escolha por nome/cargo/subsistema (só dado
// institucional, ativos primeiro). Chegar ao contato em poucos toques NÃO
// remove a finalidade nem o log — eles continuam antes da revelação.
// ---------------------------------------------------------------------------

export function emergencyQuickList(
  members: Member[],
  query: string,
  subsystems: Subsystem[],
): Member[] {
  const q = query.trim().toLowerCase();
  return members
    .filter((m) => m.status === 'ativo')
    .filter((m) => !q
      || directorySearchText(m, subsystems, false).includes(q))
    .sort((a, b) => displayName(a).localeCompare(displayName(b), 'pt-BR'));
}

/** Finalidades rápidas do modo emergência: um toque preenche, mas a escolha
 *  continua explícita e é ela que entra no log. */
export const EMERGENCY_PURPOSE_SUGGESTIONS = [
  'Atendimento em competição',
  'Mal-estar em oficina/teste',
  'Acidente ou lesão',
  'Contato urgente com a família',
] as const;

// ---------------------------------------------------------------------------
// Atribuição de cargos/subsistemas por diferença (correção 2026-12-25).
// Salvar a ficha NÃO reescreve cargos: só insere o que entrou e remove o
// que saiu. Reescrever com delete+insert quebrava ao editar a própria
// ficha: o delete removia os cargos de quem salva, a permissão
// members.manage sumia no meio do caminho e a RLS recusava o insert
// seguinte, deixando a pessoa sem cargo. Sem mudança, nada é tocado.
// ---------------------------------------------------------------------------

export interface AssignmentDiff<T> {
  added: T[];
  removed: T[];
  kept: T[];
  unchanged: boolean;
}

export function diffAssignment<T>(current: T[], next: T[]): AssignmentDiff<T> {
  const currentSet = new Set(current);
  const nextSet = new Set(next);
  const added = [...nextSet].filter((x) => !currentSet.has(x));
  const removed = [...currentSet].filter((x) => !nextSet.has(x));
  const kept = [...nextSet].filter((x) => currentSet.has(x));
  return { added, removed, kept, unchanged: added.length === 0 && removed.length === 0 };
}

/** Ninguém remove o próprio último cargo de gestão: além de travar o
 *  salvamento no meio (a permissão some antes de concluir), a equipe
 *  ficaria sem quem gerencia membros. Outra pessoa com members.manage
 *  faz a troca. Devolve a mensagem de recusa ou null. */
export function validateRoleAssignment(input: {
  actorId: string | null;
  memberId: string;
  currentRoles: RoleSlug[];
  nextRoles: RoleSlug[];
  managerRoles: RoleSlug[];
}): string | null {
  if (!input.actorId || input.actorId !== input.memberId) return null;
  const managers = new Set(input.managerRoles);
  const currentSingle = ROLE_HIERARCHY.find(
    (r) => input.currentRoles.includes(r)) ?? null;
  const hadManager = currentSingle !== null && managers.has(currentSingle);
  const keepsManager = input.nextRoles.length === 1
    && managers.has(input.nextRoles[0]);
  if (hadManager && !keepsManager) {
    return 'Você não pode remover seu próprio cargo de gestão. Peça a outra pessoa com permissão de gerenciar membros para fazer essa troca.';
  }
  return null;
}

// ---------------------------------------------------------------------------
// Hierarquia de cargos e últimos protegidos (migrations 0029 + 0033/0034,
// ondas H1+H2). Espelho puro das travas do servidor (RPC
// assign_member_roles_subsystems, trigger de arquivamento e
// approve_registration): o cliente recusa antes de gravar e o demo, sem
// servidor, aplica a mesma regra. Quem decide no modo Supabase continua
// sendo o banco; isto aqui nunca amplia permissão.
//   capitania, vice-capitania e orientador: só a Capitania concede/remove.
//   gerente, membro e trainee: Capitania ou Vice-capitania.
//   líder: Capitania, Vice ou Gerente do subsistema (o mesmo
//     subsistema principal dos dois; vínculo secundário comum não
//     basta, porque liderança vale só no principal).
//   ninguém adiciona cargo a si mesmo (manter os atuais pode) e ninguém
//     se autoaprova na fila de cadastro.
//   a troca não pode deixar a equipe sem capitania ativa, sem
//     vice-capitania ativa depois de ocupada, sem ativo com
//     members.approve/manage, sem administrador (selo) ativo, nem membro
//     ativo sem nenhum cargo. Gerente de subsistema ativo que já teve
//     um e líder de núcleo que já teve um também são protegidos quando
//     os vínculos vêm no input (subsystem_ids/nucleo_leader_ids).
//   selo de administrador cai se a pessoa virar trainee ou arquivar;
//     se for o último selo ativo, a troca é recusada antes.
// ---------------------------------------------------------------------------

export interface GovernanceMember {
  id: string;
  status: Member['status'];
  roles: RoleSlug[];
  /** Selo técnico (system_admins); ausente = sem selo conhecido. */
  is_system_admin?: boolean;
  subsystem_ids?: string[];
  primary_subsystem_id?: string | null;
  nucleo_leader_ids?: string[];
}

/** O ator pode conceder (ou remover) este cargo? A concessão também
 *  exige members.approve no servidor (Capitania/Vice), exceto o Gerente
 *  concedendo Líder do próprio subsistema pela mesma RPC. */
export function canGrantRole(actorRoles: RoleSlug[], role: RoleSlug): boolean {
  const actorRole = ROLE_HIERARCHY.find((r) => actorRoles.includes(r)) ?? null;
  const isCapitania = actorRole === 'capitania';
  const isVice = actorRole === 'vice-capitania';
  if (role === 'capitania' || role === 'vice-capitania' || role === 'orientador') {
    return isCapitania;
  }
  if (role === 'lider_subsistema') {
    return isCapitania || isVice || actorRole === 'gerente';
  }
  return isCapitania || isVice;
}

/** Cargos que a tela pode oferecer a este ator (aprovação e formulário). */
export function grantableRoles(
  actorRoles: RoleSlug[], allRoles: RoleSlug[],
): RoleSlug[] {
  return allRoles.filter((role) => canGrantRole(actorRoles, role));
}

function governanceCounts(
  members: GovernanceMember[], managerRoles: RoleSlug[],
): { managers: number; administradores: number; capitanias: number; vices: number } {
  const managers = new Set(managerRoles);
  const active = members.filter((m) => m.status === 'ativo');
  const singleOf = (m: GovernanceMember) =>
    ROLE_HIERARCHY.find((r) => m.roles.includes(r)) ?? null;
  return {
    managers: active.filter((m) => {
      const role = singleOf(m);
      return role !== null && managers.has(role);
    }).length,
    administradores: active.filter(
      (m) => m.is_system_admin && singleOf(m) !== 'trainee').length,
    capitanias: active.filter((m) => singleOf(m) === 'capitania').length,
    vices: active.filter((m) => singleOf(m) === 'vice-capitania').length,
  };
}

const GRANT_REFUSALS: Partial<Record<RoleSlug, string>> = {
  capitania: 'Cargo Capitania só pode ser concedido ou removido pela Capitania ativa.',
  'vice-capitania': 'Cargo Vice-capitania só pode ser concedido ou removido pela Capitania ativa.',
  orientador: 'Cargo Orientador só pode ser concedido ou removido pela Capitania ativa.',
  gerente: 'Cargo Gerente só pode ser concedido ou removido por Capitania ou Vice-capitania ativa.',
  lider_subsistema: 'Cargo Líder só pode ser concedido ou removido por Capitania, Vice-capitania ou Gerente do subsistema.',
  membro: 'Cargo Membro só pode ser concedido ou removido por Capitania ou Vice-capitania ativa.',
  trainee: 'Cargo Trainee só pode ser concedido ou removido por Capitania ou Vice-capitania ativa.',
};

/** Valida cargos + situação juntos, antes de qualquer escrita. members é
 *  o estado atual de todos; o alvo entra com nextRoles/nextStatus no
 *  estado resultante. Devolve a mensagem de recusa ou null. */
export function validateRoleGovernance(input: {
  actorId: string | null;
  actorRoles: RoleSlug[];
  memberId: string;
  currentRoles: RoleSlug[];
  nextRoles: RoleSlug[];
  nextStatus: Member['status'];
  members: GovernanceMember[];
  managerRoles: RoleSlug[];
  /** Subsistemas do ator e do alvo (regra do Gerente concedendo Líder
   *  e proteção do último gerente por subsistema). Opcionais: sem eles
   *  o espelho não recusa por subsistema e o servidor decide. */
  actorSubsystemIds?: string[];
  memberSubsystemIds?: string[];
  nextSubsystemIds?: string[];
  actorPrimarySubsystemId?: string | null;
  memberPrimarySubsystemId?: string | null;
  nextPrimarySubsystemId?: string | null;
  /** Administrador do sistema (selo técnico, 0037): edita o próprio
   *  cargo e outros diretamente, sem autoridade por cargo e sem trava
   *  de autoelevação. Últimos protegidos e ativo com cargo continuam. */
  actorIsSystemAdmin?: boolean;
}): string | null {
  if (input.nextRoles.length > 1) {
    return 'Cada pessoa tem apenas um cargo. Selecione um cargo só.';
  }
  const diff = diffAssignment(input.currentRoles, input.nextRoles);
  if (!input.actorIsSystemAdmin
    && input.actorId && input.actorId === input.memberId && diff.added.length) {
    return 'Você não pode adicionar cargos a si mesmo. Peça a Capitania ou à Vice-capitania.';
  }
  const changed = [...diff.added, ...diff.removed];
  const actorRole = ROLE_HIERARCHY.find(
    (r) => input.actorRoles.includes(r)) ?? null;
  const actorIsCommand = actorRole === 'capitania'
    || actorRole === 'vice-capitania';
  const currentSingle = ROLE_HIERARCHY.find(
    (r) => input.currentRoles.includes(r)) ?? null;
  const nextSingle = input.nextRoles[0] ?? null;
  // Gerente sem comando só troca o cargo entre Líder e Membro ou
  // Trainee, de outra pessoa, do subsistema dele: cargo único, então
  // promover a Líder remove o cargo anterior na mesma troca.
  const gerenteLiderSwap = actorRole === 'gerente'
    && ((nextSingle === 'lider_subsistema'
      && (currentSingle === 'membro' || currentSingle === 'trainee'
        || currentSingle === null))
      || (currentSingle === 'lider_subsistema'
        && (nextSingle === 'membro' || nextSingle === 'trainee')));
  if (changed.length && !actorIsCommand && !input.actorIsSystemAdmin) {
    if (!gerenteLiderSwap) {
      const first = changed.find((r) => !canGrantRole(input.actorRoles, r))
        ?? changed[0];
      return GRANT_REFUSALS[first]
        ?? 'Sem permissão para alterar cargos. Aprovação e concessão de cargo são de Capitania e Vice-capitania.';
    }
    if (input.actorId && input.actorId === input.memberId) {
      return 'Você não pode alterar o próprio cargo de Líder. Peça a Capitania ou à Vice-capitania.';
    }
    const actorPrimary = input.actorPrimarySubsystemId
      ?? input.members.find((m) => m.id === input.actorId)
        ?.primary_subsystem_id
      ?? input.actorSubsystemIds?.[0] ?? null;
    const memberPrimary = input.memberPrimarySubsystemId
      ?? input.members.find((m) => m.id === input.memberId)
        ?.primary_subsystem_id
      ?? input.memberSubsystemIds?.[0] ?? null;
    if (!actorPrimary || actorPrimary !== memberPrimary
      || (input.nextPrimarySubsystemId !== undefined
        && input.nextPrimarySubsystemId !== memberPrimary)) {
      return 'Gerente só concede ou remove Líder de quem tem o mesmo subsistema principal que ele. Vínculo secundário não basta.';
    }
  }
  for (const role of changed) {
    if (gerenteLiderSwap && !actorIsCommand) continue;
    if (!input.actorIsSystemAdmin && !canGrantRole(input.actorRoles, role)) {
      return GRANT_REFUSALS[role]
        ?? 'Sem permissão para conceder ou remover este cargo.';
    }
  }
  if (input.nextStatus === 'ativo' && input.nextRoles.length === 0) {
    return 'Membro ativo precisa de um cargo. Selecione o cargo ou arquive o cadastro.';
  }
  const target = input.members.find((m) => m.id === input.memberId);
  // Selo cai ao virar trainee ou arquivar: o estado resultante já entra
  // sem selo para a trava do último administrador enxergar a queda.
  const sealFalls = Boolean(target?.is_system_admin)
    && (nextSingle === 'trainee' || input.nextStatus !== 'ativo');
  const before = governanceCounts(input.members, input.managerRoles);
  const resulting = input.members.map((m) => (m.id === input.memberId
    ? {
      ...m,
      roles: input.nextRoles,
      status: input.nextStatus,
      is_system_admin: sealFalls ? false : m.is_system_admin,
      subsystem_ids: input.nextSubsystemIds ?? m.subsystem_ids,
      primary_subsystem_id: input.nextPrimarySubsystemId
        ?? m.primary_subsystem_id,
    }
    : m));
  // Alvo fora da lista (cadastro novo no demo): entra no estado resultante.
  if (!target) {
    resulting.push({
      id: input.memberId, status: input.nextStatus, roles: input.nextRoles,
      subsystem_ids: input.nextSubsystemIds,
      primary_subsystem_id: input.nextPrimarySubsystemId,
    });
  }
  const after = governanceCounts(resulting, input.managerRoles);
  if (before.capitanias > 0 && after.capitanias === 0) {
    return 'A equipe ficaria sem capitania ativa. Atribua o cargo Capitania a outra pessoa ativa antes.';
  }
  if (before.vices > 0 && after.vices === 0) {
    return 'A equipe ficaria sem vice-capitania ativa. Atribua o cargo Vice-capitania a outra pessoa ativa antes.';
  }
  if (before.managers > 0 && after.managers === 0) {
    return 'A equipe ficaria sem ninguém com permissão de aprovar cadastros e gerenciar membros. Atribua Capitania ou Vice-capitania a outra pessoa ativa antes.';
  }
  if (before.administradores > 0 && after.administradores === 0) {
    return 'A equipe ficaria sem administrador ativo (selo técnico). Aprove o selo de outra pessoa ativa antes.';
  }
  // Último gerente de subsistema que já teve um (só com vínculos no input).
  const targetPrimary = target?.primary_subsystem_id
    ?? target?.subsystem_ids?.[0] ?? null;
  if (target?.status === 'ativo' && currentSingle === 'gerente'
    && targetPrimary) {
    const nextPrimary = input.nextPrimarySubsystemId ?? targetPrimary;
    const staysGerente = input.nextStatus === 'ativo'
      && input.nextRoles.includes('gerente')
      && nextPrimary === targetPrimary;
    if (!staysGerente) {
      const other = resulting.some((m) => m.id !== input.memberId
        && m.status === 'ativo'
        && ROLE_HIERARCHY.find((r) => m.roles.includes(r)) === 'gerente'
        && (m.primary_subsystem_id ?? m.subsystem_ids?.[0])
          === targetPrimary);
      if (!other) {
        return 'Um subsistema ativo ficaria sem gerente. Nomeie o próximo gerente do subsistema antes de tirar o atual.';
      }
    }
  }
  // Último líder de núcleo que já teve um: arquivar ou virar trainee
  // não pode deixar núcleo sem líder (troca de liderança é pela RPC de
  // núcleo, nomeando o próximo antes).
  if (target?.status === 'ativo' && target.nucleo_leader_ids?.length
    && (input.nextStatus !== 'ativo' || nextSingle === 'trainee'
      || (input.nextPrimarySubsystemId !== undefined
        && input.nextPrimarySubsystemId
          !== (target.primary_subsystem_id
            ?? target.subsystem_ids?.[0] ?? null)))) {
    for (const nucleoId of target.nucleo_leader_ids) {
      const other = resulting.some((m) => m.id !== input.memberId
        && m.status === 'ativo'
        && (m.nucleo_leader_ids ?? []).includes(nucleoId));
      if (!other) {
        return 'Um núcleo de Gestão ficaria sem líder. Nomeie o próximo líder do núcleo antes.';
      }
    }
  }
  return null;
}

/** Arquivar/desativar: mesmas travas de últimos protegidos, sem mexer
 *  em cargo. Vale para auto-desativação e arquivamento por terceiro. */
export function validateMemberArchive(input: {
  memberId: string;
  members: GovernanceMember[];
  managerRoles: RoleSlug[];
}): string | null {
  const member = input.members.find((m) => m.id === input.memberId);
  if (!member || member.status !== 'ativo') return null;
  return validateRoleGovernance({
    actorId: null,
    actorRoles: member.roles,
    memberId: input.memberId,
    currentRoles: member.roles,
    nextRoles: member.roles,
    nextStatus: 'arquivado',
    members: input.members,
    managerRoles: input.managerRoles,
    memberSubsystemIds: member.subsystem_ids,
    nextSubsystemIds: member.subsystem_ids,
  });
}

/** RPC de governança ausente = migration ainda não aplicada (0029 ou
 *  0033/0034 da hierarquia). Sem fallback inseguro: o cliente recusa e
 *  declara, nunca volta a gravar direto. */
export function isMissingGovernanceRpc(
  error: { code?: string; message?: string },
): boolean {
  const message = (error.message ?? '').toLowerCase();
  return error.code === 'PGRST202'
    || message.includes('assign_member_roles_subsystems')
    || message.includes('set_current_season')
    || message.includes('grant_system_admin')
    || message.includes('revoke_system_admin')
    || message.includes('set_member_pilot')
    || message.includes('set_nucleo_member')
    || message.includes('request_role_change')
    || message.includes('decide_role_change_request')
    || message.includes('cancel_role_change_request')
    || message.includes('role_change_requests')
    || message.includes('schema cache');
}


export const MISSING_0037_MESSAGE =
  'Solicitação de cargo indisponível: falta aplicar a migration 0037_solicitacoes_cargo.sql no Supabase. Nada foi gravado.';

export const MISSING_0029_MESSAGE =
  'Alteração indisponível: falta aplicar a migration 0029_cargos_ultimo_gestor.sql no Supabase. Nada foi gravado.';

/** Linha sensível vinda da RPC auditada: login_email sai do objeto
 *  guardado e volta separado, só para quem pediu dados_pessoais.
 *  Sem linha em member_personal_data, a RPC devolve só
 *  { member_id, login_email }, sem id: isso é ausência de registro,
 *  não registro existente. Devolver esse objeto como linha fazia a
 *  ficha tentar update com id undefined e o banco recusar com
 *  formato inválido, travando quem nasceu sem dados pessoais
 *  (conta criada por administrador) ao completar a ficha. */
export function splitLoginEmail(row: unknown): {
  row: Record<string, unknown> | null; loginEmail?: string;
} {
  if (!row || typeof row !== 'object' || Array.isArray(row)) {
    return { row: null };
  }
  const { login_email: loginEmail, ...rest } =
    row as Record<string, unknown>;
  return {
    row: typeof rest.id === 'string' && rest.id ? rest : null,
    loginEmail: typeof loginEmail === 'string' ? loginEmail : undefined,
  };
}

/** Erro cru do banco nunca vai para a tela neste fluxo: RLS vira recusa
 *  compreensível em português, sem expor nome de tabela nem política.
 *  Mensagem que já vem em português das nossas RPCs passa; inglês cru
 *  vira texto genérico traduzido, nunca a frase original. */
export function friendlyMemberSaveError(message: string): string {
  const raw = message ?? '';
  if (/row-level security|violates.*policy|permission denied/i.test(raw)) {
    return 'Sem permissão para salvar esta parte do cadastro. Confira seu cargo ou peça a quem gerencia membros.';
  }
  if (/duplicate key|already exists|unique constraint/i.test(raw)) {
    return 'Este registro já existe. Recarregue a página e confira o cadastro.';
  }
  if (/rate limit|too many requests/i.test(raw)) {
    return 'Muitas tentativas em pouco tempo. Aguarde um pouco e tente de novo.';
  }
  if (/failed to fetch|network|load failed|timeout/i.test(raw)) {
    return 'Falha de conexão ao salvar. Confira a internet e tente de novo.';
  }
  if (/jwt|session.*expired|not authenticated|invalid.*token/i.test(raw)) {
    return 'Sua sessão expirou. Entre de novo e repita o salvamento.';
  }
  if (/invalid input syntax|invalid.*uuid|date\/time field value/i.test(raw)) {
    return 'Algum campo está em formato inválido. Confira as datas e tente de novo.';
  }
  if (/check constraint|violates.*constraint|not-null|null value/i.test(raw)) {
    return 'Algum campo obrigatório ficou vazio ou fora do formato aceito. Confira e tente de novo.';
  }
  if (/foreign key/i.test(raw)) {
    return 'Um vínculo deste cadastro não existe mais. Recarregue a página e confira.';
  }
  if (/value too long/i.test(raw)) {
    return 'Algum texto passou do tamanho aceito. Encurte e tente de novo.';
  }
  // Já em português (mensagem das nossas RPCs): mantém. Sem marca de
  // português, não arrisca inglês cru nem nome de tabela na tela.
  if (/[ãçéêáíóúàõ]/i.test(raw)
    || /\b(não|você|membro|cargo|permissão|equipe|cadastro|salvar)\b/i.test(raw)) {
    return raw;
  }
  return 'Não foi possível salvar agora. Tente de novo; se continuar, avise a Capitania.';
}

// ---------------------------------------------------------------------------
// Formulário da ficha (F1+F2, 2026-12-25): ordem das etapas, valores,
// patches com null explícito, proteção de categoria não carregada e
// validação por campo. Lógica pura, testada por
// scripts/test-ficha-formulario.mjs; a UI fica em
// components/modules/membros.tsx (MemberFormModal).
// ---------------------------------------------------------------------------

/** Ordem nova: primeiro o que a pessoa sabe de cabeça; documentos,
 *  saúde e emergência depois, com opcional sinalizado. Índices são
 *  contrato com o perfil (initialStep): 0 Você, 1 Documentos,
 *  2 Saúde, 3 Emergência, 4 Equipe, 5 Revisão. */
export const MEMBER_FORM_STEPS = [
  'Você', 'Documentos', 'Saúde', 'Emergência', 'Equipe', 'Revisão',
] as const;

export interface MemberFormValues {
  full_name: string; display_name: string; photo_url: string;
  auth_email: string; rg: string; rg_issuer: string; rg_uf: string; cpf: string;
  /** 'novo' | 'antigo' | '' (0032). Opcional no tipo para não quebrar
   *  quem monta os valores sem a caixa do modelo novo; a UI da ficha
   *  preenche a partir de inferIdentityModel e grava em
   *  member_personal_data.identity_model. */
  identity_model?: string;
  phone: string; contact_email: string; birth_date: string;
  blood_type: string; allergy_status: string; allergy_description: string;
  emergency_name: string; emergency_phone: string; emergency_relationship: string;
  roles: RoleSlug[]; subsystem_ids: string[]; primary_subsystem_id: string;
  /** Núcleo de Gestão selecionado na etapa Equipe. Opcional
   *  no tipo para não quebrar quem monta valores sem o campo; a ficha
   *  sempre preenche a partir do vínculo principal atual. */
  primary_nucleo_id?: string;
  entry_date: string; entry_season_id: string; situation: string;
  course: string; skills: string;
}

export type MemberFormField = keyof MemberFormValues;

/** Blocos de gravação por etapa. Telefone é dado pessoal (categoria),
 *  mesmo morando na etapa Você; curso, competências, foto e nome de
 *  exibição são institucionais e não dependem da permissão de dados
 *  pessoais. */
export const INSTITUTIONAL_FORM_FIELDS: MemberFormField[] = [
  'full_name', 'display_name', 'photo_url', 'course', 'skills',
];
export const PERSONAL_FORM_FIELDS: MemberFormField[] = [
  'phone', 'cpf', 'rg', 'rg_issuer', 'rg_uf', 'identity_model',
  'birth_date', 'contact_email',
];
export const HEALTH_FORM_FIELDS: MemberFormField[] = [
  'blood_type', 'allergy_status', 'allergy_description',
];
export const EMERGENCY_FORM_FIELDS: MemberFormField[] = [
  'emergency_name', 'emergency_phone', 'emergency_relationship',
];
export const TEAM_FORM_FIELDS: MemberFormField[] = [
  'roles', 'subsystem_ids', 'primary_subsystem_id', 'primary_nucleo_id',
  'entry_date', 'entry_season_id', 'situation',
];

function normalizedFormValue(
  values: MemberFormValues, field: MemberFormField,
): string {
  const value = values[field] ?? '';
  if (Array.isArray(value)) return [...value].sort().join('|');
  if (field === 'skills') {
    return value.split(',').map((x) => x.trim()).filter(Boolean).join('|');
  }
  if (field === 'cpf') return normalizeCpf(value);
  if (field === 'phone' || field === 'emergency_phone') {
    return normalizePhoneBR(value) ?? value.replace(/\D/g, '');
  }
  return value.trim();
}

/** Campos que mudaram entre dois retratos do formulário (abertura,
 *  último salvamento ou revisão). Comparação normalizada: máscara de
 *  CPF/telefone e ordem de cargos não contam como mudança. */
export function changedFormFields(
  before: MemberFormValues,
  after: MemberFormValues,
  fields?: MemberFormField[],
): MemberFormField[] {
  const keys = fields ?? (Object.keys(after) as MemberFormField[]);
  return keys.filter(
    (field) => normalizedFormValue(before, field)
      !== normalizedFormValue(after, field));
}

/**
 * Patch institucional com null explícito: limpar nome de exibição,
 * foto, curso grava null (a store só remove undefined; null chega ao
 * banco e limpa de verdade). Competências vazias gravam [].
 * lib/types.ts declara esses campos como string opcional, sem null;
 * o patch sai como Record e o cast mínimo fica na chamada, porque a
 * coluna é anulável e updateRecord aceita patch genérico.
 */
export function buildInstitutionalMemberPatch(
  values: MemberFormValues,
): Record<string, unknown> {
  return {
    full_name: values.full_name.trim(),
    display_name: values.display_name.trim() || null,
    photo_url: values.photo_url || null,
    // Curso canonizado para o nome exato da lista quando reconhece;
    // texto fora da lista só chega aqui sem cobrança (legado), e a
    // validação de obrigatoriedade é quem barra quem é cobrado.
    course: normalizeCourse(values.course)
      ?? (values.course.trim() || null),
    skills: values.skills.split(',').map((x) => x.trim()).filter(Boolean),
  };
}

/** Parte institucional da etapa Equipe (só members.manage): limpar
 *  data ou temporada de ingresso grava null explícito. Separado do
 *  patch da etapa Você para situação nunca gravar antes da validação
 *  de governança de cargos. */
export function buildEntryMemberPatch(
  values: MemberFormValues,
): Record<string, unknown> {
  return {
    entry_date: values.entry_date || null,
    entry_season_id: values.entry_season_id || null,
  };
}

export function buildTeamMemberPatch(
  values: MemberFormValues,
): Record<string, unknown> {
  return {
    ...buildEntryMemberPatch(values),
    status: values.situation,
  };
}

/**
 * Proteção de categoria (F1): categoria sensível só é gravada se a
 * pessoa editou campo dela nesta sessão (mudou em relação ao retrato
 * de abertura ou do último salvamento). Abrir a edição de terceiro
 * sem carregar a categoria deixa os campos vazios; salvar sem tocar
 * neles NÃO grava nada, então nada é apagado em silêncio.
 */
export function shouldSaveCategory(input: {
  canEdit: boolean;
  changedFields: MemberFormField[];
}): boolean {
  return input.canEdit && input.changedFields.length > 0;
}

/**
 * Quais campos da categoria entram no patch. Categoria carregada na
 * abertura: todos, com null explícito no que foi apagado. Não
 * carregada: só os campos editados, para um telefone novo não apagar
 * CPF/RG que a tela nunca mostrou.
 */
export function categoryPatchFields(input: {
  loaded: boolean;
  changedFields: MemberFormField[];
  allFields: MemberFormField[];
}): MemberFormField[] {
  return input.loaded ? input.allFields : input.changedFields;
}

export type EmergencySaveAction = 'skip' | 'remove' | 'upsert';

/**
 * Emergência: apagar os três campos de um contato principal que a
 * tela carregou remove o registro de verdade (nunca mantém número
 * velho em silêncio). Sem contato carregado e campos vazios, nada
 * acontece: apagar o que nunca foi exibido não remove contato
 * adicional nem principal não carregado. Contatos adicionais são
 * gerenciados na aba Emergência do perfil.
 */
export function emergencySaveAction(input: {
  canEdit: boolean;
  loadedExisting: boolean;
  changed: boolean;
  allEmpty: boolean;
}): EmergencySaveAction {
  if (!input.canEdit || !input.changed) return 'skip';
  if (input.allEmpty) return input.loadedExisting ? 'remove' : 'skip';
  return 'upsert';
}

/** Validação de um campo ao sair dele (onBlur) e ao avançar de etapa.
 *  Devolve a mensagem ou null. Formato errado é erro sempre; campo
 *  obrigatório vazio só é erro para quem é COBRADO daquela categoria
 *  (opts.require*, de memberFormRequirementCharges): editar terceiro
 *  sem permissão da categoria não é barrado pelo que não pode ver.
 *  Sem opts, mantém o comportamento anterior (opcional vazio válido),
 *  exceto curso/saúde preenchidos fora das listas novas. */
export function validateMemberFormField(
  field: MemberFormField,
  values: MemberFormValues,
  opts: {
    authEmailRequired?: boolean;
    requireCourse?: boolean;
    requireDocuments?: boolean;
    requireHealth?: boolean;
    /** Ficha parcial por administrador (0075): vazio não trava,
     *  formato errado continua erro. */
    partialAdmin?: boolean;
  } = {},
): string | null {
  switch (field) {
    case 'full_name':
      return values.full_name.trim() ? null : 'Nome completo é obrigatório.';
    case 'auth_email':
      if (!values.auth_email.trim()) {
        return opts.authEmailRequired
          ? 'E-mail de login válido é obrigatório.' : null;
      }
      return isValidEmail(values.auth_email)
        ? null : 'E-mail de login inválido.';
    case 'course':
      // Sem cobrança, nem o texto livre legado vira erro neste campo.
      return opts.requireCourse
        ? validateCourse(values.course, { required: true })
        : null;
    case 'identity_model':
      return !values.identity_model
        || ['novo', 'antigo'].includes(values.identity_model)
        ? null : 'Modelo de identidade inválido.';
    case 'cpf':
      if (!values.cpf) {
        return opts.requireDocuments ? 'CPF é obrigatório.' : null;
      }
      return isValidCpf(values.cpf)
        ? null : 'CPF inválido: confira os dígitos verificadores.';
    case 'rg':
      // Modelo novo: RG espelha o CPF, quem carrega o erro é o CPF.
      if (values.identity_model === 'novo') return null;
      return values.rg.trim() || !opts.requireDocuments
        ? null : 'RG é obrigatório.';
    case 'rg_issuer':
      return values.rg_issuer.trim() || !opts.requireDocuments
        ? null : 'Órgão emissor é obrigatório.';
    case 'rg_uf':
      if (!values.rg_uf) {
        return opts.requireDocuments
          ? 'UF do documento é obrigatória.' : null;
      }
      return /^[A-Za-z]{2}$/.test(values.rg_uf)
        ? null : 'UF com 2 letras (ex.: BA).';
    case 'birth_date':
      if (!values.birth_date) {
        return opts.requireDocuments
          ? 'Data de nascimento é obrigatória.' : null;
      }
      return validateBirthDate(values.birth_date);
    case 'phone':
      return !values.phone || isValidPhoneBR(values.phone)
        ? null : 'Telefone inválido: DDD + número (celular com 9).';
    case 'contact_email':
      if (!values.contact_email) {
        return opts.requireDocuments
          ? 'E-mail de contato é obrigatório.' : null;
      }
      return isValidEmail(values.contact_email)
        ? null : 'E-mail de contato inválido.';
    case 'blood_type':
      if (opts.requireHealth) {
        return validateRequiredHealth(values).blood_type ?? null;
      }
      return !values.blood_type
        || BLOOD_TYPES.some((b) => b.value === values.blood_type)
        ? null : 'Tipo sanguíneo inválido.';
    case 'allergy_status':
      if (opts.requireHealth) {
        return validateRequiredHealth(values).allergy_status ?? null;
      }
      return !values.allergy_status
        || ALLERGY_STATUSES.some((a) => a.value === values.allergy_status)
        ? null : 'Estado de alergias inválido.';
    case 'emergency_phone':
      return !values.emergency_phone || isValidPhoneBR(values.emergency_phone)
        ? null : 'Telefone de emergência inválido.';
    case 'allergy_description':
      return opts.partialAdmin
        || values.allergy_status !== 'possui'
        || values.allergy_description.trim()
        ? null : 'Descreva as alergias.';
    default:
      return null;
  }
}

/** Ficha parcial por administrador (0075): selo ativo editando outra
 *  pessoa salva como estiver, só com o que já possui. A própria
 *  pessoa continua cobrada dos obrigatórios. Leitura sensível não
 *  muda: selo sozinho não vê documento, saúde nem emergência. */
export function isAdminPartialRecord(input: {
  actorIsAdmin: boolean;
  isSelf: boolean;
  hasMember: boolean;
}): boolean {
  return input.actorIsAdmin && input.hasMember && !input.isSelf;
}

export const ADMIN_PARTIAL_FIELDS: MemberFormField[] = [
  ...INSTITUTIONAL_FORM_FIELDS,
  ...PERSONAL_FORM_FIELDS,
  ...HEALTH_FORM_FIELDS,
  ...EMERGENCY_FORM_FIELDS,
];

/** Patch da RPC admin_save_member_record_partial: só campo editado
 *  nesta sessão, já em formato de banco, com null explícito para
 *  limpar. Campo não editado fica fora e o gravado não é tocado,
 *  mesmo quando a tela nunca mostrou o valor. Modelo de identidade
 *  só entra se a caixa mudou: inferência da abertura nunca
 *  sobrescreve declaração que o administrador não viu. */
export function buildAdminPartialPatch(
  persisted: MemberFormValues,
  values: MemberFormValues,
  fields: MemberFormField[] = ADMIN_PARTIAL_FIELDS,
): Record<string, unknown> {
  const changed = changedFormFields(persisted, values, fields);
  const dbValue: Partial<Record<MemberFormField, unknown>> = {
    full_name: values.full_name.trim(),
    display_name: values.display_name.trim() || null,
    photo_url: values.photo_url || null,
    course: normalizeCourse(values.course)
      ?? (values.course.trim() || null),
    skills: values.skills.split(',').map((x) => x.trim()).filter(Boolean),
    phone: values.phone ? normalizePhoneBR(values.phone) : null,
    cpf: values.cpf ? normalizeCpf(values.cpf) : null,
    rg: values.rg.trim() || null,
    rg_issuer: values.rg_issuer.trim() || null,
    rg_uf: values.rg_uf.trim().toUpperCase() || null,
    identity_model: values.identity_model || null,
    birth_date: values.birth_date || null,
    contact_email: values.contact_email.trim() || null,
    blood_type: values.blood_type || null,
    allergy_status: values.allergy_status || null,
    allergy_description: values.allergy_status === 'possui'
      ? values.allergy_description.trim() || null : null,
    emergency_name: values.emergency_name.trim() || null,
    emergency_phone: values.emergency_phone
      ? normalizePhoneBR(values.emergency_phone) : null,
    emergency_relationship: values.emergency_relationship.trim() || null,
  };
  const patch: Record<string, unknown> = {};
  for (const field of changed) patch[field] = dbValue[field] ?? null;
  return patch;
}
