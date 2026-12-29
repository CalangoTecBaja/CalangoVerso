'use client';

// Administração das temporadas oficiais (T2 e T3): período civil,
// status derivado, atual derivada, arquivamento, fila de duplicadas
// e fusão guiada com prévia. Criação e edição usam a mesma validação
// do caminho inline (lib/seasons.ts) e a RPC save_season da 0052.

import { useMemo, useState } from 'react';
import { fmtDate } from '@/lib/format';
import {
  currentSeasonResolution, duplicateSeasonGroups, seasonLabel,
  seasonPeriod, seasonStatus, SEASON_STATUS_LABELS, sortSeasons,
  suggestedPeriodForYear, validateSeasonInput,
} from '@/lib/seasons';
import { useHub } from '@/lib/store';
import type { Season } from '@/lib/types';
import {
  btnGhost, btnPrimary, ConfirmModal, Field, inputCls,
} from '../ui';
import { CompactEmpty, Pill, SectionBlock } from './shared';

interface SeasonDraft {
  name: string;
  year: string;
  startsAt: string;
  endsAt: string;
}

const EMPTY_DRAFT: SeasonDraft = {
  name: '', year: '', startsAt: '', endsAt: '',
};

function draftOf(season: Season): SeasonDraft {
  return {
    name: season.name,
    year: String(season.year),
    startsAt: season.starts_at ?? '',
    endsAt: season.ends_at ?? '',
  };
}

function SeasonForm({
  draft, onChange, submitLabel, busy, onSubmit, onCancel,
}: {
  draft: SeasonDraft;
  onChange: (draft: SeasonDraft) => void;
  submitLabel: string;
  busy: boolean;
  onSubmit: () => void;
  onCancel?: () => void;
}) {
  const year = Number(draft.year);
  const canSuggest = Number.isInteger(year) && year >= 2000 && year <= 2100;
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-[1fr_7rem]">
        <Field label="Nome">
          <input
            className={inputCls}
            placeholder="Nome (ex.: Temporada 2027)"
            value={draft.name}
            onChange={(e) => onChange({ ...draft, name: e.target.value })}
          />
        </Field>
        <Field label="Ano de referência">
          <input
            className={inputCls}
            type="number"
            inputMode="numeric"
            placeholder="Ano"
            value={draft.year}
            onChange={(e) => onChange({ ...draft, year: e.target.value })}
          />
        </Field>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Início do período">
          <input
            className={inputCls}
            type="date"
            value={draft.startsAt}
            onChange={(e) => onChange({ ...draft, startsAt: e.target.value })}
          />
        </Field>
        <Field label="Fim do período">
          <input
            className={inputCls}
            type="date"
            value={draft.endsAt}
            onChange={(e) => onChange({ ...draft, endsAt: e.target.value })}
          />
        </Field>
      </div>
      <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
        As datas podem cruzar o ano. Sem início e fim, a temporada
        fica na lista de datas a preencher acima.
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          className={btnGhost}
          disabled={!canSuggest || busy}
          onClick={() => {
            const suggested = suggestedPeriodForYear(year);
            onChange({
              ...draft,
              startsAt: suggested.startsAt,
              endsAt: suggested.endsAt,
            });
          }}
        >
          Sugerir ano civil inteiro
        </button>
        {onCancel && (
          <button type="button" className={btnGhost} onClick={onCancel}>
            Cancelar
          </button>
        )}
        <button
          type="button"
          className={btnPrimary}
          disabled={busy || !draft.name.trim() || !draft.year.trim()}
          onClick={onSubmit}
        >
          {busy ? 'Salvando…' : submitLabel}
        </button>
      </div>
    </div>
  );
}

export function TemporadasAdminPanel() {
  const { data, saveSeason, mergeSeasons, toast } = useHub();
  const [creating, setCreating] = useState(false);
  const [createDraft, setCreateDraft] = useState<SeasonDraft>(EMPTY_DRAFT);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<SeasonDraft>(EMPTY_DRAFT);
  const [busy, setBusy] = useState(false);
  const [mergeTarget, setMergeTarget] = useState<Record<string, string>>({});
  const [confirmMerge, setConfirmMerge] = useState<{
    keep: Season; merged: Season;
  } | null>(null);

  const resolution = useMemo(
    () => currentSeasonResolution(data.seasons), [data.seasons]);
  const duplicates = useMemo(
    () => duplicateSeasonGroups(data.seasons), [data.seasons]);
  const prototypesWithoutSeason = data.prototypes
    .filter((proto) => !proto.season_id).length;
  const membersWithoutSeason = data.members
    .filter((member) => !member.entry_season_id).length;

  const countsOf = (seasonId: string) => ({
    prototypes: data.prototypes
      .filter((proto) => proto.season_id === seasonId).length,
    members: data.members
      .filter((member) => member.entry_season_id === seasonId).length,
  });

  const submit = async (
    draft: SeasonDraft, id: string | null, archived: boolean,
  ): Promise<boolean> => {
    const check = validateSeasonInput(data.seasons, {
      name: draft.name, year: draft.year,
      startsAt: draft.startsAt || null, endsAt: draft.endsAt || null,
    }, id);
    if (!check.ok) { toast(check.error, 'erro'); return false; }
    setBusy(true);
    try {
      const savedId = await saveSeason({ ...check.value, id, archived });
      return Boolean(savedId);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SectionBlock id="temporadas" title="Temporadas">
      <div className="space-y-2 text-sm leading-relaxed">
        {resolution.season ? (
          <p>
            <strong>Temporada atual: </strong>
            {seasonLabel(resolution.season)}.
          </p>
        ) : (
          <p>
            <strong>Sem temporada atual hoje.</strong>
            {resolution.next
              ? ` Próxima planejada: ${seasonLabel(resolution.next)}.`
              : ' Nenhuma temporada futura planejada.'}
            {resolution.lastEnded
              && ` Última encerrada: ${seasonLabel(resolution.lastEnded)}.`}
          </p>
        )}
        {resolution.successorMissing && resolution.season && (
          <p className="font-semibold text-yellow-800 dark:text-calango">
            Nenhuma temporada começa depois de{' '}
            {seasonLabel(resolution.season)}. Cadastre a próxima antes
            do fim desta.
          </p>
        )}
        {resolution.ambiguous.length > 1 && (
          <p className="font-semibold text-yellow-800 dark:text-calango">
            Períodos sobrepostos cobrem hoje:{' '}
            {resolution.ambiguous.map((s) => s.name).join(', ')}. Confira
            as datas: a leitura usa o início mais recente até corrigir.
          </p>
        )}
        {resolution.pendingPeriod.length > 0 && (
          <p className="text-neutral-600 dark:text-neutral-400">
            Falta preencher as datas de:{' '}
            {resolution.pendingPeriod.map((s) => seasonLabel(s)).join(', ')}.
            Use Editar na lista abaixo para informar início e fim de
            cada uma.
          </p>
        )}
        {duplicates.length > 0 && (
          <p className="font-semibold text-yellow-800 dark:text-calango">
            Fila de duplicadas: {duplicates.map(
              (group) => group.map((s) => `${s.name} (${s.year})`).join(' e '),
            ).join('; ')}. Funda escolhendo a que fica: vínculos movem e
            a outra arquiva, nada é excluído.
          </p>
        )}
        {(prototypesWithoutSeason > 0 || membersWithoutSeason > 0) && (
          <p className="text-neutral-600 dark:text-neutral-400">
            Sem temporada vinculada: {prototypesWithoutSeason} protótipo(s)
            e {membersWithoutSeason} membro(s) pelo ingresso. O vínculo
            se corrige no cadastro de cada um, sem mover nada daqui.
          </p>
        )}
      </div>

      <ConfirmModal
        open={confirmMerge !== null}
        title="Fundir temporadas?"
        danger={false}
        confirmLabel="Fundir e arquivar a duplicada"
        busyLabel="Fundindo…"
        body={confirmMerge ? (
          <>
            Os vínculos de “{confirmMerge.merged.name}” (
            {countsOf(confirmMerge.merged.id).prototypes} protótipo(s) e{' '}
            {countsOf(confirmMerge.merged.id).members} ingresso(s)) movem
            para “{confirmMerge.keep.name}” e a duplicada é arquivada.
            Nada é excluído e a fusão fica auditada.
          </>
        ) : ''}
        onClose={() => setConfirmMerge(null)}
        onConfirm={async () => {
          if (!confirmMerge) return false;
          const ok = await mergeSeasons(
            confirmMerge.keep.id, confirmMerge.merged.id);
          if (ok) toast('Temporadas fundidas. A duplicada foi arquivada.');
          return ok;
        }}
      />

      {data.seasons.length === 0 ? (
        <div className="mt-3">
          <CompactEmpty title="Nenhuma temporada cadastrada" />
        </div>
      ) : (
        <ul className="mt-4 space-y-3 text-sm">
          {sortSeasons(data.seasons).map((season) => {
            const period = seasonPeriod(season);
            const status = seasonStatus(season);
            const counts = countsOf(season.id);
            const editing = editingId === season.id;
            const others = sortSeasons(data.seasons)
              .filter((other) => other.id !== season.id && !other.archived_at);
            return (
              <li
                key={season.id}
                className="rounded-xl border border-neutral-200 p-3 dark:border-carbon-700"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 break-words font-medium leading-snug">
                    {seasonLabel(season)}
                  </span>
                  {status !== 'sem_periodo' && (
                    <Pill tone={status === 'atual' ? 'green' : 'neutral'}>
                      {SEASON_STATUS_LABELS[status]}
                    </Pill>
                  )}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                  {period
                    ? `${fmtDate(period.startsAt)} a ${fmtDate(period.endsAt)}. `
                    : ''}
                  {counts.prototypes} protótipo(s), {counts.members}{' '}
                  ingresso(s) vinculados.
                </p>
                {editing ? (
                  <div className="mt-3">
                    <SeasonForm
                      draft={editDraft}
                      onChange={setEditDraft}
                      submitLabel="Salvar temporada"
                      busy={busy}
                      onCancel={() => setEditingId(null)}
                      onSubmit={async () => {
                        if (await submit(
                          editDraft, season.id, Boolean(season.archived_at))) {
                          toast('Temporada salva.');
                          setEditingId(null);
                        }
                      }}
                    />
                  </div>
                ) : (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className={btnGhost}
                      onClick={() => {
                        setEditingId(season.id);
                        setEditDraft(draftOf(season));
                      }}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      className={btnGhost}
                      disabled={busy}
                      onClick={async () => {
                        const draft = draftOf(season);
                        if (await submit(
                          draft, season.id, !season.archived_at)) {
                          toast(season.archived_at
                            ? 'Temporada desarquivada.'
                            : 'Temporada arquivada. O histórico permanece.');
                        }
                      }}
                    >
                      {season.archived_at ? 'Desarquivar' : 'Arquivar'}
                    </button>
                    {!season.archived_at && others.length > 0 && (
                      <details className="w-full">
                        <summary className="cursor-pointer text-xs font-semibold text-neutral-600 dark:text-neutral-400">
                          Fundir com outra temporada
                        </summary>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                        <select
                          className={`${inputCls} min-w-52 flex-1`}
                          aria-label={`Fundir ${season.name} em outra temporada`}
                          value={mergeTarget[season.id] ?? ''}
                          onChange={(e) => setMergeTarget({
                            ...mergeTarget, [season.id]: e.target.value,
                          })}
                        >
                          <option value="">Fundir esta em…</option>
                          {others.map((other) => (
                            <option key={other.id} value={other.id}>
                              {seasonLabel(other)}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className={btnGhost}
                          disabled={!mergeTarget[season.id]}
                          onClick={() => {
                            const keep = data.seasons.find(
                              (other) => other.id === mergeTarget[season.id]);
                            if (keep) {
                              setConfirmMerge({ keep, merged: season });
                            }
                          }}
                        >
                          Revisar fusão
                        </button>
                        </div>
                      </details>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-4">
        {creating ? (
          <SeasonForm
            draft={createDraft}
            onChange={setCreateDraft}
            submitLabel="Criar temporada"
            busy={busy}
            onCancel={() => setCreating(false)}
            onSubmit={async () => {
              if (await submit(createDraft, null, false)) {
                toast('Temporada criada.');
                setCreateDraft(EMPTY_DRAFT);
                setCreating(false);
              }
            }}
          />
        ) : (
          <button
            type="button"
            className={btnPrimary}
            onClick={() => setCreating(true)}
          >
            Nova temporada
          </button>
        )}
      </div>
    </SectionBlock>
  );
}
