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
// Organograma em faixas (O1 a O3): comando uma vez no topo, um cartão
// por subsistema com liderança e membros do subsistema principal, Gestão
// com núcleos dentro do cartão e bloco final de quem está sem
// subsistema. Vínculo secundário é texto curto na linha da pessoa e só
// vira linha cinza no outro cartão com o interruptor ligado. Contagem
// de cartão é de pessoas colocadas nele, para o total fechar com as
// pessoas ativas. Só dado institucional, nada sensível.
// ---------------------------------------------------------------------------

export interface OrgPerson {
  member: Member;
  /** Outros subsistemas de participação, sem o de colocação. */
  alsoIn: string[];
  /** Outros núcleos de Gestão, sem o de colocação. */
  alsoInNucleos: string[];
}

export interface OrgNucleo {
  nucleo: GestaoNucleo;
  leader: OrgPerson | null;
  people: OrgPerson[];
  count: number;
}

export interface OrgSubsystemCard {
  subsystem: Subsystem;
  gerentes: OrgPerson[];
  lideres: OrgPerson[];
  people: OrgPerson[];
  nucleos: OrgNucleo[];
  semNucleo: OrgPerson[];
  /** Quem participa sem ser principal, para o interruptor. */
  secondary: OrgPerson[];
  count: number;
}

export interface OrgChart {
  activeCount: number;
  capitania: OrgPerson[];
  viceCapitania: OrgPerson[];
  orientadores: OrgPerson[];
  cards: OrgSubsystemCard[];
  semSubsistema: OrgPerson[];
  nucleosSemLider: number;
}

export function buildOrgChart(
  members: Member[], subsystems: Subsystem[],
  gestaoNucleos: GestaoNucleo[] = [], nucleoMembers: NucleoMember[] = [],
): OrgChart {
  const active = members.filter((m) => m.status === 'ativo');
  const activeSubs = [...subsystems].filter((s) => s.is_active)
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'pt-BR'));
  const subById = new Map(activeSubs.map((s) => [s.id, s]));
  const nucleos = [...gestaoNucleos].filter((n) => n.is_active)
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'pt-BR'));
  const nucleoById = new Map(nucleos.map((n) => [n.id, n]));
  const byName = (a: Member, b: Member) =>
    displayName(a).localeCompare(displayName(b), 'pt-BR');
  const roleOrder = (m: Member) => {
    const role = primaryRole(m);
    return role ? ROLE_HIERARCHY.indexOf(role) : 99;
  };
  const byRoleThenName = (a: Member, b: Member) =>
    roleOrder(a) - roleOrder(b) || byName(a, b);

  // Colocação única: subsistema principal válido, ou o primeiro vínculo
  // ativo quando o principal não foi marcado. Comando e Orientador
  // ficam na faixa própria, fora dos cartões.
  const placementOf = (m: Member): string | null => {
    if (m.primary_subsystem_id && subById.has(m.primary_subsystem_id)) {
      return m.primary_subsystem_id;
    }
    return m.subsystem_ids.find((id) => subById.has(id)) ?? null;
  };
  const isCommandOrOrientador = (m: Member) =>
    ['capitania', 'vice-capitania', 'orientador'].includes(primaryRole(m) ?? '');

  const linksOf = (memberId: string) => nucleoMembers
    .filter((l) => l.user_id === memberId && nucleoById.has(l.nucleo_id))
    .sort((a, b) => (nucleoById.get(a.nucleo_id)?.sort_order ?? 0)
      - (nucleoById.get(b.nucleo_id)?.sort_order ?? 0));
  // Núcleo de colocação: o que a pessoa lidera vem primeiro, para a
  // liderança nunca sumir; depois o principal; depois o primeiro.
  const nucleoPlacementOf = (m: Member): string | null => {
    const links = linksOf(m.id);
    return links.find((l) => l.is_leader)?.nucleo_id
      ?? links.find((l) => l.is_primary)?.nucleo_id
      ?? links[0]?.nucleo_id
      ?? null;
  };

  const person = (m: Member): OrgPerson => {
    const placed = isCommandOrOrientador(m) ? null : placementOf(m);
    const alsoIds = [...new Set(m.subsystem_ids)]
      .filter((id) => subById.has(id) && id !== placed);
    const placedNucleo = nucleoPlacementOf(m);
    return {
      member: m,
      alsoIn: alsoIds.map((id) => subById.get(id)!.name),
      alsoInNucleos: linksOf(m.id)
        .filter((l) => l.nucleo_id !== placedNucleo)
        .map((l) => nucleoById.get(l.nucleo_id)!.name),
    };
  };
  const people = (list: Member[]) => [...list].sort(byRoleThenName).map(person);

  const cards: OrgSubsystemCard[] = activeSubs.map((sub) => {
    const placedHere = active.filter(
      (m) => !isCommandOrOrientador(m) && placementOf(m) === sub.id);
    const isGestao = sub.slug === 'gestao' || sub.name === 'Gestão';
    const gerentes = placedHere.filter((m) => primaryRole(m) === 'gerente');
    // Líder do cartão: cargo Líder colocado aqui, ou a pessoa apontada
    // em leader_id colocada aqui. Na Gestão, quem lidera núcleo fica
    // no bloco do núcleo, não na linha de liderança do cartão.
    // Na Gestão, Líder fica no bloco do núcleo principal, não na
    // linha do cartão: excluir só quem tinha liderança nomeada
    // deixava os núcleos com zero pessoas e vaga aberta.
    const lideres = placedHere.filter((m) => !gerentes.includes(m)
      && (primaryRole(m) === 'lider_subsistema' || sub.leader_id === m.id)
      && !isGestao);
    const rest = placedHere.filter(
      (m) => !gerentes.includes(m) && !lideres.includes(m));

    let nucleoBlocks: OrgNucleo[] = [];
    let semNucleo: Member[] = [];
    let listed = rest;
    if (isGestao && nucleos.length) {
      nucleoBlocks = nucleos.map((nucleo) => {
        const here = rest.filter((m) => nucleoPlacementOf(m) === nucleo.id);
        // Líder do núcleo: liderança nomeada ou cargo Líder com
        // este núcleo como principal, a mesma definição do NAAB.
        const leaderMember = here.find((m) => linksOf(m.id)
          .some((l) => l.nucleo_id === nucleo.id && (l.is_leader
            || (l.is_primary
              && primaryRole(m) === 'lider_subsistema')))) ?? null;
        const others = here.filter((m) => m.id !== leaderMember?.id);
        return {
          nucleo,
          leader: leaderMember ? person(leaderMember) : null,
          people: people(others),
          count: here.length,
        };
      });
      semNucleo = rest.filter((m) => nucleoPlacementOf(m) === null);
      listed = [];
    }

    const secondary = active.filter((m) => m.subsystem_ids.includes(sub.id)
      && (isCommandOrOrientador(m) || placementOf(m) !== sub.id));

    return {
      subsystem: sub,
      gerentes: people(gerentes),
      lideres: people(lideres),
      people: people(listed),
      nucleos: nucleoBlocks,
      semNucleo: people(semNucleo),
      secondary: people(secondary),
      count: placedHere.length,
    };
  });

  return {
    activeCount: active.length,
    capitania: people(active.filter((m) => primaryRole(m) === 'capitania')),
    viceCapitania: people(active.filter((m) => primaryRole(m) === 'vice-capitania')),
    orientadores: people(active.filter((m) => primaryRole(m) === 'orientador')),
    cards,
    semSubsistema: people(active.filter(
      (m) => !isCommandOrOrientador(m) && placementOf(m) === null)),
    nucleosSemLider: cards.reduce(
      (acc, card) => acc + card.nucleos.filter((n) => !n.leader).length, 0),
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
