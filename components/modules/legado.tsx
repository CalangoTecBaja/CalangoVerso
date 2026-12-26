'use client';

// PT2 restante + CP3: página de legado, linha do tempo, conquistas,
// fontes oficiais, gráficos guiados e checklist de box. Tudo derivado
// do cadastro manual existente; aplicar fonte ou importar linha é
// ação humana revisada, sem sobrescrever nem duplicar.

import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  COMPETITION_PHOTO_BUCKET, PROTOTYPE_PHOTO_BUCKET,
  removeStoredPhoto, uploadStoredPhoto,
  type OptimizedCoverPhoto,
} from '@/lib/cover-photo';
import { fmtDate } from '@/lib/format';
import { canHierarquia as can } from '@/lib/hierarquia';
import {
  checklistProgress, legacyAchievements, legacyTimeline,
  missingBoxChecklistItems, parseGuidedResults,
  POWERTRAIN_CHART_EVENTS, sourcePatchIfEmpty, sourceSuggestions,
} from '@/lib/legado';
import { groupEntryResults } from '@/lib/provas-competicao';
import { useHub } from '@/lib/store';
import type { Competition, CompetitionEntry, Prototype } from '@/lib/types';
import { btnGhost, btnPrimary, Field, inputCls } from '../ui';
import {
  awardsForEntry, BestPositionsByGroupTables, competitionAwards,
  competitionEntries, competitionResults, DeleteButton,
  entriesForPrototype, PhotoPicker, positionLabel,
  PrototypeCoverThumb, resultsForEntry, StoredPhoto,
} from './participacoes';
import { CompactEmpty, Pill, SectionBlock, useNames } from './shared';
import {
  competitionHref, prototypeHref,
} from '@/lib/historia';
import {
  EventEvolutionPanel, LegacyWorkQueue, PrototypeComparison,
  SponsorshipExport,
} from './historia';

const linkCls = 'font-bold text-yellow-800 hover:underline dark:text-calango';

function SourceLink({ url, label }: { url?: string | null; label?: string | null }) {
  if (!url) return null;
  return (
    <a href={url} target="_blank" rel="noreferrer" className={linkCls}>
      {label || 'Fonte oficial'}
    </a>
  );
}

/** Reconciliação de fontes antigas: só preenche campo vazio. */
export function SourceReconciliation() {
  const { data, currentUser, updateRecord, toast } = useHub();
  const canManage = can(currentUser, 'competitions.manage');
  const suggestions = useMemo(
    () => sourceSuggestions(data.competitions), [data.competitions]);
  const pending = suggestions.filter((row) => !row.alreadyLinked);
  const [busy, setBusy] = useState<string | null>(null);
  // Sem pendência, o bloco sai da tela: fonte ligada já aparece no
  // painel da etapa e na linha do tempo.
  if (!pending.length) return null;

  const apply = async (competition: Competition) => {
    const row = suggestions.find((item) => item.competition.id === competition.id);
    if (!row) return;
    const patch = sourcePatchIfEmpty(competition, row.source);
    if (!patch) {
      toast('Fonte já cadastrada ou ainda sem link conhecido. Nada foi sobrescrito.');
      return;
    }
    setBusy(competition.id);
    const ok = await updateRecord('competitions', competition.id, patch as never);
    setBusy(null);
    if (ok) toast('Fonte oficial ligada sem alterar o cadastro manual.');
  };

  return (
    <SectionBlock
      title="Fontes dos resultados antigos"
      subtitle="Aplicar só preenche fonte vazia, nunca sobrescreve cadastro manual."
    >
      <ul className="space-y-2 text-sm">
        {pending.map(({ competition, source, alreadyLinked }) => (
          <li key={competition.id} className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1 break-words font-medium">
              {competition.name}
            </span>
            {alreadyLinked ? (
              <>
                <Pill tone="green">fonte cadastrada</Pill>
                <SourceLink url={competition.source_url} label={competition.source_label} />
              </>
            ) : source.url ? (
              <>
                <Pill tone="yellow">fonte a ligar</Pill>
                <SourceLink url={source.url} label={source.label} />
                {canManage && (
                  <button
                    type="button" className={btnGhost}
                    disabled={busy === competition.id}
                    onClick={() => apply(competition)}
                  >
                    Ligar fonte
                  </button>
                )}
              </>
            ) : (
              <Pill tone="yellow">fonte pendente de extração</Pill>
            )}
            {source.pending && (
              <span className="w-full break-words text-xs text-neutral-600 dark:text-neutral-400">
                {source.pending}
              </span>
            )}
          </li>
        ))}
      </ul>
    </SectionBlock>
  );
}

/** Resumo do legado para a aba Protótipos: a casa única é Competições. */
export function LegacySummaryLine() {
  const { data } = useHub();
  const achievements = legacyAchievements({
    competitions: data.competitions,
    entries: competitionEntries(data),
    results: competitionResults(data),
    awards: competitionAwards(data),
  });
  const facts = [
    achievements.disputed
      ? `${achievements.disputed} ${achievements.disputed === 1 ? 'competição disputada' : 'competições disputadas'}`
      : 'nenhuma competição disputada cadastrada',
    achievements.bestPosition
      ? `melhor colocação geral ${achievements.bestPosition}º`
      : 'sem colocação geral cadastrada',
    achievements.awards
      ? `${achievements.awards} ${achievements.awards === 1 ? 'premiação' : 'premiações'}`
      : 'sem premiação cadastrada',
  ];
  return (
    <p className="mt-4 break-words text-sm text-neutral-600 dark:text-neutral-400">
      Legado da equipe: {facts.join(' · ')}.{' '}
      <Link href="/competicoes" className={linkCls}>
        Conquistas e linha do tempo em Competições
      </Link>
    </p>
  );
}

/** Linha do tempo desde 2017 e painel de conquistas do cadastro. */
export function LegacyOverview() {
  const { data } = useHub();
  const entries = competitionEntries(data);
  const awards = competitionAwards(data);
  const results = competitionResults(data);
  const achievements = legacyAchievements({
    competitions: data.competitions, entries, results, awards,
  });
  const timeline = legacyTimeline({
    seasons: data.seasons,
    prototypes: data.prototypes,
    competitions: data.competitions,
    entries,
    awards,
  });
  const bestCompetition = achievements.bestEntry
    ? data.competitions.find((c) => c.id === achievements.bestEntry?.competition_id)
    : undefined;

  return (
    <div className="space-y-4">
      <SectionBlock
        title="Painel de conquistas"
        subtitle="Calculado do cadastro existente. Sem registro, ausência declarada em vez de zero."
      >
        <dl className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
          {[
            ['Competições disputadas', achievements.disputed || 'Sem registro'],
            ['Melhor colocação geral', achievements.bestPosition
              ? `${achievements.bestPosition}º` : 'Sem registro'],
            ['Pódios na geral', achievements.podiums || 'Sem registro'],
            ['Premiações', achievements.awards || 'Sem registro'],
            ['Prêmios com foto', achievements.awardsWithPhoto || 'Sem registro'],
            ['Resultados por prova', achievements.results || 'Sem registro'],
            ['Carros com histórico', achievements.prototypesWithHistory || 'Sem registro'],
            ['Recorte cadastrado', achievements.firstYear
              ? `${achievements.firstYear} a ${achievements.lastYear}` : 'Sem registro'],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border border-neutral-200 px-2 py-2 dark:border-carbon-700">
              <dt className="break-words text-[11px] font-bold uppercase leading-snug tracking-wide text-neutral-600 dark:text-neutral-400">
                {label}
              </dt>
              <dd className="break-words font-display text-xl font-bold leading-tight">
                {value}
              </dd>
            </div>
          ))}
        </dl>
        {bestCompetition && achievements.bestEntry && (
          <p className="mt-2 break-words text-sm">
            Melhor colocação geral cadastrada: {positionLabel(achievements.bestEntry)}
            {' '}em {bestCompetition.name}.
            {' '}<SourceLink url={bestCompetition.source_url} label={bestCompetition.source_label} />
          </p>
        )}
      </SectionBlock>

      <LegacyWorkQueue />
      <SectionBlock
        title="Conquistas por prova"
        subtitle="Uma tabela por tipo de competição cadastrado. Em cada uma, melhor colocação geral destacada e separada, e a melhor de cada uma das sete provas, só daquele grupo."
      >
        {entries.length ? (
          <BestPositionsByGroupTables
            competitions={data.competitions}
            entries={entries}
            results={results}
          />
        ) : (
          <CompactEmpty title="Nenhuma participação cadastrada ainda" />
        )}
      </SectionBlock>

      <SectionBlock
        title="Linha do tempo da equipe"
        subtitle="Desde 2017, só anos com registro cadastrado. Ano ausente é lacuna de cadastro, não fato inventado."
      >
        {timeline.length === 0 ? (
          <CompactEmpty title="Nenhum ano de legado cadastrado ainda" />
        ) : (
          <ol className="space-y-3">
            {timeline.map((row) => (
              <li key={row.year} className="grid gap-2 sm:grid-cols-[4.5rem_1fr]">
                <span className="font-display text-2xl font-bold leading-none text-yellow-800 dark:text-calango">
                  {row.year}
                </span>
                <div className="min-w-0 space-y-1 text-sm">
                  {row.prototypes.length > 0 && (
                    <div className="flex flex-wrap gap-3">
                      {row.prototypes.map((prototype) => (
                        <span key={prototype.id}
                          className="inline-flex min-w-0 items-center gap-2">
                          <PrototypeCoverThumb prototype={prototype} />
                          <span className="min-w-0">
                            <strong className="block text-xs uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                              Carro
                            </strong>
                            <Link href={prototypeHref(prototype.id)}
                              className={linkCls}>
                              {prototype.name}
                            </Link>
                          </span>
                        </span>
                      ))}
                    </div>
                  )}
                  {row.competitions.map((competition) => {
                    const entry = row.entries.find(
                      (item) => item.competition_id === competition.id);
                    const awardTitles = entry
                      ? awardsForEntry(data, entry.id).map((a) => a.title)
                      : [];
                    const catalogLine = entry
                      ? groupEntryResults(resultsForEntry(data, entry.id))
                        .catalog
                        .filter((row) => row.result?.position)
                        .map((row) =>
                          `${row.event.name} ${row.result?.position}º`)
                        .join(' · ')
                      : '';
                    return (
                      <div key={competition.id} className="space-y-0.5">
                        <p className="break-words">
                          <Link href={competitionHref(competition.id)}
                            className={linkCls}>
                            {competition.name}
                          </Link>
                          {entry && positionLabel(entry)
                            ? ` · geral ${positionLabel(entry)}` : ''}
                          {awardTitles.length
                            ? ` · ${awardTitles.join(' · ')}` : ''}
                          {' '}<SourceLink url={competition.source_url} label="fonte" />
                        </p>
                        {catalogLine && (
                          <p className="break-words text-xs text-neutral-600 dark:text-neutral-400">
                            Provas: {catalogLine}
                          </p>
                        )}
                      </div>
                    );
                  })}
                  {row.competitions.length === 0 && (
                    <p className="text-neutral-600 dark:text-neutral-400">
                      Temporada cadastrada sem competição ligada neste ano.
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </SectionBlock>
      <EventEvolutionPanel />
      <PrototypeComparison />
      <SectionBlock
        title="História para patrocínio"
        subtitle="Folha imprimível da equipe ou de um carro, só com história esportiva, ficha e fontes."
        action={<SponsorshipExport />}
      >
        <p className="break-words text-sm text-neutral-600 dark:text-neutral-400">
          Participantes, observações internas e dados de membro ficam
          fora da exportação.
        </p>
      </SectionBlock>
    </div>
  );
}

/** Especificações mínimas editáveis da página de legado. */
export function PrototypeSpecs({ prototype }: { prototype: Prototype }) {
  const { currentUser, updateRecord, toast } = useHub();
  const canManage = can(currentUser, 'prototypes.manage');
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    traction: prototype.traction ?? '',
    engine: prototype.engine ?? '',
    weight_kg: prototype.weight_kg?.toString().replace('.', ',') ?? '',
    dimensions: prototype.dimensions ?? '',
  });
  const specs = [
    ['Tração', prototype.traction],
    ['Motor', prototype.engine],
    ['Peso', prototype.weight_kg ? `${prototype.weight_kg} kg` : null],
    ['Dimensões', prototype.dimensions],
  ].filter((row): row is [string, string] => Boolean(row[1]));

  const save = async () => {
    const weight = form.weight_kg.trim()
      ? Number(form.weight_kg.replace(/\./g, '').replace(',', '.'))
      : null;
    if (weight !== null && (!Number.isFinite(weight) || weight <= 0)) {
      toast('Peso precisa ser maior que zero.', 'erro');
      return;
    }
    const ok = await updateRecord('prototypes', prototype.id, {
      traction: form.traction.trim() || null,
      engine: form.engine.trim() || null,
      weight_kg: weight,
      dimensions: form.dimensions.trim() || null,
    } as never);
    if (ok) { toast('Especificações do legado salvas.'); setEditing(false); }
  };

  return (
    <section aria-label="Especificações mínimas" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-title text-lg leading-tight">Especificações mínimas</h3>
        {canManage && !editing && (
          <button type="button" className={btnGhost} onClick={() => setEditing(true)}>
            Editar especificações
          </button>
        )}
      </div>
      {specs.length ? (
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          {specs.map(([label, value]) => (
            <div key={label} className="rounded-lg border border-neutral-200 p-2 dark:border-carbon-700">
              <dt className="text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">{label}</dt>
              <dd className="break-words font-medium">{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          Tração, motor, peso e dimensões ainda não cadastrados.
        </p>
      )}
      {editing && (
        <div className="space-y-3 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Tração">
              <input className={inputCls} value={form.traction}
                onChange={(e) => setForm({ ...form, traction: e.target.value })}
                placeholder="Ex.: 4x4" />
            </Field>
            <Field label="Motor">
              <input className={inputCls} value={form.engine}
                onChange={(e) => setForm({ ...form, engine: e.target.value })} />
            </Field>
            <Field label="Peso em kg">
              <input className={inputCls} inputMode="decimal" value={form.weight_kg}
                onChange={(e) => setForm({ ...form, weight_kg: e.target.value })} />
            </Field>
            <Field label="Dimensões">
              <input className={inputCls} value={form.dimensions}
                onChange={(e) => setForm({ ...form, dimensions: e.target.value })}
                placeholder="Comprimento, largura e altura com unidade" />
            </Field>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={btnGhost} onClick={() => setEditing(false)}>
              Cancelar
            </button>
            <button type="button" className={btnPrimary} onClick={save}>
              Salvar especificações
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/** Galeria do carro mais fotos de premiação das participações dele. */
export function PrototypeGallery({ prototype }: { prototype: Prototype }) {
  const {
    data, mode, currentUser, addRecordReturning, removeRecord, toast,
  } = useHub();
  const canManage = can(currentUser, 'prototypes.manage');
  const [photo, setPhoto] = useState<OptimizedCoverPhoto | null>(null);
  const [caption, setCaption] = useState('');
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const gallery = (data.prototype_photos ?? [])
    .filter((item) => item.prototype_id === prototype.id)
    .sort((a, b) => a.sort_order - b.sort_order
      || a.created_at.localeCompare(b.created_at));
  const awardPhotos = entriesForPrototype(data, prototype.id)
    .flatMap((entry) => awardsForEntry(data, entry.id)
      .filter((award) => award.photo_path)
      .map((award) => ({ award, entry })));

  const save = async () => {
    if (!photo) return;
    setBusy(true);
    try {
      let path = photo.dataUrl;
      if (mode !== 'demo') {
        const ext = photo.mime === 'image/png' ? 'png'
          : photo.mime === 'image/jpeg' ? 'jpg' : 'webp';
        path = `${prototype.id}/galeria/${crypto.randomUUID()}.${ext}`;
        await uploadStoredPhoto(PROTOTYPE_PHOTO_BUCKET, path, photo);
      }
      const id = await addRecordReturning('prototype_photos', {
        prototype_id: prototype.id,
        photo_path: path,
        caption: caption.trim() || null,
        sort_order: gallery.length,
      });
      if (!id) {
        if (mode !== 'demo') await removeStoredPhoto(PROTOTYPE_PHOTO_BUCKET, path);
        return;
      }
      toast('Foto adicionada à galeria do legado.');
      setPhoto(null); setCaption(''); setAdding(false);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Não foi possível gravar a foto.', 'erro');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Galeria do protótipo" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-title text-lg leading-tight">Galeria</h3>
        {canManage && !adding && (
          <button type="button" className={btnGhost} onClick={() => setAdding(true)}>
            Adicionar foto
          </button>
        )}
      </div>
      {gallery.length === 0 && awardPhotos.length === 0 ? (
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          Nenhuma foto de galeria ou premiação cadastrada para este carro.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {gallery.map((item) => (
            <figure key={item.id} className="min-w-0 space-y-1">
              <StoredPhoto
                bucket={PROTOTYPE_PHOTO_BUCKET}
                path={item.photo_path}
                alt={item.caption || `Foto de ${prototype.name}`}
                className="aspect-video w-full rounded-lg bg-neutral-900 object-contain"
              />
              <figcaption className="break-words text-xs text-neutral-600 dark:text-neutral-400">
                {item.caption || 'Foto do carro'}
                {item.taken_at ? ` · ${fmtDate(item.taken_at)}` : ''}
              </figcaption>
              {canManage && (
                <DeleteButton
                  label="Remover"
                  confirmLabel="Remove esta foto da galeria e o arquivo dela. Não há desfazer."
                  onConfirm={async () => {
                    const ok = await removeRecord('prototype_photos', item.id);
                    if (ok && !item.photo_path.startsWith('data:')) {
                      await removeStoredPhoto(PROTOTYPE_PHOTO_BUCKET, item.photo_path);
                    }
                    if (ok) toast('Foto removida da galeria.');
                    return ok;
                  }}
                />
              )}
            </figure>
          ))}
          {awardPhotos.map(({ award }) => (
            <figure key={award.id} className="min-w-0 space-y-1">
              <StoredPhoto
                bucket={COMPETITION_PHOTO_BUCKET}
                path={award.photo_path!}
                alt={`Foto da premiação ${award.title}`}
                className="aspect-video w-full rounded-lg bg-neutral-900 object-contain"
              />
              <figcaption className="break-words text-xs text-neutral-600 dark:text-neutral-400">
                Premiação: {award.title}
              </figcaption>
            </figure>
          ))}
        </div>
      )}
      {adding && (
        <div className="space-y-3 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
          <PhotoPicker label="Foto da galeria" aspect="livre" value={photo} onChange={setPhoto} />
          <Field label="Legenda">
            <input className={inputCls} value={caption}
              onChange={(e) => setCaption(e.target.value)} />
          </Field>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={btnGhost}
              onClick={() => { setPhoto(null); setAdding(false); }}>
              Cancelar
            </button>
            <button type="button" className={btnPrimary}
              disabled={!photo || busy} onClick={save}>
              {busy ? 'Gravando foto' : 'Salvar na galeria'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/** Checklist de box reutilizável por evento. */
export function CompetitionBoxChecklist({
  competition, recolhido = false,
}: {
  competition: Competition;
  /** Etapa passada: registro recolhido no fim do painel. */
  recolhido?: boolean;
}) {
  const { data, currentUser, addRecordReturning, updateRecord, removeRecord, toast } = useHub();
  const canManage = can(currentUser, 'competitions.manage');
  const names = useNames();
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const items = (data.competition_checklists ?? [])
    .filter((item) => item.competition_id === competition.id)
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)
      || a.created_at.localeCompare(b.created_at));
  const progress = checklistProgress(items);
  const missing = missingBoxChecklistItems(items);

  const applyTemplate = async () => {
    setBusy(true);
    let created = 0;
    for (const item of missing) {
      const id = await addRecordReturning('competition_checklists', {
        competition_id: competition.id,
        title: item.title,
        category: item.category,
        template_key: item.template_key,
        sort_order: item.sort_order,
        is_done: false,
      });
      if (id) created += 1;
    }
    setBusy(false);
    toast(created
      ? `Checklist de box aplicado: ${created} itens novos, sem duplicar os existentes.`
      : 'Checklist de box já estava completo neste evento.');
  };

  const copyFromPrevious = async () => {
    const previous = data.competitions
      .filter((c) => c.id !== competition.id)
      .sort((a, b) => (b.starts_at ?? '').localeCompare(a.starts_at ?? ''))
      .find((c) => (data.competition_checklists ?? [])
        .some((item) => item.competition_id === c.id));
    if (!previous) {
      toast('Nenhum evento anterior com checklist para copiar.', 'erro');
      return;
    }
    const sourceItems = (data.competition_checklists ?? [])
      .filter((item) => item.competition_id === previous.id);
    const existingTitles = new Set(items.map((item) => item.title.toLowerCase()));
    setBusy(true);
    let created = 0;
    for (const item of sourceItems) {
      if (existingTitles.has(item.title.toLowerCase())) continue;
      const id = await addRecordReturning('competition_checklists', {
        competition_id: competition.id,
        title: item.title,
        category: item.category ?? null,
        subsystem_id: item.subsystem_id ?? null,
        sort_order: item.sort_order ?? created,
        notes: item.notes ?? null,
        is_done: false,
      });
      if (id) created += 1;
    }
    setBusy(false);
    toast(created
      ? `Checklist copiado de ${previous.name}: ${created} itens, todos desmarcados.`
      : 'Nada novo para copiar deste evento.');
  };

  const body = (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!recolhido && (
          <h3 className="font-title text-lg leading-tight">
            Checklist de box
            {progress.total ? ` (${progress.done}/${progress.total})` : ''}
          </h3>
        )}
        {canManage && (
          <span className="flex flex-wrap gap-2">
            <button type="button" className={btnGhost} disabled={busy} onClick={applyTemplate}>
              Aplicar modelo de box
            </button>
            <button type="button" className={btnGhost} disabled={busy} onClick={copyFromPrevious}>
              Copiar do evento anterior
            </button>
          </span>
        )}
      </div>
      <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
        Reaplicar o modelo não duplica item; copiar traz desmarcado.
      </p>
      {items.length === 0 ? (
        <CompactEmpty title="Nenhum item de box neste evento" />
      ) : (
        <ul className="space-y-1.5 text-sm">
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-2">
              <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2">
                <input
                  type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-yellow-400"
                  checked={item.is_done} disabled={!canManage}
                  onChange={async (event) => {
                    const done = event.target.checked;
                    const ok = await updateRecord('competition_checklists', item.id, {
                      is_done: done,
                      completed_at: done ? new Date().toISOString() : null,
                      completed_by: done ? currentUser?.id ?? null : null,
                      updated_at: new Date().toISOString(),
                    } as never);
                    if (ok) toast(done ? 'Item de box concluído.' : 'Item de box reaberto.');
                  }}
                />
                <span className="min-w-0">
                  <span className={`break-words ${item.is_done ? 'line-through opacity-70' : ''}`}>
                    {item.title}
                    {item.category ? <span className="ml-2"><Pill>{item.category}</Pill></span> : null}
                  </span>
                  {item.is_done && (item.completed_by || item.completed_at) && (
                    <span className="block break-words text-xs text-neutral-600 dark:text-neutral-400">
                      Concluído
                      {item.completed_by ? ` por ${names.member(item.completed_by)}` : ''}
                      {item.completed_at ? ` em ${fmtDate(item.completed_at)}` : ''}
                    </span>
                  )}
                </span>
              </label>
              {canManage && (
                <DeleteButton
                  label="Remover"
                  confirmLabel={`Remove o item “${item.title}” deste checklist.`}
                  onConfirm={async () => {
                    const ok = await removeRecord('competition_checklists', item.id);
                    if (ok) toast('Item de box removido.');
                    return ok;
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {canManage && (
        <div className="flex flex-wrap gap-2">
          <input
            className={`${inputCls} min-w-0 flex-1`} value={title}
            aria-label="Novo item do checklist de box"
            placeholder="Novo item do box"
            onChange={(e) => setTitle(e.target.value)}
          />
          <button
            type="button" className={btnPrimary} disabled={!title.trim()}
            onClick={async () => {
              const id = await addRecordReturning('competition_checklists', {
                competition_id: competition.id,
                title: title.trim(),
                category: 'Box',
                sort_order: items.length,
                is_done: false,
              });
              if (id) { setTitle(''); toast('Item de box adicionado.'); }
            }}
          >
            Adicionar
          </button>
        </div>
      )}
    </div>
  );
  if (recolhido) {
    return (
      <details className="rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700">
        <summary className="cursor-pointer font-title text-lg leading-tight">
          Checklist de box
          {progress.total ? ` (${progress.done}/${progress.total})` : ''}
        </summary>
        <div className="pt-2">{body}</div>
      </details>
    );
  }
  return (
    <section aria-label="Checklist de box">{body}</section>
  );
}

/**
 * Gráficos do subsistema como resultado por prova: estrutura visível,
 * importação guiada com prévia e extração logada declarada pendente.
 */
export function GuidedChartResults({ entry }: { entry: CompetitionEntry }) {
  const { data, currentUser, addRecordReturning, toast } = useHub();
  const canManage = can(currentUser, 'competitions.manage');
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const existing = resultsForEntry(data, entry.id);
  const rows = useMemo(
    () => parseGuidedResults(text, existing), [text, existing]);
  const chartRows = existing.filter(
    (result) => result.measure_value !== null
      && result.measure_value !== undefined);
  // Barra só compara a mesma prova na mesma unidade, contra o maior
  // valor cadastrado dela. Unidade diferente nunca divide escala.
  const historyMax = (result: (typeof chartRows)[number]) => {
    const peers = competitionResults(data).filter((peer) =>
      peer.measure_value !== null && peer.measure_value !== undefined
      && (peer.measure_unit ?? '') === (result.measure_unit ?? '')
      && (result.event_key
        ? peer.event_key === result.event_key
        : peer.event_name === result.event_name));
    return {
      count: peers.length,
      max: Math.max(...peers.map((p) => Math.abs(p.measure_value ?? 0)), 0),
    };
  };

  const importRows = async () => {
    const valid = rows.filter((row) => !row.error && !row.duplicate);
    if (!valid.length) {
      toast('Nenhuma linha nova e válida na prévia.', 'erro');
      return;
    }
    setBusy(true);
    let created = 0;
    for (const row of valid) {
      const id = await addRecordReturning('competition_results', {
        entry_id: entry.id,
        event_name: row.event_name,
        event_key: row.event_key,
        event_kind: row.event_kind,
        position: row.position,
        points: row.points,
        measure: row.measure,
        measure_value: row.measure_value,
        measure_unit: row.measure_unit,
        status: row.status,
        source_label: 'Gráfico do subsistema extraído manualmente',
        notes: 'Importado pela prévia guiada após conferência humana.',
      });
      if (id) created += 1;
    }
    setBusy(false);
    toast(`${created} resultados de gráfico gravados. Duplicados e erros ficaram fora.`);
    if (created) { setText(''); setOpen(false); }
  };

  return (
    <section aria-label="Gráficos do subsistema" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold">Gráficos do subsistema como dado de prova</h4>
        {canManage && (
          <button type="button" className={btnGhost} onClick={() => setOpen(!open)}>
            {open ? 'Fechar importação guiada' : 'Importar gráfico conferido'}
          </button>
        )}
      </div>
      <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
        Gráficos do site antigo seguem atrás de login: extração
        logada é pendência declarada.
      </p>
      {chartRows.length > 0 && (
        <ul className="space-y-1.5 text-sm">
          {chartRows.map((result) => {
            const history = historyMax(result);
            return (
              <li key={result.id}>
                <span className="flex flex-wrap justify-between gap-2">
                  <span className="break-words font-medium">{result.event_name}</span>
                  <span>{result.measure}</span>
                </span>
                {history.count > 1 && history.max > 0 && (
                  <span
                    className="mt-1 block h-2 overflow-hidden rounded bg-neutral-200 dark:bg-carbon-800"
                    title={`Magnitude comparada ao maior valor cadastrado de ${result.event_name} na mesma unidade`}
                  >
                    <span
                      className="block h-full bg-calango"
                      style={{ width: `${Math.max(4, Math.abs(result.measure_value ?? 0) / history.max * 100)}%` }}
                    />
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {open && (
        <div className="space-y-3 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
          <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            Uma linha por prova: prova; tipo; colocação; pontos;
            valor; unidade. Nomes esperados:{' '}
            {POWERTRAIN_CHART_EVENTS.join(', ')}. A colocação geral
            se cadastra na participação, separada das provas. Confira
            a prévia antes de gravar.
          </p>
          <textarea
            rows={6} className={inputCls} value={text}
            aria-label="Linhas do gráfico para importar"
            placeholder={'Tração; Dinâmica; 5; 120; 850; N'}
            onChange={(e) => setText(e.target.value)}
          />
          {rows.length > 0 && (
            <ul className="space-y-1 text-sm">
              {rows.map((row, index) => (
                <li key={index} className="break-words">
                  {row.event_name || 'Sem prova'} · {row.event_kind}
                  {row.position ? ` · ${row.position}º` : ''}
                  {row.points !== null ? ` · ${row.points} pontos` : ''}
                  {row.measure ? ` · ${row.measure}` : ''}
                  {row.duplicate ? ' · duplicado, fora da importação' : ''}
                  {row.error ? ` · erro: ${row.error}` : ''}
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={btnGhost} onClick={() => setOpen(false)}>
              Cancelar
            </button>
            <button type="button" className={btnPrimary}
              disabled={busy || !rows.some((row) => !row.error && !row.duplicate)}
              onClick={importRows}>
              {busy ? 'Gravando' : 'Gravar linhas revisadas'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
