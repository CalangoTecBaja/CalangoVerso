'use client';

// R3 + R4: destaques, fila de completude, comparação, exportação,
// evolução, participantes e resultado ao vivo. A leitura deriva do
// cadastro; escrita continua nas permissões existentes.

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { competitionTiming, groupCompetitions } from '@/lib/competitions';
import { PROTOTYPE_PHOTO_BUCKET } from '@/lib/cover-photo';
import { daysUntil, fmtDate } from '@/lib/format';
import { canHierarquia as can } from '@/lib/hierarquia';
import {
  COMPETITION_PARTICIPANT_ROLES, comparePrototypes, competitionHref,
  eventEvolution, legacyCompletenessQueue, liveResultProgress,
  prototypeHref, sponsorshipExport,
} from '@/lib/historia';
import { checklistProgress, sourcePatchIfEmpty } from '@/lib/legado';
import { catalogResultInputs, groupEntryResults } from '@/lib/provas-competicao';
import { RESULT_STATUSES } from '@/lib/prototypes';
import { useHub } from '@/lib/store';
import type { Competition, CompetitionEntry, Prototype } from '@/lib/types';
import { btnGhost, btnPrimary, Field, inputCls, Modal } from '../ui';
import {
  awardsForEntry, competitionAwards, competitionEntries,
  competitionResults, coverPathOf, DeleteButton, entriesForCompetition,
  entriesForPrototype, positionLabel, PrototypeCoverThumb,
  PrototypeEntrySummary, resultsForEntry, StoredPhoto,
} from './participacoes';
import { CompactEmpty, Pill, SectionBlock, useNames } from './shared';

const linkCls = 'font-bold text-yellow-800 hover:underline dark:text-calango';
const selectCls = 'min-h-10 max-w-full rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm dark:border-carbon-700 dark:bg-carbon-850';

export function CurrentPrototypeHighlight({
  prototype, onOpen,
}: {
  prototype: Prototype | undefined;
  onOpen: (id: string) => void;
}) {
  const { data } = useHub();
  if (!prototype) {
    return (
      <SectionBlock title="Carro da temporada atual">
        <CompactEmpty title="Nenhum carro ligado à temporada atual." />
      </SectionBlock>
    );
  }
  const season = data.seasons.find((item) => item.id === prototype.season_id);
  const entry = entriesForPrototype(data, prototype.id)
    .find((item) => {
      const competition = data.competitions.find(
        (c) => c.id === item.competition_id);
      return competition
        && competitionTiming(competition) !== 'passada';
    });
  const next = entry
    ? data.competitions.find((c) => c.id === entry.competition_id)
    : undefined;
  const cover = coverPathOf(prototype);
  return (
    <SectionBlock
      title="Carro da temporada atual"
      subtitle={season ? `${season.name} (${season.year})` : undefined}
      className="border-calango/60"
    >
      <div className="grid gap-4 md:grid-cols-[minmax(0,1.35fr)_minmax(16rem,1fr)]">
        {cover ? (
          <StoredPhoto
            bucket={PROTOTYPE_PHOTO_BUCKET}
            path={cover}
            alt={`Foto de capa de ${prototype.name}`}
            className="aspect-video w-full rounded-xl bg-neutral-900 object-contain"
          />
        ) : (
          <div className="grid aspect-video place-items-center rounded-xl border border-dashed border-neutral-300 px-4 text-center font-semibold text-neutral-600 dark:border-carbon-700 dark:text-neutral-400">
            Sem foto de capa cadastrada
          </div>
        )}
        <div className="min-w-0 space-y-3">
          <div>
            <h3 className="font-title text-3xl leading-tight">{prototype.name}</h3>
            <p className="mt-1 flex flex-wrap gap-1.5">
              <Pill tone="yellow">{prototype.status}</Pill>
              <Pill>temporada atual</Pill>
            </p>
          </div>
          {prototype.description && (
            <p className="break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
              {prototype.description}
            </p>
          )}
          <p className="break-words text-sm">
            <PrototypeEntrySummary prototypeId={prototype.id} />
          </p>
          <p className="break-words text-sm text-neutral-600 dark:text-neutral-400">
            {next ? (
              <>
                Próxima etapa ligada:{' '}
                <Link href={competitionHref(next.id)} className={linkCls}>
                  {next.name}
                </Link>
                {' · '}{fmtDate(next.starts_at ?? next.ends_at)}
              </>
            ) : 'Nenhuma próxima etapa ligada a este carro.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnPrimary}
              onClick={() => onOpen(prototype.id)}>
              Abrir legado do carro
            </button>
            <Link href={prototypeHref(prototype.id)} className={btnGhost}>
              Link direto
            </Link>
          </div>
        </div>
      </div>
    </SectionBlock>
  );
}

export function NextCompetitionHighlight({
  onOpen,
}: {
  onOpen: (id: string) => void;
}) {
  const { data } = useHub();
  const grouped = groupCompetitions(data.competitions);
  const competition = grouped.upcoming[0];
  // CE5: sem etapa futura, uma linha só, sem bloco vazio do tamanho
  // do destaque empurrando a lista para baixo.
  if (!competition) {
    return (
      <p className="mb-4 break-words text-sm text-neutral-600 dark:text-neutral-400">
        Nenhuma competição futura ou em andamento cadastrada.
        Cadastre em Nova competição, na lista abaixo.
      </p>
    );
  }
  const timing = competitionTiming(competition);
  const days = daysUntil(competition.starts_at ?? competition.ends_at);
  const entries = entriesForCompetition(data, competition.id);
  const checklist = (data.competition_checklists ?? [])
    .filter((item) => item.competition_id === competition.id);
  const progress = checklistProgress(checklist);
  const participants = (data.competition_participants ?? [])
    .filter((item) => item.competition_id === competition.id);
  const missingResults = entries.reduce((sum, entry) => sum
    + liveResultProgress(resultsForEntry(data, entry.id)).missing.length, 0);
  // CE1: status só quando acrescenta intenção que a data não diz;
  // pílula só para pendência com prazo, sem contagem neutra.
  const intention = timing === 'futura'
    && ['Inscrita', 'Em preparação'].includes(competition.status)
    ? competition.status : null;
  const pendingPills = [
    !progress.total
      ? <Pill key="box" tone="yellow">Box sem checklist</Pill>
      : progress.done < progress.total
        ? (
          <Pill key="box" tone="yellow">
            Box {progress.done}/{progress.total}
          </Pill>
        ) : null,
    participants.length === 0
      ? <Pill key="pessoas" tone="yellow">Sem participantes registrados</Pill>
      : null,
    timing === 'andamento' && missingResults > 0
      ? (
        <Pill key="provas" tone="yellow">
          {missingResults} {missingResults === 1 ? 'prova faltando' : 'provas faltando'}
        </Pill>
      ) : null,
  ].filter(Boolean);
  return (
    <SectionBlock
      title={timing === 'andamento' ? 'Etapa em andamento' : 'Próxima etapa'}
      subtitle={timing === 'futura' && days !== null
        ? `Começa em ${days} ${days === 1 ? 'dia' : 'dias'}.` : undefined}
      className="border-calango/60"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h3 className="font-title text-3xl leading-tight">{competition.name}</h3>
          <p className="mt-1 break-words text-sm text-neutral-600 dark:text-neutral-400">
            {[fmtDate(competition.starts_at ?? competition.ends_at),
              competition.location, intention]
              .filter(Boolean).join(' · ')}
          </p>
          <p className="mt-2 break-words text-sm">
            {entries.length ? entries.map((entry) => {
              const prototype = data.prototypes.find(
                (item) => item.id === entry.prototype_id);
              return prototype ? (
                <span key={entry.id} className="mr-3 inline-flex items-center gap-2">
                  <PrototypeCoverThumb prototype={prototype} />
                  <Link href={prototypeHref(prototype.id)} className={linkCls}>
                    {prototype.name}
                  </Link>
                </span>
              ) : null;
            }) : 'Sem carro ligado.'}
          </p>
          {pendingPills.length > 0 && (
            <p className="mt-2 flex flex-wrap gap-1.5 text-sm">
              {pendingPills}
            </p>
          )}
        </div>
        <button type="button" className={btnPrimary}
          onClick={() => onOpen(competition.id)}>
          Abrir painel da etapa
        </button>
      </div>
    </SectionBlock>
  );
}

export function LegacyWorkQueue() {
  const { data, currentUser, updateRecord, toast } = useHub();
  const canManage = can(currentUser, 'competitions.manage');
  const [linkingId, setLinkingId] = useState<string | null>(null);
  const [kind, setKind] = useState('');
  const [showAll, setShowAll] = useState(false);
  const queue = useMemo(() => legacyCompletenessQueue({
    prototypes: data.prototypes,
    competitions: data.competitions,
    entries: competitionEntries(data),
    results: competitionResults(data),
    awards: competitionAwards(data),
    photos: data.prototype_photos ?? [],
    participants: data.competition_participants ?? [],
    checklists: data.competition_checklists ?? [],
  }), [data]);
  const filtered = kind ? queue.filter((item) => item.kind === kind) : queue;
  const visible = showAll ? filtered : filtered.slice(0, 12);
  return (
    <SectionBlock
      title="Completude do legado"
      subtitle={queue.length
        ? `${queue.length} ${queue.length === 1 ? 'pendência acionável' : 'pendências acionáveis'}, da mais urgente para a menos urgente.`
        : 'Nenhuma pendência de completude no cadastro atual.'}
      action={queue.length ? (
        <select aria-label="Filtrar pendências do legado" className={selectCls}
          value={kind} onChange={(event) => setKind(event.target.value)}>
          <option value="">Todas as pendências</option>
          <option value="participacao">Participações</option>
          <option value="etapa">Etapas</option>
          <option value="carro">Carros</option>
          <option value="premiacao">Premiações</option>
        </select>
      ) : undefined}
    >
      {filtered.length === 0 ? (
        <CompactEmpty title={queue.length
          ? 'Nenhuma pendência neste recorte.'
          : 'Legado completo nos critérios desta fila.'} />
      ) : (
        <>
          <ol className="space-y-2 text-sm">
            {visible.map((item) => (
              <li key={item.id}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700">
                <span className="min-w-0 flex-1 basis-64">
                  <strong className="break-words">{item.title}</strong>
                  <span className="block break-words text-neutral-600 dark:text-neutral-400">
                    {item.detail}
                  </span>
                </span>
                {item.sourceAction && canManage ? (
                  <button
                    type="button" className={btnGhost}
                    disabled={linkingId === item.id}
                    onClick={async () => {
                      const competition = data.competitions.find(
                        (c) => c.id === item.sourceAction?.competitionId);
                      if (!competition || !item.sourceAction) return;
                      const patch = sourcePatchIfEmpty(competition, {
                        url: item.sourceAction.url,
                        label: item.sourceAction.label,
                      });
                      if (!patch) {
                        toast('Fonte já cadastrada. Nada foi sobrescrito.');
                        return;
                      }
                      setLinkingId(item.id);
                      const ok = await updateRecord(
                        'competitions', competition.id, patch as never);
                      setLinkingId(null);
                      if (ok) {
                        toast('Fonte oficial ligada sem alterar o cadastro manual.');
                      }
                    }}
                  >
                    {linkingId === item.id ? 'Ligando' : item.action}
                  </button>
                ) : (
                  <Link href={item.href} className={btnGhost}>{item.action}</Link>
                )}
              </li>
            ))}
          </ol>
          {filtered.length > visible.length && (
            <button type="button" className={`${btnGhost} mt-3`}
              onClick={() => setShowAll(true)}>
              Mostrar todas as {filtered.length} pendências
            </button>
          )}
          {showAll && filtered.length > 12 && (
            <button type="button" className={`${btnGhost} mt-3`}
              onClick={() => setShowAll(false)}>
              Mostrar só as primeiras
            </button>
          )}
        </>
      )}
    </SectionBlock>
  );
}

export function PrototypeComparison() {
  const { data } = useHub();
  const [leftId, setLeftId] = useState('');
  const [rightId, setRightId] = useState('');
  const left = data.prototypes.find((item) => item.id === leftId)
    ?? data.prototypes[0];
  const right = data.prototypes.find((item) => item.id === rightId)
    ?? data.prototypes.find((item) => item.id !== left?.id);
  if (data.prototypes.length < 2 || !left || !right) {
    return (
      <details className="rounded-xl border border-neutral-200 bg-white px-4 py-3 dark:border-carbon-700 dark:bg-carbon-850">
        <summary className="cursor-pointer font-title text-xl leading-tight">
          Comparar carros
        </summary>
        <div className="pt-3">
          <CompactEmpty title="Cadastre ao menos dois carros para comparar." />
        </div>
      </details>
    );
  }
  const sides = comparePrototypes(left, right, {
    seasons: data.seasons,
    entries: competitionEntries(data),
    results: competitionResults(data),
    awards: competitionAwards(data),
  });
  const rows: [string, (side: (typeof sides)[number]) => string][] = [
    ['Temporada', (side) => side.seasonLabel],
    ['Status', (side) => side.prototype.status],
    ['Tração', (side) => side.prototype.traction || 'Não cadastrada'],
    ['Motor', (side) => side.prototype.engine || 'Não cadastrado'],
    ['Peso', (side) => side.prototype.weight_kg
      ? `${side.prototype.weight_kg} kg` : 'Não cadastrado'],
    ['Dimensões', (side) => side.prototype.dimensions || 'Não cadastradas'],
    ['Competições ligadas', (side) => String(side.entries)],
    ['Competições disputadas', (side) => String(side.disputed)],
    ['Melhor geral', (side) => side.bestOverall
      ? `${side.bestOverall}º` : 'Sem registro'],
    ['Pódios na geral', (side) => String(side.podiums)],
    ['Premiações', (side) => String(side.awards)],
    ...sides[0].bestByEvent.map((row, index): [string, (side: (typeof sides)[number]) => string] => [
      `Melhor em ${row.name}`,
      (side) => side.bestByEvent[index]?.position
        ? `${side.bestByEvent[index].position}º` : 'Sem registro',
    ]),
  ];
  // CE4: comparação mora em Protótipos e nasce recolhida, aberta por
  // clique, em vez de tabela permanente.
  return (
    <details className="rounded-xl border border-neutral-200 bg-white px-4 py-3 dark:border-carbon-700 dark:bg-carbon-850">
      <summary className="cursor-pointer font-title text-xl leading-tight">
        Comparar carros
      </summary>
      <div className="pt-3">
      <div className="mb-3 grid gap-2 sm:grid-cols-2">
        {[
          ['Primeiro carro', left.id, setLeftId],
          ['Segundo carro', right.id, setRightId],
        ].map(([label, value, setter]) => (
          <Field key={label as string} label={label as string}>
            <select className={inputCls} value={value as string}
              onChange={(event) => (setter as (id: string) => void)(event.target.value)}>
              {data.prototypes.map((prototype) => (
                <option key={prototype.id} value={prototype.id}>
                  {prototype.name}
                </option>
              ))}
            </select>
          </Field>
        ))}
      </div>
      {left.id === right.id ? (
        <CompactEmpty title="Escolha dois carros diferentes para comparar." />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-left text-sm">
            <thead>
              <tr className="border-b border-neutral-200 dark:border-carbon-700">
                <th scope="col" className="px-2 py-2">Critério</th>
                {sides.map((side) => (
                  <th key={side.prototype.id} scope="col" className="px-2 py-2">
                    <Link href={prototypeHref(side.prototype.id)} className={linkCls}>
                      {side.prototype.name}
                    </Link>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, value]) => (
                <tr key={label}
                  className="border-b border-neutral-100 last:border-0 dark:border-carbon-800">
                  <th scope="row" className="px-2 py-2 font-semibold">{label}</th>
                  {sides.map((side) => (
                    <td key={side.prototype.id} className="break-words px-2 py-2">
                      {value(side)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </div>
    </details>
  );
}

export function SponsorshipExport({
  prototype,
}: {
  prototype?: Prototype | null;
}) {
  const { data } = useHub();
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState(prototype?.id ?? '');
  const selected = prototype
    ?? data.prototypes.find((item) => item.id === selectedId)
    ?? null;
  const sheet = sponsorshipExport({
    prototype: selected,
    seasons: data.seasons,
    prototypes: data.prototypes,
    competitions: data.competitions,
    entries: competitionEntries(data),
    results: competitionResults(data),
    awards: competitionAwards(data),
  });
  const cover = selected ? coverPathOf(selected) : null;
  return (
    <>
      <button type="button" className={btnGhost} onClick={() => setOpen(true)}>
        Exportar para patrocínio
      </button>
      <Modal open={open} onClose={() => setOpen(false)}
        title="Exportação para patrocínio" wide>
        <div className="space-y-4">
          {!prototype && (
            <Field label="Recorte da exportação">
              <select className={inputCls} value={selectedId}
                onChange={(event) => setSelectedId(event.target.value)}>
                <option value="">Equipe inteira</option>
                {data.prototypes.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
            </Field>
          )}
          <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            A folha leva só história esportiva, ficha do carro e fontes.
            Participantes, observações internas e dados de membro ficam fora.
          </p>
          <article className="print-export rounded-xl border border-neutral-300 bg-white p-5 text-neutral-900">
            <p className="text-xs font-bold uppercase tracking-widest text-yellow-800">
              CalangoTec Baja
            </p>
            <h3 className="mt-1 font-title text-4xl leading-tight">{sheet.title}</h3>
            <p className="mt-1 text-sm text-neutral-600">{sheet.subtitle}</p>
            {cover && selected && (
              <StoredPhoto
                bucket={PROTOTYPE_PHOTO_BUCKET}
                path={cover}
                alt={`Foto de capa de ${selected.name}`}
                className="mt-4 aspect-video w-full rounded-xl bg-neutral-900 object-contain"
              />
            )}
            <dl className="mt-4 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
              {sheet.facts.map((fact) => (
                <div key={fact.label}
                  className="rounded-lg border border-neutral-200 px-2 py-2">
                  <dt className="break-words text-[11px] font-bold uppercase tracking-wide text-neutral-600">
                    {fact.label}
                  </dt>
                  <dd className="break-words font-display text-xl font-bold">
                    {fact.value}
                  </dd>
                </div>
              ))}
            </dl>
            {sheet.specs.length > 0 && (
              <>
                <h4 className="mt-5 font-title text-2xl">Especificações</h4>
                <dl className="mt-2 grid gap-2 sm:grid-cols-2">
                  {sheet.specs.map((spec) => (
                    <div key={spec.label} className="rounded-lg bg-neutral-100 px-3 py-2">
                      <dt className="text-xs font-bold uppercase tracking-wide text-neutral-600">
                        {spec.label}
                      </dt>
                      <dd className="break-words font-semibold">{spec.value}</dd>
                    </div>
                  ))}
                </dl>
              </>
            )}
            <h4 className="mt-5 font-title text-2xl">Histórico em competições</h4>
            {sheet.history.length === 0 ? (
              <p className="mt-2 text-sm text-neutral-600">
                Nenhuma competição ligada neste recorte.
              </p>
            ) : (
              <ol className="mt-2 space-y-3">
                {sheet.history.map((row, index) => (
                  <li key={`${row.competition}-${index}`}
                    className="border-b border-neutral-200 pb-3 last:border-0">
                    <p className="break-words font-bold">
                      {row.year ? `${row.year} · ` : ''}{row.competition}
                      {!selected ? ` · ${row.prototype}` : ''}
                    </p>
                    <p className="break-words text-sm">
                      Geral: {row.overall}. Provas: {row.events}.
                    </p>
                    <p className="break-words text-sm text-neutral-600">
                      Premiações: {row.awards}.
                      {row.sourceUrl ? (
                        <>
                          {' '}
                          <a href={row.sourceUrl} target="_blank" rel="noreferrer"
                            className="font-bold text-yellow-800 hover:underline">
                            Fonte oficial
                          </a>
                        </>
                      ) : null}
                    </p>
                  </li>
                ))}
              </ol>
            )}
            <p className="mt-5 text-xs text-neutral-600">
              Toda equipe tem uma história. A nossa tem um verso.
            </p>
          </article>
          <div className="flex flex-wrap justify-end gap-2 print:hidden">
            <button type="button" className={btnGhost}
              onClick={() => setOpen(false)}>
              Fechar
            </button>
            <button type="button" className={btnPrimary}
              onClick={() => window.print()}>
              Imprimir ou salvar em PDF
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}

export function EventEvolutionPanel({
  prototypeId, recolhido = false,
}: {
  prototypeId?: string;
  /** CE2: na aba Competições nasce fechada; no legado do carro, aberta. */
  recolhido?: boolean;
}) {
  const { data } = useHub();
  const [eventKey, setEventKey] = useState('enduro');
  const evolution = eventEvolution({
    competitions: data.competitions,
    prototypes: data.prototypes,
    entries: competitionEntries(data),
    results: competitionResults(data),
    prototypeId,
  });
  const selected = evolution.find((row) => row.key === eventKey)
    ?? evolution[0];
  const body = (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="break-words text-xs text-neutral-600 dark:text-neutral-400">
          Seta para cima é colocação melhor que a etapa anterior registrada.
        </p>
        <select aria-label="Prova da evolução" className={selectCls}
          value={selected.key}
          onChange={(event) => setEventKey(event.target.value)}>
          {evolution.map((row) => (
            <option key={row.key} value={row.key}>{row.name}</option>
          ))}
        </select>
      </div>
      {selected.points.length === 0 ? (
        <CompactEmpty title={`Nenhum resultado de ${selected.name} cadastrado.`} />
      ) : (
        <ol className="space-y-2 text-sm">
          {selected.points.map((point, index) => (
            <li key={`${point.competitionId}-${index}`}
              className="flex flex-wrap items-center gap-2 rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700">
              <span className="min-w-0 flex-1 basis-56">
                <Link href={competitionHref(point.competitionId)} className={linkCls}>
                  {point.year ? `${point.year} · ` : ''}{point.competitionName}
                </Link>
                {!prototypeId && (
                  <span className="block break-words text-xs text-neutral-600 dark:text-neutral-400">
                    {point.prototypeName}
                  </span>
                )}
              </span>
              <span className="font-display text-2xl font-bold">
                {point.position ? `${point.position}º` : 'Sem colocação'}
              </span>
              {point.delta !== null && point.delta !== 0 && (
                <Pill tone={point.delta > 0 ? 'green' : 'red'}>
                  {point.delta > 0 ? '↑' : '↓'} {Math.abs(point.delta)}
                </Pill>
              )}
              {point.delta === 0 && <Pill>mesma colocação</Pill>}
              <span className="break-words text-neutral-600 dark:text-neutral-400">
                {[point.points !== null ? `${point.points} pontos` : null,
                  point.measure].filter(Boolean).join(' · ')}
              </span>
            </li>
          ))}
        </ol>
      )}
    </>
  );
  if (recolhido) {
    return (
      <details className="rounded-xl border border-neutral-200 bg-white px-4 py-3 dark:border-carbon-700 dark:bg-carbon-850">
        <summary className="cursor-pointer font-title text-xl leading-tight">
          Evolução por prova
        </summary>
        <div className="pt-3">{body}</div>
      </details>
    );
  }
  return (
    <SectionBlock title="Evolução por prova">
      {body}
    </SectionBlock>
  );
}

export function CompetitionParticipantsPanel({
  competition,
}: {
  competition: Competition;
}) {
  const { data, currentUser, addRecordReturning, updateRecord, removeRecord, toast } = useHub();
  const names = useNames();
  const canManage = can(currentUser, 'competitions.manage');
  const [memberId, setMemberId] = useState('');
  const [role, setRole] = useState<string>('Apoio');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const participants = (data.competition_participants ?? [])
    .filter((item) => item.competition_id === competition.id)
    .sort((a, b) => a.role.localeCompare(b.role, 'pt-BR')
      || names.member(a.member_id).localeCompare(names.member(b.member_id), 'pt-BR'));
  const available = data.members.filter((member) =>
    member.status !== 'pendente'
    && !participants.some((item) => item.member_id === member.id));
  const add = async () => {
    if (!memberId) { toast('Escolha a pessoa da etapa.', 'erro'); return; }
    setBusy(true);
    const id = await addRecordReturning('competition_participants', {
      competition_id: competition.id,
      member_id: memberId,
      role,
      notes: notes.trim() || null,
    });
    setBusy(false);
    if (id) {
      setMemberId(''); setNotes(''); setShowForm(false);
      toast('Participante registrado na etapa.');
    }
  };
  // CE3: recolhidos com contagem no título; formulário atrás de botão.
  return (
    <details className="rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700">
      <summary className="cursor-pointer font-title text-lg leading-tight">
        Participantes da etapa ({participants.length})
      </summary>
      <div className="space-y-2 pt-2">
      {participants.length === 0 ? (
        <CompactEmpty
          title="Nenhum participante registrado nesta etapa."
          hint={canManage
            ? 'Registre quem foi e a função exercida.'
            : 'Capitania, Vice-capitania e Gerente registram.'}
        />
      ) : (
        <ul className="space-y-1.5 text-sm">
          {participants.map((participant) => (
            <li key={participant.id}
              className="flex flex-wrap items-center gap-2 rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700">
              <span className="min-w-0 flex-1 basis-48">
                <strong className="break-words">
                  {names.member(participant.member_id)}
                </strong>
                {participant.notes && (
                  <span className="block break-words text-xs text-neutral-600 dark:text-neutral-400">
                    {participant.notes}
                  </span>
                )}
              </span>
              {canManage ? (
                <select
                  aria-label={`Função de ${names.member(participant.member_id)} na etapa`}
                  className={selectCls} value={participant.role}
                  onChange={async (event) => {
                    const ok = await updateRecord(
                      'competition_participants', participant.id,
                      { role: event.target.value } as never);
                    if (ok) toast('Função na etapa atualizada.');
                  }}
                >
                  {COMPETITION_PARTICIPANT_ROLES.map((item) => (
                    <option key={item} value={item}>{item}</option>
                  ))}
                </select>
              ) : <Pill tone="yellow">{participant.role}</Pill>}
              {canManage && (
                <DeleteButton
                  label="Remover"
                  confirmLabel={`Remove ${names.member(participant.member_id)} dos participantes desta etapa.`}
                  onConfirm={async () => {
                    const ok = await removeRecord(
                      'competition_participants', participant.id);
                    if (ok) toast('Participante removido da etapa.');
                    return ok;
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {canManage && !showForm && (
        <button type="button" className={btnGhost}
          onClick={() => setShowForm(true)}>
          Registrar participante
        </button>
      )}
      {canManage && showForm && (
        <div className="grid gap-2 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700 sm:grid-cols-[minmax(0,1fr)_10rem]">
          <Field label="Pessoa">
            <select className={inputCls} value={memberId}
              onChange={(event) => setMemberId(event.target.value)}>
              <option value="">Escolha a pessoa</option>
              {available.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.display_name?.trim() || member.full_name}
                  {member.status === 'arquivado' ? ' (arquivado)' : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Função na etapa">
            <select className={inputCls} value={role}
              onChange={(event) => setRole(event.target.value)}>
              {COMPETITION_PARTICIPANT_ROLES.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </Field>
          <div className="sm:col-span-2">
            <Field label="Observação interna">
              <input className={inputCls} value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Opcional, não entra na exportação" />
            </Field>
          </div>
          <div className="flex flex-wrap justify-end gap-2 sm:col-span-2">
            <button type="button" className={btnGhost}
              onClick={() => setShowForm(false)}>
              Cancelar
            </button>
            <button type="button" className={btnPrimary}
              disabled={busy || !memberId} onClick={add}>
              {busy ? 'Registrando' : 'Registrar participante'}
            </button>
          </div>
        </div>
      )}
      </div>
    </details>
  );
}

function parseLiveNumber(raw: string): number | null {
  const text = raw.trim().replace(/\./g, '').replace(',', '.');
  if (!text) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : Number.NaN;
}

/**
 * CE3: o botão mora junto do título da grade das sete, na
 * participação do carro, e o contador da grade é o único resumo.
 * Aqui fica só o painel aberto, para a participação escolhida.
 */
export function LiveResultMode({
  competition, entryId,
}: {
  competition: Competition;
  entryId: string;
}) {
  const { data, currentUser, addRecordReturning, updateRecord, toast } = useHub();
  const canManage = can(currentUser, 'competitions.manage');
  const entries = entriesForCompetition(data, competition.id);
  const entry = entries.find((item) => item.id === entryId);
  const [overall, setOverall] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const rows = entry
    ? catalogResultInputs(resultsForEntry(data, entry.id)) : [];
  const progress = entry
    ? liveResultProgress(resultsForEntry(data, entry.id)) : null;
  const [drafts, setDrafts] = useState<Record<string, {
    position: string; points: string; measure: string; status: string;
  }>>({});

  const draftFor = (row: (typeof rows)[number]) => drafts[row.key] ?? {
    position: row.position, points: row.points,
    measure: row.measure, status: row.status,
  };
  const saveRow = async (row: (typeof rows)[number]) => {
    if (!entry) return;
    const draft = draftFor(row);
    const position = parseLiveNumber(draft.position);
    const points = parseLiveNumber(draft.points);
    if (position !== null && (Number.isNaN(position) || position < 1)) {
      toast(`Colocação de ${row.name} precisa ser a partir de 1.`, 'erro');
      return;
    }
    if (points !== null && (Number.isNaN(points) || points < 0)) {
      toast(`Pontos de ${row.name} não podem ser negativos.`, 'erro');
      return;
    }
    const existing = groupEntryResults(resultsForEntry(data, entry.id))
      .catalog.find((item) => item.event.key === row.key)?.result;
    const measure = draft.measure.trim() || null;
    const payload = {
      entry_id: entry.id,
      event_name: row.name,
      event_key: row.key,
      event_kind: 'Dinâmica',
      position: position === null ? null : Math.trunc(position),
      points,
      measure,
      measure_value: existing && existing.measure === measure
        ? existing.measure_value ?? null : null,
      measure_unit: existing && existing.measure === measure
        ? existing.measure_unit ?? null : null,
      source_url: existing?.source_url ?? null,
      source_label: existing?.source_label ?? null,
      status: draft.status,
      notes: existing?.notes ?? null,
    };
    setBusyKey(row.key);
    const ok = row.resultId
      ? await updateRecord('competition_results', row.resultId, payload as never)
      : Boolean(await addRecordReturning('competition_results', payload));
    setBusyKey(null);
    if (ok) toast(`${row.name} registrada.`);
  };
  const saveOverall = async () => {
    if (!entry) return;
    const position = parseLiveNumber(overall);
    if (position === null || Number.isNaN(position) || position < 1) {
      toast('Colocação geral precisa ser a partir de 1.', 'erro');
      return;
    }
    const ok = await updateRecord('competition_entries', entry.id, {
      overall_position: Math.trunc(position),
      status: entry.status === 'Competiu' ? entry.status : 'Competiu',
    } as never);
    if (ok) { setOverall(''); toast('Colocação geral registrada.'); }
  };

  if (!entry || !progress) return null;
  return (
    <section aria-label="Resultado ao vivo" className="space-y-2">
      <div className="space-y-3 rounded-xl border-2 border-calango/70 p-3">
          <p className="break-words text-sm font-semibold" aria-live="polite">
            {progress.filled} de 7 provas registradas.
            {progress.missing.length
              ? ` Faltam: ${progress.missing.join(', ')}.`
              : ' Grade completa.'}
          </p>
          <div className="rounded-lg border-2 border-yellow-500/70 bg-yellow-500/10 p-3">
            <p className="text-xs font-bold uppercase tracking-wide text-yellow-800 dark:text-calango">
              Colocação geral, separada das provas
            </p>
            <p className="font-display text-2xl font-bold">
              {positionLabel(entry) ?? 'Ainda não registrada'}
            </p>
            {canManage && (
              <div className="mt-2 flex gap-2">
                <input className={inputCls} type="number" min={1}
                  inputMode="numeric" value={overall}
                  aria-label="Colocação geral ao vivo"
                  placeholder="Ex.: 5"
                  onChange={(event) => setOverall(event.target.value)} />
                <button type="button" className={btnPrimary}
                  disabled={!overall.trim()} onClick={saveOverall}>
                  Salvar geral
                </button>
              </div>
            )}
          </div>
          <ol className="space-y-2">
            {rows.map((row, index) => {
              const draft = draftFor(row);
              const setDraft = (patch: Partial<typeof draft>) =>
                setDrafts({ ...drafts, [row.key]: { ...draft, ...patch } });
              const registered = Boolean(row.resultId && row.position)
                || draft.status === 'Não participou'
                || draft.status === 'Desclassificado';
              return (
                <li key={row.key}
                  className="space-y-2 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
                  <p className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                    <span>{index + 1}. {row.name}</span>
                    <Pill tone={registered ? 'green' : 'yellow'}>
                      {registered ? 'registrada' : 'faltando'}
                    </Pill>
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Colocação">
                      <input className={`${inputCls} text-lg font-bold`}
                        type="number" min={1} inputMode="numeric"
                        aria-label={`Colocação ao vivo em ${row.name}`}
                        value={draft.position} disabled={!canManage}
                        onChange={(event) => setDraft({ position: event.target.value })} />
                    </Field>
                    <Field label="Pontos">
                      <input className={inputCls} inputMode="decimal"
                        aria-label={`Pontos ao vivo em ${row.name}`}
                        value={draft.points} disabled={!canManage}
                        onChange={(event) => setDraft({ points: event.target.value })} />
                    </Field>
                    <Field label="Medida">
                      <input className={inputCls}
                        aria-label={`Medida ao vivo em ${row.name}`}
                        value={draft.measure} disabled={!canManage}
                        placeholder="Com unidade"
                        onChange={(event) => setDraft({ measure: event.target.value })} />
                    </Field>
                    <Field label="Status">
                      <select className={inputCls} value={draft.status}
                        aria-label={`Status ao vivo em ${row.name}`}
                        disabled={!canManage}
                        onChange={(event) => setDraft({ status: event.target.value })}>
                        {RESULT_STATUSES.map((status) => (
                          <option key={status} value={status}>{status}</option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  {canManage && (
                    <button type="button" className={`${btnPrimary} w-full`}
                      disabled={busyKey === row.key}
                      onClick={() => saveRow(row)}>
                      {busyKey === row.key
                        ? 'Salvando' : `Salvar ${row.name}`}
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        {!canManage && (
          <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            Registrar resultado ao vivo é de Capitania,
            Vice-capitania e Gerente.
          </p>
        )}
      </div>
    </section>
  );
}

export function PrototypeAwardsLine({ entry }: { entry: CompetitionEntry }) {
  const { data } = useHub();
  const awards = awardsForEntry(data, entry.id);
  if (!awards.length) return null;
  return (
    <p className="break-words text-xs text-neutral-600 dark:text-neutral-400">
      Premiações: {awards.map((award) => award.title).join(' · ')}
    </p>
  );
}
