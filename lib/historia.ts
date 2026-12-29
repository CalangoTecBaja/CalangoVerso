// R3 + R4 (2026-12-26): navegação e história utilizável das abas
// Protótipos e Competições. Lógica pura derivada do cadastro: URL
// direta, filtros, fila de completude, comparação, evolução por
// prova, exportação sem dado sensível e progresso do resultado ao
// vivo. Ausência continua declarada, nunca vira zero inventado.

import { competitionTiming } from './competitions';
import {
  competitionScope, competitionYear, foldText, legacyAchievements,
  sourceSuggestions,
} from './legado';
import {
  bestByEvent, bestOverall, groupEntryResults,
  type CompetitionEventKey,
} from './provas-competicao';
import { seasonLabel } from './seasons';
import type {
  Competition, CompetitionAward, CompetitionChecklistItem,
  CompetitionEntry, CompetitionParticipant, CompetitionResult,
  Prototype, PrototypePhoto, Season,
} from './types';

export const COMPETITION_PARTICIPANT_ROLES = [
  'Capitania', 'Piloto', 'Box', 'Mecânica', 'Eletrônica',
  'Estratégia', 'Comunicação', 'Apoio', 'Outro',
] as const;

export function prototypeHref(id: string): string {
  return `/prototipos?carro=${encodeURIComponent(id)}`;
}

export function competitionHref(id: string): string {
  return `/competicoes?etapa=${encodeURIComponent(id)}`;
}

export interface PrototypeFilters {
  query: string;
  seasonId: string;
  status: string;
}

export function filterPrototypes(
  prototypes: Prototype[],
  seasons: Season[],
  filters: PrototypeFilters,
): Prototype[] {
  const query = foldText(filters.query.trim());
  const seasonById = new Map(seasons.map((season) => [season.id, season]));
  return prototypes.filter((prototype) => {
    if (filters.seasonId && prototype.season_id !== filters.seasonId) {
      return false;
    }
    if (filters.status && prototype.status !== filters.status) return false;
    if (!query) return true;
    const season = prototype.season_id
      ? seasonById.get(prototype.season_id) : undefined;
    return foldText([
      prototype.name, prototype.status, prototype.description ?? '',
      season ? seasonLabel(season) : '',
      prototype.started_at?.slice(0, 4) ?? '',
    ].join(' ')).includes(query);
  });
}

export interface CompetitionFilters {
  query: string;
  year: string;
  scope: string;
  prototypeId: string;
}

export function filterCompetitions(
  competitions: Competition[],
  entries: CompetitionEntry[],
  prototypes: Prototype[],
  filters: CompetitionFilters,
): Competition[] {
  const query = foldText(filters.query.trim());
  const prototypeById = new Map(prototypes.map((p) => [p.id, p]));
  return competitions.filter((competition) => {
    const year = competitionYear(competition);
    if (filters.year && String(year ?? '') !== filters.year) return false;
    if (filters.scope && competitionScope(competition) !== filters.scope) {
      return false;
    }
    const linked = entries.filter(
      (entry) => entry.competition_id === competition.id);
    if (filters.prototypeId
      && !linked.some((entry) => entry.prototype_id === filters.prototypeId)) {
      return false;
    }
    if (!query) return true;
    return foldText([
      competition.name, competition.location ?? '', competition.status,
      year ? String(year) : '', competitionScope(competition) ?? '',
      ...linked.map((entry) =>
        prototypeById.get(entry.prototype_id)?.name ?? ''),
    ].join(' ')).includes(query);
  });
}

/**
 * Título curto da etapa para a linha do histórico: apresentação
 * derivada do nome cadastrado, sem renomear nada no banco. O nome
 * completo continua no detalhe e no título acessível. Padrão que
 * não casa volta inteiro.
 */
export function competitionShortTitle(name: string): string {
  let title = name.trim().replace(/\s+/g, ' ');
  title = title.replace(
    /^(\d+\s*[ªº°])\s+competi[cç][aã]o\s+/i, '$1 ');
  title = title.replace(/\s*[-\u2013\u2014]\s*powered\s+by\s+.+$/i, '');
  title = title.replace(/\s*[-\u2013\u2014]\s*ford\s+motor\s+company\s*$/i, '');
  title = title.replace(
    /\s*[-\u2013\u2014]\s*etapa\s+([A-Za-zÀ-ÖØ-öø-ÿ]+(?:\s+(?:de|do|da|dos|das)\s+[A-Za-zÀ-ÖØ-öø-ÿ]+)?)\s*$/i,
    ', $1');
  if (/^\d+\s*[ªº°]/.test(title)) {
    title = title.replace(/\s+20\d{2}\s*$/, '');
  }
  return title || name;
}

export interface LegacyQueueItem {
  id: string;
  kind: 'carro' | 'etapa' | 'participacao' | 'premiacao';
  /** Dono da pendência, para ela morar na linha certa do bloco único. */
  competitionId?: string;
  prototypeId?: string;
  entryId?: string;
  awardId?: string;
  title: string;
  detail: string;
  href: string;
  action: string;
  priority: number;
  /**
   * CE2: reconciliação de fontes mora nesta fila. Quando há fonte
   * oficial conhecida a ligar, o item carrega o destino para o botão
   * aplicar só em campo vazio, sem sobrescrever cadastro manual.
   */
  sourceAction?: { competitionId: string; url: string; label: string };
}

export interface LegacyQueueInput {
  prototypes: Prototype[];
  competitions: Competition[];
  entries: CompetitionEntry[];
  results: CompetitionResult[];
  awards: CompetitionAward[];
  photos: PrototypePhoto[];
  participants: CompetitionParticipant[];
  checklists: CompetitionChecklistItem[];
  now?: Date;
}

/**
 * Fila finita do levantamento do legado. Cada item leva ao painel
 * certo para corrigir. Etapa futura pede preparação; etapa passada
 * pede resultado, fonte, provas, foto e participantes.
 */
export function legacyCompletenessQueue(
  input: LegacyQueueInput,
): LegacyQueueItem[] {
  const items: LegacyQueueItem[] = [];
  const push = (item: LegacyQueueItem) => items.push(item);
  const suggestionByCompetition = new Map(
    sourceSuggestions(input.competitions)
      .filter((row) => !row.alreadyLinked)
      .map((row) => [row.competition.id, row.source]));

  for (const prototype of input.prototypes) {
    const href = prototypeHref(prototype.id);
    if (!prototype.cover_photo_path) {
      push({
        id: `carro-capa-${prototype.id}`, kind: 'carro',
        title: prototype.name, detail: 'Sem foto de capa.', prototypeId: prototype.id,
        href, action: 'Enviar capa', priority: 40,
      });
    }
    const missingSpecs = [
      !prototype.traction ? 'tração' : null,
      !prototype.engine ? 'motor' : null,
      !prototype.weight_kg ? 'peso' : null,
      !prototype.dimensions ? 'dimensões' : null,
    ].filter(Boolean);
    if (missingSpecs.length) {
      push({
        id: `carro-ficha-${prototype.id}`, kind: 'carro',
        title: prototype.name,
        detail: `Especificações faltando: ${missingSpecs.join(', ')}.`, prototypeId: prototype.id,
        href, action: 'Completar ficha', priority: 50,
      });
    }
    if (!input.photos.some((photo) => photo.prototype_id === prototype.id)) {
      push({
        id: `carro-galeria-${prototype.id}`, kind: 'carro',
        title: prototype.name, detail: 'Sem foto na galeria.', prototypeId: prototype.id,
        href, action: 'Adicionar foto', priority: 60,
      });
    }
    if (!input.entries.some((entry) => entry.prototype_id === prototype.id)) {
      push({
        id: `carro-etapa-${prototype.id}`, kind: 'carro',
        title: prototype.name, detail: 'Sem competição ligada.', prototypeId: prototype.id,
        href, action: 'Ligar competição', priority: 30,
      });
    }
  }

  for (const competition of input.competitions) {
    const href = competitionHref(competition.id);
    const timing = competitionTiming(competition, input.now);
    const entries = input.entries.filter(
      (entry) => entry.competition_id === competition.id);
    if (!entries.length) {
      push({
        id: `etapa-carro-${competition.id}`, kind: 'etapa',
        title: competition.name, detail: 'Sem carro ligado.', competitionId: competition.id,
        href, action: 'Ligar carro',
        priority: timing === 'passada' ? 20 : 10,
      });
    }
    if (timing === 'sem-data') {
      push({
        id: `etapa-data-${competition.id}`, kind: 'etapa',
        title: competition.name, competitionId: competition.id,
        detail: 'Sem data definida. Cadastre a data oficial.',
        href, action: 'Abrir etapa', priority: 28,
      });
    }
    // Status manual que briga com a data vira pendência aqui, em vez
    // de dois selos lado a lado na lista e no painel.
    const divergentStatus = (timing === 'passada'
      && ['Planejada', 'Inscrita', 'Em preparação', 'Competindo']
        .includes(competition.status))
      || (timing === 'futura' && competition.status === 'Encerrada');
    if (divergentStatus) {
      push({
        id: `etapa-status-${competition.id}`, kind: 'etapa',
        title: competition.name, competitionId: competition.id,
        detail: `Status "${competition.status}" diverge da data da etapa.`,
        href, action: 'Abrir etapa', priority: 32,
      });
    }
    if (!competition.source_url?.trim()
      && (timing === 'passada' || suggestionByCompetition.has(competition.id))) {
      const source = suggestionByCompetition.get(competition.id);
      if (source?.url) {
        push({
          id: `etapa-fonte-${competition.id}`, kind: 'etapa',
          title: competition.name, competitionId: competition.id,
          detail: `Fonte oficial a ligar: ${source.label}.`
            + ' Aplicar só preenche fonte vazia.'
            + (source.pending ? ` ${source.pending}` : ''),
          href, action: 'Ligar fonte', priority: 35,
          sourceAction: {
            competitionId: competition.id,
            url: source.url, label: source.label,
          },
        });
      } else {
        push({
          id: `etapa-fonte-${competition.id}`, kind: 'etapa',
          title: competition.name, competitionId: competition.id,
          detail: source?.pending
            ?? 'Sem fonte oficial do resultado.',
          href, action: 'Registrar fonte', priority: 35,
        });
      }
    }
    if (!input.participants.some(
      (participant) => participant.competition_id === competition.id)) {
      push({
        id: `etapa-pessoas-${competition.id}`, kind: 'etapa',
        title: competition.name, competitionId: competition.id,
        detail: timing === 'passada'
          ? 'Sem participantes registrados.'
          : 'Equipe da etapa ainda não registrada.',
        href, action: 'Registrar participantes',
        priority: timing === 'passada' ? 55 : 25,
      });
    }
    if (timing !== 'passada') {
      const checklist = input.checklists.filter(
        (item) => item.competition_id === competition.id);
      if (!checklist.length) {
        push({
          id: `etapa-box-${competition.id}`, kind: 'etapa',
          title: competition.name, detail: 'Sem checklist de box.', competitionId: competition.id,
          href, action: 'Aplicar checklist', priority: 15,
        });
      } else if (checklist.some((item) => !item.is_done)) {
        const done = checklist.filter((item) => item.is_done).length;
        push({
          id: `etapa-box-aberto-${competition.id}`, kind: 'etapa',
          title: competition.name, competitionId: competition.id,
          detail: `Checklist de box em ${done} de ${checklist.length}.`,
          href, action: 'Continuar checklist', priority: 18,
        });
      }
    }

    for (const entry of entries) {
      const prototype = input.prototypes.find(
        (item) => item.id === entry.prototype_id);
      const label = prototype
        ? `${competition.name} · ${prototype.name}` : competition.name;
      if (timing === 'passada' && entry.status === 'Competiu'
        && !entry.overall_position) {
        push({
          id: `participacao-geral-${entry.id}`, kind: 'participacao',
          title: label, detail: 'Colocação geral não cadastrada.',
          competitionId: competition.id, entryId: entry.id,
          href, action: 'Preencher geral', priority: 5,
        });
      }
      if (timing === 'passada' && entry.status === 'Competiu') {
        const grouped = groupEntryResults(input.results.filter(
          (result) => result.entry_id === entry.id));
        const missing = grouped.catalog
          .filter((row) => !row.result?.position)
          .map((row) => row.event.name);
        if (missing.length) {
          push({
            id: `participacao-provas-${entry.id}`, kind: 'participacao',
            title: label, competitionId: competition.id, entryId: entry.id,
            detail: `Colocação faltando em ${missing.join(', ')}.`,
            href, action: 'Preencher provas', priority: 12,
          });
        }
      }
      for (const award of input.awards.filter(
        (item) => item.entry_id === entry.id && !item.photo_path)) {
        push({
          id: `premiacao-foto-${award.id}`, kind: 'premiacao',
          title: award.title, competitionId: competition.id,
          entryId: entry.id, awardId: award.id,
          detail: `Premiação de ${label} sem foto.`,
          href, action: 'Enviar foto', priority: 45,
        });
      }
    }
  }

  return items.sort((a, b) => a.priority - b.priority
    || a.title.localeCompare(b.title, 'pt-BR')
    || a.detail.localeCompare(b.detail, 'pt-BR'));
}

export interface PrototypeComparisonSide {
  prototype: Prototype;
  seasonLabel: string;
  entries: number;
  disputed: number;
  bestOverall: number | null;
  podiums: number;
  awards: number;
  bestByEvent: { name: string; position: number | null }[];
}

export function comparePrototypes(
  left: Prototype,
  right: Prototype,
  input: {
    seasons: Season[];
    entries: CompetitionEntry[];
    results: CompetitionResult[];
    awards: CompetitionAward[];
  },
): [PrototypeComparisonSide, PrototypeComparisonSide] {
  const side = (prototype: Prototype): PrototypeComparisonSide => {
    const entries = input.entries.filter(
      (entry) => entry.prototype_id === prototype.id);
    const entryIds = new Set(entries.map((entry) => entry.id));
    const results = input.results.filter(
      (result) => entryIds.has(result.entry_id));
    const overall = bestOverall(entries);
    const season = input.seasons.find(
      (item) => item.id === prototype.season_id);
    return {
      prototype,
      seasonLabel: season ? seasonLabel(season) : 'Não informada',
      entries: entries.length,
      disputed: entries.filter((entry) => entry.status === 'Competiu').length,
      bestOverall: overall.bestPosition,
      podiums: overall.podiums,
      awards: input.awards.filter(
        (award) => entryIds.has(award.entry_id)).length,
      bestByEvent: bestByEvent(entries, results).map((row) => ({
        name: row.event.name, position: row.bestPosition,
      })),
    };
  };
  return [side(left), side(right)];
}

export interface EventEvolutionPoint {
  competitionId: string;
  competitionName: string;
  year: number | null;
  prototypeName: string;
  position: number | null;
  points: number | null;
  measure: string | null;
  /** Positivo: melhorou em relação à etapa anterior com colocação. */
  delta: number | null;
}

export interface EventEvolution {
  key: CompetitionEventKey;
  name: string;
  points: EventEvolutionPoint[];
}

/** Evolução cronológica de cada prova, geral fora da série. */
export function eventEvolution(input: {
  competitions: Competition[];
  prototypes: Prototype[];
  entries: CompetitionEntry[];
  results: CompetitionResult[];
  prototypeId?: string;
}): EventEvolution[] {
  const competitionById = new Map(
    input.competitions.map((competition) => [competition.id, competition]));
  const prototypeById = new Map(
    input.prototypes.map((prototype) => [prototype.id, prototype]));
  const entries = input.entries
    .filter((entry) => entry.status === 'Competiu'
      && (!input.prototypeId || entry.prototype_id === input.prototypeId))
    .sort((a, b) => {
      const ca = competitionById.get(a.competition_id);
      const cb = competitionById.get(b.competition_id);
      return (ca?.starts_at ?? ca?.ends_at ?? '')
        .localeCompare(cb?.starts_at ?? cb?.ends_at ?? '');
    });
  const grouped = new Map(entries.map((entry) => [
    entry.id,
    groupEntryResults(input.results.filter(
      (result) => result.entry_id === entry.id)).catalog,
  ]));
  return groupEntryResults([]).catalog.map(({ event }, index) => {
    let previousPosition: number | null = null;
    const points = entries.map((entry) => {
      const competition = competitionById.get(entry.competition_id);
      const result = grouped.get(entry.id)?.[index]?.result;
      const position = result?.position ?? null;
      const delta = position !== null && previousPosition !== null
        ? previousPosition - position : null;
      if (position !== null) previousPosition = position;
      return {
        competitionId: entry.competition_id,
        competitionName: competition?.name ?? 'Competição não encontrada',
        year: competition ? competitionYear(competition) : null,
        prototypeName: prototypeById.get(entry.prototype_id)?.name
          ?? 'Protótipo não encontrado',
        position,
        points: result?.points ?? null,
        measure: result?.measure ?? null,
        delta,
      };
    }).filter((point) => point.position !== null
      || point.points !== null || point.measure);
    return { key: event.key, name: event.name, points };
  });
}

export interface SponsorshipExport {
  title: string;
  subtitle: string;
  facts: { label: string; value: string }[];
  history: {
    competition: string;
    year: number | null;
    prototype: string;
    overall: string;
    events: string;
    awards: string;
    sourceUrl: string | null;
  }[];
  specs: { label: string; value: string }[];
}

/**
 * Modelo imprimível para patrocínio. Só história esportiva e ficha
 * do carro: sem participantes, observações internas, contato ou
 * qualquer categoria sensível de membro.
 */
export function sponsorshipExport(input: {
  prototype?: Prototype | null;
  seasons: Season[];
  prototypes: Prototype[];
  competitions: Competition[];
  entries: CompetitionEntry[];
  results: CompetitionResult[];
  awards: CompetitionAward[];
}): SponsorshipExport {
  const entries = input.prototype
    ? input.entries.filter(
      (entry) => entry.prototype_id === input.prototype?.id)
    : input.entries;
  const entryIds = new Set(entries.map((entry) => entry.id));
  const results = input.results.filter(
    (result) => entryIds.has(result.entry_id));
  const awards = input.awards.filter(
    (award) => entryIds.has(award.entry_id));
  const achievements = legacyAchievements({
    competitions: input.competitions, entries, results, awards,
  });
  const season = input.prototype
    ? input.seasons.find((item) => item.id === input.prototype?.season_id)
    : undefined;
  const history = [...entries]
    .sort((a, b) => {
      const ca = input.competitions.find((c) => c.id === a.competition_id);
      const cb = input.competitions.find((c) => c.id === b.competition_id);
      return (cb?.starts_at ?? cb?.ends_at ?? '')
        .localeCompare(ca?.starts_at ?? ca?.ends_at ?? '');
    })
    .map((entry) => {
      const competition = input.competitions.find(
        (item) => item.id === entry.competition_id);
      const prototype = input.prototypes.find(
        (item) => item.id === entry.prototype_id);
      const events = groupEntryResults(results.filter(
        (result) => result.entry_id === entry.id)).catalog
        .filter((row) => row.result?.position)
        .map((row) => `${row.event.name} ${row.result?.position}º`)
        .join(' · ');
      return {
        competition: competition?.name ?? 'Competição não encontrada',
        year: competition ? competitionYear(competition) : null,
        prototype: prototype?.name ?? 'Protótipo não encontrado',
        overall: entry.overall_position
          ? `${entry.overall_position}º${entry.teams_count ? ` de ${entry.teams_count}` : ''}`
          : 'Sem colocação geral cadastrada',
        events: events || 'Sem colocação por prova cadastrada',
        awards: awards.filter((award) => award.entry_id === entry.id)
          .map((award) => award.title).join(' · ')
          || 'Sem premiação cadastrada',
        sourceUrl: entry.source_url || competition?.source_url || null,
      };
    });
  return {
    title: input.prototype
      ? input.prototype.name : 'CalangoTec Baja: conquistas da equipe',
    subtitle: input.prototype
      ? [season ? seasonLabel(season) : null,
        input.prototype.status].filter(Boolean).join(' · ')
      : 'Histórico calculado do cadastro da equipe',
    facts: [
      {
        label: 'Competições disputadas',
        value: achievements.disputed
          ? String(achievements.disputed) : 'Sem registro',
      },
      {
        label: 'Melhor colocação geral',
        value: achievements.bestPosition
          ? `${achievements.bestPosition}º` : 'Sem registro',
      },
      {
        label: 'Pódios na geral',
        value: achievements.podiums
          ? String(achievements.podiums) : 'Sem registro',
      },
      {
        label: 'Premiações',
        value: achievements.awards
          ? String(achievements.awards) : 'Sem registro',
      },
      ...bestByEvent(entries, results).map((row) => ({
        label: `Melhor em ${row.event.name}`,
        value: row.bestPosition ? `${row.bestPosition}º` : 'Sem registro',
      })),
    ],
    history,
    specs: input.prototype ? [
      { label: 'Tração', value: input.prototype.traction || 'Não cadastrada' },
      { label: 'Motor', value: input.prototype.engine || 'Não cadastrado' },
      {
        label: 'Peso',
        value: input.prototype.weight_kg
          ? `${input.prototype.weight_kg} kg` : 'Não cadastrado',
      },
      {
        label: 'Dimensões',
        value: input.prototype.dimensions || 'Não cadastradas',
      },
    ] : [],
  };
}

export function liveResultProgress(results: CompetitionResult[]): {
  filled: number;
  missing: string[];
  complete: boolean;
} {
  const catalog = groupEntryResults(results).catalog;
  const missing = catalog
    .filter((row) => !row.result?.position
      && row.result?.status !== 'Não participou'
      && row.result?.status !== 'Desclassificado')
    .map((row) => row.event.name);
  return {
    filled: catalog.length - missing.length,
    missing,
    complete: missing.length === 0,
  };
}
