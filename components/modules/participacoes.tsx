'use client';

// Participações competição x protótipo: painéis da competição e do
// protótipo e entrada guiada de histórico. Base, resumos e editores
// vivem em participacoes-base.tsx, participacoes-resumo.tsx e
// participacoes-editores.tsx (OR7); este arquivo guarda os painéis e
// re-exporta o resto para não quebrar imports existentes. A
// participação é o registro central: colocação geral, pontos, número
// do carro e categoria moram nela, e resultado por prova e premiação
// penduram nela. Provas são o catálogo fixo das sete
// (lib/provas-competicao.ts, migration 0044), cada uma com colocação
// própria, separadas da geral. Escrita segue a permissão do lado de
// onde se age; sem as migrations 0039/0040 a tela declara a falta.

import Link from 'next/link';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { competitionTiming } from '@/lib/competitions';
import { COMPETITION_PHOTO_BUCKET, PROTOTYPE_PHOTO_BUCKET, removeStoredPhoto, uploadStoredPhoto, type OptimizedCoverPhoto } from '@/lib/cover-photo';
import { fmtDate } from '@/lib/format';
import { canHierarquia as can } from '@/lib/hierarquia';
import { bestByEvent, catalogResultInputs, displayEventName, filledCatalogCount, groupEntryResults, type CatalogResultInput } from '@/lib/provas-competicao';
import { AWARD_TYPES, ENTRY_STATUSES, prototypeCoverPath, validateAwardCoherence } from '@/lib/prototypes';
import { useHub } from '@/lib/store';
import type { Competition, CompetitionAward, CompetitionEntry, CompetitionResult, Prototype } from '@/lib/types';
import { btnGhost, btnPrimary, Field, inputCls, Modal } from '../ui';
import { CompactEmpty, Pill, SeasonSelect } from './shared';
import { hasWaitingResidual } from '@/lib/graph';
import {
  TravandoTravadoPor, useEmbeddedWaitingSummary,
} from './mapa-resumo';
import { CompetitionBoxChecklist, GuidedChartResults, PrototypeGallery, PrototypeSpecs } from './legado';
import { competitionHref, prototypeHref } from '@/lib/historia';
import { CompetitionParticipantsPanel, EventEvolutionPanel, LiveResultMode, SponsorshipExport } from './historia';
import {
  AWARDS, ENTRIES, RESULTS, awardsForEntry, bestOverallPosition,
  competitionEntries, competitionResults, coverPathOf,
  entriesForCompetition, entriesForPrototype, entryPayload,
  parseOptionalInt, pointsLabel, positionLabel, resultsForEntry,
  sortPrototypesForDisplay, validateEntryInput, type EntryInput,
} from './participacoes-base';
import {
  BestPositionsByGroupTables, CatalogResultsFields, CatalogResultsGrid,
  EntriesMigrationNotice, OverallHighlight, PhotoPicker,
  PrototypeCoverThumb, StoredPhoto, applyCatalogRows,
  validateCatalogRows,
} from './participacoes-resumo';
import {
  AwardEditor, DeleteButton, EntryEditor, ResultEditor,
} from './participacoes-editores';

// Compatibilidade (OR7): imports existentes de participacoes.tsx
// continuam valendo; a implementação vive em base, resumo e editores.
export {
  awardsForEntry, bestOverallPosition, competitionAwards,
  competitionEntries, competitionResults, coverPathOf,
  entriesForCompetition, entriesForPrototype, positionLabel,
  resultsForEntry, sortPrototypesForDisplay,
  suggestedPrototypeForCompetitionFor,
} from './participacoes-base';
export {
  BestPositionsByGroupTables, CatalogResultsFields, CatalogResultsGrid,
  EntriesMigrationNotice, OverallHighlight, PhotoPicker,
  PrototypeCoverThumb, StoredPhoto,
} from './participacoes-resumo';
export { DeleteButton } from './participacoes-editores';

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
          <h4 className="font-display text-base font-bold leading-tight">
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
          <h4 className="font-display text-base font-bold leading-tight">Premiações</h4>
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
          pastOrDisputed && filled < 7
            ? (filled === 0
              ? 'colocações por prova não cadastradas (0 de 7)'
              : `colocações por prova ${filled} de 7 cadastradas`)
            : null,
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
          <h3 className="font-display text-lg font-bold leading-tight">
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
                          {season.year}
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
  const waitingSummary = useEmbeddedWaitingSummary(
    'prototipo', prototype?.id ?? '');
  if (!prototype) return null;

  // Legado é página de história: aposentado sem espera aberta
  // residual abre direto na capa, sem seção vazia no topo. Com
  // resíduo, a seção aparece declarada, porque tarefa aberta de
  // carro aposentado é justamente o que precisa ser encerrado.
  const retired = ['Aposentado', 'Arquivado', 'Concluído']
    .includes(prototype.status);
  const showWaiting = !retired || hasWaitingResidual(waitingSummary);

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
              ? season.year
              : 'Sem ano cadastrado'}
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
            ...(showWaiting ? [['carro-travando', 'Travando']] : []),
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

        {showWaiting && (
          <div id="carro-travando" className="scroll-mt-4">
            <TravandoTravadoPor
              kind="prototipo" id={prototype.id} label={prototype.name}
              summary={waitingSummary}
              note={retired
                ? 'Resíduo aberto de carro aposentado: ainda existe espera ou bloqueio neste escopo. Encerre ou transfira para o carro atual.'
                : undefined} />
          </div>
        )}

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
            <h3 className="font-display text-lg font-bold leading-tight">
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
              <h4 className="font-display text-base font-bold leading-tight">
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
    return season ? String(season.year) : 'sem ano';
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
    <h3 className="font-display text-lg font-bold leading-tight">{text}</h3>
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
                  Ano
                </span>
                <SeasonSelect
                  value={newCar.season_id}
                  onChange={(seasonId) => setNewCar({ ...newCar, season_id: seasonId })}
                  emptyLabel="Sem ano conhecido"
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
            <h4 className="font-display text-base font-bold leading-tight">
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
