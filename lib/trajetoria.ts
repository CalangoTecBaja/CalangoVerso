// Trajetória na equipe (0056): linha do tempo cadastrada pela
// própria pessoa, no lugar dos eventos do site que o perfil
// mostrava (cargo atribuído e removido a cada troca). O histórico
// do site continua gravado em member_history e audit_logs para
// auditoria; ele só sai do perfil.
//
// Marco: mês e ano, cargo escolhido da hierarquia (marco antigo
// em texto livre continua válido e editável) e Piloto como
// função separada combinável ao cargo (0059), subsistema técnico
// ou núcleo de Gestão
// (um dos dois, ou nenhum para marco da equipe inteira;
// Gerente de Gestão não tem núcleo), descrição curta opcional
// e marca de marco atual, no máximo um por pessoa. Cadastro
// pela própria pessoa; Capitania e Vice-capitania corrigem com
// auditoria. Selo de administrador sozinho não edita trajetória
// alheia. A linha do tempo mostra o atual no topo e desce até
// o primeiro marco.

import { civilToday } from './format';
import { singleRoleOf, type MemberLike } from './hierarquia';
import { subsystemColor } from './schedule';
import type {
  GestaoNucleo, MemberTrajectoryEntry, Subsystem,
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
  /** Função de Piloto neste marco, combinável a qualquer cargo:
   *  a pessoa continua Gerente e também é Piloto (0059). */
  is_pilot: boolean;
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
    return 'Cargo com 2 a 80 caracteres. Ex.: Trainee, Membro, Líder.';
  }
  if (typeof input.is_pilot !== 'boolean') {
    return 'Marque se neste marco a pessoa também era Piloto.';
  }
  if (input.subsystem_id && input.nucleo_id) {
    return 'Escolha subsistema ou núcleo de Gestão, um dos dois por marco.';
  }
  if ((input.description ?? '').trim().length > 280) {
    return 'Descrição curta, até 280 caracteres.';
  }
  return null;
}

/** Marco antigo gravado só como Piloto, de antes da 0059 separar
 *  cargo e função. Continua legível como está, sem cargo
 *  inventado: ao editar, a pessoa escolhe o cargo da época e a
 *  função Piloto segue marcada. */
export function isLegacyPilotOnly(
  entry: Pick<MemberTrajectoryEntry, 'role_label'>,
): boolean {
  return entry.role_label.trim().toLowerCase() === 'piloto';
}

/** A pessoa era Piloto neste marco: marca nova ou marco antigo
 *  só de Piloto, ainda sem a coluna preenchida na leitura. */
export function trajectoryIsPilot(
  entry: Pick<MemberTrajectoryEntry, 'role_label' | 'is_pilot'>,
): boolean {
  return Boolean(entry.is_pilot) || isLegacyPilotOnly(entry);
}

/** Selo Piloto ao lado do cargo: só quando há cargo de verdade
 *  para combinar. Marco antigo só de Piloto já diz Piloto no
 *  título, sem repetir em selo. */
export function trajectoryShowsPilotBadge(
  entry: Pick<MemberTrajectoryEntry, 'role_label' | 'is_pilot'>,
): boolean {
  return trajectoryIsPilot(entry) && !isLegacyPilotOnly(entry);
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

/** Ordem da linha do tempo: marco atual no topo e o primeiro
 *  marco embaixo, do mais recente para o mais antigo. Mesmo mês
 *  e ano desempata pela criação, a mais recente primeiro. */
export function sortTrajectory(
  entries: readonly MemberTrajectoryEntry[],
): MemberTrajectoryEntry[] {
  return [...entries].sort((a, b) =>
    Number(b.is_current) - Number(a.is_current)
    || b.year - a.year
    || b.month - a.month
    || b.created_at.localeCompare(a.created_at)
    || b.id.localeCompare(a.id));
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

/** Nome do contexto do marco: subsistema, Gestão antes do núcleo
 *  ou equipe inteira. */
export function trajectoryContextLabel(
  entry: Pick<MemberTrajectoryEntry, 'subsystem_id' | 'nucleo_id'>,
  subsystems: readonly Subsystem[],
  nucleos: readonly GestaoNucleo[],
): string {
  if (entry.nucleo_id) {
    const nucleo = nucleos.find((n) => n.id === entry.nucleo_id);
    return nucleo ? `Gestão · ${nucleo.name}` : 'Gestão';
  }
  if (entry.subsystem_id) {
    return subsystems.find((s) => s.id === entry.subsystem_id)?.name
      ?? 'Subsistema';
  }
  return 'Equipe inteira';
}

export type TrajectoryHeaderMark =
  | { kind: 'logo' }
  | { kind: 'subsystem'; slug: string; color: string }
  | { kind: 'dash' };

function normalizedTrajectoryRole(roleLabel: string): string {
  return roleLabel
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

/** Marca ao lado do mês: logotipo da equipe na Capitania, ícone
 *  do subsistema na cor dele quando há vínculo e traço de reserva
 *  para Vice-capitania, Orientador e marco sem subsistema. Núcleo
 *  usa o ícone e a cor de Gestão, sem cor própria do núcleo. */
export function trajectoryHeaderMark(
  entry: Pick<
    MemberTrajectoryEntry, 'role_label' | 'subsystem_id' | 'nucleo_id'
  >,
  subsystems: readonly Subsystem[],
): TrajectoryHeaderMark {
  if (normalizedTrajectoryRole(entry.role_label) === 'capitania') {
    return { kind: 'logo' };
  }
  if (entry.nucleo_id) {
    const gestao = subsystems.find(isGestaoSubsystem);
    return {
      kind: 'subsystem',
      slug: gestao?.slug ?? 'gestao',
      color: subsystemColor(
        gestao ?? { slug: 'gestao', color: TRAJECTORY_TEAM_COLOR }),
    };
  }
  if (entry.subsystem_id) {
    const subsystem = subsystems.find(
      (s) => s.id === entry.subsystem_id);
    if (subsystem) {
      return {
        kind: 'subsystem',
        slug: subsystem.slug,
        color: subsystemColor(subsystem),
      };
    }
  }
  return { kind: 'dash' };
}

/** Cargos selecionáveis no marco, na ordem da hierarquia.
 *  Piloto não está aqui: é função separada, marcada à parte e
 *  combinável a qualquer cargo (0059). Marco antigo gravado em
 *  texto livre fora desta lista, inclusive só Piloto, continua
 *  válido: o formulário o oferece como opção preservada ao
 *  editar. */
export const TRAJECTORY_ROLE_OPTIONS = [
  'Capitania', 'Vice-capitania', 'Gerente', 'Líder', 'Membro',
  'Trainee', 'Orientador',
] as const;

/** Área do formulário: '' é equipe inteira, 'gestao' é Gestão
 *  (com núcleo, salvo Gerente) e qualquer outro valor é o id
 *  de um subsistema técnico. */
export type TrajectoryArea = string;

export function isGestaoSubsystem(
  subsystem: Pick<Subsystem, 'slug' | 'name'> | null | undefined,
): boolean {
  return subsystem?.slug === 'gestao' || subsystem?.name === 'Gestão';
}

/** Área de um marco já gravado, para abrir a edição no recorte
 *  certo: núcleo ou subsistema Gestão abrem em Gestão. */
export function trajectoryAreaOf(
  entry: Pick<MemberTrajectoryEntry, 'subsystem_id' | 'nucleo_id'>,
  subsystems: readonly Subsystem[],
): TrajectoryArea {
  if (entry.nucleo_id) return 'gestao';
  if (!entry.subsystem_id) return '';
  const subsystem = subsystems.find((s) => s.id === entry.subsystem_id);
  return isGestaoSubsystem(subsystem) ? 'gestao' : entry.subsystem_id;
}

/** Gestão pede núcleo, exceto para Gerente, que comanda todos
 *  os núcleos e não pertence a um só. */
export function trajectoryNeedsNucleo(
  area: TrajectoryArea,
  roleLabel: string,
): boolean {
  return area === 'gestao' && roleLabel.trim() !== 'Gerente';
}

/** Vínculo gravado a partir da área e do cargo escolhidos:
 *  Gestão sem Gerente guarda o núcleo, Gerente de Gestão
 *  guarda o subsistema Gestão sem núcleo, subsistema técnico
 *  guarda ele mesmo e equipe inteira não guarda vínculo. */
export function applyTrajectoryArea(
  input: Pick<TrajectoryInput, 'nucleo_id'>,
  area: TrajectoryArea,
  roleLabel: string,
  gestaoSubsystemId: string | null,
): Pick<TrajectoryInput, 'subsystem_id' | 'nucleo_id'> {
  if (area === 'gestao') {
    return trajectoryNeedsNucleo(area, roleLabel)
      ? { subsystem_id: null, nucleo_id: input.nucleo_id ?? null }
      : { subsystem_id: gestaoSubsystemId, nucleo_id: null };
  }
  if (area) return { subsystem_id: area, nucleo_id: null };
  return { subsystem_id: null, nucleo_id: null };
}

/** Validação do formulário: a do banco mais a regra da Gestão,
 *  núcleo obrigatório para quem não é Gerente. */
export function validateTrajectoryForm(
  input: TrajectoryInput,
  area: TrajectoryArea,
  now: Date = new Date(),
): string | null {
  if (!input.role_label.trim()) {
    return 'Escolha o cargo do marco.';
  }
  const base = validateTrajectoryInput(input, now);
  if (base) return base;
  if (trajectoryNeedsNucleo(area, input.role_label)
    && !input.nucleo_id) {
    return 'Escolha o núcleo de Gestão deste marco.';
  }
  return null;
}
