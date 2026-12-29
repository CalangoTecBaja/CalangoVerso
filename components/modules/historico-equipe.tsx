'use client';

// U1 a U3 (2026-12-29): bloco único Histórico da equipe. Substitui
// tabela de passadas, Completude do legado e Linha do tempo: ano do
// mais recente ao mais antigo, carro do ano uma vez no cabeçalho,
// pendência como estado da linha e ações no menu. Conquistas e
// Evolução continuam fora, leitura agregada.

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { MoreVertical } from 'lucide-react';
import { competitionTiming, groupCompetitions } from '@/lib/competitions';
import {
  buildCrudPayload, initializeCrudForm, type CrudField, type Rec,
} from '@/lib/crud-form';
import { civilDateOf, daysUntil, fmtDate } from '@/lib/format';
import { canHierarquia as can } from '@/lib/hierarquia';
import {
  competitionShortTitle, legacyCompletenessQueue, prototypeHref,
  type LegacyQueueItem,
} from '@/lib/historia';
import {
  competitionScope, competitionYear, foldText, legacyTimeline,
  sourcePatchIfEmpty,
} from '@/lib/legado';
import { filledCatalogCount } from '@/lib/provas-competicao';
import { useHub } from '@/lib/store';
import type { Competition, Prototype } from '@/lib/types';
import {
  btnGhost, btnPrimary, chipCls, ConfirmDeleteModal, Field, inputCls, Modal,
} from '../ui';
import {
  awardsForEntry, competitionAwards, competitionEntries,
  competitionResults, entriesForCompetition, positionLabel,
  PrototypeCoverThumb, resultsForEntry,
} from './participacoes';
import { CompactEmpty, SectionBlock, ViewInMapLink } from './shared';
import { ScopeNotice } from './escopo';

const linkCls = 'font-bold text-yellow-800 hover:underline dark:text-calango';
const selectCls = 'min-h-10 max-w-full rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm dark:border-carbon-700 dark:bg-carbon-850';
const actionBtnCls = 'density-target inline-flex min-h-10 shrink-0 items-center rounded-lg border border-neutral-300 px-2.5 py-1 text-xs font-bold text-neutral-600 hover:border-calango-dark hover:text-neutral-900 dark:border-carbon-700 dark:text-neutral-300 dark:hover:text-white';
const chipBtnCls = 'inline-flex min-h-8 shrink-0 items-center rounded-full border border-yellow-600/60 px-2 py-0.5 text-xs font-bold text-yellow-800 hover:border-calango-dark dark:border-calango/50 dark:text-calango';

const FIELDS: CrudField[] = [
  { key: 'name', label: 'Nome', required: true },
  { key: 'location', label: 'Local' },
  { key: 'starts_at', label: 'Início', type: 'date' },
  { key: 'ends_at', label: 'Fim', type: 'date' },
  {
    key: 'status', label: 'Status', type: 'select', required: true,
    options: ['Planejada', 'Inscrita', 'Em preparação', 'Competindo', 'Encerrada']
      .map((v) => ({ value: v, label: v })),
  },
  { key: 'source_url', label: 'Fonte oficial do resultado' },
  { key: 'source_label', label: 'Nome da fonte' },
  { key: 'notes', label: 'Observações', type: 'textarea' },
];
const DEFAULTS = { status: 'Planejada' };

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** Período curto da linha: o ano mora no cabeçalho do grupo. */
function periodShort(competition: Competition, withYear: boolean): string {
  const start = civilDateOf(competition.starts_at);
  const end = civilDateOf(competition.ends_at);
  if (!start && !end) return 'sem data';
  if (withYear) {
    return start && end && start !== end
      ? `${fmtDate(start)} a ${fmtDate(end)}`
      : fmtDate(start ?? end);
  }
  const part = (civil: string) => {
    const [, month, day] = civil.split('-');
    return { day: Number(day), month: MONTHS[Number(month) - 1] };
  };
  if (!start || !end || start === end) {
    const only = part((start ?? end) as string);
    return `${only.day} ${only.month}`;
  }
  const a = part(start);
  const b = part(end);
  return a.month === b.month
    ? `${a.day} a ${b.day} ${b.month}`
    : `${a.day} ${a.month} a ${b.day} ${b.month}`;
}

type StateFilter = 'todas' | 'pendencia' | 'completas';

export function HistoricoEquipe({
  competitions, hasFilters, query, prototypeFilter, scopeFilter,
  onOpenPanel,
}: {
  /** Competições já filtradas pela busca e pelos seletores da aba. */
  competitions: Competition[];
  hasFilters: boolean;
  query: string;
  prototypeFilter: string;
  scopeFilter: string;
  onOpenPanel: (id: string) => void;
}) {
  const {
    data, currentUser, addRecord, updateRecord, removeRecord, toast,
  } = useHub();
  const canManage = can(currentUser, 'competitions.manage');
  const [state, setState] = useState<StateFilter>('todas');
  const [kind, setKind] = useState('');
  const [linkingId, setLinkingId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Competition | 'new' | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [detail, setDetail] = useState<Competition | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Competition | null>(null);

  const openForm = (row: Competition | 'new') => {
    if (!canManage || savingRef.current) return;
    setForm(initializeCrudForm(
      FIELDS, row === 'new' ? 'new' : row as unknown as Rec, DEFAULTS));
    setEditing(row);
  };
  const openFormRef = useRef(openForm);
  openFormRef.current = openForm;
  // Botão Nova competição do cabeçalho da aba abre este formulário.
  useEffect(() => {
    const onNew = (event: Event) => {
      const detailEvent = (event as CustomEvent<{
        collection: string; newLabel: string;
      }>).detail;
      if (canManage && detailEvent?.collection === 'competitions'
        && detailEvent?.newLabel === 'Nova competição') {
        openFormRef.current('new');
      }
    };
    window.addEventListener('calango:crud-new', onNew);
    return () => window.removeEventListener('calango:crud-new', onNew);
  }, [canManage]);

  const submit = async () => {
    if (editing === null || !canManage || savingRef.current) return;
    const result = buildCrudPayload(
      FIELDS, form,
      editing === 'new' ? 'new' : editing as unknown as Rec, DEFAULTS);
    if (!result.ok) { toast(result.error, 'erro'); return; }
    savingRef.current = true;
    setSaving(true);
    try {
      const ok = editing === 'new'
        ? await addRecord('competitions', result.payload as never)
        : await updateRecord('competitions', editing.id, result.payload as never);
      if (ok) {
        toast(editing === 'new' ? 'Registro criado.' : 'Registro atualizado.');
        setEditing(null);
      }
    } catch {
      toast('Não foi possível confirmar o salvamento. Confira a lista antes de tentar novamente.', 'erro');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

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

  const filteredIds = useMemo(
    () => new Set(competitions.map((c) => c.id)), [competitions]);
  const carMatches = (prototype: Prototype) => {
    if (prototypeFilter && prototype.id !== prototypeFilter) return false;
    const q = foldText(query.trim());
    if (q && !foldText(prototype.name).includes(q)) {
      // Busca que achou etapa do ano não esconde o carro do ano.
      return competitions.some((competition) =>
        entriesForCompetition(data, competition.id)
          .some((entry) => entry.prototype_id === prototype.id));
    }
    return true;
  };
  const visibleQueue = queue.filter((item) =>
    (item.competitionId ? filteredIds.has(item.competitionId) : false)
    || (item.prototypeId
      ? data.prototypes.some((p) => p.id === item.prototypeId && carMatches(p))
        && !scopeFilter
      : false));
  const itemsForCompetition = (id: string) =>
    visibleQueue.filter((item) => item.competitionId === id
      && (!kind || item.kind === kind));
  const itemsForPrototype = (id: string) =>
    visibleQueue.filter((item) => item.prototypeId === id
      && (!kind || item.kind === kind));

  const grouped = groupCompetitions(competitions);
  const upcomingIds = new Set(grouped.upcoming.map((c) => c.id));
  const timeline = legacyTimeline({
    seasons: data.seasons,
    prototypes: data.prototypes,
    competitions: data.competitions,
    entries: competitionEntries(data),
    awards: competitionAwards(data),
  });
  const prototypesByYear = new Map(
    timeline.map((row) => [row.year, row.prototypes]));

  const competitionVisible = (competition: Competition) => {
    const items = itemsForCompetition(competition.id);
    if (state === 'pendencia') return items.length > 0;
    if (state === 'completas') {
      return visibleQueue.every(
        (item) => item.competitionId !== competition.id);
    }
    return true;
  };
  const byPriority = (a: Competition, b: Competition) => {
    const pa = Math.min(
      ...itemsForCompetition(a.id).map((item) => item.priority), 999);
    const pb = Math.min(
      ...itemsForCompetition(b.id).map((item) => item.priority), 999);
    return pa - pb
      || (b.starts_at ?? b.ends_at ?? '')
        .localeCompare(a.starts_at ?? a.ends_at ?? '');
  };
  const sortCompetitions = (list: Competition[]) =>
    state === 'pendencia' ? [...list].sort(byPriority) : list;

  const years = [...new Set([
    ...competitions
      .filter((c) => !upcomingIds.has(c.id))
      .map(competitionYear)
      .filter((year): year is number => year !== null),
    ...(scopeFilter ? [] : timeline.map((row) => row.year)),
  ])].sort((a, b) => b - a);

  const yearGroups = years.map((year) => {
    const cars = (prototypesByYear.get(year) ?? []).filter((prototype) =>
      carMatches(prototype)
      && (state !== 'pendencia' || itemsForPrototype(prototype.id).length > 0)
      && (state !== 'completas'
        || visibleQueue.every((item) => item.prototypeId !== prototype.id)));
    const rows = sortCompetitions(competitions.filter((competition) =>
      !upcomingIds.has(competition.id)
      && competitionYear(competition) === year
      && competitionVisible(competition)));
    return { year, cars, rows };
  }).filter((group) => group.rows.length > 0
    || (group.cars.length > 0 && !hasFilters)
    || (group.cars.length > 0 && state === 'pendencia')
    || (group.cars.length > 0 && Boolean(prototypeFilter || query)));

  const upcoming = sortCompetitions(
    grouped.upcoming.filter(competitionVisible));
  const undated = sortCompetitions(competitions.filter((competition) =>
    !upcomingIds.has(competition.id)
    && competitionYear(competition) === null
    && competitionVisible(competition)));

  const runQueueItem = async (item: LegacyQueueItem) => {
    if (item.sourceAction && canManage) {
      const competition = data.competitions.find(
        (c) => c.id === item.sourceAction?.competitionId);
      if (!competition) return;
      const patch = sourcePatchIfEmpty(competition, {
        url: item.sourceAction.url, label: item.sourceAction.label,
      });
      if (!patch) {
        toast('Fonte já cadastrada. Nada foi sobrescrito.');
        return;
      }
      setLinkingId(item.id);
      const ok = await updateRecord(
        'competitions', competition.id, patch as never);
      setLinkingId(null);
      if (ok) toast('Fonte oficial ligada sem alterar o cadastro manual.');
      return;
    }
    if (item.competitionId) onOpenPanel(item.competitionId);
  };

  const queueButton = (item: LegacyQueueItem, primary: boolean) => {
    const label = linkingId === item.id ? 'Ligando' : item.action;
    if (item.prototypeId && !item.competitionId) {
      return (
        <Link key={item.id} href={item.href} title={item.detail}
          className={primary ? actionBtnCls : chipBtnCls}>
          {label}
        </Link>
      );
    }
    return (
      <button key={item.id} type="button" title={item.detail}
        disabled={linkingId === item.id}
        className={primary ? actionBtnCls : chipBtnCls}
        onClick={() => void runQueueItem(item)}>
        {label}
      </button>
    );
  };

  const competitionLine = (competition: Competition, withYear: boolean) => {
    const timing = competitionTiming(competition);
    const entries = entriesForCompetition(data, competition.id);
    const items = canManage ? itemsForCompetition(competition.id) : [];
    const scope = competitionScope(competition);
    const intention = timing === 'futura'
      && ['Inscrita', 'Em preparação'].includes(competition.status)
      ? competition.status : null;
    const countdown = timing === 'futura'
      ? daysUntil(competition.starts_at ?? competition.ends_at) : null;
    const support = [
      periodShort(competition, withYear),
      competition.location,
      scope,
      intention,
      timing === 'andamento' ? 'em andamento' : null,
      countdown !== null && countdown > 0 ? `em ${countdown}d` : null,
      countdown === 0 ? 'é hoje' : null,
    ].filter(Boolean).join(' · ');
    return (
      <li key={competition.id}
        className="flex flex-wrap items-start gap-x-3 gap-y-2 border-b border-neutral-100 py-2.5 last:border-0 dark:border-carbon-800">
        <div className="min-w-0 flex-1 basis-64">
          <button type="button" title={competition.name}
            aria-label={`Participação e resultado de ${competition.name}`}
            className="break-words text-left font-semibold text-neutral-900 hover:text-yellow-800 hover:underline dark:text-neutral-50 dark:hover:text-calango"
            onClick={() => onOpenPanel(competition.id)}>
            {competitionShortTitle(competition.name)}
          </button>
          <p className="break-words text-sm text-neutral-600 dark:text-neutral-400">
            {support}
          </p>
          {entries.length === 0 ? (
            <p className="break-words text-sm text-neutral-600 dark:text-neutral-400">
              Sem carro ligado
              {competition.source_url ? (
                <>
                  {' · '}
                  <a href={competition.source_url} target="_blank"
                    rel="noreferrer" className={linkCls}>
                    {competition.source_label || 'fonte'}
                  </a>
                </>
              ) : null}
            </p>
          ) : entries.map((entry) => {
            const prototype = data.prototypes.find(
              (p) => p.id === entry.prototype_id);
            const awards = awardsForEntry(data, entry.id);
            const filled = filledCatalogCount(resultsForEntry(data, entry.id));
            const pastOrDisputed = entry.status === 'Competiu'
              || timing === 'passada';
            const facts = [
              entry.status !== 'Competiu' ? entry.status : null,
              positionLabel(entry) ? `geral ${positionLabel(entry)}` : null,
              pastOrDisputed ? `provas ${filled} de 7` : null,
              entry.car_number ? `carro nº ${entry.car_number}` : null,
              entry.category,
              ...awards.map((award) => award.title),
            ].filter(Boolean);
            return (
              <p key={entry.id}
                className="break-words text-sm text-neutral-600 dark:text-neutral-400">
                <strong className="text-neutral-800 dark:text-neutral-200">
                  {prototype?.name ?? 'Protótipo não encontrado'}
                </strong>
                {facts.length ? ` · ${facts.join(' · ')}` : ''}
                {competition.source_url ? (
                  <>
                    {' · '}
                    <a href={competition.source_url} target="_blank"
                      rel="noreferrer" className={linkCls}>
                      {competition.source_label || 'fonte'}
                    </a>
                  </>
                ) : null}
              </p>
            );
          })}
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
          {items[0] && queueButton(items[0], true)}
          {items.slice(1).map((item) => queueButton(item, false))}
          <details className="relative">
            <summary
              aria-label={`Mais ações de ${competition.name}`}
              className="density-target grid min-h-10 min-w-10 cursor-pointer list-none place-items-center rounded-lg border border-neutral-300 text-neutral-600 hover:border-calango-dark hover:text-neutral-900 dark:border-carbon-700 dark:text-neutral-300 dark:hover:text-white">
              <MoreVertical size={16} aria-hidden />
            </summary>
            <div className="absolute right-0 z-20 mt-1 flex w-52 flex-col gap-1 rounded-lg border border-neutral-200 bg-white p-1.5 shadow-lg dark:border-carbon-700 dark:bg-carbon-850">
              <button type="button" className={`${btnGhost} justify-start`}
                onClick={() => setDetail(competition)}>
                Detalhes
              </button>
              <span className="px-1">
                <ViewInMapLink type="competicao" id={competition.id} />
              </span>
              {canManage && (
                <>
                  <button type="button" className={`${btnGhost} justify-start`}
                    onClick={() => openForm(competition)}>
                    Editar etapa
                  </button>
                  <button type="button"
                    className={`${btnGhost} justify-start text-red-600 dark:text-red-400`}
                    onClick={() => setConfirmDelete(competition)}>
                    Excluir
                  </button>
                </>
              )}
            </div>
          </details>
        </div>
      </li>
    );
  };

  const carHeader = (prototype: Prototype) => {
    const items = canManage ? itemsForPrototype(prototype.id) : [];
    return (
      <span key={prototype.id}
        className="inline-flex min-w-0 flex-wrap items-center gap-2">
        <span className="[&_span]:!w-16 sm:[&_span]:!w-20">
          <PrototypeCoverThumb prototype={prototype} />
        </span>
        <span className="min-w-0">
          <span className="block text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
            Carro do ano
          </span>
          <Link href={prototypeHref(prototype.id)} className={linkCls}>
            {prototype.name}
          </Link>
        </span>
        {items.map((item) => queueButton(item, false))}
      </span>
    );
  };

  const nothing = upcoming.length === 0 && yearGroups.length === 0
    && undated.length === 0;
  const subtitle = visibleQueue.length
    ? `${competitions.length} ${competitions.length === 1 ? 'etapa' : 'etapas'} · ${visibleQueue.length} ${visibleQueue.length === 1 ? 'pendência' : 'pendências'}`
    : `${competitions.length} ${competitions.length === 1 ? 'etapa' : 'etapas'} · legado completo nos critérios atuais`;

  return (
    <SectionBlock title="Histórico da equipe" subtitle={subtitle}>
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        {([
          ['todas', 'Todas'],
          ['pendencia', `Com pendência ${visibleQueue.length}`],
          ['completas', 'Completas'],
        ] as [StateFilter, string][]).map(([value, label]) => (
          <button key={value} type="button" aria-pressed={state === value}
            className={chipCls(state === value)}
            onClick={() => setState(value)}>
            {label}
          </button>
        ))}
        {state === 'pendencia' && visibleQueue.length > 0 && (
          <select aria-label="Filtrar pendências do legado" className={selectCls}
            value={kind} onChange={(event) => setKind(event.target.value)}>
            <option value="">Todas as pendências</option>
            <option value="participacao">Participações</option>
            <option value="etapa">Etapas</option>
            <option value="carro">Carros</option>
            <option value="premiacao">Premiações</option>
          </select>
        )}
      </div>

      {nothing ? (
        <CompactEmpty
          title={state === 'pendencia'
            ? 'Nenhuma pendência neste recorte.'
            : state === 'completas'
              ? 'Nenhuma etapa completa neste recorte.'
              : hasFilters
                ? 'Nenhuma competição neste recorte'
                : 'Nenhuma competição cadastrada'}
          hint={canManage && !hasFilters && state === 'todas'
            ? 'Use Cadastrar histórico antigo para levantar etapas passadas com carro e colocação.'
            : undefined}
        />
      ) : (
        <div className="space-y-5">
          {upcoming.length > 0 && (
            <section aria-label="Próximas competições">
              <h3 className="font-display text-lg font-bold leading-tight">
                Próximas competições ({upcoming.length})
              </h3>
              <ul>
                {upcoming.map((competition) =>
                  competitionLine(competition, true))}
              </ul>
            </section>
          )}
          {yearGroups.map((group) => (
            <section key={group.year} aria-label={`Ano ${group.year}`}>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="font-display text-2xl font-bold leading-none text-yellow-800 dark:text-calango">
                  {group.year}
                </span>
                {group.cars.map(carHeader)}
              </div>
              {group.rows.length > 0 ? (
                <ul className="mt-1">
                  {group.rows.map((competition) =>
                    competitionLine(competition, false))}
                </ul>
              ) : (
                <p className="mt-1 break-words text-sm text-neutral-600 dark:text-neutral-400">
                  Temporada cadastrada sem competição ligada neste ano.
                </p>
              )}
            </section>
          ))}
          {undated.length > 0 && (
            <section aria-label="Sem ano definido">
              <h3 className="font-display text-lg font-bold leading-tight">
                Sem ano definido ({undated.length})
              </h3>
              <ul>
                {undated.map((competition) =>
                  competitionLine(competition, true))}
              </ul>
            </section>
          )}
        </div>
      )}

      <Modal
        open={editing !== null}
        onClose={() => { if (!savingRef.current) setEditing(null); }}
        title={editing === 'new' ? 'Nova competição' : 'Editar registro'}
      >
        <form onSubmit={(event) => { event.preventDefault(); void submit(); }}
          aria-busy={saving}>
          <fieldset disabled={saving} className="min-w-0 space-y-3">
            {FIELDS.map((field) => (
              <Field key={field.key}
                label={`${field.label}${field.required ? ' *' : ''}`}>
                {field.type === 'textarea' ? (
                  <textarea rows={4} className={inputCls}
                    required={field.required} value={form[field.key] ?? ''}
                    onChange={(e) => setForm({ ...form, [field.key]: e.target.value })} />
                ) : field.type === 'select' ? (
                  <select className={inputCls} required={field.required}
                    value={form[field.key] ?? ''}
                    onChange={(e) => setForm({ ...form, [field.key]: e.target.value })}>
                    <option value="">Selecione…</option>
                    {(field.options ?? []).map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input type={field.type ?? 'text'} className={inputCls}
                    required={field.required} value={form[field.key] ?? ''}
                    onChange={(e) => setForm({ ...form, [field.key]: e.target.value })} />
                )}
              </Field>
            ))}
            <ScopeNotice target={{
              area: 'calendario',
              action: editing === 'new' ? 'criar' : 'editar',
              subsystemId: null, nucleoId: null, ownerId: null,
            }} />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className={btnGhost} disabled={saving}
                onClick={() => setEditing(null)}>
                Cancelar
              </button>
              <button type="submit" className={btnPrimary}
                disabled={saving || !canManage}>
                {saving ? 'Salvando…' : 'Salvar'}
              </button>
            </div>
          </fieldset>
        </form>
      </Modal>

      <Modal open={detail !== null} onClose={() => setDetail(null)}
        title={detail?.name ?? 'Detalhes do registro'}>
        {detail && (
          <div className="space-y-3">
            <dl className="space-y-2 text-sm">
              {[
                ['Competição', detail.name],
                ['Quando', periodShort(detail, true)],
                ['Local', detail.location || 'Não informado'],
                ['Tipo', competitionScope(detail) ?? 'Não identificado'],
                ['Status', detail.status],
                ['Observações', detail.notes || 'Não informado'],
              ].map(([label, value]) => (
                <div key={label} className="flex flex-wrap items-baseline gap-x-2">
                  <dt className="text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
                    {label}
                  </dt>
                  <dd className="min-w-0 break-words">{value}</dd>
                </div>
              ))}
              <div className="flex flex-wrap items-baseline gap-x-2">
                <dt className="text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
                  Carro e resultado
                </dt>
                <dd className="min-w-0 break-words">
                  {entriesForCompetition(data, detail.id).length
                    ? entriesForCompetition(data, detail.id).map((entry) => {
                      const prototype = data.prototypes.find(
                        (p) => p.id === entry.prototype_id);
                      return [
                        prototype?.name ?? 'Protótipo não encontrado',
                        entry.status,
                        positionLabel(entry)
                          ? `geral ${positionLabel(entry)}` : null,
                      ].filter(Boolean).join(' · ');
                    }).join('; ')
                    : 'Sem carro ligado'}
                </dd>
              </div>
              {detail.source_url && (
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <dt className="text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
                    Fonte
                  </dt>
                  <dd className="min-w-0 break-words">
                    <a href={detail.source_url} target="_blank"
                      rel="noreferrer" className={linkCls}>
                      {detail.source_label || 'Fonte oficial'}
                    </a>
                  </dd>
                </div>
              )}
            </dl>
          </div>
        )}
      </Modal>

      <ConfirmDeleteModal
        open={confirmDelete !== null}
        title="Excluir registro?"
        body={confirmDelete ? (
          <p>
            Exclui <strong>{confirmDelete.name}</strong> de forma definitiva.
            {' '}Participações, resultados por prova, premiações, participantes
            e o checklist da competição apagam junto; lembretes ligados
            ficam, desvinculados. Com histórico, prefira arquivar. Não há
            desfazer.
          </p>
        ) : null}
        onClose={() => setConfirmDelete(null)}
        onConfirm={async () => {
          if (!confirmDelete) return false;
          const ok = await removeRecord('competitions', confirmDelete.id);
          if (ok) toast('Registro excluído.');
          return ok;
        }}
      />
    </SectionBlock>
  );
}
