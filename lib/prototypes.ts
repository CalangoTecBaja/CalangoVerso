import {
  competitionEvent, eventKeyForName, isCompetitionEventKey,
} from './provas-competicao';
import type {
  Competition,
  CompetitionAward,
  CompetitionEntry,
  CompetitionResult,
  Prototype,
  Season,
} from './types';

/**
 * Lógica pura de protótipos, participações, resultados e premiações
 * (CP1+CP2, migrations 0039/0040): ordenação dos carros, leitura de
 * resultado, indicadores de conquista, sugestões e coerência do
 * cadastro. Espelha lib/competitions.ts: sem navegador, sem Supabase,
 * sem inventar número. Sem resultado cadastrado, o indicador devolve
 * null para a tela declarar ausência em vez de mostrar zero.
 *
 * Valores de texto são exatamente os checks do banco (0039/0040),
 * texto PT com inicial maiúscula como prototypes.status.
 */
export const ENTRY_STATUSES = [
  'Inscrita',
  'Confirmada',
  'Competiu',
  'Não compareceu',
  'Desclassificada',
] as const;

export const RESULT_EVENT_KINDS = [
  'Estática',
  'Dinâmica',
  'Apresentação',
  'Inspeção',
  'Geral',
] as const;

export const RESULT_STATUSES = [
  'Pontuou',
  'Não pontuou',
  'Não participou',
  'Desclassificado',
] as const;

export const AWARD_TYPES = [
  'Troféu',
  'Medalha',
  'Certificado',
  'Menção',
  'Prêmio',
  'Outro',
] as const;

/**
 * Catálogo fixo das sete provas, na ordem definida por Marcelo.
 * A fonte da verdade é lib/provas-competicao.ts (chave, equivalências
 * e agrupamento); aqui ficam só os nomes, para compatibilidade.
 */
export const EVENT_SUGGESTIONS = [
  'Aceleração',
  'Velocidade máxima',
  'Tração',
  'Manobrabilidade',
  'Suspensão',
  'Super Prime',
  'Enduro',
] as const;

/** Bucket privado da capa do protótipo (0039). */
export const PROTOTYPE_COVER_BUCKET = 'prototipos';
/** Bucket privado da foto de premiação (0005, prefixo da 0039). */
export const AWARD_PHOTO_BUCKET = 'competicoes';

/**
 * Caminho da capa no bucket `prototipos`: a policy de escrita exige o
 * prefixo do próprio protótipo (`<prototype_id>/...`).
 */
export function prototypeCoverPath(prototypeId: string, extension: string): string {
  const ext = extension.replace(/^\./, '').toLowerCase() || 'webp';
  return `${prototypeId}/capa.${ext}`;
}

/**
 * Caminho da foto de premiação no bucket `competicoes`: a policy de
 * escrita exige o prefixo reservado `premiacoes/<competition_id>/`.
 * O nome do arquivo é saneado para não escapar do prefixo.
 */
export function awardPhotoPath(competitionId: string, fileName: string): string {
  const safe = fileName.split(/[\\/]/).pop()?.trim() || 'premiacao.webp';
  return `premiacoes/${competitionId}/${safe}`;
}

function timeKey(iso?: string | null): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? null : t;
}

/** Descendente com ausência por último; nunca inventa data. */
function descNullsLast(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return b - a;
}

/** Ascendente com ausência por último. */
function ascNullsLast(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
}

/**
 * Ordenação declarada dos protótipos: temporada mais recente primeiro,
 * dentro dela início mais recente, depois cadastro mais recente, nome
 * como desempate. Sem temporada (ou temporada desconhecida) por
 * último, ainda ordenado por início, cadastro e nome. Não muta a
 * lista recebida.
 */
export function sortPrototypes(prototypes: Prototype[], seasons: Season[]): Prototype[] {
  const yearBySeason = new Map(seasons.map((s) => [s.id, s.year]));
  const yearOf = (p: Prototype): number | null =>
    p.season_id ? yearBySeason.get(p.season_id) ?? null : null;
  return [...prototypes].sort((a, b) =>
    descNullsLast(yearOf(a), yearOf(b))
    || descNullsLast(timeKey(a.started_at), timeKey(b.started_at))
    || descNullsLast(timeKey(a.created_at), timeKey(b.created_at))
    || a.name.localeCompare(b.name, 'pt-BR'));
}

/**
 * Protótipo sugerido para uma competição: o carro da temporada do ano
 * da competição (mais recente pela ordenação declarada); sem ano ou
 * sem carro daquele ano, o carro da temporada atual; sem nenhum,
 * undefined. Sugestão, nunca trava: participação é muitos-para-muitos.
 */
export function suggestedPrototypeForCompetition(
  prototypes: Prototype[],
  seasons: Season[],
  competition: Pick<Competition, 'starts_at' | 'ends_at'>,
): Prototype | undefined {
  const ordered = sortPrototypes(prototypes, seasons);
  const when = timeKey(competition.starts_at) ?? timeKey(competition.ends_at);
  if (when !== null) {
    const year = new Date(when).getFullYear();
    const seasonIds = new Set(seasons.filter((s) => s.year === year).map((s) => s.id));
    const ofYear = ordered.find((p) => p.season_id && seasonIds.has(p.season_id));
    if (ofYear) return ofYear;
  }
  const current = seasons.find((s) => s.is_current);
  if (current) return ordered.find((p) => p.season_id === current.id);
  return undefined;
}

/** Participações de um protótipo, competição mais recente primeiro. */
export function entriesForPrototype(
  entries: CompetitionEntry[],
  prototypeId: string,
  competitions: Competition[] = [],
): CompetitionEntry[] {
  return sortEntriesByCompetitionDate(
    entries.filter((e) => e.prototype_id === prototypeId), competitions);
}

/** Participações de uma competição, na ordem de cadastro. */
export function entriesForCompetition(
  entries: CompetitionEntry[],
  competitionId: string,
): CompetitionEntry[] {
  return entries
    .filter((e) => e.competition_id === competitionId)
    .sort((a, b) => ascNullsLast(timeKey(a.created_at), timeKey(b.created_at))
      || a.id.localeCompare(b.id));
}

/** Mais recente primeiro pela data da competição; sem data por último. */
export function sortEntriesByCompetitionDate(
  entries: CompetitionEntry[],
  competitions: Competition[],
): CompetitionEntry[] {
  const dateByCompetition = new Map(
    competitions.map((c) => [c.id, timeKey(c.starts_at) ?? timeKey(c.ends_at)]));
  return [...entries].sort((a, b) =>
    descNullsLast(
      dateByCompetition.get(a.competition_id) ?? null,
      dateByCompetition.get(b.competition_id) ?? null)
    || descNullsLast(timeKey(a.created_at), timeKey(b.created_at))
    || a.id.localeCompare(b.id));
}

/** "5º de 32", "5º" sem total de equipes, null sem colocação. */
export function formatOverallPosition(
  entry: Pick<CompetitionEntry, 'overall_position' | 'teams_count'>,
): string | null {
  const position = entry.overall_position;
  if (position === null || position === undefined || position <= 0) return null;
  return entry.teams_count && entry.teams_count > 0
    ? `${position}º de ${entry.teams_count}`
    : `${position}º`;
}

/** Pontuação oficial em pt-BR ("1.234,5"); null sem pontuação. */
export function formatTotalPoints(
  entry: Pick<CompetitionEntry, 'total_points'>,
): string | null {
  const points = entry.total_points;
  if (points === null || points === undefined) return null;
  return points.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
}

export interface AchievementsSummary {
  /** Participações cadastradas no recorte (equipe ou um protótipo). */
  entriesCount: number;
  /** Participações com status Competiu. */
  disputedCount: number;
  /** Melhor colocação geral entre as disputadas; null sem resultado. */
  bestPosition: number | null;
  /** Total de premiações; null quando nenhuma cadastrada. */
  awardsCount: number | null;
}

/**
 * Indicadores de conquista de um recorte de participações (a equipe
 * toda ou um protótipo, filtrando antes). Só dado cadastrado: melhor
 * colocação ignora quem não competiu, e ausência devolve null em vez
 * de zero como conquista.
 */
export function achievementsSummary(
  entries: CompetitionEntry[],
  awards: CompetitionAward[],
): AchievementsSummary {
  const entryIds = new Set(entries.map((e) => e.id));
  const disputed = entries.filter((e) => e.status === 'Competiu');
  const positions = disputed
    .map((e) => e.overall_position)
    .filter((p): p is number => p !== null && p !== undefined && p > 0);
  const awardsInScope = awards.filter((a) => entryIds.has(a.entry_id)).length;
  return {
    entriesCount: entries.length,
    disputedCount: disputed.length,
    bestPosition: positions.length ? Math.min(...positions) : null,
    awardsCount: awardsInScope > 0 ? awardsInScope : null,
  };
}

export interface CoherenceReport {
  /** Impede salvar: o banco também recusa (checks da 0039/0040). */
  errors: string[];
  /** Salva, mas a tela cobra conferência de quem cadastra. */
  warnings: string[];
}

/**
 * Coerência da participação. Erro é o que o banco recusa; aviso é
 * divergência possível no mundo real (carro reaproveitado em outra
 * temporada, resultado ainda não publicado) que não trava o cadastro.
 */
export function validateEntryCoherence(
  entry: Partial<CompetitionEntry>,
  context: { competitionYear?: number | null; seasonYear?: number | null } = {},
): CoherenceReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!entry.competition_id) errors.push('Escolha a competição da participação.');
  if (!entry.prototype_id) errors.push('Escolha o protótipo da participação.');
  if (entry.status && !(ENTRY_STATUSES as readonly string[]).includes(entry.status)) {
    errors.push(`Status de participação desconhecido: ${entry.status}.`);
  }
  if (entry.overall_position != null && entry.overall_position <= 0) {
    errors.push('Colocação geral precisa ser maior que zero.');
  }
  if (entry.teams_count != null && entry.teams_count <= 0) {
    errors.push('Total de equipes precisa ser maior que zero.');
  }
  if (entry.total_points != null && entry.total_points < 0) {
    errors.push('Pontuação total não pode ser negativa.');
  }
  if (entry.overall_position != null && entry.teams_count != null
      && entry.overall_position > entry.teams_count) {
    errors.push('Colocação geral maior que o total de equipes da etapa.');
  }
  const hasResult = entry.overall_position != null || entry.total_points != null;
  if (hasResult && entry.status && entry.status !== 'Competiu') {
    warnings.push('Colocação ou pontuação cadastrada com status diferente de Competiu. Confira o status.');
  }
  if (entry.status === 'Competiu' && entry.overall_position == null) {
    warnings.push('Participação marcada como Competiu sem colocação geral. Cadastre quando o resultado oficial sair.');
  }
  if (context.competitionYear != null && context.seasonYear != null
      && context.competitionYear !== context.seasonYear) {
    warnings.push(
      `Ano da competição (${context.competitionYear}) diferente do ano da temporada do protótipo (${context.seasonYear}). Carro reaproveitado é válido; confira se é o carro certo.`);
  }
  return { errors, warnings };
}

/** Coerência do resultado por prova (checks da 0040 + avisos). */
export function validateResultCoherence(
  result: Partial<CompetitionResult>,
): CoherenceReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!result.event_name?.trim()) errors.push('Informe o nome da prova.');
  if (result.event_key != null && !isCompetitionEventKey(result.event_key)) {
    errors.push(`Prova fora do catálogo das sete: ${result.event_key}.`);
  }
  if (isCompetitionEventKey(result.event_key)
      && result.event_name?.trim()
      && eventKeyForName(result.event_name) !== result.event_key) {
    errors.push(
      `Nome da prova diferente do catálogo: use ${competitionEvent(result.event_key).name}.`);
  }
  if (result.event_kind
      && !(RESULT_EVENT_KINDS as readonly string[]).includes(result.event_kind)) {
    errors.push(`Tipo de prova desconhecido: ${result.event_kind}.`);
  }
  if (result.status && !(RESULT_STATUSES as readonly string[]).includes(result.status)) {
    errors.push(`Status de resultado desconhecido: ${result.status}.`);
  }
  if (result.position != null && result.position <= 0) {
    errors.push('Colocação na prova precisa ser maior que zero.');
  }
  if (result.points != null && result.points < 0) {
    errors.push('Pontos da prova não podem ser negativos.');
  }
  if (result.status === 'Pontuou' && result.position == null && result.points == null) {
    warnings.push('Prova marcada como Pontuou sem colocação nem pontos. Cadastre o resultado oficial quando sair.');
  }
  if (result.status && result.status !== 'Pontuou'
      && (result.position != null || (result.points != null && result.points > 0))) {
    warnings.push('Colocação ou pontos cadastrados com status diferente de Pontuou. Confira o status da prova.');
  }
  return { errors, warnings };
}

/** Coerência da premiação (checks da 0040 + avisos). */
export function validateAwardCoherence(
  award: Partial<CompetitionAward>,
): CoherenceReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!award.title?.trim()) errors.push('Informe o título da premiação como anunciado.');
  if (award.award_type
      && !(AWARD_TYPES as readonly string[]).includes(award.award_type)) {
    errors.push(`Tipo de premiação desconhecido: ${award.award_type}.`);
  }
  if (award.position != null && award.position <= 0) {
    errors.push('Colocação da premiação precisa ser maior que zero.');
  }
  if (!award.photo_path) {
    warnings.push('Premiação sem foto do troféu ou certificado. A foto é o que mostra a conquista depois.');
  }
  return { errors, warnings };
}
