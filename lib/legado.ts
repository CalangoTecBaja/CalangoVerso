// PT2 restante + CP3 (2026-12-25): legado calculado do cadastro.
//
// O conteúdo de competições e protótipos já foi cadastrado
// manualmente. Esta lógica não cadastra de novo nem sobrescreve dado
// manual: ela sugere fonte oficial só onde falta, deriva linha do
// tempo e conquistas dos registros existentes, define o checklist de
// box reutilizável e prepara importações guiadas com revisão humana.
// Sem registro, devolve ausência declarada, nunca número inventado.

import { civilDateOf, fmtNumber } from './format';
import {
  bestByEvent, bestOverall, competitionEvent, eventKeyForName,
  eventKeyOfResult, foldEventName, type CompetitionEventKey,
  type EventBest, type OverallBest,
} from './provas-competicao';
import type {
  CalendarEvent, Competition, CompetitionAward, CompetitionChecklistItem,
  CompetitionEntry, CompetitionResult, Prototype, Season, Task,
} from './types';

export function foldText(value: string): string {
  return value.toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export interface OfficialResultSource {
  year: number;
  scope: 'Nacional' | 'Regional';
  url: string | null;
  label: string;
  pending?: string;
}

const RESULTS_BASE = 'https://resultados.bajasaebrasil.net';

/**
 * Fontes levantadas no site antigo de Powertrain. 2018 estava fora do
 * ar na análise e Nordeste 2025 não tinha link: os dois entram como
 * pendência declarada, não como link fingido.
 */
export const OFFICIAL_RESULT_SOURCES: OfficialResultSource[] = [
  ...[2018, 2019, 2020, 2022, 2023, 2024].map((year) => ({
    year,
    scope: 'Nacional' as const,
    url: `${RESULTS_BASE}/${String(year).slice(2)}BR/`,
    label: `Resultados oficiais Baja SAE Brasil ${year}`,
    pending: year === 2018
      ? 'Servidor fora do ar na análise do acervo. Conferir antes de tratar como fonte viva.'
      : undefined,
  })),
  {
    year: 2025, scope: 'Nacional', url: `${RESULTS_BASE}/`,
    label: 'Resultados oficiais Baja SAE Brasil 2025',
  },
  ...[2018, 2019, 2020, 2022, 2023, 2024].map((year) => ({
    year,
    scope: 'Regional' as const,
    url: `${RESULTS_BASE}/${String(year).slice(2)}NE/`,
    label: `Resultados oficiais Baja SAE Nordeste ${year}`,
    pending: year === 2018
      ? 'Servidor fora do ar na análise do acervo. Conferir antes de tratar como fonte viva.'
      : undefined,
  })),
  {
    year: 2025, scope: 'Regional', url: null,
    label: 'Resultados oficiais Baja SAE Nordeste 2025',
    pending: 'Sem link no site antigo. Fonte a extrair e registrar manualmente.',
  },
];

export function competitionYear(
  competition: Pick<Competition, 'starts_at' | 'ends_at' | 'name'>,
): number | null {
  const civil = civilDateOf(competition.starts_at)
    ?? civilDateOf(competition.ends_at);
  if (civil) return Number(civil.slice(0, 4));
  const match = competition.name.match(/\b(20\d{2})\b/);
  return match ? Number(match[1]) : null;
}

export function competitionScope(
  competition: Pick<Competition, 'name' | 'location' | 'notes'>,
): 'Nacional' | 'Regional' | null {
  const text = foldText(
    `${competition.name} ${competition.location ?? ''} ${competition.notes ?? ''}`);
  if (/nordeste|regional/.test(text)) return 'Regional';
  if (/nacional|brasil/.test(text)) return 'Nacional';
  return null;
}

export interface CompetitionGroup {
  key: string;
  label: string;
}

function titleWords(value: string): string {
  return value.split(/\s+/).filter(Boolean).map((word) => {
    const folded = foldText(word);
    if (['de', 'do', 'da', 'dos', 'das', 'e'].includes(folded)) return folded;
    return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
  }).join(' ');
}

/**
 * Tipo de competição para agrupar conquistas, derivado do cadastro.
 * Etapa Nordeste e Nacional são os grupos naturais; outra etapa
 * nomeada no cadastro ganha tabela própria com o nome dela, e tipo
 * fora desses padrões agrupa pelo nome da série sem edição nem ano,
 * sem lista fixa inventada. Nome sem pista nenhuma cai em tipo não
 * identificado, declarado em vez de fingido como nacional.
 */
export function competitionGroup(
  competition: Pick<Competition, 'name' | 'location' | 'notes'>,
): CompetitionGroup {
  const name = competition.name ?? '';
  const foldedName = foldText(name);
  if (/\bnordeste\b/.test(foldedName)) {
    return { key: 'etapa-nordeste', label: 'Etapa Nordeste' };
  }
  if (/\bnacional\b/.test(foldedName)) {
    return { key: 'nacional', label: 'Nacional' };
  }
  const stage = name.match(
    /\betapa\s+([A-Za-zÀ-ÖØ-öø-ÿ]+(?:-[A-Za-zÀ-ÖØ-öø-ÿ]+)?(?:\s+(?:de|do|da|dos|das)\s+[A-Za-zÀ-ÖØ-öø-ÿ]+)?)/i);
  if (stage && !/^(powered|by)$/i.test(stage[1])) {
    const label = `Etapa ${titleWords(stage[1])}`;
    return { key: foldText(label).replace(/[^a-z0-9]+/g, '-'), label };
  }
  if (/\bregional\b/.test(foldedName)) {
    return { key: 'regional', label: 'Regional' };
  }
  if (/\bbrasil\b/.test(foldedName)) {
    return { key: 'nacional', label: 'Nacional' };
  }
  const scope = competitionScope(competition);
  if (scope === 'Regional') return { key: 'regional', label: 'Regional' };
  if (scope === 'Nacional') return { key: 'nacional', label: 'Nacional' };
  const series = name
    .replace(/\bpowered\s+by\b.*$/i, '')
    .replace(/\b\d+\s*[ªº°]\b/g, '')
    .replace(/\b20\d{2}\b/g, '')
    .replace(/\bcompetição\b/gi, '')
    .replace(/[\s\-\u2013\u2014|:·/]+$/g, '')
    .replace(/^[\s\-\u2013\u2014|:·/]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const generic = new Set([
    'baja', 'sae', 'competicao', 'etapa', 'campeonato', 'prova',
  ]);
  const meaningful = foldText(series).split(/[^a-z0-9]+/)
    .filter((word) => word && !generic.has(word));
  if (!series || meaningful.length === 0) {
    return { key: 'sem-tipo', label: 'Tipo não identificado' };
  }
  return {
    key: foldText(series).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
    label: series,
  };
}

export interface BestPositionsGroup {
  group: CompetitionGroup;
  entries: CompetitionEntry[];
  /** Competições distintas do grupo com participação no recorte. */
  competitionCount: number;
  /** Participações disputadas (status Competiu) no grupo. */
  disputedCount: number;
  overall: OverallBest;
  byEvent: EventBest[];
}

const GROUP_ORDER: Record<string, number> = {
  'etapa-nordeste': 0, nacional: 1, regional: 2, 'sem-tipo': 99,
};

/**
 * Conquistas por prova em tabelas separadas por tipo de competição:
 * cada grupo calcula melhor geral e melhor de cada uma das sete
 * provas só com as participações dele, sem misturar Nordeste com
 * Nacional. Grupo só aparece com participação cadastrada no recorte.
 */
export function bestPositionsByCompetitionGroup(input: {
  competitions: Competition[];
  entries: CompetitionEntry[];
  results: CompetitionResult[];
}): BestPositionsGroup[] {
  const competitionById = new Map(
    input.competitions.map((c) => [c.id, c]));
  const grouped = new Map<string, {
    group: CompetitionGroup;
    entries: CompetitionEntry[];
    competitionIds: Set<string>;
  }>();
  for (const entry of input.entries) {
    const competition = competitionById.get(entry.competition_id);
    const group = competition
      ? competitionGroup(competition)
      : { key: 'sem-competicao', label: 'Competição não identificada' };
    const row = grouped.get(group.key) ?? {
      group, entries: [], competitionIds: new Set<string>(),
    };
    row.entries.push(entry);
    row.competitionIds.add(entry.competition_id);
    grouped.set(group.key, row);
  }
  return [...grouped.values()]
    .map((row) => {
      const entryIds = new Set(row.entries.map((e) => e.id));
      return {
        group: row.group,
        entries: row.entries,
        competitionCount: row.competitionIds.size,
        disputedCount: row.entries
          .filter((e) => e.status === 'Competiu').length,
        overall: bestOverall(row.entries),
        byEvent: bestByEvent(
          row.entries,
          input.results.filter((r) => entryIds.has(r.entry_id))),
      };
    })
    .sort((a, b) =>
      (GROUP_ORDER[a.group.key] ?? 50) - (GROUP_ORDER[b.group.key] ?? 50)
      || a.group.label.localeCompare(b.group.label, 'pt-BR'));
}

/** Fonte sugerida para uma competição cadastrada, ou null sem pista. */
export function suggestedOfficialSource(
  competition: Competition,
): OfficialResultSource | null {
  const year = competitionYear(competition);
  const scope = competitionScope(competition);
  if (!year || !scope) return null;
  return OFFICIAL_RESULT_SOURCES.find(
    (source) => source.year === year && source.scope === scope) ?? null;
}

export interface SourceSuggestion {
  competition: Competition;
  source: OfficialResultSource;
  /** true quando já há fonte manual: nunca sobrescrever. */
  alreadyLinked: boolean;
}

/**
 * Reconciliação de fontes sem duplicar cadastro: lista só competições
 * antigas reconhecíveis, marcando as que já têm fonte manual. Aplicar
 * é ação humana e só preenche campo vazio.
 */
export function sourceSuggestions(
  competitions: Competition[],
): SourceSuggestion[] {
  return competitions
    .map((competition) => {
      const source = suggestedOfficialSource(competition);
      return source ? {
        competition,
        source,
        alreadyLinked: Boolean(competition.source_url?.trim()),
      } : null;
    })
    .filter((row): row is SourceSuggestion => row !== null)
    .sort((a, b) => a.source.year - b.source.year
      || a.source.scope.localeCompare(b.source.scope));
}

/** Patch seguro de fonte: null quando já existe dado manual. */
export function sourcePatchIfEmpty(
  competition: Competition,
  source: Pick<OfficialResultSource, 'url' | 'label'>,
): { source_url: string; source_label: string } | null {
  if (competition.source_url?.trim() || !source.url) return null;
  return { source_url: source.url, source_label: source.label };
}

export interface LegacyTimelineYear {
  year: number;
  prototypes: Prototype[];
  competitions: Competition[];
  entries: CompetitionEntry[];
  awards: CompetitionAward[];
  bestPosition: number | null;
}

/**
 * Linha do tempo desde 2017 derivada do cadastro. Ano sem registro
 * não aparece como fato; a tela declara o recorte cadastrado.
 */
export function legacyTimeline(input: {
  seasons: Season[];
  prototypes: Prototype[];
  competitions: Competition[];
  entries: CompetitionEntry[];
  awards: CompetitionAward[];
  sinceYear?: number;
}): LegacyTimelineYear[] {
  const since = input.sinceYear ?? 2017;
  const years = new Map<number, LegacyTimelineYear>();
  const ensure = (year: number) => {
    if (!years.has(year)) {
      years.set(year, {
        year, prototypes: [], competitions: [], entries: [],
        awards: [], bestPosition: null,
      });
    }
    return years.get(year)!;
  };
  const seasonYear = new Map(input.seasons.map((s) => [s.id, s.year]));
  for (const prototype of input.prototypes) {
    const year = prototype.season_id
      ? seasonYear.get(prototype.season_id)
      : prototype.started_at
        ? Number(civilDateOf(prototype.started_at)?.slice(0, 4)) || undefined
        : undefined;
    if (year && year >= since && !Number.isNaN(year)) {
      ensure(year).prototypes.push(prototype);
    }
  }
  const competitionById = new Map(input.competitions.map((c) => [c.id, c]));
  for (const competition of input.competitions) {
    const year = competitionYear(competition);
    if (year && year >= since) ensure(year).competitions.push(competition);
  }
  const entryYear = new Map<string, number>();
  for (const entry of input.entries) {
    const competition = competitionById.get(entry.competition_id);
    const year = competition ? competitionYear(competition) : null;
    if (!year || year < since) continue;
    entryYear.set(entry.id, year);
    const row = ensure(year);
    row.entries.push(entry);
    if (entry.status === 'Competiu' && entry.overall_position) {
      row.bestPosition = row.bestPosition === null
        ? entry.overall_position
        : Math.min(row.bestPosition, entry.overall_position);
    }
  }
  for (const award of input.awards) {
    const year = entryYear.get(award.entry_id);
    if (year) ensure(year).awards.push(award);
  }
  return [...years.values()].sort((a, b) => a.year - b.year);
}

export interface LegacyAchievements {
  disputed: number;
  bestPosition: number | null;
  bestEntry: CompetitionEntry | null;
  podiums: number;
  awards: number;
  awardsWithPhoto: number;
  results: number;
  prototypesWithHistory: number;
  firstYear: number | null;
  lastYear: number | null;
}

/** Painel de conquistas calculado só do cadastro existente. */
export function legacyAchievements(input: {
  competitions: Competition[];
  entries: CompetitionEntry[];
  results: CompetitionResult[];
  awards: CompetitionAward[];
}): LegacyAchievements {
  const disputed = input.entries.filter((e) => e.status === 'Competiu');
  const positioned = disputed.filter((e) => e.overall_position);
  const bestEntry = positioned.length
    ? [...positioned].sort(
      (a, b) => (a.overall_position ?? 999) - (b.overall_position ?? 999))[0]
    : null;
  const years = input.competitions
    .map(competitionYear)
    .filter((year): year is number => year !== null);
  return {
    disputed: disputed.length,
    bestPosition: bestEntry?.overall_position ?? null,
    bestEntry,
    podiums: positioned.filter((e) => (e.overall_position ?? 99) <= 3).length,
    awards: input.awards.length,
    awardsWithPhoto: input.awards.filter((a) => a.photo_path).length,
    results: input.results.length,
    prototypesWithHistory: new Set(input.entries.map((e) => e.prototype_id)).size,
    firstYear: years.length ? Math.min(...years) : null,
    lastYear: years.length ? Math.max(...years) : null,
  };
}

export interface BoxChecklistTemplateItem {
  template_key: string;
  title: string;
  category: string;
  sort_order: number;
}

/**
 * Checklist de box reutilizável, a partir de testes e manutenção.
 * Aplicar em um evento cria itens daquele evento; repetir não duplica
 * pelo template_key. Itens são roteiro operacional, não resultado.
 */
export const BOX_CHECKLIST_TEMPLATE: BoxChecklistTemplateItem[] = [
  ['documentacao', 'Documentos da equipe, inscrição e credenciais conferidos', 'Administração'],
  ['inspecao', 'Carro pronto para inspeção técnica, com correções registradas', 'Inspeção'],
  ['freios', 'Freios testados: pedal, linhas, vazamento e distância', 'Testes'],
  ['direcao-suspensao', 'Direção e suspensão conferidas: folga, alinhamento e fixações', 'Testes'],
  ['powertrain', 'Motor, CVT, correia, diferenciais e cardan inspecionados', 'Manutenção'],
  ['eletrica', 'Bateria, chicote, interruptores e telemetria testados', 'Testes'],
  ['estrutura', 'Gaiola, cinto, assento e proteções do piloto conferidos', 'Segurança'],
  ['combustivel', 'Tanque, mangueiras, filtro e vedação conferidos', 'Manutenção'],
  ['ferramentas', 'Ferramentas, torquímetro e peças de reposição no box', 'Box'],
  ['pneus', 'Pneus, rodas, calibragem e porcas conferidos', 'Box'],
  ['piloto', 'Piloto com EPI, briefing e comunicação combinados', 'Segurança'],
  ['pos-prova', 'Pós-prova: danos, vazamentos, folgas e lições registradas', 'Manutenção'],
].map(([template_key, title, category], sort_order) => ({
  template_key, title, category, sort_order,
}));

/** Itens do modelo ainda ausentes neste evento. */
export function missingBoxChecklistItems(
  existing: CompetitionChecklistItem[],
): BoxChecklistTemplateItem[] {
  const keys = new Set(existing.map((item) => item.template_key).filter(Boolean));
  const titles = new Set(existing.map((item) => foldText(item.title)));
  return BOX_CHECKLIST_TEMPLATE.filter(
    (item) => !keys.has(item.template_key)
      && !titles.has(foldText(item.title)));
}

export function checklistProgress(items: CompetitionChecklistItem[]): {
  done: number; total: number; percent: number | null;
} {
  const total = items.length;
  const done = items.filter((item) => item.is_done).length;
  return { done, total, percent: total ? Math.round((done / total) * 100) : null };
}

// ---------------------------------------------------------------------------
// Importações guiadas: colar linhas, revisar prévia, gravar só o escolhido.
// Nada entra sem revisão humana e duplicidade é marcada antes de gravar.
// ---------------------------------------------------------------------------

function splitDelimitedLine(line: string): string[] {
  const delimiter = line.includes('\t') ? '\t'
    : line.includes(';') ? ';' : ',';
  return line.split(delimiter).map((cell) => cell.trim());
}

function parseNumber(raw: string): number | null {
  const text = raw.trim().replace(/\./g, '').replace(',', '.');
  if (!text) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

export interface GuidedResultRow {
  event_name: string;
  event_key: CompetitionEventKey | null;
  event_kind: string;
  position: number | null;
  points: number | null;
  measure: string | null;
  measure_value: number | null;
  measure_unit: string | null;
  status: string;
  duplicate: boolean;
  error: string | null;
}

/**
 * Prévia dos gráficos do subsistema como resultado por prova.
 * Formato por linha: prova; tipo; colocação; pontos; valor; unidade.
 * A extração logada continua pendência: aqui entra só o que a pessoa
 * colou depois de conferir a planilha.
 */
export function parseGuidedResults(
  text: string,
  existing: CompetitionResult[],
): GuidedResultRow[] {
  // Uma linha do catálogo por prova e participação: prova já
  // cadastrada é duplicada na importação, mesmo com número diferente.
  const existingKeys = new Set(existing
    .map((r) => eventKeyOfResult(r))
    .filter((key): key is CompetitionEventKey => key !== null));
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    .filter((line) => !/^prova\b/i.test(foldText(line)))
    .map((line) => {
      const cells = splitDelimitedLine(line);
      const [event_name = '', event_kind = 'Dinâmica', position = '',
        points = '', measureValue = '', measureUnit = ''] = cells;
      const parsedPosition = parseNumber(position);
      const parsedPoints = parseNumber(points);
      const value = parseNumber(measureValue);
      const unit = measureUnit || null;
      const measure = value !== null
        ? `${fmtNumber(value)}${unit ? ` ${unit}` : ''}`
        : measureValue || null;
      const event_key = eventKeyForName(event_name);
      const row: GuidedResultRow = {
        event_name: event_key
          ? competitionEvent(event_key).name : event_name,
        event_key,
        event_kind: event_kind || 'Dinâmica',
        position: parsedPosition === null ? null : Math.trunc(parsedPosition),
        points: parsedPoints,
        measure,
        measure_value: value,
        measure_unit: unit,
        status: parsedPosition !== null || parsedPoints !== null
          ? 'Pontuou' : 'Não pontuou',
        duplicate: false,
        error: null,
      };
      row.duplicate = event_key !== null && existingKeys.has(event_key);
      if (!row.event_name) row.error = 'Prova sem nome.';
      if (row.event_name && !event_key) {
        row.error = foldEventName(row.event_name) === 'geral'
          || foldEventName(row.event_name) === 'classificacao geral'
          ? 'Geral é a colocação geral da participação, não uma prova. Cadastre na participação.'
          : 'Prova fora do catálogo das sete. Confira o nome: Aceleração, Velocidade máxima, Tração, Manobrabilidade, Suspensão, Super Prime e Enduro.';
      }
      if (row.position !== null && row.position < 1) {
        row.error = 'Colocação precisa ser maior que zero.';
      }
      if (row.points !== null && row.points < 0) {
        row.error = 'Pontos não podem ser negativos.';
      }
      return row;
    });
}

export const POWERTRAIN_CHART_EVENTS = [
  'Aceleração', 'Velocidade máxima', 'Tração', 'Enduro',
] as const;

export interface GuidedTaskRow {
  title: string;
  due_at: string | null;
  priority: Task['priority'];
  duplicate: boolean;
  error: string | null;
}

function parseDateCell(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  const br = text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const iso = br ? `${br[3]}-${br[2]}-${br[1]}` : text;
  const date = new Date(`${iso}T12:00:00`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Cronograma colado vira prévia de tarefas do subsistema. */
export function parseGuidedTasks(
  text: string,
  existing: Task[],
  subsystemId: string,
): GuidedTaskRow[] {
  const existingTitles = new Set(existing
    .filter((task) => task.subsystem_id === subsystemId)
    .map((task) => foldText(task.title)));
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    .filter((line) => !/^(atividade|tarefa|titulo)(\s*[;\t,]|\s*$)/i.test(foldText(line)))
    .map((line) => {
      const cells = splitDelimitedLine(line);
      const title = cells[0] ?? '';
      const dueRaw = cells.find((cell) =>
        /^\d{4}-\d{2}-\d{2}$/.test(cell) || /^\d{2}\/\d{2}\/\d{4}$/.test(cell)) ?? '';
      const priorityText = foldText(cells.join(' '));
      const priority: Task['priority'] = /critica/.test(priorityText)
        ? 'critica' : /alta/.test(priorityText) ? 'alta'
          : /baixa/.test(priorityText) ? 'baixa' : 'media';
      return {
        title,
        due_at: parseDateCell(dueRaw),
        priority,
        duplicate: existingTitles.has(foldText(title)),
        error: title ? null : 'Tarefa sem título.',
      };
    });
}

export interface GuidedEventRow {
  title: string;
  starts_at: string | null;
  ends_at: string | null;
  duplicate: boolean;
  error: string | null;
}

/** Disponibilidade e reuniões coladas viram prévia de calendário. */
export function parseGuidedEvents(
  text: string,
  existing: CalendarEvent[],
  subsystemId: string,
): GuidedEventRow[] {
  const existingKeys = new Set(existing
    .filter((event) => event.subsystem_id === subsystemId)
    .map((event) => foldText(`${event.title}|${event.starts_at.slice(0, 10)}`)));
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    .filter((line) => !/^(reuniao|evento|titulo)(\s*[;\t,]|\s*$)/i.test(foldText(line)))
    .map((line) => {
      const cells = splitDelimitedLine(line);
      const title = cells[0] ?? '';
      const dates = cells
        .map(parseDateCell)
        .filter((date): date is string => Boolean(date));
      const starts_at = dates[0] ?? null;
      const ends_at = dates[1] ?? starts_at;
      return {
        title,
        starts_at,
        ends_at,
        duplicate: starts_at
          ? existingKeys.has(foldText(`${title}|${starts_at.slice(0, 10)}`))
          : false,
        error: !title ? 'Evento sem título.'
          : !starts_at ? 'Evento sem data reconhecida. Use AAAA-MM-DD ou DD/MM/AAAA.'
            : null,
      };
    });
}
