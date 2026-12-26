'use client';

// Editores das participações (OR7: separado de participacoes.tsx):
// participação, resultado por prova e premiação, com o botão de
// exclusão confirmada.

import { useEffect, useRef, useState } from 'react';
import { COMPETITION_PHOTO_BUCKET, removeStoredPhoto, uploadStoredPhoto, type OptimizedCoverPhoto } from '@/lib/cover-photo';
import { civilDateOf, civilDateTimeToIso, fmtDate } from '@/lib/format';
import { catalogResultInputs, type CatalogResultInput } from '@/lib/provas-competicao';
import { awardPhotoPath, AWARD_TYPES, ENTRY_STATUSES, RESULT_EVENT_KINDS, RESULT_STATUSES, validateAwardCoherence, validateEntryCoherence, validateResultCoherence } from '@/lib/prototypes';
import { seasonLabel } from '@/lib/seasons';
import { useHub } from '@/lib/store';
import type { CompetitionAward, CompetitionEntry, CompetitionResult, Prototype } from '@/lib/types';
import { btnGhost, btnPrimary, Field, inputCls } from '../ui';
import {
  AWARDS, ENTRIES, RESULTS, competitionYear, entryPayload,
  parseOptionalInt, parseOptionalNumber, resultsForEntry,
  sortPrototypesForDisplay, suggestedPrototypeForCompetitionFor,
  validateEntryInput, type EntryInput,
} from './participacoes-base';
import {
  applyCatalogRows, CatalogResultsFields, PhotoPicker, StoredPhoto,
  validateCatalogRows,
} from './participacoes-resumo';

export function EntryEditor({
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
    return season ? seasonLabel(season) : 'sem temporada';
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
      <h3 className="font-display text-lg font-bold leading-tight">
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
        <h4 className="font-display text-base font-bold leading-tight">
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
        <h4 className="font-display text-base font-bold leading-tight">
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

export function ResultEditor({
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
      <h4 className="font-display text-base font-bold leading-tight">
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

export function AwardEditor({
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
      <h4 className="font-display text-base font-bold leading-tight">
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
