// Hierarquia aprovada (ondas H1+H2, proposta de 2026-12-25): camada de
// apresentação única para cargos, selo técnico de Administrador, função
// Piloto e núcleos de Gestão.
//
// Cargos são só sete: Capitania, Vice-capitania, Gerente, Líder, Membro,
// Trainee e Orientador. Cada pessoa tem apenas UM cargo. Na transição,
// se o banco ainda trouxer cargos acumulados, a interface usa só o
// maior cargo pelo rank abaixo, sem somar permissões nem exibições. Administrador não é cargo: é selo técnico vindo
// de system_admins (currentUser.isSystemAdmin), somado ao cargo da
// pessoa, sem comando e sem dado sensível. Piloto não é cargo: é função
// (profiles.is_pilot), somada ao cargo. Conselheiro saiu da hierarquia.
//
// A matriz oficial continua em lib/permissions.ts + RLS (outra frente).
// Esta camada só decide o que a interface mostra e oferece: ela deriva
// admin.access do selo, members.approve do comando (Capitania e
// Vice-capitania), a lista completa de pilotos de Capitania, Vice e
// Orientador, e corta escrita operacional de Trainee e Orientador e
// financeiro global de Gerente mesmo se a matriz ainda for a antiga.
// Nada aqui amplia acesso no servidor: quem decide é o banco.

import { memberPermissions } from './permissions';
import type {
  GestaoNucleo, Member, NucleoMember, Permission,
} from './types';

export type HierarchyRoleSlug =
  | 'capitania'
  | 'vice-capitania'
  | 'gerente'
  | 'lider_subsistema'
  | 'membro'
  | 'trainee'
  | 'orientador';

/** Cargos oferecidos nos seletores, na ordem da hierarquia. */
export const HIERARCHY_ROLES: HierarchyRoleSlug[] = [
  'capitania', 'vice-capitania', 'gerente', 'lider_subsistema',
  'membro', 'trainee', 'orientador',
];

export const HIERARCHY_ROLE_LABELS: Record<HierarchyRoleSlug, string> = {
  capitania: 'Capitania',
  'vice-capitania': 'Vice-capitania',
  gerente: 'Gerente',
  'lider_subsistema': 'Líder',
  membro: 'Membro',
  trainee: 'Trainee',
  orientador: 'Orientador',
};

/** Rótulos de transição: slug antigo ainda legível, nunca oferecido. */
const LEGACY_ROLE_LABELS: Record<string, string> = {
  administrador: 'Administrador',
  piloto: 'Piloto',
  conselheiro: 'Conselheiro',
  lider_subsistema: 'Líder',
  vice_capitania: 'Vice-capitania',
};

/** Slug canônico da hierarquia nova. Aceita o formato antigo com
 *  sublinhado para a interface não quebrar antes da migration. */
export function normalizeRoleSlug(raw: string): string {
  const slug = String(raw ?? '').trim().toLowerCase();
  // O slug lider_subsistema é mantido no banco; só o rótulo encurtou
  // para Líder. A forma com hífen é aceita na leitura e canonizada.
  if (slug === 'lider-subsistema' || slug === 'lider') return 'lider_subsistema';
  if (slug === 'vice_capitania') return 'vice-capitania';
  return slug;
}

export function isHierarchyRole(raw: string): raw is HierarchyRoleSlug {
  return (HIERARCHY_ROLES as string[]).includes(normalizeRoleSlug(raw));
}

export function roleLabel(raw: string): string {
  const slug = normalizeRoleSlug(raw);
  return HIERARCHY_ROLE_LABELS[slug as HierarchyRoleSlug]
    ?? LEGACY_ROLE_LABELS[slug]
    ?? LEGACY_ROLE_LABELS[raw]
    ?? raw;
}

/** Pessoa como a interface a enxerga: cargo(s) + selo + função. Os
 *  campos novos chegam pelo store; antes das migrations eles faltam e
 *  a leitura cai para o slug legado, sem fingir o dado novo. */
export interface MemberLike {
  id?: string;
  roles?: readonly string[] | null;
  status?: string;
  isSystemAdmin?: boolean;
  is_system_admin?: boolean;
  is_pilot?: boolean;
  isPilot?: boolean;
  subsystem_ids?: readonly string[] | null;
  primary_subsystem_id?: string | null;
  nucleo_ids?: readonly string[] | null;
  primary_nucleo_id?: string | null;
  /** Lidera o núcleo Financeiro, Compras e Logística (0047). */
  finance_leader?: boolean;
}

export function normalizedRoles(
  memberOrRoles: MemberLike | readonly string[] | null | undefined,
): string[] {
  const roles: readonly string[] = Array.isArray(memberOrRoles)
    ? memberOrRoles
    : ((memberOrRoles as MemberLike | null | undefined)?.roles ?? []);
  return [...new Set(roles.map(normalizeRoleSlug).filter(Boolean))];
}

/** Só os cargos da hierarquia nova, na ordem dela. */
export function hierarchyRolesOf(
  memberOrRoles: MemberLike | readonly string[] | null | undefined,
): HierarchyRoleSlug[] {
  const roles = normalizedRoles(memberOrRoles);
  return HIERARCHY_ROLES.filter((role) => roles.includes(role));
}

/** Rank do cargo único: maior número, maior responsabilidade. O
 *  Orientador fica acima de Membro e Trainee, como no preset do
 *  dashboard e no cargo principal do organograma. */
export const ROLE_RANK: Record<HierarchyRoleSlug, number> = {
  capitania: 6,
  'vice-capitania': 5,
  gerente: 4,
  lider_subsistema: 3,
  orientador: 2,
  membro: 1,
  trainee: 0,
};

export function roleRank(role: string | null | undefined): number {
  const slug = normalizeRoleSlug(role ?? '');
  return isHierarchyRole(slug) ? ROLE_RANK[slug] : -1;
}

/** O cargo único da pessoa. Com cargos acumulados legados, devolve o
 *  maior pelo rank; selo e função nunca entram aqui. */
export function singleRoleOf(
  memberOrRoles: MemberLike | readonly string[] | string | null | undefined,
): HierarchyRoleSlug | null {
  if (typeof memberOrRoles === 'string') {
    const slug = normalizeRoleSlug(memberOrRoles);
    return isHierarchyRole(slug) ? slug : null;
  }
  const roles = hierarchyRolesOf(memberOrRoles);
  if (!roles.length) return null;
  return roles.reduce((best, role) =>
    (ROLE_RANK[role] > ROLE_RANK[best] ? role : best));
}

/** Há cargos acumulados legados para declarar e corrigir na ficha? */
export function hasAccumulatedRoles(
  memberOrRoles: MemberLike | readonly string[] | null | undefined,
): boolean {
  return hierarchyRolesOf(memberOrRoles).length > 1;
}

/** Subsistema principal da pessoa. Sem o campo resolvido, o primeiro
 *  vínculo é o principal legado; com o campo, nenhum secundário vira
 *  principal por proximidade. */
export function primarySubsystemIdOf(
  member: MemberLike | null | undefined,
): string | null {
  if (!member) return null;
  return member.primary_subsystem_id ?? member.subsystem_ids?.[0] ?? null;
}

export function isPrimarySubsystem(
  member: MemberLike | null | undefined,
  subsystemId: string | null | undefined,
): boolean {
  return Boolean(subsystemId
    && primarySubsystemIdOf(member) === subsystemId);
}

/** Cargo de comando do subsistema: Gerente e Líder valem só no
 *  subsistema principal. Em subsistema secundário a pessoa participa,
 *  sem aparecer nem agir como liderança dele. */
export function subsystemCommandRoleOf(
  member: MemberLike | null | undefined,
  subsystemId: string | null | undefined,
): 'gerente' | 'lider_subsistema' | null {
  if (!member || (member.status && member.status !== 'ativo')) return null;
  if (!isPrimarySubsystem(member, subsystemId)) return null;
  const role = singleRoleOf(member);
  return role === 'gerente' || role === 'lider_subsistema' ? role : null;
}

export function isSubsystemGerente(
  member: MemberLike | null | undefined,
  subsystemId: string | null | undefined,
): boolean {
  return subsystemCommandRoleOf(member, subsystemId) === 'gerente';
}

export function isSubsystemLeader(
  member: MemberLike | null | undefined,
  subsystemId: string | null | undefined,
): boolean {
  return subsystemCommandRoleOf(member, subsystemId) === 'lider_subsistema';
}

/** Líderes válidos de um subsistema, com a pessoa nomeada em
 *  leader_id na frente quando ela também é Líder do principal.
 *  Nomeação antiga apontando para secundário, outro cargo ou pessoa
 *  inativa não cria liderança: fica vaga até corrigir o cadastro. */
export function subsystemLeadersOf<T extends MemberLike & { id: string }>(
  subsystem: { id: string; leader_id?: string | null },
  members: readonly T[],
): T[] {
  const leaders = members.filter(
    (member) => isSubsystemLeader(member, subsystem.id));
  return [...leaders].sort((a, b) =>
    Number(b.id === subsystem.leader_id) - Number(a.id === subsystem.leader_id));
}

export function subsystemGerentesOf<T extends MemberLike & { id: string }>(
  subsystemId: string,
  members: readonly T[],
): T[] {
  return members.filter(
    (member) => isSubsystemGerente(member, subsystemId));
}

export function hasRole(
  memberOrRoles: MemberLike | readonly string[] | null | undefined,
  role: string,
): boolean {
  return normalizedRoles(memberOrRoles).includes(normalizeRoleSlug(role));
}

/** Comando da equipe: Capitania e Vice-capitania. É deles a fila de
 *  aprovação e a concessão de cargo (members.approve), nunca do selo. */
export function isCommand(
  memberOrRoles: MemberLike | readonly string[] | null | undefined,
): boolean {
  const role = singleRoleOf(memberOrRoles);
  return role === 'capitania' || role === 'vice-capitania';
}

export function isCapitania(
  memberOrRoles: MemberLike | readonly string[] | null | undefined,
): boolean {
  return singleRoleOf(memberOrRoles) === 'capitania';
}

/** Selo técnico de Administrador. Vem de system_admins pelo store;
 *  o slug legado administrador conta como selo na transição, nunca
 *  como cargo nem como comando. */
export function isSystemAdmin(
  member: MemberLike | null | undefined,
): boolean {
  if (!member) return false;
  if (member.isSystemAdmin || member.is_system_admin) return true;
  return normalizedRoles(member).includes('administrador');
}

/** Função Piloto, somada ao cargo. O slug legado piloto conta como
 *  função na transição. */
export function isPilot(member: MemberLike | null | undefined): boolean {
  if (!member) return false;
  if (member.is_pilot || member.isPilot) return true;
  return normalizedRoles(member).includes('piloto');
}

/** Rótulos de cargo para exibição (sem selo e sem função). */
export function memberRoleLabels(member: MemberLike | null | undefined): string[] {
  const single = singleRoleOf(member);
  const labels = single ? [HIERARCHY_ROLE_LABELS[single]] : [];
  // Conselheiro ainda não migrado aparece com o nome que tem, sem ser
  // oferecido em seletor nenhum.
  if (hasRole(member, 'conselheiro') && !labels.length) labels.push('Conselheiro');
  return labels;
}

export interface MemberBadges {
  roles: string[];
  pilot: boolean;
  systemAdmin: boolean;
}

/** Cargo, função e selo separados para a interface mostrar cada um no
 *  seu lugar: Piloto somado ao cargo, Administrador como selo técnico. */
export function memberBadges(member: MemberLike | null | undefined): MemberBadges {
  return {
    roles: memberRoleLabels(member),
    pilot: isPilot(member),
    systemAdmin: isSystemAdmin(member),
  };
}

/** Texto curto de cargo, função e selo (busca, saudação, cabeçalho). */
export function memberRoleSummary(member: MemberLike | null | undefined): string {
  const badges = memberBadges(member);
  return [
    ...badges.roles,
    ...(badges.pilot ? ['Piloto'] : []),
    ...(badges.systemAdmin ? ['Administrador (selo técnico)'] : []),
  ].join(' · ');
}

// ---------------------------------------------------------------------------
// Permissões efetivas da interface.
// ---------------------------------------------------------------------------

/** Permissão de apresentação: a própria ficha de piloto. Não é
 *  drivers.view, que é a lista completa (Capitania, Vice, Orientador). */
export const DRIVERS_OWN_PERMISSION = 'drivers.own' as Permission;
export const MEMBERS_APPROVE_PERMISSION = 'members.approve' as Permission;

const OPERATIONAL_WRITE: string[] = [
  'projects.manage', 'tasks.manage', 'engineering.manage', 'quality.manage',
  'workshop.manage', 'inventory.move', 'inventory.manage', 'inventory.adjust',
  'tools.manage', 'purchases.request', 'purchases.approve', 'finance.manage',
  'sponsors.manage', 'knowledge.manage', 'competitions.manage',
  'recruitment.manage', 'prototypes.manage', 'subsystems.manage',
  'ai.execute_actions', 'ai.manage_knowledge', 'ai.approve_memories',
  'ai.use_external_search',
];

/**
 * O que a interface pode mostrar e oferecer para esta pessoa. A base é
 * a matriz oficial (lib/permissions.ts, mesma do banco), com o selo
 * resolvido de isSystemAdmin ou is_system_admin. Por cima, só o que é
 * de apresentação:
 * - função Piloto ganha a própria ficha (drivers.own), nunca a lista
 *   completa (drivers.view é de Capitania, Vice e Orientador);
 * - selo técnico lê logs de acesso, sem ganhar comando nem sensível;
 * - slug legado de transição não herda poder: administrador antigo é
 *   só selo, piloto antigo é só função com nível de Membro e
 *   conselheiro antigo é só leitura até a migração nomeada.
 */
export function effectivePermissions(
  member: MemberLike | null | undefined,
): Set<Permission> {
  const set = new Set<Permission>();
  if (!member || (member.status && member.status !== 'ativo')) return set;
  const roles = normalizedRoles(member);
  const selo = isSystemAdmin(member) && singleRoleOf(member) !== 'trainee';
  const hierarchyRoles = hierarchyRolesOf(member);
  // Piloto legado sem outro cargo mantém o nível de Membro: ninguém
  // perde acesso na transição para função.
  const single = singleRoleOf(member);
  const baseRoles = single
    ? [single]
    : roles.includes('piloto')
      ? ['membro' as HierarchyRoleSlug]
      : roles.includes('conselheiro')
        ? ['orientador' as HierarchyRoleSlug]
        : [];
  for (const permission of memberPermissions({
    roles: baseRoles,
    status: 'ativo',
    is_system_admin: selo,
    // Lançamento financeiro completo (0047) também deriva da
    // liderança do núcleo Financeiro, não só do cargo.
    finance_leader: Boolean(member.finance_leader),
  } as Member)) {
    set.add(permission);
  }
  if (roles.includes('conselheiro') && !hierarchyRoles.length) {
    // Conselheiro em transição não herda saúde, emergência nem pilotos
    // do Orientador: só leitura de acompanhamento e relatórios.
    for (const permission of [
      'members.view_health_data', 'members.view_emergency_contacts',
      'drivers.view', 'announcements.manage', 'calendar.manage',
    ]) set.delete(permission as Permission);
  }
  if (isPilot(member)) set.add(DRIVERS_OWN_PERMISSION);
  if (selo) {
    set.add('admin.access' as Permission);
    // Selo não abre logs de acesso sensível: só Capitania e Vice.
  }
  return set;
}

/** Alias com o nome que os módulos já usam para a matriz. */
export function effectiveMemberPermissions(
  member: MemberLike | null | undefined,
): Set<Permission> {
  return effectivePermissions(member);
}

export function canHierarquia(
  member: MemberLike | null | undefined,
  permission: Permission | string,
): boolean {
  return effectivePermissions(member).has(permission as Permission);
}

/** Aba Administração: comando (aprovação e cargos) ou selo técnico
 *  (status, configuração e logs). Seções internas têm trava própria. */
export function canOpenAdministracao(
  member: MemberLike | null | undefined,
): boolean {
  return canHierarquia(member, MEMBERS_APPROVE_PERMISSION)
    || canHierarquia(member, 'admin.access');
}

// ---------------------------------------------------------------------------
// Governança de concessão (espelho de interface; o banco repete).
// ---------------------------------------------------------------------------

/**
 * Quem concede cada cargo na interface:
 * Capitania concede todos; Vice concede até Gerente; Gerente concede
 * Líder (a cerca do próprio subsistema é conferida onde há contexto);
 * selo técnico não concede cargo nenhum.
 */
export function canGrantHierarchyRole(
  actorRoles: readonly string[] | null | undefined,
  role: string,
): boolean {
  const actor = singleRoleOf(actorRoles ?? []);
  const target = normalizeRoleSlug(role);
  if (!isHierarchyRole(target)) return false;
  if (actor === 'capitania') return true;
  if (actor === 'vice-capitania') {
    return ['gerente', 'lider_subsistema', 'membro', 'trainee'].includes(target);
  }
  if (actor === 'gerente') return target === 'lider_subsistema';
  return false;
}

export function grantableHierarchyRoles(
  actorRoles: readonly string[] | null | undefined,
): HierarchyRoleSlug[] {
  return HIERARCHY_ROLES.filter((role) => canGrantHierarchyRole(actorRoles, role));
}

export function grantRefusalMessage(role: string): string {
  const target = normalizeRoleSlug(role);
  if (target === 'capitania' || target === 'vice-capitania' || target === 'orientador') {
    return `Cargo ${roleLabel(target)} só pode ser concedido ou removido pela Capitania.`;
  }
  if (target === 'gerente') {
    return 'Cargo Gerente só pode ser concedido ou removido pela Capitania ou pela Vice-capitania.';
  }
  if (target === 'lider_subsistema') {
    return 'Cargo Líder só pode ser concedido ou removido pela Capitania, pela Vice-capitania ou pelo Gerente do subsistema.';
  }
  return `Cargo ${roleLabel(target)} só pode ser concedido ou removido pela Capitania ou pela Vice-capitania.`;
}

/** Recusa clara para conceder ou remover o selo técnico, ou null. */
export function validateSystemAdminChange(input: {
  actor: MemberLike | null | undefined;
  target: MemberLike & { id: string };
  systemAdminIds: readonly string[];
  grant: boolean;
}): string | null {
  const { actor, target, systemAdminIds, grant } = input;
  if (!isSystemAdmin(actor)) {
    return 'Selo de Administrador só é concedido ou removido por quem já é administrador. O selo é técnico e não dá comando da equipe.';
  }
  if (actor?.id && actor.id === target.id) {
    return grant
      ? 'Ninguém concede o selo de Administrador a si mesmo: outro administrador precisa aprovar.'
      : 'Você não remove o próprio selo de Administrador: outro administrador faz essa troca.';
  }
  if (grant) {
    if (target.status && target.status !== 'ativo') {
      return 'Selo de Administrador só para pessoa ativa na equipe.';
    }
    if (singleRoleOf(target) === 'trainee') {
      return 'Trainee não recebe o selo de Administrador enquanto for trainee. Efetive a pessoa antes e designe de novo.';
    }
    if (systemAdminIds.includes(target.id) || isSystemAdmin(target)) {
      return 'Esta pessoa já tem o selo de Administrador.';
    }
    return null;
  }
  if (!systemAdminIds.includes(target.id) && !isSystemAdmin(target)) {
    return 'Esta pessoa não tem o selo de Administrador.';
  }
  const remaining = systemAdminIds.filter((id) => id !== target.id);
  if (remaining.length === 0) {
    return 'A equipe ficaria sem administrador ativo. Aprove o selo de outra pessoa antes de remover este.';
  }
  return null;
}

/** Recusa clara para conceder ou remover a função Piloto, ou null. */
export function validatePilotChange(input: {
  actor: MemberLike | null | undefined;
  target: MemberLike & { id: string };
  grant: boolean;
}): string | null {
  if (!isCommand(input.actor)) {
    return 'Função Piloto só é concedida ou removida pela Capitania ou pela Vice-capitania.';
  }
  if (input.actor && 'id' in input.actor && input.actor.id === input.target.id) {
    return 'Função Piloto não é concedida nem removida pela própria pessoa. Peça a Capitania ou à Vice-capitania.';
  }
  if (input.target.status && input.target.status !== 'ativo') {
    return 'Função Piloto só para pessoa ativa na equipe.';
  }
  if (input.grant && isPilot(input.target)) {
    return 'Esta pessoa já tem a função Piloto.';
  }
  if (!input.grant && !isPilot(input.target)) {
    return 'Esta pessoa não tem a função Piloto.';
  }
  return null;
}

// ---------------------------------------------------------------------------
// Núcleos de Gestão: subdivisão do subsistema Gestão, não subsistema novo.
// ---------------------------------------------------------------------------

export type { GestaoNucleo, NucleoMember };

/** Os seis núcleos semeados pela migration da outra frente. A lista
 *  serve de referência de nome e ordem; id real vem do banco. */
export const GESTAO_NUCLEO_NAMES = [
  'Recursos Humanos',
  'Patrocínios e Parcerias',
  'Marketing, Comunicação e Eventos',
  'Financeiro, Compras e Logística',
  'Planejamento Estratégico e Gestão de Projetos',
  'Qualidade, Processos e Gestão do Conhecimento',
] as const;

export function normalizeNucleoRow(row: Record<string, unknown>): GestaoNucleo {
  return {
    id: String(row.id),
    name: String(row.name ?? row.nome ?? row.title ?? 'Núcleo sem nome'),
    slug: typeof row.slug === 'string' ? row.slug : '',
    sort_order: typeof row.sort_order === 'number' ? row.sort_order : 99,
    is_active: typeof row.is_active === 'boolean' ? row.is_active : true,
  };
}

export function normalizeNucleoMemberRow(
  row: Record<string, unknown>,
): NucleoMember {
  return {
    user_id: String(row.user_id ?? row.member_id ?? row.profile_id ?? ''),
    nucleo_id: String(row.nucleo_id ?? ''),
    is_primary: Boolean(row.is_primary),
    is_leader: Boolean(row.is_leader),
  };
}

export interface MemberNucleo {
  nucleo: GestaoNucleo;
  isPrimary: boolean;
  isLeader: boolean;
}

/** Vínculo único de núcleo da pessoa (0079). Resíduo antigo com
 *  mais de um vínculo resolve pelo principal, depois pela liderança
 *  nomeada, sem a tela mostrar dois núcleos. */
export function singleNucleoLink(
  links: readonly NucleoMember[], userId: string,
): NucleoMember | null {
  return [...links]
    .filter((link) => link.user_id === userId)
    .sort((a, b) => Number(b.is_primary) - Number(a.is_primary)
      || Number(b.is_leader) - Number(a.is_leader)
      || a.nucleo_id.localeCompare(b.nucleo_id))[0] ?? null;
}

/** Um vínculo por pessoa em toda a lista, mantendo o principal. */
export function singleNucleoLinks(
  links: readonly NucleoMember[],
): NucleoMember[] {
  const users = [...new Set(links.map((link) => link.user_id))];
  return users.flatMap((userId) => {
    const link = singleNucleoLink(links, userId);
    return link ? [{ ...link, is_primary: true }] : [];
  });
}

/** Liderança de núcleo só existe com Gestão como subsistema
 *  principal. Quem lidera um subsistema técnico e participa de um
 *  núcleo continua participando, sem segunda liderança. A definição
 *  é a mesma do NAAB: nomeação no núcleo ou cargo Líder com esse
 *  núcleo, pessoa ativa e não trainee. */
export function isNucleoLeader(
  member: MemberLike | null | undefined,
  nucleoId: string | null | undefined,
  links: readonly NucleoMember[],
  subsystems: readonly SubsystemLike[],
): boolean {
  if (!member?.id || !nucleoId) return false;
  if (member.status && member.status !== 'ativo') return false;
  const role = singleRoleOf(member);
  if (!role || role === 'trainee') return false;
  const gestao = subsystems.find(isGestaoSubsystem);
  if (!gestao || !isPrimarySubsystem(member, gestao.id)) return false;
  const link = singleNucleoLink(links, member.id);
  return Boolean(link?.nucleo_id === nucleoId
    && (link.is_leader || role === 'lider_subsistema'));
}

export function nucleoLeaderIdsOf(
  member: MemberLike | null | undefined,
  nucleos: readonly GestaoNucleo[],
  links: readonly NucleoMember[],
  subsystems: readonly SubsystemLike[],
): string[] {
  return nucleos
    .filter((nucleo) => isNucleoLeader(member, nucleo.id, links, subsystems))
    .map((nucleo) => nucleo.id);
}

/** Núcleo da pessoa, no máximo um, com liderança marcada só quando
 *  Gestão é o subsistema principal. A chamada antiga só com id
 *  continua lendo o vínculo, sem afirmar liderança. */
export function nucleosOfMember(
  memberOrId: string | (MemberLike & { id: string }),
  nucleos: readonly GestaoNucleo[],
  links: readonly NucleoMember[],
  subsystems: readonly SubsystemLike[] = [],
): MemberNucleo[] {
  const member = typeof memberOrId === 'string' ? null : memberOrId;
  const memberId = typeof memberOrId === 'string'
    ? memberOrId : memberOrId.id;
  const link = singleNucleoLink(links, memberId);
  const nucleo = link
    ? nucleos.find((row) => row.id === link.nucleo_id) : null;
  return link && nucleo ? [{
    nucleo,
    isPrimary: true,
    isLeader: member
      ? isNucleoLeader(member, nucleo.id, links, subsystems)
      : false,
  }] : [];
}

/** Troca de núcleo (0079): uma pessoa fica em um núcleo por vez.
 *  O vínculo anterior sai inteiro, inclusive liderança nomeada de
 *  outro núcleo. Espelho local de governance_apply_primary_nucleo. */
export function replacePrimaryNucleoLinks(
  links: readonly NucleoMember[], userId: string, nucleoId: string,
): NucleoMember[] {
  const existing = links.find((link) => link.user_id === userId
    && link.nucleo_id === nucleoId);
  return [
    ...singleNucleoLinks(links.filter((link) => link.user_id !== userId)),
    {
      user_id: userId, nucleo_id: nucleoId, is_primary: true,
      is_leader: existing?.is_leader ?? false,
    },
  ];
}

export function isGestaoSubsystem(
  subsystem: { name?: string; slug?: string } | null | undefined,
): boolean {
  if (!subsystem) return false;
  const slug = (subsystem.slug ?? '').toLowerCase();
  const name = (subsystem.name ?? '').toLowerCase();
  return slug === 'gestao' || slug === 'gestão' || name === 'gestão' || name === 'gestao';
}

/** Cargos isentos da exigência de núcleo em Gestão: comando
 *  e Gerente acompanham os seis núcleos, sem exigência de núcleo. */
export const GESTAO_NUCLEO_EXEMPT_ROLES: HierarchyRoleSlug[] = [
  'capitania', 'vice-capitania', 'gerente',
];

export function isGestaoNucleoExempt(
  role: string | readonly string[] | null | undefined,
): boolean {
  const single = singleRoleOf(role as never);
  return single !== null && GESTAO_NUCLEO_EXEMPT_ROLES.includes(single);
}

export interface SubsystemLike {
  id: string;
  name?: string;
  slug?: string;
}

/** A pessoa está no subsistema Gestão? */
export function isInGestao(
  subsystemIds: readonly string[] | null | undefined,
  subsystems: readonly SubsystemLike[],
): boolean {
  const gestao = subsystems.find(isGestaoSubsystem);
  return Boolean(gestao && (subsystemIds ?? []).includes(gestao.id));
}

/**
 * Núcleo obrigatório: pessoa do subsistema Gestão cujo cargo
 * único não é Gerente, Capitania nem Vice-capitania. Sem cargo ainda,
 * a cobrança de cargo vem primeiro e esta função devolve false para a
 * tela não empilhar duas cobranças sobre o mesmo vazio.
 */
export function needsGestaoNucleo(
  role: string | readonly string[] | null | undefined,
  subsystemIds: readonly string[] | null | undefined,
  subsystems: readonly SubsystemLike[],
): boolean {
  const single = singleRoleOf(role as never);
  if (!single || isGestaoNucleoExempt(single)) return false;
  return isInGestao(subsystemIds, subsystems);
}

export const GESTAO_NUCLEO_REQUIRED_MESSAGE =
  'Selecione o núcleo de Gestão. Quem é de Gestão e não é Gerente, Capitania ou Vice-capitania precisa de um núcleo entre os seis.';

export const GESTAO_NUCLEO_PENDENCY_MESSAGE =
  'Pendência: núcleo de Gestão não selecionado. Selecione um dos seis núcleos na etapa Equipe da ficha. O acesso continua liberado enquanto isso.';

/** Recusa clara da seleção de núcleo, ou null. Com a lista
 *  de núcleos do banco, id fora dela ou inativo também recusa. */
export function validateGestaoNucleoSelection(input: {
  role: string | readonly string[] | null | undefined;
  subsystemIds: readonly string[] | null | undefined;
  subsystems: readonly SubsystemLike[];
  nucleoId: string | null | undefined;
  nucleos?: readonly GestaoNucleo[];
}): string | null {
  if (!needsGestaoNucleo(input.role, input.subsystemIds, input.subsystems)) {
    return null;
  }
  if (!input.nucleoId) return GESTAO_NUCLEO_REQUIRED_MESSAGE;
  if (input.nucleos && !input.nucleos.some(
    (n) => n.id === input.nucleoId && n.is_active !== false)) {
    return 'Núcleo inválido. Selecione um dos seis núcleos de Gestão ativos.';
  }
  return null;
}

/** Núcleo atual da pessoa, pelo campo resolvido no store ou
 *  pelo vínculo principal, quando os vínculos são informados. */
export function primaryNucleoIdOf(
  member: MemberLike | null | undefined,
  nucleoMembers?: readonly NucleoMember[],
): string | null {
  if (!member) return null;
  if (member.primary_nucleo_id) return member.primary_nucleo_id;
  if (member.id && nucleoMembers) {
    return nucleoMembers.find(
      (link) => link.user_id === member.id && link.is_primary,
    )?.nucleo_id ?? null;
  }
  return null;
}

/**
 * Pendência declarada de quem já está em Gestão sem núcleo.
 * Não trava o acesso inteiro: aparece na ficha, no perfil e na
 * completude, e a seleção passa a ser exigida ao salvar a etapa Equipe.
 */
export function gestaoNucleoPendency(
  member: MemberLike | null | undefined,
  subsystems: readonly SubsystemLike[],
  nucleoMembers?: readonly NucleoMember[],
): string | null {
  if (!member || (member.status && member.status !== 'ativo')) return null;
  if (!needsGestaoNucleo(
    member.roles ?? [], member.subsystem_ids ?? [], subsystems)) {
    return null;
  }
  return primaryNucleoIdOf(member, nucleoMembers)
    ? null
    : GESTAO_NUCLEO_PENDENCY_MESSAGE;
}

/** Quem vincula pessoa a núcleo e nomeia líder de núcleo: Capitania,
 *  Vice-capitania ou Gerente de Gestão. */
export function canManageNucleos(
  actor: MemberLike | null | undefined,
  subsystems: readonly { id: string; name?: string; slug?: string }[],
): boolean {
  if (isCommand(actor)) return true;
  if (!actor || singleRoleOf(actor) !== 'gerente') return false;
  const gestao = subsystems.find(isGestaoSubsystem);
  return Boolean(gestao && isSubsystemGerente(actor, gestao.id));
}

export const NUCLEO_SCOPE_NOTICE =
  'Vínculo e liderança de núcleo valem na ficha, no organograma e na cerca de escopo: nas áreas fechadas, quem escreve é o núcleo dono da área, o Gerente de Gestão ou o comando. O modo da cerca e os avisos ficam na Administração.';

export const HIERARCHY_MIGRATION_NOTICE =
  'Hierarquia nova ainda não aplicada neste ambiente: selo de Administrador, função Piloto e núcleos de Gestão dependem das migrations de H1 e H2. Nada foi fingido: o que aparece é o cargo atual de cada pessoa.';

export type { Member };
