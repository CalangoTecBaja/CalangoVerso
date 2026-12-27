// Trajetória na equipe (0056): linha do tempo cadastrada pela
// própria pessoa, no lugar dos eventos do site que o perfil
// mostrava (cargo atribuído e removido a cada troca). O histórico
// do site continua gravado em member_history e audit_logs para
// auditoria; ele só sai do perfil.
//
// Marco: mês e ano, cargo ou função em texto livre curto,
// subsistema ou núcleo de Gestão (um dos dois, ou nenhum para
// marco da equipe inteira), descrição curta opcional e marca de
// marco atual, no máximo um por pessoa. Cadastro pela própria
// pessoa; Capitania e Vice-capitania corrigem com auditoria.
// Selo de administrador sozinho não edita trajetória alheia.

import { civilToday } from './format';
import { singleRoleOf, type MemberLike } from './hierarquia';
import { subsystemColor } from './schedule';
import {
  ROLE_LABELS, type GestaoNucleo, type MemberTrajectoryEntry,
  type NucleoMember, type Subsystem,
} from './types';

export const TRAJECTORY_MONTHS = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
] as const;

/** A equipe compete desde 2017: marco anterior a isso não é
 *  trajetória na CalangoTec. */
export const TRAJECTORY_MIN_YEAR = 2017;

export interface TrajectoryInput {
  month: number;
  year: number;
  role_label: string;
  subsystem_id?: string | null;
  nucleo_id?: string | null;
  description?: string | null;
  is_current: boolean;
}

/** "Abril 2025", como no exemplo de Marcelo. */
export function trajectoryDateLabel(month: number, year: number): string {
  const name = TRAJECTORY_MONTHS[month - 1];
  return name ? `${name} ${year}` : `${month}/${year}`;
}

/** Mesma validação das constraints e da RPC da 0056, para recusar
 *  na tela com a mesma regra do banco. Null é válido. */
export function validateTrajectoryInput(
  input: TrajectoryInput,
  now: Date = new Date(),
): string | null {
  if (!Number.isInteger(input.month) || input.month < 1 || input.month > 12) {
    return 'Escolha o mês do marco.';
  }
  if (!Number.isInteger(input.year) || input.year < TRAJECTORY_MIN_YEAR) {
    return `Ano a partir de ${TRAJECTORY_MIN_YEAR}, quando a equipe começou.`;
  }
  const [todayYear, todayMonth] = civilToday(now).split('-').map(Number);
  if (input.year > todayYear
    || (input.year === todayYear && input.month > todayMonth)) {
    return 'Marco no futuro não entra na trajetória. Cadastre quando acontecer.';
  }
  const role = input.role_label.trim();
  if (role.length < 2 || role.length > 80) {
    return 'Cargo ou função com 2 a 80 caracteres. Ex.: Trainee, Membro, Líder.';
  }
  if (input.subsystem_id && input.nucleo_id) {
    return 'Escolha subsistema ou núcleo de Gestão, um dos dois por marco.';
  }
  if ((input.description ?? '').trim().length > 280) {
    return 'Descrição curta, até 280 caracteres.';
  }
  return null;
}

/** Quem cadastra e corrige: a própria pessoa, Capitania e
 *  Vice-capitania. Espelho da RPC da 0056; selo sozinho não entra. */
export function canEditTrajectory(
  actor: (MemberLike & { id?: string }) | null | undefined,
  memberId: string,
): boolean {
  if (!actor?.id) return false;
  if (actor.id === memberId) return true;
  const role = singleRoleOf(actor);
  return role === 'capitania' || role === 'vice-capitania';
}

/** Ordem da linha do tempo: do começo da trajetória até o marco
 *  mais recente. Mesmo mês e ano desempata pela criação. */
export function sortTrajectory(
  entries: readonly MemberTrajectoryEntry[],
): MemberTrajectoryEntry[] {
  return [...entries].sort((a, b) => a.year - b.year
    || a.month - b.month
    || a.created_at.localeCompare(b.created_at)
    || a.id.localeCompare(b.id));
}

/** Cor de cada núcleo de Gestão na linha do tempo. Núcleo não tem
 *  cor cadastrada no banco; a paleta vive aqui, por slug e nome,
 *  para o marco de núcleo ter cor própria como o de subsistema. */
export const NUCLEO_COLORS: Record<string, string> = {
  'recursos-humanos': '#38BDF8',
  'patrocinios-parcerias': '#F59E0B',
  'marketing-comunicacao-eventos': '#FB7185',
  'financeiro-compras-logistica': '#34D399',
  'planejamento-estrategico-gestao-projetos': '#FFCC00',
  'qualidade-processos-gestao-conhecimento': '#A78BFA',
};

const NUCLEO_COLOR_BY_NAME: Record<string, string> = {
  'Recursos Humanos': '#38BDF8',
  'Patrocínios e Parcerias': '#F59E0B',
  'Marketing, Comunicação e Eventos': '#FB7185',
  'Financeiro, Compras e Logística': '#34D399',
  'Planejamento Estratégico e Gestão de Projetos': '#FFCC00',
  'Qualidade, Processos e Gestão do Conhecimento': '#A78BFA',
};

/** Gestão é o subsistema amarelo da equipe. */
export const TRAJECTORY_TEAM_COLOR = '#FFCC00';

export function nucleoColor(
  nucleo: Pick<GestaoNucleo, 'slug' | 'name'> | null | undefined,
): string {
  if (!nucleo) return TRAJECTORY_TEAM_COLOR;
  return NUCLEO_COLORS[nucleo.slug]
    ?? NUCLEO_COLOR_BY_NAME[nucleo.name]
    ?? TRAJECTORY_TEAM_COLOR;
}

/** Cor do marco: subsistema pela cor dele, núcleo pela paleta
 *  acima, marco da equipe inteira no amarelo da marca. */
export function trajectoryEntryColor(
  entry: Pick<MemberTrajectoryEntry, 'subsystem_id' | 'nucleo_id'>,
  subsystems: readonly Subsystem[],
  nucleos: readonly GestaoNucleo[],
): string {
  if (entry.nucleo_id) {
    return nucleoColor(nucleos.find((n) => n.id === entry.nucleo_id));
  }
  if (entry.subsystem_id) {
    return subsystemColor(
      subsystems.find((s) => s.id === entry.subsystem_id) ?? null);
  }
  return TRAJECTORY_TEAM_COLOR;
}

/** Nome do contexto do marco: subsistema, núcleo ou equipe. */
export function trajectoryContextLabel(
  entry: Pick<MemberTrajectoryEntry, 'subsystem_id' | 'nucleo_id'>,
  subsystems: readonly Subsystem[],
  nucleos: readonly GestaoNucleo[],
): string {
  if (entry.nucleo_id) {
    return nucleos.find((n) => n.id === entry.nucleo_id)?.name
      ?? 'Núcleo de Gestão';
  }
  if (entry.subsystem_id) {
    return subsystems.find((s) => s.id === entry.subsystem_id)?.name
      ?? 'Subsistema';
  }
  return 'Equipe inteira';
}

export interface TrajectorySuggestion extends TrajectoryInput {
  /** Frase da sugestão, para a pessoa conferir antes de confirmar. */
  summary: string;
}

/**
 * Sugestão de marco a partir do cargo e do vínculo atuais, sem
 * gravar nada: a pessoa confirma no formulário. Núcleo liderado
 * ou principal vence o subsistema quando a pessoa é de Gestão,
 * porque é ali que o cargo dela se exerce. Sem cargo, sem
 * sugestão. Marco igual já cadastrado também não sugere de novo.
 */
export function suggestTrajectoryEntry(input: {
  member: MemberLike & {
    id: string;
    primary_subsystem_id?: string | null;
    subsystem_ids?: readonly string[] | null;
    primary_nucleo_id?: string | null;
  };
  subsystems: readonly Subsystem[];
  nucleos: readonly GestaoNucleo[];
  nucleoMembers: readonly NucleoMember[];
  existing: readonly MemberTrajectoryEntry[];
  now?: Date;
}): TrajectorySuggestion | null {
  const role = singleRoleOf(input.member);
  if (!role) return null;
  const [year, month] = civilToday(input.now).split('-').map(Number);

  const links = input.nucleoMembers.filter(
    (link) => link.user_id === input.member.id);
  const ledLink = links.find((link) => link.is_leader);
  const primaryLink = links.find((link) => link.is_primary)
    ?? (input.member.primary_nucleo_id
      ? { nucleo_id: input.member.primary_nucleo_id, is_leader: false }
      : undefined);
  const nucleoLink = ledLink ?? primaryLink;
  const nucleo = nucleoLink
    ? input.nucleos.find((n) => n.id === nucleoLink.nucleo_id)
    : undefined;

  const primarySubsystemId = input.member.primary_subsystem_id
    ?? input.member.subsystem_ids?.[0] ?? null;
  const subsystem = primarySubsystemId
    ? input.subsystems.find((s) => s.id === primarySubsystemId)
    : undefined;
  const inGestao = subsystem?.slug === 'gestao'
    || subsystem?.name === 'Gestão';

  let roleLabel: string = ROLE_LABELS[role];
  let subsystemId: string | null = null;
  let nucleoId: string | null = null;
  if (nucleo && (inGestao || ledLink)) {
    nucleoId = nucleo.id;
    if (ledLink && role === 'lider_subsistema') {
      roleLabel = 'Líder do núcleo de Gestão';
    }
  } else if (subsystem) {
    subsystemId = subsystem.id;
  }

  const suggestion: TrajectoryInput = {
    month,
    year,
    role_label: roleLabel,
    subsystem_id: subsystemId,
    nucleo_id: nucleoId,
    description: null,
    is_current: true,
  };
  const duplicate = input.existing.some((entry) => entry.month === month
    && entry.year === year
    && entry.role_label.trim().toLowerCase()
      === roleLabel.trim().toLowerCase()
    && (entry.subsystem_id ?? null) === subsystemId
    && (entry.nucleo_id ?? null) === nucleoId);
  if (duplicate) return null;

  const context = trajectoryContextLabel(
    suggestion, input.subsystems, input.nucleos);
  return {
    ...suggestion,
    summary: `${trajectoryDateLabel(month, year)}: ${roleLabel}`
      + (context === 'Equipe inteira' ? '' : `, ${context}`),
  };
}
