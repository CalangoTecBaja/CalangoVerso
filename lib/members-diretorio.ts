// Diretório de membros (OR7: separado de lib/members.ts): busca,
// filtros, ordenação, organograma, categoria sensível e carteirinha.
// Só dado institucional no diretório, busca e organograma.

import { ROLE_LABELS, type CompletenessStatus, type Member, type MemberEmergencyContact, type GestaoNucleo, type MemberHealthData, type NucleoMember, type Permission, type SensitiveCategory, type Subsystem } from './types';
import { ROLE_HIERARCHY, SITUATION_LABELS, allergyLabel, bloodTypeLabel, displayName, isLeadership, primaryRole } from './members-validacao';

export interface DirectoryFilters {
  query: string;
  subsystemId: string;
  role: string;
  situation: string;
  entrySeasonId: string;
  leadership: '' | 'liderancas' | 'sem_lideranca';
  trainee: '' | 'trainees' | 'sem_trainees';
  completeness: string;
}

export const EMPTY_FILTERS: DirectoryFilters = {
  query: '', subsystemId: '', role: '', situation: '', entrySeasonId: '',
  leadership: '', trainee: '', completeness: '',
};

export function directorySearchText(
  member: Member,
  subsystems: Subsystem[],
  canSeeEmail: boolean,
): string {
  const parts = [
    member.full_name,
    member.display_name ?? '',
    primaryRole(member) ? ROLE_LABELS[primaryRole(member)!] : '',
    member.is_pilot ? 'piloto função' : '',
    member.is_system_admin ? 'administrador selo técnico' : '',
    ...member.subsystem_ids.map(
      (id) => subsystems.find((s) => s.id === id)?.name ?? ''),
    member.course ?? '',
    ...(member.skills ?? []),
  ];
  if (canSeeEmail) parts.push(member.email);
  return parts.join(' ').toLowerCase();
}

export function filterMembers(
  members: Member[],
  filters: DirectoryFilters,
  ctx: {
    subsystems: Subsystem[];
    canSeeEmail: (m: Member) => boolean;
    completenessOf: (m: Member) => CompletenessStatus | undefined;
  },
): Member[] {
  const q = filters.query.trim().toLowerCase();
  return members.filter((m) => {
    if (filters.subsystemId && !m.subsystem_ids.includes(filters.subsystemId)) return false;
    if (filters.role && primaryRole(m) !== filters.role) return false;
    if (filters.situation && m.status !== filters.situation) return false;
    if (filters.entrySeasonId && m.entry_season_id !== filters.entrySeasonId) return false;
    if (filters.leadership === 'liderancas' && !isLeadership(m)) return false;
    if (filters.leadership === 'sem_lideranca' && isLeadership(m)) return false;
    if (filters.trainee === 'trainees' && primaryRole(m) !== 'trainee') return false;
    if (filters.trainee === 'sem_trainees' && primaryRole(m) === 'trainee') return false;
    if (filters.completeness && ctx.completenessOf(m) !== filters.completeness) return false;
    if (q && !directorySearchText(m, ctx.subsystems, ctx.canSeeEmail(m)).includes(q)) {
      return false;
    }
    return true;
  });
}

export type MemberSortKey = 'nome' | 'cargo' | 'subsistema' | 'situacao' | 'ingresso' | 'completude';

export function sortMembers(
  members: Member[],
  key: MemberSortKey,
  dir: 1 | -1,
  ctx: {
    subsystems: Subsystem[];
    completenessOf: (m: Member) => number;
  },
): Member[] {
  const value = (m: Member): string | number => {
    switch (key) {
      case 'cargo': return primaryRole(m) ? ROLE_HIERARCHY.indexOf(primaryRole(m)!) : 99;
      case 'subsistema':
        return ctx.subsystems.find((s) => s.id === (m.primary_subsystem_id ?? m.subsystem_ids[0]))
          ?.name ?? '￿';
      case 'situacao': return SITUATION_LABELS[m.status];
      case 'ingresso': return m.entry_date ?? (m.entry_year ? `${m.entry_year}-01-01` : '9999');
      case 'completude': return ctx.completenessOf(m);
      default: return displayName(m).toLowerCase();
    }
  };
  return [...members].sort((a, b) => {
    const [va, vb] = [value(a), value(b)];
    const cmp = typeof va === 'number' && typeof vb === 'number'
      ? va - vb
      : String(va).localeCompare(String(vb), 'pt-BR');
    return cmp * dir || displayName(a).localeCompare(displayName(b), 'pt-BR');
  });
}

export function memberStats(members: Member[], subsystems: Subsystem[]) {
  return {
    total: members.length,
    ativos: members.filter((m) => m.status === 'ativo').length,
    inativos: members.filter((m) => m.status === 'arquivado').length,
    trainees: members.filter((m) => primaryRole(m) === 'trainee' && m.status === 'ativo').length,
    liderancas: members.filter((m) => isLeadership(m) && m.status === 'ativo').length,
    subsistemas: subsystems.filter((s) => s.is_active).length,
    pendentes: members.filter((m) => m.status === 'pendente').length,
  };
}

// ---------------------------------------------------------------------------
// Organograma: estrutura real derivada de cargos + subsistemas.
// Capitania → Gerentes → subsistemas (líder + membros/trainees) e ramos de
// Orientadores/Conselheiros e de quem está sem subsistema. Quem participa
// de vários subsistemas aparece em cada um (é a estrutura real), com o
// principal marcado. Só dado institucional — nada sensível.
// ---------------------------------------------------------------------------

export interface OrgNode {
  id: string;
  label: string;
  kind: 'raiz' | 'grupo' | 'subsistema' | 'nucleo' | 'membro';
  memberId?: string;
  roleLabel?: string;
  subsystemId?: string;
  color?: string;
  count?: number;
  children: OrgNode[];
}

export function buildOrgChart(
  members: Member[], subsystems: Subsystem[],
  gestaoNucleos: GestaoNucleo[] = [], nucleoMembers: NucleoMember[] = [],
): OrgNode {
  const active = members.filter((m) => m.status === 'ativo');
  const memberNode = (m: Member, subsystemId?: string): OrgNode => ({
    id: `m-${m.id}-${subsystemId ?? 'geral'}`,
    label: displayName(m),
    kind: 'membro',
    memberId: m.id,
    roleLabel: [
      primaryRole(m) ? ROLE_LABELS[primaryRole(m)!] : 'Sem cargo',
      // Função e selo somados ao cargo, nunca como cargo.
      m.is_pilot ? 'Piloto' : '',
      m.is_system_admin ? 'Administrador (selo técnico)' : '',
      subsystemId && m.primary_subsystem_id === subsystemId ? 'principal' : '',
    ].filter(Boolean).join(' · '),
    subsystemId,
    children: [],
  });
  const byName = (a: Member, b: Member) =>
    displayName(a).localeCompare(displayName(b), 'pt-BR');

  const capitania = active.filter(
    (m) => primaryRole(m) === 'capitania').sort(byName);
  const viceCapitania = active.filter(
    (m) => primaryRole(m) === 'vice-capitania').sort(byName);
  const gerentes = active.filter(
    (m) => primaryRole(m) === 'gerente').sort(byName);
  const orientadores = active.filter(
    (m) => primaryRole(m) === 'orientador').sort(byName);

  const subsystemNodes: OrgNode[] = [...subsystems]
    .filter((s) => s.is_active)
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((sub) => {
      const inSub = active.filter((m) => m.subsystem_ids.includes(sub.id));
      const leader = inSub.find((m) => m.id === sub.leader_id)
        ?? inSub.find((m) => primaryRole(m) === 'lider_subsistema');
      const rest = inSub.filter((m) => m.id !== leader?.id).sort(byName);
      const isGestao = sub.slug === 'gestao' || sub.name === 'Gestão';
      // Gestão expandida: gerente de Gestão comanda os seis núcleos e
      // cada núcleo mostra liderança e membros. Quem é de Gestão e
      // ainda não tem núcleo aparece direto no subsistema, sem sumir.
      const nucleoNodes: OrgNode[] = isGestao
        ? [...gestaoNucleos]
          .filter((n) => n.is_active)
          .sort((a, b) => a.sort_order - b.sort_order)
          .map((nucleo) => {
            const links = nucleoMembers.filter((l) => l.nucleo_id === nucleo.id);
            const people = links
              .map((link) => ({
                link,
                member: active.find((m) => m.id === link.user_id),
              }))
              .filter((row): row is { link: NucleoMember; member: Member } => Boolean(row.member))
              .sort((a, b) => Number(b.link.is_leader) - Number(a.link.is_leader)
                || byName(a.member, b.member));
            return {
              id: `nucleo-${nucleo.id}`,
              label: nucleo.name,
              kind: 'nucleo' as const,
              subsystemId: sub.id,
              color: sub.color,
              count: people.length,
              children: people.map(({ link, member }) => ({
                ...memberNode(member, sub.id),
                id: `m-${member.id}-nucleo-${nucleo.id}`,
                roleLabel: [
                  link.is_leader ? 'Liderança do núcleo' : '',
                  primaryRole(member) ? ROLE_LABELS[primaryRole(member)!] : 'Sem cargo',
                  member.is_pilot ? 'Piloto' : '',
                  member.is_system_admin ? 'Administrador (selo técnico)' : '',
                  link.is_primary ? 'núcleo principal' : '',
                ].filter(Boolean).join(' · '),
              })),
            };
          })
        : [];
      const inNucleo = new Set(
        nucleoMembers.map((link) => link.user_id));
      const semNucleo = isGestao && nucleoNodes.length
        ? rest.filter((m) => !inNucleo.has(m.id))
        : rest;
      return {
        id: `sub-${sub.id}`,
        label: sub.name,
        kind: 'subsistema' as const,
        subsystemId: sub.id,
        color: sub.color,
        count: inSub.length,
        children: [
          ...(leader
            ? [{
              ...memberNode(leader, sub.id),
              roleLabel: [
                primaryRole(leader) ? ROLE_LABELS[primaryRole(leader)!] : 'Sem cargo',
                leader.is_pilot ? 'Piloto' : '',
                leader.is_system_admin ? 'Administrador (selo técnico)' : '',
                'liderança do subsistema',
                leader.primary_subsystem_id === sub.id ? 'principal' : '',
              ].filter(Boolean).join(' · '),
            }]
            : []),
          ...nucleoNodes,
          ...semNucleo.map((m) => memberNode(m, sub.id)),
        ],
      };
    });

  const semSubsistema = active.filter(
    (m) => m.subsystem_ids.length === 0
      && !['orientador', 'capitania', 'vice-capitania', 'gerente']
        .includes(primaryRole(m) ?? ''),
  ).sort(byName);

  const group = (id: string, label: string, people: Member[]): OrgNode => ({
    id, label, kind: 'grupo', count: people.length,
    children: people.map((m) => memberNode(m)),
  });

  return {
    id: 'raiz',
    label: 'CalangoTec Baja',
    kind: 'raiz',
    count: active.length,
    children: [
      group('capitania', 'Capitania', capitania),
      group('vice-capitania', 'Vice-capitania', viceCapitania),
      group('gerentes', 'Gerentes', gerentes),
      {
        id: 'subsistemas', label: 'Subsistemas', kind: 'grupo' as const,
        count: subsystemNodes.reduce((acc, n) => acc + (n.count ?? 0), 0),
        children: subsystemNodes,
      },
      group('orientadores', 'Orientadores', orientadores),
      ...(semSubsistema.length
        ? [group('sem-subsistema', 'Sem subsistema', semSubsistema)]
        : []),
    ].filter((n) => (n.count ?? 0) > 0 || n.id === 'subsistemas'),
  };
}

// ---------------------------------------------------------------------------
// Acesso por categoria: a própria pessoa sempre acessa os próprios dados;
// terceiros só com a permissão granular da categoria. Administrador NÃO
// recebe saúde/emergência por ser administrador (lib/permissions.ts).
// ---------------------------------------------------------------------------

export const CATEGORY_PERMISSIONS: Record<
  Exclude<SensitiveCategory, 'exportacao'>,
  { view: Permission; edit: Permission }
> = {
  dados_pessoais: { view: 'members.view_personal_data', edit: 'members.edit_personal_data' },
  saude: { view: 'members.view_health_data', edit: 'members.edit_health_data' },
  emergencia: { view: 'members.view_emergency_contacts', edit: 'members.edit_emergency_contacts' },
};

export function canAccessCategory(
  permissions: Set<Permission>,
  category: Exclude<SensitiveCategory, 'exportacao'>,
  isSelf: boolean,
  mode: 'view' | 'edit',
): boolean {
  if (isSelf) return true;
  return permissions.has(CATEGORY_PERMISSIONS[category][mode]);
}

/** Patch que a própria pessoa pode aplicar no perfil institucional sem
 *  elevar privilégio: cargo/subsistema/situação/e-mail de autenticação são
 *  removidos (institucional só com members.manage). */
export const SELF_EDITABLE_MEMBER_FIELDS = [
  'full_name', 'display_name', 'photo_url', 'course', 'skills',
] as const;

export function sanitizeSelfMemberPatch(
  patch: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of SELF_EDITABLE_MEMBER_FIELDS) {
    if (key in patch) out[key] = patch[key];
  }
  // Desativar a própria conta continua permitido (Configurações).
  if (patch.status === 'arquivado') out.status = 'arquivado';
  return out;
}

// ---------------------------------------------------------------------------
// Carteirinha: código de verificação determinístico SEM dado sensível
// (deriva só do id interno + temporada). QR não é gerado: sem biblioteca
// leve no projeto, um QR desenhado à mão seria falso — a carteirinha leva
// o código e a declaração de documento interno não oficial.
// ---------------------------------------------------------------------------

export function verificationCode(memberId: string, seasonName = ''): string {
  let hash = 0;
  const input = `${memberId}|${seasonName}`;
  for (let i = 0; i < input.length; i++) {
    hash = ((hash << 5) - hash + input.charCodeAt(i)) | 0;
  }
  const body = Math.abs(hash).toString(36).toUpperCase().padStart(6, '0').slice(-6);
  return `CT-${body.slice(0, 3)}-${body.slice(3)}`;
}

export function internalId(memberId: string): string {
  return memberId.replace(/[^a-z0-9]/gi, '').slice(-8).toUpperCase() || memberId;
}

/** Dados do modo emergência: SOMENTE o necessário, nada além. */
export function emergencyCardData(
  member: Member,
  health: MemberHealthData | undefined,
  contacts: MemberEmergencyContact[],
) {
  const primary = [...contacts].sort(
    (a, b) => Number(b.is_primary) - Number(a.is_primary) || a.sort_order - b.sort_order,
  )[0];
  return {
    name: displayName(member),
    photo_url: member.photo_url,
    blood_type: bloodTypeLabel(health?.blood_type),
    blood_note: 'Tipo sanguíneo autodeclarado, não validado clinicamente.',
    allergies: allergyLabel(health),
    emergency_contact: primary
      ? { name: primary.name, phone: primary.phone, relationship: primary.relationship }
      : null,
    last_updated_at: health?.updated_at ?? member.updated_at ?? member.created_at,
  };
}

// ---------------------------------------------------------------------------
// CSV: leitura (aspas, ; ou ,) e escrita com escape. Sem biblioteca.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Importação: campos, modelo, validação e duplicidade. Linha duplicada
// (e-mail de autenticação ou CPF já existentes, ou repetidos no arquivo) é
// PULADA e reportada — nunca sobrescreve cadastro existente em silêncio.
// Campo sensível preenchido sem a permissão de edição da categoria é erro
// da linha, não importação parcial silenciosa.
// ---------------------------------------------------------------------------
