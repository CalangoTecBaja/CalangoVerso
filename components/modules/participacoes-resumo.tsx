'use client';

// Resumos e fotos das participações (OR7: separado de
// participacoes.tsx): destaque geral, provas do catálogo, melhores
// colocações, foto guardada e seletor de foto.

import { useEffect, useState } from 'react';
import { chooseCoverVariant, COVER_PHOTO_ACCEPT, formatPhotoBytes, optimizeCoverPhoto, PROTOTYPE_PHOTO_BUCKET, storedPhotoUrl, type CoverPhotoStage, type OptimizedCoverPhoto } from '@/lib/cover-photo';
import { bestByEvent, bestOverall, groupEntryResults, isEmptyCatalogInput, type CatalogResultInput } from '@/lib/provas-competicao';
import { RESULT_STATUSES, validateResultCoherence } from '@/lib/prototypes';
import { useHub } from '@/lib/store';
import type { Competition, CompetitionEntry, CompetitionResult, Prototype } from '@/lib/types';
import { btnGhost, btnPrimary, Field, inputCls, MediaPipeWeightNotice } from '../ui';
import { bestPositionsByCompetitionGroup } from '@/lib/legado';
import {
  RESULTS, coverPathOf, parseOptionalInt, parseOptionalNumber,
  pointsLabel, positionLabel,
} from './participacoes-base';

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

export function validateCatalogRows(rows: CatalogResultInput[]): string | null {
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
export async function applyCatalogRows(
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
            <h3 className="font-display text-lg font-bold leading-tight">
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
      {removeBg && <MediaPipeWeightNotice />}
      <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
        {aspect === '16:9'
          ? 'Recorte de capa 16:9. '
          : 'Proporção original mantida. '}
        Até 10 MB; otimiza para até 1600 px antes de gravar.
        A remoção pode errar borda fina da gaiola e do pneu.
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
