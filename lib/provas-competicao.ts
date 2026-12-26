// Catálogo fixo das provas da competição Baja (definido por Marcelo
// em 2026-12-25), na ordem dele: Aceleração, Velocidade máxima,
// Tração, Manobrabilidade, Suspensão, Super Prime e Enduro.
//
// Cada prova tem colocação própria por participação, além da
// colocação geral da competição, que mora na participação
// (overall_position) e nunca é uma prova. Resultado fora do catálogo
// (Projeto, Custo, Geral antigo e afins) é registro preservado: ele
// aparece como outro registro, sem ser apagado nem contado como
// prova do catálogo.
//
// Lógica pura, sem navegador e sem Supabase. A migration 0044 grava
// event_key no banco; aqui a chave também é inferida do nome
// equivalente, para o cadastro manual anterior à 0044 já agrupar
// certo e para o demo funcionar sem banco.

import type { CompetitionEntry, CompetitionResult } from './types';

export const COMPETITION_EVENTS = [
  { key: 'aceleracao', name: 'Aceleração' },
  { key: 'velocidade-maxima', name: 'Velocidade máxima' },
  { key: 'tracao', name: 'Tração' },
  { key: 'manobrabilidade', name: 'Manobrabilidade' },
  { key: 'suspensao', name: 'Suspensão' },
  { key: 'super-prime', name: 'Super Prime' },
  { key: 'enduro', name: 'Enduro' },
] as const;

export type CompetitionEventKey = (typeof COMPETITION_EVENTS)[number]['key'];

export interface CompetitionEvent {
  key: CompetitionEventKey;
  name: string;
}

/** Sem acento, minúsculo, só letras e números separados por espaço. */
export function foldEventName(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Nomes equivalentes já vistos ou plausíveis no cadastro manual.
 * Só entra equivalência inequívoca: "Geral" não é prova, "Projeto"
 * e "Custo" são avaliação estática fora do catálogo das sete.
 */
const EVENT_ALIASES: Record<CompetitionEventKey, string[]> = {
  aceleracao: ['aceleracao', 'prova de aceleracao', 'arrancada'],
  'velocidade-maxima': [
    'velocidade maxima', 'velocidade', 'prova de velocidade',
    'velocidade final',
  ],
  tracao: ['tracao', 'prova de tracao', 'puxada', 'traction'],
  manobrabilidade: [
    'manobrabilidade', 'prova de manobrabilidade', 'maneuverability',
  ],
  suspensao: [
    'suspensao', 'prova de suspensao', 'suspensao e direcao',
    'suspension',
  ],
  'super-prime': ['super prime', 'superprime', 'super prime baja'],
  enduro: ['enduro', 'endurance', 'prova de enduro', 'resistencia'],
};

const KEY_BY_ALIAS = new Map<string, CompetitionEventKey>();
for (const event of COMPETITION_EVENTS) {
  KEY_BY_ALIAS.set(foldEventName(event.name), event.key);
  for (const alias of EVENT_ALIASES[event.key]) {
    KEY_BY_ALIAS.set(foldEventName(alias), event.key);
  }
}

export function isCompetitionEventKey(
  value: string | null | undefined,
): value is CompetitionEventKey {
  return COMPETITION_EVENTS.some((event) => event.key === value);
}

/** Chave do catálogo para um nome digitado, ou null fora do catálogo. */
export function eventKeyForName(
  name: string | null | undefined,
): CompetitionEventKey | null {
  if (!name) return null;
  return KEY_BY_ALIAS.get(foldEventName(name)) ?? null;
}

export function competitionEvent(
  key: CompetitionEventKey,
): CompetitionEvent {
  return COMPETITION_EVENTS.find((event) => event.key === key)!;
}

/**
 * Chave de um resultado: event_key gravado manda; sem ele, infere do
 * nome equivalente. Resultado fora do catálogo devolve null.
 */
export function eventKeyOfResult(
  result: Pick<CompetitionResult, 'event_name' | 'event_key'>,
): CompetitionEventKey | null {
  if (isCompetitionEventKey(result.event_key)) return result.event_key;
  return eventKeyForName(result.event_name);
}

/** Nome canônico para exibição; fora do catálogo, o nome cadastrado. */
export function displayEventName(
  result: Pick<CompetitionResult, 'event_name' | 'event_key'>,
): string {
  const key = eventKeyOfResult(result);
  return key ? competitionEvent(key).name : result.event_name;
}

function primaryScore(result: CompetitionResult): number {
  // Na duplicidade equivalente, o registro principal é o mais
  // completo: chave gravada, colocação, pontos e medida pesam.
  return (isCompetitionEventKey(result.event_key) ? 8 : 0)
    + (result.position ? 4 : 0)
    + (result.points !== null && result.points !== undefined ? 2 : 0)
    + (result.measure || result.measure_value != null ? 1 : 0);
}

export interface CatalogEventRow {
  event: CompetitionEvent;
  /** Resultado principal da prova nesta participação, ou null. */
  result: CompetitionResult | null;
  /**
   * Registros equivalentes duplicados da mesma prova, preservados.
   * Nada é apagado automaticamente: quem cadastra confere e exclui.
   */
  duplicates: CompetitionResult[];
}

export interface GroupedEntryResults {
  /** As sete provas, sempre na ordem do catálogo. */
  catalog: CatalogEventRow[];
  /** Registros fora do catálogo, preservados como cadastrados. */
  extras: CompetitionResult[];
}

/** Agrupa os resultados de uma participação no catálogo fixo. */
export function groupEntryResults(
  results: CompetitionResult[],
): GroupedEntryResults {
  const byKey = new Map<CompetitionEventKey, CompetitionResult[]>();
  const extras: CompetitionResult[] = [];
  for (const result of results) {
    const key = eventKeyOfResult(result);
    if (!key) {
      extras.push(result);
      continue;
    }
    const list = byKey.get(key) ?? [];
    list.push(result);
    byKey.set(key, list);
  }
  const catalog = COMPETITION_EVENTS.map((event) => {
    const list = [...(byKey.get(event.key) ?? [])].sort((a, b) =>
      primaryScore(b) - primaryScore(a)
      || (a.created_at ?? '').localeCompare(b.created_at ?? '')
      || a.id.localeCompare(b.id));
    return {
      event,
      result: list[0] ?? null,
      duplicates: list.slice(1),
    };
  });
  extras.sort((a, b) =>
    a.event_name.localeCompare(b.event_name, 'pt-BR')
    || (a.created_at ?? '').localeCompare(b.created_at ?? ''));
  return { catalog, extras };
}

/** Quantas das sete provas têm resultado principal cadastrado. */
export function filledCatalogCount(results: CompetitionResult[]): number {
  return groupEntryResults(results).catalog
    .filter((row) => row.result !== null).length;
}

export interface EventBest {
  event: CompetitionEvent;
  /** Melhor colocação na prova no recorte; null sem registro. */
  bestPosition: number | null;
  bestEntry: CompetitionEntry | null;
  bestResult: CompetitionResult | null;
  /** Participações disputadas com colocação nesta prova. */
  positionedCount: number;
  /** Pódios (até 3º) nesta prova no recorte. */
  podiums: number;
}

/**
 * Melhor colocação por prova num recorte de participações (equipe
 * toda ou um protótipo, filtrando antes). Só participação com status
 * Competiu conta, como na colocação geral. Duplicado equivalente não
 * conta duas vezes: vale o resultado principal de cada participação.
 */
export function bestByEvent(
  entries: CompetitionEntry[],
  results: CompetitionResult[],
): EventBest[] {
  const disputedIds = new Set(
    entries.filter((e) => e.status === 'Competiu').map((e) => e.id));
  const entryById = new Map(entries.map((e) => [e.id, e]));
  const rowsByEntry = new Map<string, CatalogEventRow[]>();
  for (const entryId of disputedIds) {
    rowsByEntry.set(entryId, groupEntryResults(
      results.filter((r) => r.entry_id === entryId)).catalog);
  }
  return COMPETITION_EVENTS.map((event, index) => {
    let best: EventBest = {
      event, bestPosition: null, bestEntry: null, bestResult: null,
      positionedCount: 0, podiums: 0,
    };
    for (const entryId of disputedIds) {
      const result = rowsByEntry.get(entryId)?.[index]?.result;
      if (!result?.position || result.position <= 0) continue;
      best.positionedCount += 1;
      if (result.position <= 3) best.podiums += 1;
      if (best.bestPosition === null || result.position < best.bestPosition) {
        best = {
          ...best,
          bestPosition: result.position,
          bestEntry: entryById.get(entryId) ?? null,
          bestResult: result,
        };
      }
    }
    return best;
  });
}

export interface OverallBest {
  bestPosition: number | null;
  bestEntry: CompetitionEntry | null;
  positionedCount: number;
  podiums: number;
}

/** Melhor colocação geral, separada das provas, no mesmo recorte. */
export function bestOverall(
  entries: CompetitionEntry[],
): OverallBest {
  const positioned = entries.filter(
    (e) => e.status === 'Competiu'
      && e.overall_position !== null
      && e.overall_position !== undefined
      && e.overall_position > 0);
  const bestEntry = positioned.length
    ? [...positioned].sort(
      (a, b) => (a.overall_position ?? 999) - (b.overall_position ?? 999))[0]
    : null;
  return {
    bestPosition: bestEntry?.overall_position ?? null,
    bestEntry,
    positionedCount: positioned.length,
    podiums: positioned
      .filter((e) => (e.overall_position ?? 99) <= 3).length,
  };
}

/** Linha do formulário guiado das sete provas, pronta para preencher. */
export interface CatalogResultInput {
  key: CompetitionEventKey;
  name: string;
  /** Id do resultado principal existente, quando já cadastrado. */
  resultId: string | null;
  position: string;
  points: string;
  measure: string;
  status: string;
}

function numberToInput(value: number | null | undefined): string {
  return value === null || value === undefined
    ? '' : String(value).replace('.', ',');
}

/**
 * As sete linhas prontas do cadastro guiado: prova existente vem
 * preenchida com o que já está cadastrado, prova sem resultado vem
 * vazia para preencher a colocação. Nenhuma prova solta digitada.
 */
export function catalogResultInputs(
  results: CompetitionResult[] = [],
): CatalogResultInput[] {
  return groupEntryResults(results).catalog.map(({ event, result }) => ({
    key: event.key,
    name: event.name,
    resultId: result?.id ?? null,
    position: result?.position ? String(result.position) : '',
    points: numberToInput(result?.points),
    measure: result?.measure ?? '',
    status: result?.status ?? 'Pontuou',
  }));
}

/** Linha sem nenhum dado: não cria resultado vazio ao salvar. */
export function isEmptyCatalogInput(input: CatalogResultInput): boolean {
  return !input.position.trim()
    && !input.points.trim()
    && !input.measure.trim()
    && input.status === 'Pontuou';
}
