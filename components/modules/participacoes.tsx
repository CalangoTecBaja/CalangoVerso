'use client';

// Participações competição x protótipo (CP1) + resultados por prova e
// premiações (CP2), 2026-12-25. A participação é o registro central:
// colocação geral, pontos, número do carro e categoria moram nela, e
// resultado por prova e premiação penduram nela. As provas são o
// catálogo fixo das sete (lib/provas-competicao.ts, migration 0044):
// Aceleração, Velocidade máxima, Tração, Manobrabilidade, Suspensão,
// Super Prime e Enduro, cada uma com colocação própria, separadas da
// colocação geral. Registro fora do catálogo é preservado. Criar e editar pode
// nascer dos dois lados (aba Competições e aba Protótipos); é o mesmo
// registro. Escrita segue a permissão do lado de onde se age
// (competitions.manage na competição, prototypes.manage no protótipo;
// resultados e premiações são registro da competição). Leitura segue
// competitions.view/prototypes.view das abas. Sem as migrations
// 0039/0040 neste ambiente, a tela declara a falta em vez de fingir
// lista vazia conferida.

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { competitionTiming } from '@/lib/competitions';
import {
  chooseCoverVariant, COMPETITION_PHOTO_BUCKET, COVER_PHOTO_ACCEPT,
  formatPhotoBytes, optimizeCoverPhoto,
  PROTOTYPE_PHOTO_BUCKET, removeStoredPhoto, storedPhotoUrl,
  uploadStoredPhoto, type CoverPhotoStage, type OptimizedCoverPhoto,
} from '@/lib/cover-photo';
import { civilDateOf, civilDateTimeToIso, fmtDate } from '@/lib/format';
import { canHierarquia as can } from '@/lib/hierarquia';
import {
  bestByEvent, bestOverall, catalogResultInputs,
  displayEventName, filledCatalogCount, groupEntryResults,
  isEmptyCatalogInput, type CatalogResultInput,
} from '@/lib/provas-competicao';
import {
  achievementsSummary, awardPhotoPath, AWARD_TYPES, ENTRY_STATUSES,
  formatOverallPosition, formatTotalPoints, RESULT_EVENT_KINDS,
  prototypeCoverPath, RESULT_STATUSES, sortPrototypes,
  suggestedPrototypeForCompetition,
  validateAwardCoherence, validateEntryCoherence,
  validateResultCoherence,
} from '@/lib/prototypes';
import { useHub } from '@/lib/store';
import type {
  Competition, CompetitionAward, CompetitionEntry, CompetitionResult,
  HubData, Prototype,
} from '@/lib/types';
import { btnGhost, btnPrimary, Field, inputCls, Modal } from '../ui';
import { CompactEmpty, Pill, SeasonSelect } from './shared';
import { TravandoTravadoPor } from './mapa-resumo';
import {
  CompetitionBoxChecklist, GuidedChartResults, PrototypeGallery,
  PrototypeSpecs,
} from './legado';
import { bestPositionsByCompetitionGroup } from '@/lib/legado';
import { competitionHref, prototypeHref } from '@/lib/historia';
import {
  CompetitionParticipantsPanel, EventEvolutionPanel, LiveResultMode,
  SponsorshipExport,
} from './historia';

// Tipos e constantes oficiais: lib/types.ts e lib/prototypes.ts
// (frente de banco, migrations 0039/0040). Valores gravados são texto
// PT com inicial maiúscula, exatamente os checks do banco.

const ENTRIES = 'competition_entries' as const;
const RESULTS = 'competition_results' as const;
const AWARDS = 'competition_awards' as const;

export function competitionEntries(data: HubData): CompetitionEntry[] {
  return data.competition_entries ?? [];
}
export function competitionResults(data: HubData): CompetitionResult[] {
  return data.competition_results ?? [];
}
export function competitionAwards(data: HubData): CompetitionAward[] {
  return data.competition_awards ?? [];
}
export function coverPathOf(
  prototype: Prototype,
): string | null {
  return prototype.cover_photo_path?.trim()
    ? prototype.cover_photo_path : null;
}

/** Ordenação declarada: sortPrototypes de lib/prototypes.ts. */
export const sortPrototypesForDisplay = sortPrototypes;

export function entriesForCompetition(
  data: HubData, competitionId: string,
): CompetitionEntry[] {
  return competitionEntries(data)
    .filter((e) => e.competition_id === competitionId)
    .sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''));
}
export function entriesForPrototype(
  data: HubData, prototypeId: string,
): CompetitionEntry[] {
  const competitionDate = (id: string) => {
    const c = data.competitions.find((x) => x.id === id);
    return c?.starts_at ?? c?.ends_at ?? '';
  };
  return competitionEntries(data)
    .filter((e) => e.prototype_id === prototypeId)
    .sort((a, b) => competitionDate(b.competition_id)
      .localeCompare(competitionDate(a.competition_id)));
}
export function resultsForEntry(
  data: HubData, entryId: string,
): CompetitionResult[] {
  return competitionResults(data).filter((r) => r.entry_id === entryId);
}
export function awardsForEntry(
  data: HubData, entryId: string,
): CompetitionAward[] {
  return competitionAwards(data).filter((a) => a.entry_id === entryId);
}

/** Melhor colocação geral, ou null sem registro (achievementsSummary). */
export function bestOverallPosition(
  entries: CompetitionEntry[],
): number | null {
  return achievementsSummary(entries, []).bestPosition;
}

export function positionLabel(entry: CompetitionEntry): string | null {
  const formatted = formatOverallPosition(entry);
  if (!formatted) return null;
  return entry.teams_count
    ? `${formatted} equipes`
    : `${formatted} lugar`;
}

export function pointsLabel(points?: number | null): string | null {
  const formatted = formatTotalPoints({ total_points: points });
  return formatted ? `${formatted} pontos` : null;
}

/** Carro sugerido: suggestedPrototypeForCompetition (lib/prototypes.ts). */
export function suggestedPrototypeForCompetitionFor(
  data: HubData, competition: Competition,
): Prototype | undefined {
  return suggestedPrototypeForCompetition(
    data.prototypes, data.seasons, competition);
}

function competitionYear(competition?: Competition): number | null {
  const date = competition?.starts_at ?? competition?.ends_at;
  if (!date) return null;
  const year = new Date(date).getFullYear();
  return Number.isNaN(year) ? null : year;
}

function parseOptionalNumber(raw: string): number | null {
  const text = raw.trim().replace(/\./g, '').replace(',', '.');
  if (!text) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : Number.NaN;
}

function parseOptionalInt(raw: string): number | null {
  const value = parseOptionalNumber(raw);
  return value === null ? null : Math.trunc(value);
}

interface EntryInput {
  competition_id: string;
  prototype_id: string;
  car_number: string;
  category: string;
  overall_position: string;
  total_points: string;
  teams_count: string;
  status: string;
  notes: string;
  source_url: string;
  source_label: string;
}

/** Coerência da participação: erro em português ou null. */
function validateEntryInput(
  data: HubData, input: EntryInput, editingId?: string,
): string | null {
  if (!input.competition_id) return 'Escolha a competição.';
  if (!input.prototype_id) return 'Escolha o protótipo.';
  const duplicate = competitionEntries(data).some((e) =>
    e.id !== editingId
    && e.competition_id === input.competition_id
    && e.prototype_id === input.prototype_id);
  if (duplicate) {
    return 'Este carro já tem participação nesta competição. Edite a participação existente.';
  }
  const position = parseOptionalInt(input.overall_position);
  const teams = parseOptionalInt(input.teams_count);
  const points = parseOptionalNumber(input.total_points);
  if (position !== null && (Number.isNaN(position) || position < 1)) {
    return 'Colocação geral precisa ser um número inteiro a partir de 1.';
  }
  if (teams !== null && (Number.isNaN(teams) || teams < 1)) {
    return 'Total de equipes precisa ser um número inteiro a partir de 1.';
  }
  if (points !== null && (Number.isNaN(points) || points < 0)) {
    return 'Pontuação total não pode ser negativa.';
  }
  if (position !== null && teams !== null && position > teams) {
    return 'Colocação geral maior que o total de equipes. Confira os dois números.';
  }
  const coherence = validateEntryCoherence({
    competition_id: input.competition_id,
    prototype_id: input.prototype_id,
    status: input.status,
    overall_position: position,
    teams_count: teams,
    total_points: points,
  });
  return coherence.errors[0] ?? null;
}

function entryPayload(input: EntryInput): Record<string, unknown> {
  return {
    competition_id: input.competition_id,
    prototype_id: input.prototype_id,
    car_number: input.car_number.trim() || null,
    category: input.category.trim() || null,
    overall_position: parseOptionalInt(input.overall_position),
    total_points: parseOptionalNumber(input.total_points),
    teams_count: parseOptionalInt(input.teams_count),
    status: input.status,
    notes: input.notes.trim() || null,
    source_url: input.source_url.trim() || null,
    source_label: input.source_label.trim() || null,
  };
}

// ---------------------------------------------------------------------------
// Catálogo fixo das sete provas: formulário guiado e salvamento.
// A colocação geral mora na participação e aparece destacada, fora
// desta lista. Linha vazia não cria resultado; linha existente
// esvaziada por completo é excluída ao salvar, com aviso na tela.
// ---------------------------------------------------------------------------

export function OverallHighlight({
  entry, past = false, sourceUrl, sourceLabel,
}: {
  entry: Pick<CompetitionEntry, 'overall_position' | 'teams_count' | 'total_points'>;
  past?: boolean;
  /** Fonte própria da participação, só quando difere da fonte da etapa. */
  sourceUrl?: string | null;
  sourceLabel?: string | null;
}) {
  const position = positionLabel(entry as CompetitionEntry);
  const points = pointsLabel(entry.total_points);
  return (
    <div className="rounded-xl border-2 border-yellow-500/70 bg-yellow-500/10 px-3 py-2">
      <p className="text-[11px] font-bold uppercase tracking-wide text-yellow-800 dark:text-calango">
        Colocação geral da competição
      </p>
      <p className="break-words font-display text-2xl font-bold leading-tight">
        {position ?? (past
          ? 'Ainda não cadastrada'
          : 'Entra depois da etapa')}
        {points ? (
          <span className="ml-2 align-middle text-sm font-semibold">
            {points}
          </span>
        ) : null}
      </p>
      {sourceUrl && (
        <p className="mt-1 text-xs">
          <a href={sourceUrl} target="_blank" rel="noreferrer"
            className="font-bold text-yellow-800 hover:underline dark:text-calango">
            {sourceLabel || 'Fonte oficial do resultado'}
          </a>
        </p>
      )}
    </div>
  );
}

function validateCatalogRows(rows: CatalogResultInput[]): string | null {
  for (const row of rows) {
    if (isEmptyCatalogInput(row)) continue;
    const position = parseOptionalInt(row.position);
    const points = parseOptionalNumber(row.points);
    if (position !== null && (Number.isNaN(position) || position < 1)) {
      return `Colocação de ${row.name} precisa ser um número inteiro a partir de 1.`;
    }
    if (points !== null && (Number.isNaN(points) || points < 0)) {
      return `Pontos de ${row.name} não podem ser negativos.`;
    }
    const coherence = validateResultCoherence({
      event_name: row.name, event_key: row.key, event_kind: 'Dinâmica',
      status: row.status, position, points,
    });
    if (coherence.errors.length) return coherence.errors[0];
  }
  return null;
}

/**
 * Grava as sete linhas: cria a preenchida sem registro, atualiza a
 * existente, exclui a existente esvaziada e ignora a vazia nova.
 * Devolve as linhas com ids atualizados para retentar sem duplicar,
 * ou a mensagem de erro da primeira falha.
 */
async function applyCatalogRows(
  entryId: string,
  rows: CatalogResultInput[],
  existing: CompetitionResult[],
  io: {
    addRecordReturning: (collection: typeof RESULTS, record: Record<string, unknown>) => Promise<string | null>;
    updateRecord: (collection: typeof RESULTS, id: string, patch: Record<string, unknown>) => Promise<boolean>;
    removeRecord: (collection: typeof RESULTS, id: string) => Promise<boolean>;
  },
): Promise<{ rows: CatalogResultInput[]; error: string | null }> {
  const next = rows.map((row) => ({ ...row }));
  const existingById = new Map(existing.map((r) => [r.id, r]));
  for (const row of next) {
    if (isEmptyCatalogInput(row)) {
      if (row.resultId) {
        const ok = await io.removeRecord(RESULTS, row.resultId);
        if (!ok) {
          return { rows: next, error: `Não foi possível excluir o resultado de ${row.name}. O restante já gravado não duplica ao retentar.` };
        }
        row.resultId = null;
      }
      continue;
    }
    const previous = row.resultId ? existingById.get(row.resultId) : undefined;
    const measure = row.measure.trim() || null;
    const payload: Record<string, unknown> = {
      entry_id: entryId,
      event_name: row.name,
      event_key: row.key,
      event_kind: 'Dinâmica',
      position: parseOptionalInt(row.position),
      points: parseOptionalNumber(row.points),
      measure,
      // Medida numérica do gráfico só continua se o texto não mudou.
      measure_value: previous && previous.measure === measure
        ? previous.measure_value ?? null : null,
      measure_unit: previous && previous.measure === measure
        ? previous.measure_unit ?? null : null,
      source_url: previous?.source_url ?? null,
      source_label: previous?.source_label ?? null,
      status: row.status,
      notes: previous?.notes ?? null,
    };
    if (row.resultId) {
      const ok = await io.updateRecord(RESULTS, row.resultId, payload);
      if (!ok) {
        return { rows: next, error: `Não foi possível gravar ${row.name}. O restante já gravado não duplica ao retentar.` };
      }
    } else {
      const id = await io.addRecordReturning(RESULTS, payload);
      if (!id) {
        return { rows: next, error: `Não foi possível gravar ${row.name}. O restante já gravado não duplica ao retentar.` };
      }
      row.resultId = id;
    }
  }
  return { rows: next, error: null };
}

export function CatalogResultsFields({
  rows, onChange, disabled = false,
}: {
  rows: CatalogResultInput[];
  onChange: (rows: CatalogResultInput[]) => void;
  disabled?: boolean;
}) {
  const setRow = (index: number, patch: Partial<CatalogResultInput>) => {
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };
  return (
    <div className="space-y-2">
      <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
        As sete provas já vêm prontas, na ordem do catálogo. Preencha
        só o que saiu no resultado oficial: linha vazia não cria
        registro, e linha existente esvaziada por completo é excluída
        ao salvar. A colocação geral fica separada, na participação.
      </p>
      <ul className="space-y-2">
        {rows.map((row, index) => (
          <li
            key={row.key}
            className="grid gap-2 rounded-lg border border-neutral-200 p-2 dark:border-carbon-700 sm:grid-cols-[minmax(9rem,1fr)_6rem_7rem_minmax(8rem,1fr)_9rem] sm:items-end"
          >
            <span className="min-w-0 break-words pb-2 font-semibold">
              {index + 1}. {row.name}
              {row.resultId ? (
                <span className="block text-[11px] font-normal text-neutral-600 dark:text-neutral-400">
                  já cadastrada
                </span>
              ) : null}
            </span>
            <Field label="Colocação">
              <input
                className={inputCls} type="number" min={1} inputMode="numeric"
                aria-label={`Colocação em ${row.name}`}
                value={row.position} disabled={disabled}
                onChange={(e) => setRow(index, { position: e.target.value })}
                placeholder="Ex.: 3"
              />
            </Field>
            <Field label="Pontos">
              <input
                className={inputCls} inputMode="decimal"
                aria-label={`Pontos em ${row.name}`}
                value={row.points} disabled={disabled}
                onChange={(e) => setRow(index, { points: e.target.value })}
              />
            </Field>
            <Field label="Medida">
              <input
                className={inputCls}
                aria-label={`Medida em ${row.name}`}
                value={row.measure} disabled={disabled}
                onChange={(e) => setRow(index, { measure: e.target.value })}
                placeholder="Tempo, velocidade, voltas, com unidade"
              />
            </Field>
            <Field label="Status">
              <select
                className={inputCls} value={row.status} disabled={disabled}
                aria-label={`Status em ${row.name}`}
                onChange={(e) => setRow(index, { status: e.target.value })}
              >
                {RESULT_STATUSES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </Field>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Grade compacta das sete provas de uma participação, em ordem. */
export function CatalogResultsGrid({
  results,
}: {
  results: CompetitionResult[];
}) {
  const { catalog } = groupEntryResults(results);
  return (
    <ol className="grid grid-cols-2 gap-1.5 text-sm sm:grid-cols-4 lg:grid-cols-7">
      {catalog.map(({ event, result }) => (
        <li
          key={event.key}
          className="min-w-0 rounded-lg border border-neutral-200 px-2 py-1.5 dark:border-carbon-700"
        >
          <span className="block break-words text-[11px] font-bold uppercase leading-snug tracking-wide text-neutral-600 dark:text-neutral-400">
            {event.name}
          </span>
          <span className="block break-words font-display text-xl font-bold leading-tight">
            {result?.position ? `${result.position}º` : 'Sem registro'}
          </span>
          <span className="block break-words text-xs text-neutral-600 dark:text-neutral-400">
            {result
              ? [
                pointsLabel(result.points),
                result.measure,
                result.status !== 'Pontuou' ? result.status : null,
              ].filter(Boolean).join(' · ') || 'Sem pontos cadastrados'
              : 'Sem resultado cadastrado'}
          </span>
        </li>
      ))}
    </ol>
  );
}

function podiumParticipationLabel(podiums: number, positioned: number): string {
  return [
    podiums ? `${podiums} ${podiums === 1 ? 'pódio' : 'pódios'}` : '',
    positioned
      ? `${positioned} ${positioned === 1 ? 'participação' : 'participações'}`
      : '',
  ].filter(Boolean).join(' · ');
}

/**
 * Melhor colocação geral e por prova de um recorte, geral destacada
 * e separada das sete. Usado no painel e no legado do protótipo.
 */
export function BestPositionsGrid({
  entries, results, competitionNameOf,
}: {
  entries: CompetitionEntry[];
  results: CompetitionResult[];
  competitionNameOf?: (entry: CompetitionEntry) => string | undefined;
}) {
  const overall = bestOverall(entries);
  const byEvent = bestByEvent(entries, results);
  return (
    <BestPositionsTable
      overall={overall}
      byEvent={byEvent}
      competitionNameOf={competitionNameOf}
    />
  );
}

function BestPositionsTable({
  overall, byEvent, competitionNameOf,
}: {
  overall: ReturnType<typeof bestOverall>;
  byEvent: ReturnType<typeof bestByEvent>;
  competitionNameOf?: (entry: CompetitionEntry) => string | undefined;
}) {
  const cell = (
    label: string,
    position: number | null,
    entry: CompetitionEntry | null,
    extra: string,
    highlighted = false,
  ) => (
    <div
      key={label}
      className={highlighted
        ? 'min-w-0 rounded-lg border-2 border-yellow-500/70 bg-yellow-500/10 px-2 py-2'
        : 'min-w-0 rounded-lg border border-neutral-200 px-2 py-2 dark:border-carbon-700'}
    >
      <dt className="break-words text-[11px] font-bold uppercase leading-snug tracking-wide text-neutral-600 dark:text-neutral-400">
        {label}
      </dt>
      <dd className="break-words font-display text-2xl font-bold leading-tight">
        {position ? `${position}º` : 'Sem registro'}
      </dd>
      <dd className="break-words text-xs text-neutral-600 dark:text-neutral-400">
        {position && entry
          ? [competitionNameOf?.(entry), extra].filter(Boolean).join(' · ')
          : 'Nenhuma colocação cadastrada'}
      </dd>
    </div>
  );
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {cell(
        'Melhor colocação geral',
        overall.bestPosition,
        overall.bestEntry,
        podiumParticipationLabel(overall.podiums, overall.positionedCount),
        true,
      )}
      {byEvent.map((row) => cell(
        `Melhor em ${row.event.name}`,
        row.bestPosition,
        row.bestEntry,
        podiumParticipationLabel(row.podiums, row.positionedCount),
      ))}
    </dl>
  );
}

/**
 * Conquistas por prova em tabelas empilhadas, uma por tipo de
 * competição cadastrado: Etapa Nordeste, Nacional e qualquer outro
 * tipo com participação no recorte. Cada tabela calcula só o grupo
 * dela, com geral destacada e separada das sete provas.
 */
export function BestPositionsByGroupTables({
  competitions, entries, results,
}: {
  competitions: Competition[];
  entries: CompetitionEntry[];
  results: CompetitionResult[];
}) {
  const groups = bestPositionsByCompetitionGroup({
    competitions, entries, results,
  });
  if (!groups.length) return null;
  const competitionNameOf = (entry: CompetitionEntry) => competitions
    .find((c) => c.id === entry.competition_id)?.name;
  return (
    <div className="space-y-4">
      {groups.map((row) => (
        <section
          key={row.group.key}
          aria-label={`Conquistas: ${row.group.label}`}
          className="space-y-2"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <h3 className="font-title text-lg leading-tight">
              {row.group.label}
            </h3>
            <span className="break-words text-xs text-neutral-600 dark:text-neutral-400">
              {row.disputedCount
                ? `${row.disputedCount} ${row.disputedCount === 1
                  ? 'participação disputada' : 'participações disputadas'}`
                : 'sem participação disputada cadastrada'}
              {` · ${row.competitionCount} ${row.competitionCount === 1
                ? 'competição' : 'competições'}`}
            </span>
          </div>
          <BestPositionsTable
            overall={row.overall}
            byEvent={row.byEvent}
            competitionNameOf={competitionNameOf}
          />
        </section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Degradação honesta sem as migrations neste ambiente.
// ---------------------------------------------------------------------------

export function EntriesMigrationNotice() {
  const { mode, collectionLoadState } = useHub();
  if (mode !== 'supabase') return null;
  const state = collectionLoadState as Partial<Record<string, string>>;
  const missing39 = state.competition_entries === 'erro';
  const missing40 = state.competition_results === 'erro'
    || state.competition_awards === 'erro';
  const missing43 = state.prototype_photos === 'erro'
    || state.competition_checklists === 'erro';
  const missing45 = state.competition_participants === 'erro';
  if (!missing39 && !missing40 && !missing43 && !missing45) return null;
  return (
    <div
      role="status"
      className="mb-4 rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm leading-relaxed text-amber-900 dark:text-amber-200"
    >
      {missing39 && (
        <p>
          Participações indisponíveis neste ambiente: falta aplicar a
          migration 0039 (participações e foto de capa) no Supabase.
          O que aparece abaixo não é lista vazia conferida.
        </p>
      )}
      {missing40 && (
        <p>
          Resultados por prova e premiações indisponíveis neste
          ambiente: falta aplicar a migration 0040 no Supabase.
        </p>
      )}
      {missing43 && (
        <p>
          Galeria, fontes e checklist de box indisponíveis neste
          ambiente: falta aplicar a migration 0043 no Supabase.
        </p>
      )}
      {missing45 && (
        <p>
          Participantes da etapa indisponíveis neste ambiente:
          falta aplicar a migration 0045 no Supabase.
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Foto gravada (bucket privado por URL assinada; demo por data URL).
// ---------------------------------------------------------------------------

export function StoredPhoto({
  bucket, path, alt, className = '',
}: {
  bucket: string; path: string; alt: string; className?: string;
}) {
  const [url, setUrl] = useState<string | null>(
    path.startsWith('data:') ? path : null,
  );
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    if (path.startsWith('data:')) {
      setUrl(path);
      return undefined;
    }
    setUrl(null);
    storedPhotoUrl(bucket, path)
      .then((signed) => { if (!cancelled) setUrl(signed); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [bucket, path]);
  if (failed) {
    return (
      <span className={`grid place-items-center bg-neutral-200 px-2 text-center text-xs font-semibold text-neutral-600 dark:bg-carbon-800 dark:text-neutral-300 ${className}`}>
        Foto indisponível neste ambiente
      </span>
    );
  }
  if (!url) {
    return (
      <span className={`grid place-items-center bg-neutral-200 text-xs font-semibold text-neutral-600 dark:bg-carbon-800 dark:text-neutral-300 ${className}`}>
        Carregando foto
      </span>
    );
  }
  return (
    // URL assinada temporária ou data URL do demo: next/image não serve.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt={alt} className={className} loading="lazy" />
  );
}

/** Miniatura da capa na tabela de protótipos. */
export function PrototypeCoverThumb({ prototype }: { prototype: Prototype }) {
  const path = coverPathOf(prototype);
  if (!path) {
    return (
      <span className="grid aspect-video w-24 place-items-center rounded-md border border-dashed border-neutral-300 px-1 text-center text-[11px] font-semibold leading-snug text-neutral-600 dark:border-carbon-700 dark:text-neutral-400">
        Sem foto de capa
      </span>
    );
  }
  return (
    <StoredPhoto
      bucket={PROTOTYPE_PHOTO_BUCKET}
      path={path}
      alt={`Foto de capa de ${prototype.name}`}
      className="aspect-video w-24 rounded-md bg-neutral-900 object-contain"
    />
  );
}

/**
 * Escolha e otimização da foto no navegador, com prévia. Capa recorta
 * 16:9 com ponto focal ajustável e remove o fundo por padrão, como a
 * foto de perfil; premiação mantém a proporção e o fundo original,
 * com a mesma caixa disponível. Prévia quadriculada mostra a
 * transparência e a alternância troca a variante que grava.
 * Entrada até 10 MB, saída até 1600 px e teto em torno de 500 KB.
 */
export function PhotoPicker({
  label, aspect, value, onChange,
}: {
  label: string;
  aspect: '16:9' | 'livre';
  value: OptimizedCoverPhoto | null;
  onChange: (photo: OptimizedCoverPhoto | null) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [focusX, setFocusX] = useState(50);
  const [focusY, setFocusY] = useState(50);
  const [removeBg, setRemoveBg] = useState(aspect === '16:9');
  const [stage, setStage] = useState<CoverPhotoStage | null>(null);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const busy = stage !== null;

  useEffect(() => {
    if (!file) return undefined;
    let cancelled = false;
    const timer = setTimeout(() => {
      setStage('otimizando');
      optimizeCoverPhoto(file, {
        aspect, focusX: focusX / 100, focusY: focusY / 100,
        removeBackground: removeBg,
        onStage: (next) => { if (!cancelled) setStage(next); },
      })
        .then((photo) => {
          if (cancelled) return;
          setError(null);
          onChange(photo);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          onChange(null);
          setError(err instanceof Error
            ? err.message : 'Não foi possível otimizar essa foto.');
        })
        .finally(() => { if (!cancelled) setStage(null); });
    }, 200);
    return () => { cancelled = true; clearTimeout(timer); };
    // onChange é estável o bastante para este uso; refazer a cada
    // render do pai recodificaria a foto sem necessidade.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, aspect, focusX, focusY, removeBg, retry]);

  const stageLabel = stage === 'baixando-modelo'
    ? 'Baixando modelo de segmentação (só no primeiro uso)'
    : stage === 'removendo-fundo'
      ? 'Removendo o fundo no seu aparelho'
      : 'Otimizando foto';

  return (
    <div className="space-y-2">
      <Field label={label}>
        <input
          type="file"
          accept={COVER_PHOTO_ACCEPT}
          className={inputCls}
          onChange={(e) => {
            setError(null);
            onChange(null);
            setFile(e.target.files?.[0] ?? null);
          }}
        />
      </Field>
      <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-semibold">
        <input
          type="checkbox"
          className="h-5 w-5 shrink-0 accent-yellow-400"
          checked={removeBg}
          onChange={(e) => setRemoveBg(e.target.checked)}
        />
        Remover o fundo da foto ao enviar
      </label>
      <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
        {aspect === '16:9'
          ? 'Recorte de capa 16:9. '
          : 'Proporção original mantida. '}
        Até 10 MB; otimiza para até 1600 px antes de gravar.
        Remover o fundo roda no seu aparelho e a foto não é enviada
        para ninguém; pode errar borda fina da gaiola e do pneu.
        Foto já transparente mantém a transparência. Confira na
        prévia quadriculada.
      </p>
      {busy && (
        <p className="text-sm font-semibold" role="status">{stageLabel}</p>
      )}
      {error && (
        <p className="text-sm font-semibold text-red-600 dark:text-red-400" role="alert">
          {error}
        </p>
      )}
      {value && (
        <div className="space-y-2">
          {/* Prévia local da variante escolhida, antes de gravar. */}
          <span className={value.transparent
            ? 'checkerboard block overflow-hidden rounded-lg'
            : 'block overflow-hidden rounded-lg'}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={value.dataUrl}
              alt="Prévia da foto otimizada"
              className={aspect === '16:9'
                ? 'aspect-video w-full object-cover'
                : 'max-h-64 w-full object-contain'}
            />
          </span>
          <p className="text-xs text-neutral-600 dark:text-neutral-400">
            Prévia: {value.width} x {value.height} px,{' '}
            {formatPhotoBytes(value.storedBytes)} gravados
            {value.mime === 'image/webp'
              ? ' em WebP'
              : value.mime === 'image/png'
                ? ' em PNG (este navegador não gravou WebP com transparência)'
                : ' em JPEG (este navegador não gravou WebP de saída)'}
            {value.sourceTransparent
              ? ', fundo transparente original mantido.'
              : value.transparent
                ? `, fundo transparente pelo ${value.backgroundMethod === 'modelo'
                  ? 'modelo local' : 'algoritmo clássico'}.`
                : ', fundo original.'}
          </p>
          {value.backgroundFailed && (
            <div
              role="alert"
              className="space-y-2 rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm leading-relaxed text-amber-900 dark:text-amber-200"
            >
              <p>
                Não consegui remover o fundo desta foto. Tente de novo
                ou mantenha o fundo original como escolha sua.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button" className={btnGhost}
                  onClick={() => setRetry((n) => n + 1)}
                >
                  Tentar remover de novo
                </button>
                <button
                  type="button" className={btnGhost}
                  onClick={() => setRemoveBg(false)}
                >
                  Manter fundo original
                </button>
              </div>
            </div>
          )}
          {value.transparentVariant && !value.sourceTransparent && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Variante da foto">
              <button
                type="button"
                className={value.transparent ? btnPrimary : btnGhost}
                aria-pressed={value.transparent}
                onClick={() => onChange(chooseCoverVariant(value, true))}
              >
                Fundo transparente
              </button>
              <button
                type="button"
                className={!value.transparent ? btnPrimary : btnGhost}
                aria-pressed={!value.transparent}
                onClick={() => onChange(chooseCoverVariant(value, false))}
              >
                Fundo original
              </button>
            </div>
          )}
          {aspect === '16:9' && (
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Ponto focal horizontal">
                <input
                  type="range" min={0} max={100} value={focusX}
                  className="w-full"
                  onChange={(e) => setFocusX(Number(e.target.value))}
                />
              </Field>
              <Field label="Ponto focal vertical">
                <input
                  type="range" min={0} max={100} value={focusY}
                  className="w-full"
                  onChange={(e) => setFocusY(Number(e.target.value))}
                />
              </Field>
            </div>
          )}
          <button
            type="button" className={btnGhost}
            onClick={() => { setFile(null); onChange(null); }}
          >
            Descartar foto escolhida
          </button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Formulário da participação, dos dois lados.
// ---------------------------------------------------------------------------

function EntryEditor({
  entry, fixedCompetitionId, fixedPrototypeId, focusEvents = false,
  onDone, onCancel,
}: {
  entry?: CompetitionEntry;
  fixedCompetitionId?: string;
  fixedPrototypeId?: string;
  /** Abre já na seção das sete provas (caminho único de cadastro). */
  focusEvents?: boolean;
  onDone: () => void;
  onCancel: () => void;
}) {
  const {
    data, addRecordReturning, updateRecord, removeRecord, toast,
  } = useHub();
  const fixedCompetition = fixedCompetitionId
    ? data.competitions.find((c) => c.id === fixedCompetitionId)
    : undefined;
  const suggested = !entry && fixedCompetition
    ? suggestedPrototypeForCompetitionFor(data, fixedCompetition)
    : undefined;
  const [form, setForm] = useState<EntryInput>({
    competition_id: entry?.competition_id ?? fixedCompetitionId ?? '',
    prototype_id: entry?.prototype_id ?? fixedPrototypeId
      ?? suggested?.id ?? '',
    car_number: entry?.car_number ?? '',
    category: entry?.category ?? '',
    overall_position: entry?.overall_position?.toString() ?? '',
    total_points: entry?.total_points?.toString().replace('.', ',') ?? '',
    teams_count: entry?.teams_count?.toString() ?? '',
    status: entry?.status ?? 'Inscrita',
    notes: entry?.notes ?? '',
    source_url: entry?.source_url ?? '',
    source_label: entry?.source_label ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  // As sete provas prontas: existentes preenchidas, novas vazias.
  const [eventRows, setEventRows] = useState<CatalogResultInput[]>(
    () => catalogResultInputs(
      entry ? resultsForEntry(data, entry.id) : []));
  // Participação já gravada numa tentativa parcial: retentar atualiza
  // em vez de duplicar, e as provas já gravadas têm id nas linhas.
  const [createdEntryId, setCreatedEntryId] = useState<string | null>(null);
  const set = (patch: Partial<EntryInput>) => {
    setWarnings([]);
    setForm({ ...form, ...patch });
  };
  const eventsRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!focusEvents) return;
    eventsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    eventsRef.current?.querySelector('input')?.focus({ preventScroll: true });
  }, [focusEvents]);

  const prototypes = sortPrototypesForDisplay(data.prototypes, data.seasons);
  const seasonName = (p: Prototype) => {
    const season = data.seasons.find((s) => s.id === p.season_id);
    return season ? `${season.name} (${season.year})` : 'sem temporada';
  };
  const chosenCompetition = data.competitions
    .find((c) => c.id === form.competition_id);
  const chosenPrototype = data.prototypes
    .find((p) => p.id === form.prototype_id);
  const chosenSeasonYear = chosenPrototype
    ? data.seasons.find((s) => s.id === chosenPrototype.season_id)?.year
    : undefined;
  const yearMismatch = chosenSeasonYear !== undefined
    && competitionYear(chosenCompetition) !== null
    && chosenSeasonYear !== competitionYear(chosenCompetition);

  const save = async () => {
    const error = validateEntryInput(data, form, entry?.id);
    if (error) { toast(error, 'erro'); return; }
    // Avisos de coerência (lib/prototypes.ts) não travam: a tela cobra
    // conferência e salva na confirmação. O ano divergente já tem
    // aviso próprio acima, fora desta lista.
    const coherence = validateEntryCoherence(
      entryPayload(form) as Partial<CompetitionEntry>,
      {
        competitionYear: competitionYear(chosenCompetition),
        seasonYear: chosenSeasonYear ?? null,
      },
    );
    const pending = coherence.warnings
      .filter((w) => !w.startsWith('Ano da competição'));
    if (pending.length && warnings.length === 0) {
      setWarnings(pending);
      return;
    }
    const catalogError = validateCatalogRows(eventRows);
    if (catalogError) { toast(catalogError, 'erro'); return; }
    setSaving(true);
    let entryId = entry?.id ?? createdEntryId;
    if (entryId) {
      const ok = await updateRecord(
        ENTRIES, entryId, entryPayload(form) as never);
      if (!ok) { setSaving(false); return; }
    } else {
      entryId = await addRecordReturning(ENTRIES, entryPayload(form));
      if (!entryId) { setSaving(false); return; }
      setCreatedEntryId(entryId);
    }
    const applied = await applyCatalogRows(
      entryId, eventRows, resultsForEntry(data, entryId), {
        addRecordReturning: (collection, record) =>
          addRecordReturning(collection, record),
        updateRecord: (collection, id, patch) =>
          updateRecord(collection, id, patch as never),
        removeRecord: (collection, id) => removeRecord(collection, id),
      });
    setEventRows(applied.rows);
    setSaving(false);
    if (applied.error) { toast(applied.error, 'erro'); return; }
    toast(entry || createdEntryId
      ? 'Participação e provas atualizadas.'
      : 'Participação registrada com as provas preenchidas.');
    onDone();
  };

  return (
    <div className="space-y-3 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
      <h3 className="font-title text-lg leading-tight">
        {entry ? 'Editar participação' : 'Nova participação'}
      </h3>
      <div className="grid gap-3 sm:grid-cols-2">
        {!fixedCompetitionId && (
          <Field label="Competição *">
            <select
              className={inputCls} value={form.competition_id}
              onChange={(e) => set({ competition_id: e.target.value })}
            >
              <option value="">Selecione</option>
              {[...data.competitions]
                .sort((a, b) => (b.starts_at ?? '').localeCompare(a.starts_at ?? ''))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({fmtDate(c.starts_at ?? c.ends_at)})
                  </option>
                ))}
            </select>
          </Field>
        )}
        {!fixedPrototypeId && (
          <Field label="Protótipo *">
            <select
              className={inputCls} value={form.prototype_id}
              onChange={(e) => set({ prototype_id: e.target.value })}
            >
              <option value="">Selecione</option>
              {prototypes.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {seasonName(p)}
                  {suggested?.id === p.id ? ' · sugerido' : ''}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Status *">
          <select
            className={inputCls} value={form.status}
            onChange={(e) => set({ status: e.target.value })}
          >
            {ENTRY_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </Field>
        <Field label="Número do carro na etapa">
          <input
            className={inputCls} value={form.car_number}
            onChange={(e) => set({ car_number: e.target.value })}
            placeholder="Ex.: 42"
          />
        </Field>
        <Field label="Categoria">
          <input
            className={inputCls} value={form.category}
            onChange={(e) => set({ category: e.target.value })}
            placeholder="Classe ou categoria da etapa"
          />
        </Field>
      </div>
      <section
        aria-label="Colocação geral da competição"
        className="space-y-3 rounded-xl border-2 border-yellow-500/70 bg-yellow-500/10 p-3"
      >
        <h4 className="font-title text-base leading-tight">
          Colocação geral da competição
        </h4>
        <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          Resultado final da etapa, separado da colocação de cada
          prova abaixo.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Colocação geral">
            <input
              className={inputCls} type="number" min={1} inputMode="numeric"
              value={form.overall_position}
              onChange={(e) => set({ overall_position: e.target.value })}
              placeholder="Só com status Competiu"
            />
          </Field>
          <Field label="Total de equipes">
            <input
              className={inputCls} type="number" min={1} inputMode="numeric"
              value={form.teams_count}
              onChange={(e) => set({ teams_count: e.target.value })}
              placeholder="Para ler a colocação no contexto"
            />
          </Field>
          <Field label="Pontuação total oficial">
            <input
              className={inputCls} inputMode="decimal"
              value={form.total_points}
              onChange={(e) => set({ total_points: e.target.value })}
              placeholder="Como a organização publicou"
            />
          </Field>
        </div>
      </section>
      <section
        aria-label="Colocação nas sete provas" className="space-y-2"
        ref={eventsRef}
      >
        <h4 className="font-title text-base leading-tight">
          Colocação nas sete provas
        </h4>
        <CatalogResultsFields
          rows={eventRows}
          onChange={setEventRows}
          disabled={saving}
        />
      </section>
      {suggested && !entry && form.prototype_id === suggested.id && (
        <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          Sugerido: carro da temporada do ano desta competição. Confira
          antes de salvar; carro reaproveitado de outra temporada também
          pode ser escolhido.
        </p>
      )}
      {yearMismatch && (
        <p className="rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm leading-relaxed text-amber-900 dark:text-amber-200">
          A temporada do carro ({chosenSeasonYear}) é diferente do ano da
          competição ({competitionYear(chosenCompetition)}). Se foi carro
          reaproveitado, siga; se foi engano de seleção, troque o carro.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Fonte oficial do resultado">
          <input className={inputCls} value={form.source_url}
            placeholder="https://"
            onChange={(e) => set({ source_url: e.target.value })} />
        </Field>
        <Field label="Nome da fonte">
          <input className={inputCls} value={form.source_label}
            onChange={(e) => set({ source_label: e.target.value })} />
        </Field>
      </div>
      <Field label="Observações">
        <textarea
          rows={2} className={inputCls} value={form.notes}
          onChange={(e) => set({ notes: e.target.value })}
        />
      </Field>
      {warnings.length > 0 && (
        <div role="alert" className="rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm leading-relaxed text-amber-900 dark:text-amber-200">
          {warnings.map((warning) => <p key={warning}>{warning}</p>)}
          <p className="font-semibold">
            Se está certo assim, toque em Salvar mesmo assim.
          </p>
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={btnGhost} onClick={onCancel}>
          Cancelar
        </button>
        <button
          type="button" className={btnPrimary} disabled={saving}
          onClick={save}
        >
          {saving
            ? 'Salvando'
            : warnings.length ? 'Salvar mesmo assim' : 'Salvar participação'}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Resultados por prova e premiações de uma participação.
// ---------------------------------------------------------------------------

function ResultEditor({
  entryId, result, onDone, onCancel,
}: {
  entryId: string;
  result?: CompetitionResult;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { addRecordReturning, updateRecord, toast } = useHub();
  const [form, setForm] = useState({
    event_name: result?.event_name ?? '',
    event_kind: result?.event_kind ?? 'Dinâmica',
    position: result?.position?.toString() ?? '',
    points: result?.points?.toString().replace('.', ',') ?? '',
    measure: result?.measure ?? '',
    measure_value: result?.measure_value?.toString().replace('.', ',') ?? '',
    measure_unit: result?.measure_unit ?? '',
    source_url: result?.source_url ?? '',
    source_label: result?.source_label ?? '',
    status: result?.status ?? 'Pontuou',
    notes: result?.notes ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const set = (patch: Partial<typeof form>) => {
    setWarnings([]);
    setForm({ ...form, ...patch });
  };

  const save = async () => {
    if (!form.event_name.trim()) {
      toast('Informe o nome da prova.', 'erro');
      return;
    }
    const position = parseOptionalInt(form.position);
    const points = parseOptionalNumber(form.points);
    if (position !== null && (Number.isNaN(position) || position < 1)) {
      toast('Colocação na prova precisa ser um número inteiro a partir de 1.', 'erro');
      return;
    }
    if (points !== null && (Number.isNaN(points) || points < 0)) {
      toast('Pontos da prova não podem ser negativos.', 'erro');
      return;
    }
    const coherence = validateResultCoherence({
      event_name: form.event_name, event_kind: form.event_kind,
      status: form.status, position, points,
    });
    if (coherence.errors.length) {
      toast(coherence.errors[0], 'erro');
      return;
    }
    if (coherence.warnings.length && warnings.length === 0) {
      setWarnings(coherence.warnings);
      return;
    }
    const payload = {
      entry_id: entryId,
      event_name: form.event_name.trim(),
      event_key: result?.event_key ?? null,
      event_kind: form.event_kind,
      position,
      points,
      measure: form.measure.trim() || null,
      measure_value: parseOptionalNumber(form.measure_value),
      measure_unit: form.measure_unit.trim() || null,
      source_url: form.source_url.trim() || null,
      source_label: form.source_label.trim() || null,
      status: form.status,
      notes: form.notes.trim() || null,
    };
    setSaving(true);
    const ok = result
      ? await updateRecord(RESULTS, result.id, payload as never)
      : (await addRecordReturning(RESULTS, payload)) !== null;
    setSaving(false);
    if (ok) {
      toast(result ? 'Resultado atualizado.' : 'Resultado registrado.');
      onDone();
    }
  };

  return (
    <div className="space-y-3 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
      <h4 className="font-title text-base leading-tight">
        Editar registro preservado
      </h4>
      <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
        Registro fora do catálogo das sete provas, ou duplicado
        equivalente preservado. O nome fica como cadastrado: prova do
        catálogo se preenche na lista das sete, sem prova solta
        digitada.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Registro">
          <input
            className={inputCls} value={form.event_name}
            disabled
            aria-label="Nome do registro preservado"
          />
        </Field>
        <Field label="Tipo *">
          <select
            className={inputCls} value={form.event_kind}
            onChange={(e) => set({ event_kind: e.target.value })}
          >
            {RESULT_EVENT_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
          </select>
        </Field>
        <Field label="Status *">
          <select
            className={inputCls} value={form.status}
            onChange={(e) => set({ status: e.target.value })}
          >
            {RESULT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </Field>
        <Field label="Colocação na prova">
          <input
            className={inputCls} type="number" min={1} inputMode="numeric"
            value={form.position}
            onChange={(e) => set({ position: e.target.value })}
          />
        </Field>
        <Field label="Pontos da prova">
          <input
            className={inputCls} inputMode="decimal" value={form.points}
            onChange={(e) => set({ points: e.target.value })}
          />
        </Field>
        <Field label="Medida">
          <input
            className={inputCls} value={form.measure}
            onChange={(e) => set({ measure: e.target.value })}
            placeholder="Tempo, distância ou valor, com unidade"
          />
        </Field>
        <Field label="Valor numérico do gráfico">
          <input className={inputCls} inputMode="decimal" value={form.measure_value}
            onChange={(e) => set({ measure_value: e.target.value })} />
        </Field>
        <Field label="Unidade">
          <input className={inputCls} value={form.measure_unit}
            placeholder="N, km/h, s, voltas"
            onChange={(e) => set({ measure_unit: e.target.value })} />
        </Field>
        <Field label="Fonte do resultado">
          <input className={inputCls} value={form.source_url} placeholder="https://"
            onChange={(e) => set({ source_url: e.target.value })} />
        </Field>
        <Field label="Nome da fonte">
          <input className={inputCls} value={form.source_label}
            onChange={(e) => set({ source_label: e.target.value })} />
        </Field>
      </div>
      <Field label="Observações">
        <textarea
          rows={2} className={inputCls} value={form.notes}
          onChange={(e) => set({ notes: e.target.value })}
        />
      </Field>
      {warnings.length > 0 && (
        <div role="alert" className="rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm leading-relaxed text-amber-900 dark:text-amber-200">
          {warnings.map((warning) => <p key={warning}>{warning}</p>)}
          <p className="font-semibold">
            Se está certo assim, toque em Salvar mesmo assim.
          </p>
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={btnGhost} onClick={onCancel}>
          Cancelar
        </button>
        <button
          type="button" className={btnPrimary} disabled={saving}
          onClick={save}
        >
          {saving
            ? 'Salvando'
            : warnings.length ? 'Salvar mesmo assim' : 'Salvar resultado'}
        </button>
      </div>
    </div>
  );
}

function AwardEditor({
  entry, award, onDone, onCancel,
}: {
  entry: CompetitionEntry;
  award?: CompetitionAward;
  onDone: () => void;
  onCancel: () => void;
}) {
  const { mode, addRecordReturning, updateRecord, toast } = useHub();
  const [form, setForm] = useState({
    title: award?.title ?? '',
    award_type: award?.award_type ?? 'Troféu',
    category: award?.category ?? '',
    position: award?.position?.toString() ?? '',
    received_at: civilDateOf(award?.received_at) ?? '',
    notes: award?.notes ?? '',
  });
  const [photo, setPhoto] = useState<OptimizedCoverPhoto | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });

  const save = async () => {
    if (!form.title.trim()) {
      toast('Informe o nome do prêmio como foi anunciado.', 'erro');
      return;
    }
    const position = parseOptionalInt(form.position);
    if (position !== null && (Number.isNaN(position) || position < 1)) {
      toast('Colocação do prêmio precisa ser um número inteiro a partir de 1.', 'erro');
      return;
    }
    const coherence = validateAwardCoherence({
      title: form.title, award_type: form.award_type, position,
      photo_path: photo ? 'nova-foto' : award?.photo_path,
    });
    if (coherence.errors.length) {
      toast(coherence.errors[0], 'erro');
      return;
    }
    setSaving(true);
    let photoPath: string | null | undefined = award?.photo_path ?? null;
    let uploadedPath: string | null = null;
    try {
      if (photo) {
        if (mode === 'demo') {
          // Demo guarda a data URL otimizada no próprio registro.
          photoPath = photo.dataUrl;
        } else {
          uploadedPath = awardPhotoPath(
            entry.competition_id,
            `${crypto.randomUUID()}.${photo.mime === 'image/webp' ? 'webp' : 'jpg'}`);
          await uploadStoredPhoto(
            COMPETITION_PHOTO_BUCKET, uploadedPath, photo);
          photoPath = uploadedPath;
        }
      }
      const payload = {
        entry_id: entry.id,
        title: form.title.trim(),
        award_type: form.award_type,
        category: form.category.trim() || null,
        position,
        photo_path: photoPath,
        received_at: form.received_at
          ? civilDateTimeToIso(form.received_at, '12:00')
          : null,
        notes: form.notes.trim() || null,
      };
      const ok = award
        ? await updateRecord(AWARDS, award.id, payload as never)
        : (await addRecordReturning(AWARDS, payload)) !== null;
      if (!ok) {
        // Registro não gravou: a foto recém-subida não fica órfã.
        if (uploadedPath) {
          await removeStoredPhoto(COMPETITION_PHOTO_BUCKET, uploadedPath);
        }
        return;
      }
      // Foto trocada: a antiga sai do bucket depois do registro salvo.
      if (uploadedPath && award?.photo_path
        && !award.photo_path.startsWith('data:')) {
        await removeStoredPhoto(COMPETITION_PHOTO_BUCKET, award.photo_path);
      }
      toast(award ? 'Premiação atualizada.' : 'Premiação registrada.');
      onDone();
    } catch (err) {
      toast(err instanceof Error
        ? err.message : 'Não foi possível gravar a premiação.', 'erro');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
      <h4 className="font-title text-base leading-tight">
        {award ? 'Editar premiação' : 'Nova premiação'}
      </h4>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nome do prêmio *">
          <input
            className={inputCls} value={form.title}
            onChange={(e) => set({ title: e.target.value })}
            placeholder="Como foi anunciado"
          />
        </Field>
        <Field label="Tipo *">
          <select
            className={inputCls} value={form.award_type}
            onChange={(e) => set({ award_type: e.target.value })}
          >
            {AWARD_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </Field>
        <Field label="Categoria ou prova premiada">
          <input
            className={inputCls} value={form.category}
            onChange={(e) => set({ category: e.target.value })}
          />
        </Field>
        <Field label="Colocação que gerou o prêmio">
          <input
            className={inputCls} type="number" min={1} inputMode="numeric"
            value={form.position}
            onChange={(e) => set({ position: e.target.value })}
          />
        </Field>
        <Field label="Data do recebimento">
          <input
            className={inputCls} type="date" value={form.received_at}
            onChange={(e) => set({ received_at: e.target.value })}
          />
        </Field>
      </div>
      {award?.photo_path && !photo && (
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
            Foto atual
          </p>
          <StoredPhoto
            bucket={COMPETITION_PHOTO_BUCKET}
            path={award.photo_path}
            alt={`Foto da premiação ${award.title}`}
            className="max-h-48 w-full rounded-lg object-contain"
          />
        </div>
      )}
      <PhotoPicker
        label={award?.photo_path
          ? 'Trocar foto do troféu ou certificado'
          : 'Foto do troféu ou certificado'}
        aspect="livre"
        value={photo}
        onChange={setPhoto}
      />
      <Field label="Observações">
        <textarea
          rows={2} className={inputCls} value={form.notes}
          onChange={(e) => set({ notes: e.target.value })}
          placeholder="Onde o troféu físico está guardado cabe aqui"
        />
      </Field>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={btnGhost} onClick={onCancel}>
          Cancelar
        </button>
        <button
          type="button" className={btnPrimary} disabled={saving}
          onClick={save}
        >
          {saving ? 'Salvando' : 'Salvar premiação'}
        </button>
      </div>
    </div>
  );
}

/** Exclusão em dois passos, nomeando o que apaga junto. */
export function DeleteButton({
  label, confirmLabel, onConfirm,
}: {
  label: string;
  confirmLabel: string;
  onConfirm: () => Promise<boolean>;
}) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!armed) {
    return (
      <button
        type="button" className={btnGhost}
        onClick={() => setArmed(true)}
      >
        {label}
      </button>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="max-w-64 text-xs leading-snug text-red-700 dark:text-red-300">
        {confirmLabel}
      </span>
      <button
        type="button" disabled={busy}
        className="inline-flex min-h-10 items-center rounded-lg bg-red-600 px-3 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50"
        onClick={async () => {
          setBusy(true);
          try { await onConfirm(); } finally { setBusy(false); }
        }}
      >
        {busy ? 'Excluindo' : 'Confirmar exclusão'}
      </button>
      <button
        type="button" className={btnGhost}
        onClick={() => setArmed(false)}
      >
        Voltar
      </button>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Blocos de resultado por prova e premiações de uma participação.
// ---------------------------------------------------------------------------

function EntryResultsAndAwards({
  entry, competition, canManage, past, onFillEvents,
  premiacoesAnchor = false,
}: {
  entry: CompetitionEntry;
  competition: Competition;
  canManage: boolean;
  past: boolean;
  /** Abre o editor de participação já nas sete provas. */
  onFillEvents: () => void;
  premiacoesAnchor?: boolean;
}) {
  const { data, removeRecord, toast } = useHub();
  const results = resultsForEntry(data, entry.id);
  const awards = awardsForEntry(data, entry.id);
  const grouped = groupEntryResults(results);
  const preserved = [
    ...grouped.extras.map((result) => ({
      result, reason: 'fora do catálogo das sete provas',
    })),
    ...grouped.catalog.flatMap(({ event, duplicates }) =>
      duplicates.map((result) => ({
        result,
        reason: `duplicado equivalente de ${event.name}, a conferir`,
      }))),
  ];
  const [editingResult, setEditingResult] =
    useState<CompetitionResult | null>(null);
  const [editingAward, setEditingAward] =
    useState<CompetitionAward | 'new' | null>(null);
  const [liveOpen, setLiveOpen] = useState(false);

  return (
    <div className="space-y-4">
      <OverallHighlight
        entry={entry} past={past}
        sourceUrl={entry.source_url
          && entry.source_url !== competition.source_url
          ? entry.source_url : null}
        sourceLabel={entry.source_label}
      />
      <section aria-label="Colocação nas sete provas" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-title text-base leading-tight">
            Colocação nas sete provas
            {' '}
            <span className="text-sm font-normal text-neutral-600 dark:text-neutral-400">
              ({filledCatalogCount(results)} de 7 cadastradas)
            </span>
          </h4>
          <span className="flex flex-wrap gap-2">
            {canManage && (
              <button
                type="button" className={btnGhost}
                onClick={onFillEvents}
              >
                Preencher as sete provas
              </button>
            )}
            <button
              type="button" className={liveOpen ? btnGhost : btnPrimary}
              aria-expanded={liveOpen}
              onClick={() => setLiveOpen(!liveOpen)}
            >
              {liveOpen ? 'Fechar modo ao vivo' : 'Abrir no celular do box'}
            </button>
          </span>
        </div>
        {liveOpen && (
          <LiveResultMode competition={competition} entryId={entry.id} />
        )}
        <CatalogResultsGrid results={results} />
        {!past && filledCatalogCount(results) === 0 && (
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            As colocações por prova entram depois da etapa.
          </p>
        )}
        <GuidedChartResults entry={entry} />
        {preserved.length > 0 && (
          <div className="space-y-1">
            <h5 className="text-sm font-semibold">
              Outros registros preservados
            </h5>
            <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              Nada foi apagado na migração para o catálogo. Confira o
              duplicado equivalente e exclua só depois de confirmar
              qual registro vale.
            </p>
            <ul className="divide-y divide-neutral-100 text-sm dark:divide-carbon-800">
              {preserved.map(({ result, reason }) => (
                <li key={result.id} className="space-y-1 py-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="min-w-0 break-words font-semibold">
                      {displayEventName(result)}
                    </span>
                    <Pill>{result.event_kind}</Pill>
                    <Pill tone={result.status === 'Pontuou' ? 'green' : 'neutral'}>
                      {result.status}
                    </Pill>
                    {result.position ? (
                      <span className="font-semibold">{result.position}º</span>
                    ) : null}
                    {pointsLabel(result.points) && (
                      <span>{pointsLabel(result.points)}</span>
                    )}
                    {result.measure && <span>{result.measure}</span>}
                    <span className="text-xs text-neutral-600 dark:text-neutral-400">
                      {reason}
                    </span>
                  </div>
                  {result.notes && (
                    <p className="break-words text-xs text-neutral-600 dark:text-neutral-400">
                      {result.notes}
                    </p>
                  )}
                  {canManage && editingResult === null && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button" className={btnGhost}
                        onClick={() => setEditingResult(result)}
                      >
                        Editar registro
                      </button>
                      <DeleteButton
                        label="Excluir registro"
                        confirmLabel={`Exclui o registro ${result.event_name} de forma definitiva.`}
                        onConfirm={async () => {
                          const ok = await removeRecord(RESULTS, result.id);
                          if (ok) toast('Registro excluído.');
                          return ok;
                        }}
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        {editingResult !== null && (
          <ResultEditor
            entryId={entry.id}
            result={editingResult}
            onDone={() => setEditingResult(null)}
            onCancel={() => setEditingResult(null)}
          />
        )}
      </section>

      <section id={premiacoesAnchor ? 'etapa-premiacoes' : undefined} aria-label="Premiações" className="scroll-mt-4 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-title text-base leading-tight">Premiações</h4>
          {canManage && editingAward === null && (
            <button
              type="button" className={btnGhost}
              onClick={() => setEditingAward('new')}
            >
              Adicionar premiação
            </button>
          )}
        </div>
        {awards.length === 0 && editingAward === null ? (
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            Nenhuma premiação cadastrada para esta participação.
          </p>
        ) : (
          <ul className="space-y-2 text-sm">
            {awards.map((award) => (
              <li
                key={award.id}
                className="flex flex-wrap gap-3 rounded-lg border border-neutral-200 p-2 dark:border-carbon-700"
              >
                {award.photo_path && (
                  <StoredPhoto
                    bucket={COMPETITION_PHOTO_BUCKET}
                    path={award.photo_path}
                    alt={`Foto da premiação ${award.title}`}
                    className="h-24 w-32 shrink-0 rounded-md object-cover"
                  />
                )}
                <div className="min-w-0 flex-1 basis-48 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="min-w-0 break-words font-semibold">
                      {award.title}
                    </span>
                    <Pill tone="yellow">{award.award_type}</Pill>
                    {award.position ? (
                      <span className="font-semibold">{award.position}º</span>
                    ) : null}
                  </div>
                  <p className="break-words text-xs text-neutral-600 dark:text-neutral-400">
                    {[
                      award.category,
                      award.received_at
                        ? `recebido em ${fmtDate(award.received_at)}`
                        : null,
                      award.notes,
                    ].filter(Boolean).join(' · ') || 'Sem detalhes cadastrados.'}
                  </p>
                  {canManage && editingAward === null && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button" className={btnGhost}
                        onClick={() => setEditingAward(award)}
                      >
                        Editar premiação
                      </button>
                      <DeleteButton
                        label="Excluir premiação"
                        confirmLabel={`Exclui ${award.title} e a foto dela de forma definitiva.`}
                        onConfirm={async () => {
                          const ok = await removeRecord(AWARDS, award.id);
                          if (ok) {
                            if (award.photo_path
                              && !award.photo_path.startsWith('data:')) {
                              await removeStoredPhoto(
                                COMPETITION_PHOTO_BUCKET, award.photo_path);
                            }
                            toast('Premiação excluída.');
                          }
                          return ok;
                        }}
                      />
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {editingAward !== null && (
          <AwardEditor
            entry={entry}
            award={editingAward === 'new' ? undefined : editingAward}
            onDone={() => setEditingAward(null)}
            onCancel={() => setEditingAward(null)}
          />
        )}
      </section>
    </div>
  );
}

function entryFacts(entry: CompetitionEntry): string[] {
  // Colocação geral e pontos aparecem no destaque próprio, separados
  // das provas. Aqui ficam só carro e categoria.
  return [
    entry.car_number ? `carro nº ${entry.car_number}` : null,
    entry.category,
  ].filter((fact): fact is string => Boolean(fact));
}

/** Resumo compacto para a coluna da tabela de competições. */
export function CompetitionEntrySummary({
  competitionId,
}: {
  competitionId: string;
}) {
  const { data } = useHub();
  const entries = entriesForCompetition(data, competitionId);
  if (!entries.length) {
    return (
      <span className="text-neutral-600 dark:text-neutral-400">
        Sem carro ligado
      </span>
    );
  }
  return (
    <span className="block space-y-1">
      {entries.map((entry) => {
        const prototype = data.prototypes
          .find((p) => p.id === entry.prototype_id);
        const awards = awardsForEntry(data, entry.id).length;
        const filled = filledCatalogCount(resultsForEntry(data, entry.id));
        const competition = data.competitions
          .find((c) => c.id === competitionId);
        const pastOrDisputed = entry.status === 'Competiu'
          || (competition
            && competitionTiming(competition) === 'passada');
        const facts = [
          positionLabel(entry) ? `geral ${positionLabel(entry)}` : null,
          pastOrDisputed && filled < 7 ? `provas ${filled} de 7` : null,
          ...entryFacts(entry),
          awards ? `${awards} ${awards === 1 ? 'prêmio' : 'prêmios'}` : null,
        ].filter(Boolean);
        return (
          <span key={entry.id} className="block min-w-0">
            <span className="font-semibold">
              {prototype?.name ?? 'Protótipo não encontrado'}
            </span>
            <span className="block break-words text-xs text-neutral-600 dark:text-neutral-400">
              {entry.status}
              {facts.length ? ` · ${facts.join(' · ')}` : ''}
            </span>
          </span>
        );
      })}
    </span>
  );
}

/** Resumo compacto para a coluna da tabela de protótipos. */
export function PrototypeEntrySummary({
  prototypeId,
}: {
  prototypeId: string;
}) {
  const { data } = useHub();
  const entries = entriesForPrototype(data, prototypeId);
  if (!entries.length) {
    return (
      <span className="text-neutral-600 dark:text-neutral-400">
        Sem competição ligada
      </span>
    );
  }
  const best = bestOverallPosition(entries);
  const awards = entries
    .reduce((sum, e) => sum + awardsForEntry(data, e.id).length, 0);
  const entryIds = new Set(entries.map((e) => e.id));
  const bestEvent = bestByEvent(
    entries,
    competitionResults(data).filter((r) => entryIds.has(r.entry_id)),
  ).filter((row) => row.bestPosition !== null)
    .sort((a, b) => (a.bestPosition ?? 999) - (b.bestPosition ?? 999))[0];
  const facts = [
    `${entries.length} ${entries.length === 1 ? 'participação' : 'participações'}`,
    best ? `melhor geral ${best}º` : null,
    bestEvent
      ? `melhor prova ${bestEvent.event.name} ${bestEvent.bestPosition}º`
      : null,
    awards ? `${awards} ${awards === 1 ? 'prêmio' : 'prêmios'}` : null,
  ].filter(Boolean);
  return <span className="break-words">{facts.join(' · ')}</span>;
}

// ---------------------------------------------------------------------------
// Painel da competição: participações, provas e premiações.
// ---------------------------------------------------------------------------

export function CompetitionPanelModal({
  competition, open, onClose,
}: {
  competition: Competition | null;
  open: boolean;
  onClose: () => void;
}) {
  const { data, currentUser, removeRecord, toast } = useHub();
  const canManage = can(currentUser, 'competitions.manage');
  const [editingEntry, setEditingEntry] =
    useState<CompetitionEntry | 'new' | null>(null);
  const [focusEvents, setFocusEvents] = useState(false);
  useEffect(() => {
    if (!open) { setEditingEntry(null); setFocusEvents(false); }
  }, [open]);
  if (!competition) return null;
  const entries = entriesForCompetition(data, competition.id);
  const past = competitionTiming(competition) === 'passada';
  const intention = competitionTiming(competition) === 'futura'
    && ['Inscrita', 'Em preparação'].includes(competition.status)
    ? competition.status : null;
  const hasChecklist = (data.competition_checklists ?? [])
    .some((item) => item.competition_id === competition.id);
  const anchors = [
    !past || hasChecklist ? ['etapa-box', 'Box'] : null,
    ['etapa-resultado', 'Resultado'],
    entries.length ? ['etapa-premiacoes', 'Premiações'] : null,
    ['etapa-participantes', 'Participantes'],
  ].filter((row): row is [string, string] => Boolean(row));

  return (
    <Modal open={open} onClose={onClose} title={competition.name} wide>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 break-words text-sm text-neutral-600 dark:text-neutral-400">
            {[
              fmtDate(competition.starts_at ?? competition.ends_at),
              competition.location,
              intention,
            ].filter(Boolean).join(' · ')}
            {competition.source_url && (
              <>
                {' · '}
                <a href={competition.source_url} target="_blank" rel="noreferrer"
                  className="font-bold text-yellow-800 hover:underline dark:text-calango">
                  {competition.source_label || 'Fonte oficial do resultado'}
                </a>
              </>
            )}
          </p>
          <Link href={competitionHref(competition.id)} className={btnGhost}>
            Link direto
          </Link>
        </div>
        <nav aria-label="Seções do painel da etapa"
          className="flex flex-wrap gap-1.5">
          {anchors.map(([id, label]) => (
            <button
              key={id} type="button" className={btnGhost}
              onClick={() => document.getElementById(id)
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            >
              {label}
            </button>
          ))}
        </nav>
        <EntriesMigrationNotice />
        {!past && (
          <div id="etapa-box" className="scroll-mt-4">
            <CompetitionBoxChecklist competition={competition} />
          </div>
        )}
        <div id="etapa-resultado"
          className="flex scroll-mt-4 flex-wrap items-center justify-between gap-2">
          <h3 className="font-title text-lg leading-tight">
            Participação da equipe
          </h3>
          {canManage && editingEntry === null && (
            <button
              type="button" className={btnPrimary}
              onClick={() => { setFocusEvents(false); setEditingEntry('new'); }}
            >
              Ligar protótipo
            </button>
          )}
        </div>
        {editingEntry !== null && (
          <EntryEditor
            entry={editingEntry === 'new' ? undefined : editingEntry}
            fixedCompetitionId={competition.id}
            focusEvents={focusEvents}
            onDone={() => { setEditingEntry(null); setFocusEvents(false); }}
            onCancel={() => { setEditingEntry(null); setFocusEvents(false); }}
          />
        )}
        {entries.length === 0 && editingEntry === null ? (
          <CompactEmpty
            title="Nenhum protótipo ligado a esta competição."
            hint={canManage
              ? 'Ligue o carro que foi ou vai para esta etapa, com colocação e pontos quando saírem.'
              : 'Capitania, Vice-capitania e Gerente ligam o carro desta etapa.'}
          />
        ) : (
          entries.map((entry, entryIndex) => {
            const prototype = data.prototypes
              .find((p) => p.id === entry.prototype_id);
            const season = prototype
              ? data.seasons.find((s) => s.id === prototype.season_id)
              : undefined;
            const facts = entryFacts(entry);
            return (
              <article
                key={entry.id}
                className="space-y-3 rounded-xl border border-neutral-200 p-3 dark:border-carbon-700"
              >
                <div className="flex flex-wrap items-start gap-3">
                  {prototype && <PrototypeCoverThumb prototype={prototype} />}
                  <div className="min-w-0 flex-1 basis-48">
                    <h4 className="min-w-0 font-title text-xl leading-tight">
                      {prototype ? (
                        <Link
                          href={prototypeHref(prototype.id)}
                          className="hover:text-yellow-800 hover:underline dark:hover:text-calango"
                        >
                          {prototype.name}
                        </Link>
                      ) : 'Protótipo não encontrado'}
                    </h4>
                    <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-sm">
                      <Pill tone={entry.status === 'Competiu' ? 'green' : 'yellow'}>
                        {entry.status}
                      </Pill>
                      {season && (
                        <span className="text-neutral-600 dark:text-neutral-400">
                          {season.name} ({season.year})
                        </span>
                      )}
                    </p>
                    {facts.length > 0 && (
                      <p className="mt-1 break-words text-sm font-semibold">
                        {facts.join(' · ')}
                      </p>
                    )}
                    {entry.notes && (
                      <p className="mt-1 break-words text-xs text-neutral-600 dark:text-neutral-400">
                        {entry.notes}
                      </p>
                    )}
                  </div>
                </div>
                {canManage && editingEntry === null && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button" className={btnGhost}
                      onClick={() => { setFocusEvents(false); setEditingEntry(entry); }}
                    >
                      Editar participação
                    </button>
                    <DeleteButton
                      label="Excluir participação"
                      confirmLabel="Exclui a participação com os resultados por prova e as premiações dela. Não há desfazer."
                      onConfirm={async () => {
                        const ok = await removeRecord(ENTRIES, entry.id);
                        if (ok) toast('Participação excluída.');
                        return ok;
                      }}
                    />
                  </div>
                )}
                <EntryResultsAndAwards
                  entry={entry}
                  competition={competition}
                  canManage={canManage && editingEntry === null}
                  past={past}
                  premiacoesAnchor={entryIndex === 0}
                  onFillEvents={() => {
                    setFocusEvents(true);
                    setEditingEntry(entry);
                  }}
                />
              </article>
            );
          })
        )}
        <div id="etapa-participantes" className="scroll-mt-4">
          <CompetitionParticipantsPanel competition={competition} />
        </div>
        {past && hasChecklist && (
          <div id="etapa-box" className="scroll-mt-4">
            <CompetitionBoxChecklist competition={competition} recolhido />
          </div>
        )}
        {!canManage && (
          <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            Registrar participação, resultado e premiação é de
            Capitania, Vice-capitania e Gerente.
          </p>
        )}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Painel do protótipo: capa, histórico resumido e participação pelo
// lado do carro.
// ---------------------------------------------------------------------------

export function PrototypePanelModal({
  prototype, open, onClose,
}: {
  prototype: Prototype | null;
  open: boolean;
  onClose: () => void;
}) {
  const {
    data, mode, currentUser, updateRecord, removeRecord, toast,
  } = useHub();
  const canManagePrototype = can(currentUser, 'prototypes.manage');
  const canManageCompetition = can(currentUser, 'competitions.manage');
  const canWriteEntry = canManageCompetition;
  const [editingEntry, setEditingEntry] =
    useState<CompetitionEntry | 'new' | null>(null);
  const [coverPhoto, setCoverPhoto] =
    useState<OptimizedCoverPhoto | null>(null);
  const [coverBusy, setCoverBusy] = useState(false);
  const [changingCover, setChangingCover] = useState(false);
  useEffect(() => {
    if (!open) {
      setEditingEntry(null);
      setCoverPhoto(null);
      setChangingCover(false);
    }
  }, [open]);
  if (!prototype) return null;

  const season = data.seasons.find((s) => s.id === prototype.season_id);
  const entries = entriesForPrototype(data, prototype.id);
  const awardsTotal = entries
    .reduce((sum, e) => sum + awardsForEntry(data, e.id).length, 0);
  const competed = entries.filter((e) => e.status === 'Competiu').length;
  const coverPath = coverPathOf(prototype);

  const saveCover = async () => {
    if (!coverPhoto) return;
    setCoverBusy(true);
    try {
      let path: string;
      if (mode === 'demo') {
        path = coverPhoto.dataUrl;
      } else {
        path = prototypeCoverPath(
          prototype.id,
          coverPhoto.mime === 'image/png' ? 'png'
            : coverPhoto.mime === 'image/jpeg' ? 'jpg' : 'webp');
        await uploadStoredPhoto(PROTOTYPE_PHOTO_BUCKET, path, coverPhoto);
      }
      const ok = await updateRecord('prototypes', prototype.id, {
        cover_photo_path: path,
      } as never);
      if (ok) {
        if (mode !== 'demo' && coverPath
          && !coverPath.startsWith('data:') && coverPath !== path) {
          await removeStoredPhoto(PROTOTYPE_PHOTO_BUCKET, coverPath);
        }
        toast('Foto de capa salva.');
        setCoverPhoto(null);
        setChangingCover(false);
      }
    } catch (err) {
      toast(err instanceof Error
        ? err.message : 'Não foi possível gravar a foto de capa.', 'erro');
    } finally {
      setCoverBusy(false);
    }
  };

  const removeCover = async () => {
    const ok = await updateRecord('prototypes', prototype.id, {
      cover_photo_path: null,
    } as never);
    if (!ok) return false;
    if (coverPath && !coverPath.startsWith('data:')) {
      await removeStoredPhoto(PROTOTYPE_PHOTO_BUCKET, coverPath);
    }
    toast('Foto de capa removida.');
    return true;
  };

  return (
    <Modal open={open} onClose={onClose} title={prototype.name} wide>
      <div className="space-y-4">
        <p className="flex flex-wrap items-center gap-1.5 text-sm">
          <Pill tone="yellow">{prototype.status}</Pill>
          <span className="text-neutral-600 dark:text-neutral-400">
            {season
              ? `${season.name} (${season.year})`
              : 'Sem temporada cadastrada'}
            {prototype.started_at
              ? ` · início em ${fmtDate(prototype.started_at)}`
              : ''}
          </span>
        </p>
        {prototype.description && (
          <p className="break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
            {prototype.description}
          </p>
        )}
        <nav aria-label="Seções do legado do protótipo"
          className="flex flex-wrap gap-2">
          {[
            ['carro-travando', 'Travando'],
            ['carro-capa', 'Capa'],
            ['carro-especificacoes', 'Especificações'],
            ['carro-galeria', 'Galeria'],
            ['carro-competicoes', 'Competições'],
            ['carro-evolucao', 'Evolução'],
          ].map(([id, label]) => (
            <button
              key={id} type="button" className={btnGhost}
              onClick={() => document.getElementById(id)
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            >
              {label}
            </button>
          ))}
          <SponsorshipExport prototype={prototype} />
        </nav>

        <div id="carro-travando" className="scroll-mt-4">
          <TravandoTravadoPor
            kind="prototipo" id={prototype.id} label={prototype.name} />
        </div>

        <section id="carro-capa" aria-label="Foto de capa" className="scroll-mt-4 space-y-2">
          {coverPath ? (
            <StoredPhoto
              bucket={PROTOTYPE_PHOTO_BUCKET}
              path={coverPath}
              alt={`Foto de capa de ${prototype.name}`}
              className="aspect-video w-full rounded-xl bg-neutral-900 object-contain"
            />
          ) : (
            <div className="grid aspect-video w-full place-items-center rounded-xl border border-dashed border-neutral-300 px-4 text-center dark:border-carbon-700">
              <p className="max-w-sm break-words text-sm font-semibold text-neutral-600 dark:text-neutral-400">
                Sem foto de capa cadastrada.
                {canManagePrototype
                  ? ' Envie uma foto do carro; o recorte 16:9 e a otimização acontecem aqui no navegador.'
                  : ''}
              </p>
            </div>
          )}
          {canManagePrototype && !changingCover && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button" className={btnGhost}
                onClick={() => setChangingCover(true)}
              >
                {coverPath ? 'Trocar foto de capa' : 'Enviar foto de capa'}
              </button>
              {coverPath && (
                <DeleteButton
                  label="Remover capa"
                  confirmLabel="Remove a foto de capa deste carro. O arquivo sai do bucket privado."
                  onConfirm={removeCover}
                />
              )}
            </div>
          )}
          {canManagePrototype && changingCover && (
            <div className="space-y-3 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
              <PhotoPicker
                label="Foto de capa do carro"
                aspect="16:9"
                value={coverPhoto}
                onChange={setCoverPhoto}
              />
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button" className={btnGhost}
                  onClick={() => {
                    setCoverPhoto(null);
                    setChangingCover(false);
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="button" className={btnPrimary}
                  disabled={!coverPhoto || coverBusy}
                  onClick={saveCover}
                >
                  {coverBusy ? 'Gravando foto' : 'Salvar foto de capa'}
                </button>
              </div>
            </div>
          )}
        </section>

        <div id="carro-especificacoes" className="scroll-mt-4">
          <PrototypeSpecs prototype={prototype} />
        </div>
        <div id="carro-galeria" className="scroll-mt-4">
          <PrototypeGallery prototype={prototype} />
        </div>
        <EntriesMigrationNotice />

        <section id="carro-competicoes" aria-label="Histórico em competições" className="scroll-mt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-title text-lg leading-tight">
              Histórico em competições
            </h3>
            {canWriteEntry && editingEntry === null && (
              <button
                type="button" className={btnPrimary}
                onClick={() => setEditingEntry('new')}
              >
                Ligar competição
              </button>
            )}
          </div>
          <p className="break-words text-sm text-neutral-600 dark:text-neutral-400">
            {entries.length
              ? `${competed} ${competed === 1 ? 'competição disputada' : 'competições disputadas'}`
              : 'Nenhuma competição disputada cadastrada'}
            {awardsTotal
              ? ` · ${awardsTotal} ${awardsTotal === 1 ? 'premiação' : 'premiações'}`
              : ' · sem premiação cadastrada'}
          </p>
          {entries.length > 0 && (
            <div className="space-y-2">
              <h4 className="font-title text-base leading-tight">
                Melhores colocações por tipo de competição
              </h4>
              <BestPositionsByGroupTables
                competitions={data.competitions}
                entries={entries}
                results={competitionResults(data).filter(
                  (r) => entries.some((e) => e.id === r.entry_id))}
              />
            </div>
          )}
          {editingEntry !== null && (
            <EntryEditor
              entry={editingEntry === 'new' ? undefined : editingEntry}
              fixedPrototypeId={prototype.id}
              onDone={() => setEditingEntry(null)}
              onCancel={() => setEditingEntry(null)}
            />
          )}
          {entries.length === 0 && editingEntry === null ? (
            <CompactEmpty
              title="Nenhuma competição ligada a este carro."
              hint={canWriteEntry
                ? 'Ligue as etapas em que ele correu, com colocação, pontos e número do carro.'
                : 'Capitania, Vice-capitania e Gerente fazem esse vínculo.'}
            />
          ) : (
            <ul className="space-y-2">
              {entries.map((entry) => {
                const competition = data.competitions
                  .find((c) => c.id === entry.competition_id);
                const awards = awardsForEntry(data, entry.id);
                const results = resultsForEntry(data, entry.id);
                const facts = entryFacts(entry);
                return (
                  <li
                    key={entry.id}
                    className="space-y-1 rounded-lg border border-neutral-200 p-3 text-sm dark:border-carbon-700"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      {competition ? (
                        <Link
                          href={competitionHref(competition.id)}
                          className="min-w-0 break-words font-semibold text-yellow-800 hover:underline dark:text-calango"
                        >
                          {competition.name}
                        </Link>
                      ) : (
                        <span className="min-w-0 break-words font-semibold">
                          Competição não encontrada
                        </span>
                      )}
                      <Pill tone={entry.status === 'Competiu' ? 'green' : 'yellow'}>
                        {entry.status}
                      </Pill>
                      <span className="text-neutral-600 dark:text-neutral-400">
                        {fmtDate(competition?.starts_at ?? competition?.ends_at)}
                        {competition?.location ? ` · ${competition.location}` : ''}
                      </span>
                    </div>
                    {facts.length > 0 && (
                      <p className="break-words font-semibold">
                        {facts.join(' · ')}
                      </p>
                    )}
                    <OverallHighlight
                      entry={entry}
                      past={competition
                        ? competitionTiming(competition) === 'passada'
                        : false}
                      sourceUrl={entry.source_url
                        && entry.source_url !== competition?.source_url
                        ? entry.source_url : null}
                      sourceLabel={entry.source_label}
                    />
                    <CatalogResultsGrid results={results} />
                    {awards.length > 0 && (
                      <p className="break-words text-xs text-neutral-600 dark:text-neutral-400">
                        Premiações: {awards.map((a) => a.title).join(' · ')}
                      </p>
                    )}
                    {entry.notes && (
                      <p className="break-words text-xs text-neutral-600 dark:text-neutral-400">
                        {entry.notes}
                      </p>
                    )}
                    {canWriteEntry && editingEntry === null && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button" className={btnGhost}
                          onClick={() => setEditingEntry(entry)}
                        >
                          Editar participação
                        </button>
                        <DeleteButton
                          label="Excluir participação"
                          confirmLabel="Exclui a participação com os resultados por prova e as premiações dela. Não há desfazer."
                          onConfirm={async () => {
                            const ok = await removeRecord(ENTRIES, entry.id);
                            if (ok) toast('Participação excluída.');
                            return ok;
                          }}
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {!canWriteEntry && (
            <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              Ligar competição e registrar participação é de
              Capitania, Vice-capitania e Gerente.
            </p>
          )}
          <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            Editar participação aqui também preenche as sete provas.
            Foto de premiação e outros registros preservados ficam na
            aba Competições, no painel da etapa.
          </p>
        </section>
        <div id="carro-evolucao" className="scroll-mt-4">
          <EventEvolutionPanel prototypeId={prototype.id} />
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Cadastro guiado de histórico antigo: competição passada, carro novo
// ou existente, participação, colocação e prêmios/provas opcionais em
// uma tela só, para levantar o legado desde 2017 sem cadastrar duas
// vezes. Nada é inventado: campo vazio fica vazio.
// ---------------------------------------------------------------------------

interface GuidedAwardRow {
  title: string; award_type: string; category: string; position: string;
}

export function GuidedHistoryModal({
  open, onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const {
    data, currentUser, addRecordReturning, updateRecord, removeRecord,
    toast,
  } = useHub();
  const canManageCompetition = can(currentUser, 'competitions.manage');
  const canManagePrototype = can(currentUser, 'prototypes.manage');
  const [competition, setCompetition] = useState({
    name: '', location: '', starts_at: '', ends_at: '', notes: '',
  });
  const [carMode, setCarMode] = useState<'existente' | 'novo'>('existente');
  const [existingCarId, setExistingCarId] = useState('');
  const [newCar, setNewCar] = useState({
    name: '', season_id: '', status: 'Aposentado', started_at: '',
  });
  const [entry, setEntry] = useState({
    status: 'Competiu', overall_position: '', teams_count: '',
    total_points: '', car_number: '', category: '', notes: '',
    source_url: '', source_label: '',
  });
  const [awardRows, setAwardRows] = useState<GuidedAwardRow[]>([]);
  const [resultRows, setResultRows] = useState<CatalogResultInput[]>(
    () => catalogResultInputs());
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  // Etapas já gravadas numa tentativa anterior: retentar não duplica.
  const [created, setCreated] = useState<{
    competitionId?: string;
    prototypeId?: string;
    entryId?: string;
    awardIndexes: number[];
  }>({ awardIndexes: [] });

  const prototypes = useMemo(
    () => sortPrototypesForDisplay(data.prototypes, data.seasons),
    [data.prototypes, data.seasons],
  );
  const seasonName = (p: Prototype) => {
    const season = data.seasons.find((s) => s.id === p.season_id);
    return season ? `${season.name} (${season.year})` : 'sem temporada';
  };
  const normalize = (text: string) => text.trim().toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '');

  const reset = () => {
    setCompetition({ name: '', location: '', starts_at: '', ends_at: '', notes: '' });
    setCarMode('existente');
    setExistingCarId('');
    setNewCar({ name: '', season_id: '', status: 'Aposentado', started_at: '' });
    setEntry({
      status: 'Competiu', overall_position: '', teams_count: '',
      total_points: '', car_number: '', category: '', notes: '',
      source_url: '', source_label: '',
    });
    setAwardRows([]);
    setResultRows(catalogResultInputs());
    setProgress(null);
    setCreated({ awardIndexes: [] });
  };

  const save = async () => {
    if (!canManageCompetition) {
      toast('Cadastro de histórico é de Capitania, Vice-capitania e Gerente.', 'erro');
      return;
    }
    if (!created.competitionId) {
      if (!competition.name.trim()) {
        toast('Informe o nome da competição passada.', 'erro');
        return;
      }
      const duplicate = data.competitions.some(
        (c) => normalize(c.name) === normalize(competition.name));
      if (duplicate) {
        toast('Já existe competição com este nome. Abra o painel dela na aba Competições e ligue o carro por lá, sem cadastrar duas vezes.', 'erro');
        return;
      }
    }
    if (!created.prototypeId) {
      if (carMode === 'existente' && !existingCarId) {
        toast('Escolha o carro existente ou troque para carro novo.', 'erro');
        return;
      }
      if (carMode === 'novo') {
        if (!canManagePrototype) {
          toast('Seu cargo não cria carro antigo. Escolha um carro existente ou peça a quem gerencia protótipos.', 'erro');
          return;
        }
        if (!newCar.name.trim()) {
          toast('Informe o nome do carro antigo.', 'erro');
          return;
        }
        const duplicateCar = data.prototypes.some(
          (p) => normalize(p.name) === normalize(newCar.name));
        if (duplicateCar) {
          toast('Já existe protótipo com este nome. Troque para carro existente e escolha ele.', 'erro');
          return;
        }
      }
    }
    const entryInput: EntryInput = {
      competition_id: created.competitionId ?? 'nova-competicao',
      prototype_id: created.prototypeId
        ?? (carMode === 'existente' ? existingCarId : 'novo-carro'),
      ...entry,
    };
    if (!created.entryId) {
      const error = validateEntryInput(
        data,
        {
          ...entryInput,
          competition_id: created.competitionId ?? entryInput.competition_id,
          prototype_id: entryInput.prototype_id,
        },
      );
      // Duplicidade só é conferível com os dois ids reais; os demais
      // erros de coerência valem desde já.
      if (error && !error.startsWith('Este carro já tem')) {
        toast(error, 'erro');
        return;
      }
    }
    for (const row of awardRows) {
      const coherence = validateAwardCoherence({
        title: row.title, award_type: row.award_type,
        position: parseOptionalInt(row.position),
        photo_path: 'depois-no-painel',
      });
      if (coherence.errors.length) {
        toast(coherence.errors[0], 'erro');
        return;
      }
    }
    const catalogError = validateCatalogRows(resultRows);
    if (catalogError) { toast(catalogError, 'erro'); return; }

    setSaving(true);
    const state = { ...created };
    try {
      if (!state.competitionId) {
        setProgress('Gravando a competição passada');
        const id = await addRecordReturning('competitions', {
          name: competition.name.trim(),
          location: competition.location.trim() || undefined,
          starts_at: competition.starts_at
            ? new Date(`${competition.starts_at}T12:00:00`).toISOString()
            : undefined,
          ends_at: competition.ends_at
            ? new Date(`${competition.ends_at}T12:00:00`).toISOString()
            : undefined,
          status: 'Encerrada',
          notes: competition.notes.trim() || undefined,
        });
        if (!id) throw new Error('A competição não gravou. Confira o aviso e tente de novo; nada foi duplicado.');
        state.competitionId = id;
        setCreated({ ...state });
      }
      if (!state.prototypeId) {
        if (carMode === 'existente') {
          state.prototypeId = existingCarId;
        } else {
          setProgress('Gravando o carro antigo');
          const id = await addRecordReturning('prototypes', {
            name: newCar.name.trim(),
            season_id: newCar.season_id || undefined,
            status: newCar.status,
            started_at: newCar.started_at
              ? new Date(`${newCar.started_at}T12:00:00`).toISOString()
              : undefined,
          });
          if (!id) throw new Error('O carro não gravou. A competição já está salva; tente de novo que ela não duplica.');
          state.prototypeId = id;
        }
        setCreated({ ...state });
      }
      if (!state.entryId) {
        const duplicate = competitionEntries(data).some((e) =>
          e.competition_id === state.competitionId
          && e.prototype_id === state.prototypeId);
        if (duplicate) {
          throw new Error('Este carro já tem participação nesta competição. Confira no painel da etapa.');
        }
        setProgress('Gravando a participação e a colocação');
        const id = await addRecordReturning(ENTRIES, entryPayload({
          competition_id: state.competitionId,
          prototype_id: state.prototypeId,
          ...entry,
        }));
        if (!id) throw new Error('A participação não gravou. Competição e carro já estão salvos; tente de novo sem duplicar.');
        state.entryId = id;
        setCreated({ ...state });
      }
      for (const [index, row] of awardRows.entries()) {
        if (state.awardIndexes.includes(index)) continue;
        setProgress(`Gravando premiação ${index + 1} de ${awardRows.length}`);
        const id = await addRecordReturning(AWARDS, {
          entry_id: state.entryId,
          title: row.title.trim(),
          award_type: row.award_type,
          category: row.category.trim() || null,
          position: parseOptionalInt(row.position),
        });
        if (!id) throw new Error(`A premiação "${row.title}" não gravou. O restante já está salvo; tente de novo.`);
        state.awardIndexes = [...state.awardIndexes, index];
        setCreated({ ...state });
      }
      setProgress('Gravando as colocações das sete provas');
      const applied = await applyCatalogRows(
        state.entryId, resultRows, [], {
          addRecordReturning: (collection, record) =>
            addRecordReturning(collection, record),
          updateRecord: (collection, id, patch) =>
            updateRecord(collection, id, patch as never),
          removeRecord: (collection, id) => removeRecord(collection, id),
        });
      setResultRows(applied.rows);
      if (applied.error) throw new Error(applied.error);
      toast('Histórico cadastrado: competição, carro, participação e itens opcionais gravados.');
      reset();
      onClose();
    } catch (err) {
      setProgress(null);
      toast(err instanceof Error
        ? err.message : 'Não foi possível concluir o cadastro.', 'erro');
    } finally {
      setSaving(false);
    }
  };

  const sectionTitle = (text: string): ReactNode => (
    <h3 className="font-title text-lg leading-tight">{text}</h3>
  );

  return (
    <Modal open={open} onClose={onClose} title="Cadastrar histórico antigo" wide>
      <div className="space-y-5">
        <p className="break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
          Uma tela para levantar uma etapa antiga: competição passada,
          carro, participação e colocação, com premiações e provas
          opcionais. Preencha só o que a equipe sabe; campo vazio fica
          vazio, nada é inventado. Foto de capa e de troféu entram
          depois, nos painéis do carro e da competição.
        </p>
        <EntriesMigrationNotice />
        {!canManageCompetition && (
          <p className="rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm leading-relaxed text-amber-900 dark:text-amber-200">
            Seu cargo não registra histórico, então este cadastro
            fica só para leitura do roteiro. Capitania, Vice-capitania
            e Gerente registram.
          </p>
        )}

        <section className="space-y-3" aria-label="Competição passada">
          {sectionTitle('1. Competição passada')}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nome *">
              <input
                className={inputCls} value={competition.name}
                disabled={Boolean(created.competitionId)}
                onChange={(e) => setCompetition({ ...competition, name: e.target.value })}
                placeholder="Nome oficial da etapa"
              />
            </Field>
            <Field label="Local">
              <input
                className={inputCls} value={competition.location}
                disabled={Boolean(created.competitionId)}
                onChange={(e) => setCompetition({ ...competition, location: e.target.value })}
              />
            </Field>
            <Field label="Início">
              <input
                className={inputCls} type="date" value={competition.starts_at}
                disabled={Boolean(created.competitionId)}
                onChange={(e) => setCompetition({ ...competition, starts_at: e.target.value })}
              />
            </Field>
            <Field label="Fim">
              <input
                className={inputCls} type="date" value={competition.ends_at}
                disabled={Boolean(created.competitionId)}
                onChange={(e) => setCompetition({ ...competition, ends_at: e.target.value })}
              />
            </Field>
          </div>
          <Field label="Observações da competição">
            <textarea
              rows={2} className={inputCls} value={competition.notes}
              disabled={Boolean(created.competitionId)}
              onChange={(e) => setCompetition({ ...competition, notes: e.target.value })}
            />
          </Field>
          {created.competitionId && (
            <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">
              Competição já gravada nesta tentativa.
            </p>
          )}
        </section>

        <section className="space-y-3" aria-label="Carro da etapa">
          {sectionTitle('2. Carro que correu')}
          <div className="flex flex-wrap gap-2" role="group" aria-label="Carro existente ou novo">
            <button
              type="button"
              aria-pressed={carMode === 'existente'}
              className={carMode === 'existente' ? btnPrimary : btnGhost}
              onClick={() => setCarMode('existente')}
            >
              Carro já cadastrado
            </button>
            <button
              type="button"
              aria-pressed={carMode === 'novo'}
              className={carMode === 'novo' ? btnPrimary : btnGhost}
              onClick={() => setCarMode('novo')}
            >
              Carro antigo novo no cadastro
            </button>
          </div>
          {carMode === 'existente' ? (
            <Field label="Protótipo *">
              <select
                className={inputCls} value={existingCarId}
                disabled={Boolean(created.prototypeId)}
                onChange={(e) => setExistingCarId(e.target.value)}
              >
                <option value="">Selecione</option>
                {prototypes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {seasonName(p)}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Nome do carro *">
                <input
                  className={inputCls} value={newCar.name}
                  disabled={Boolean(created.prototypeId)}
                  onChange={(e) => setNewCar({ ...newCar, name: e.target.value })}
                />
              </Field>
              <div>
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                  Temporada
                </span>
                <SeasonSelect
                  value={newCar.season_id}
                  onChange={(seasonId) => setNewCar({ ...newCar, season_id: seasonId })}
                  emptyLabel="Sem temporada conhecida"
                />
              </div>
              <Field label="Status do carro">
                <select
                  className={inputCls} value={newCar.status}
                  disabled={Boolean(created.prototypeId)}
                  onChange={(e) => setNewCar({ ...newCar, status: e.target.value })}
                >
                  {['Aposentado', 'Em projeto', 'Em construção', 'Em testes', 'Competindo']
                    .map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </Field>
              <Field label="Início do carro">
                <input
                  className={inputCls} type="date" value={newCar.started_at}
                  disabled={Boolean(created.prototypeId)}
                  onChange={(e) => setNewCar({ ...newCar, started_at: e.target.value })}
                />
              </Field>
            </div>
          )}
        </section>

        <section className="space-y-3" aria-label="Participação e colocação">
          {sectionTitle('3. Participação e colocação')}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Status *">
              <select
                className={inputCls} value={entry.status}
                disabled={Boolean(created.entryId)}
                onChange={(e) => setEntry({ ...entry, status: e.target.value })}
              >
                {ENTRY_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </Field>
            <Field label="Número do carro na etapa">
              <input
                className={inputCls} value={entry.car_number}
                disabled={Boolean(created.entryId)}
                onChange={(e) => setEntry({ ...entry, car_number: e.target.value })}
              />
            </Field>
            <Field label="Categoria">
              <input
                className={inputCls} value={entry.category}
                disabled={Boolean(created.entryId)}
                onChange={(e) => setEntry({ ...entry, category: e.target.value })}
              />
            </Field>
          </div>
          <div className="space-y-3 rounded-xl border-2 border-yellow-500/70 bg-yellow-500/10 p-3">
            <h4 className="font-title text-base leading-tight">
              Colocação geral da competição
            </h4>
            <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              Resultado final da etapa, separado da colocação de cada
              prova na seção 5.
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Colocação geral">
                <input
                  className={inputCls} type="number" min={1} inputMode="numeric"
                  value={entry.overall_position}
                  disabled={Boolean(created.entryId)}
                  onChange={(e) => setEntry({ ...entry, overall_position: e.target.value })}
                />
              </Field>
              <Field label="Total de equipes">
                <input
                  className={inputCls} type="number" min={1} inputMode="numeric"
                  value={entry.teams_count}
                  disabled={Boolean(created.entryId)}
                  onChange={(e) => setEntry({ ...entry, teams_count: e.target.value })}
                />
              </Field>
              <Field label="Pontuação total oficial">
                <input
                  className={inputCls} inputMode="decimal"
                  value={entry.total_points}
                  disabled={Boolean(created.entryId)}
                  onChange={(e) => setEntry({ ...entry, total_points: e.target.value })}
                />
              </Field>
            </div>
          </div>
          <Field label="Observações da participação">
            <textarea
              rows={2} className={inputCls} value={entry.notes}
              disabled={Boolean(created.entryId)}
              onChange={(e) => setEntry({ ...entry, notes: e.target.value })}
            />
          </Field>
        </section>

        <section className="space-y-3" aria-label="Premiações opcionais">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {sectionTitle('4. Premiações (opcional)')}
            <button
              type="button" className={btnGhost}
              onClick={() => setAwardRows([...awardRows, {
                title: '', award_type: 'Troféu', category: '', position: '',
              }])}
            >
              Adicionar premiação
            </button>
          </div>
          {awardRows.length === 0 && (
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Sem premiação nesta etapa, ou ainda não levantada: siga sem
              adicionar. Dá para registrar depois no painel da competição.
            </p>
          )}
          {awardRows.map((row, index) => (
            <div
              key={index}
              className="grid gap-3 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700 sm:grid-cols-2"
            >
              <Field label="Nome do prêmio *">
                <input
                  className={inputCls} value={row.title}
                  disabled={created.awardIndexes.includes(index)}
                  onChange={(e) => setAwardRows(awardRows.map((r, i) =>
                    i === index ? { ...r, title: e.target.value } : r))}
                />
              </Field>
              <Field label="Tipo">
                <select
                  className={inputCls} value={row.award_type}
                  disabled={created.awardIndexes.includes(index)}
                  onChange={(e) => setAwardRows(awardRows.map((r, i) =>
                    i === index ? { ...r, award_type: e.target.value } : r))}
                >
                  {AWARD_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </Field>
              <Field label="Categoria ou prova">
                <input
                  className={inputCls} value={row.category}
                  disabled={created.awardIndexes.includes(index)}
                  onChange={(e) => setAwardRows(awardRows.map((r, i) =>
                    i === index ? { ...r, category: e.target.value } : r))}
                />
              </Field>
              <Field label="Colocação">
                <input
                  className={inputCls} type="number" min={1} inputMode="numeric"
                  value={row.position}
                  disabled={created.awardIndexes.includes(index)}
                  onChange={(e) => setAwardRows(awardRows.map((r, i) =>
                    i === index ? { ...r, position: e.target.value } : r))}
                />
              </Field>
              {!created.awardIndexes.includes(index) && (
                <button
                  type="button" className={btnGhost}
                  onClick={() => setAwardRows(
                    awardRows.filter((_, i) => i !== index))}
                >
                  Remover linha
                </button>
              )}
            </div>
          ))}
        </section>

        <section className="space-y-3" aria-label="Colocação nas sete provas">
          {sectionTitle('5. Colocação nas sete provas')}
          <CatalogResultsFields
            rows={resultRows}
            onChange={setResultRows}
            disabled={saving}
          />
        </section>

        {progress && (
          <p className="text-sm font-semibold" role="status">{progress}</p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={btnGhost} onClick={onClose}>
            Fechar
          </button>
          <button
            type="button" className={btnPrimary}
            disabled={saving || !canManageCompetition}
            onClick={save}
          >
            {saving ? 'Gravando histórico' : 'Gravar histórico'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
