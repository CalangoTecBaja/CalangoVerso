'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { dependencyState, isTaskOverdue, subsystemColor } from '@/lib/schedule';
import {
  blockedSubsystemHref, subsystemAttentionHref,
} from '@/lib/graph';
import { subsystemEditPatch, toolStatusPatch } from '@/lib/escritas-seguras';
import {
  canHierarquia as can, isSubsystemLeader, subsystemLeadersOf,
} from '@/lib/hierarquia';
import { useHub } from '@/lib/store';
import { visibleMembers } from '@/lib/conta-oculta';
import { TASK_STATUS_LABELS } from '@/lib/types';
import { tabHeader } from '@/lib/nav';
import { btnGhost, btnPrimary, cardCls, chipCls, Field, inputCls, Modal, PageHeader } from '../ui';
import {
  CompactEmpty, CrudNewButton, dateCell, FilterBar, IndicatorStrip, Pill, SectionBlock,
  SimpleCrud, SubsystemChip, SubsystemDot, useNames, ViewInMapLink, type Rec,
} from './shared';
import { ScopeNotice } from './escopo';
import { SubsystemIcon } from '../subsystem-icon';
import { SubsistemaPaginaComum } from './subsistema-pagina';
import { useScreenEntityReference } from '../contexto-entidade';
import { sortPrototypes } from '@/lib/prototypes';
import { macroSummary } from '@/lib/cronogramas';
import { fmtDate } from '@/lib/format';
import { documentAge, documentsNeedingReview } from '@/lib/documentos';
import { currentSeasonResolution } from '@/lib/seasons';
import { SeasonYearSelect } from '../season-year-select';
import { filterPrototypes } from '@/lib/historia';
import { PROTOTYPE_PHOTO_BUCKET } from '@/lib/cover-photo';
import {
  coverPathOf, EntriesMigrationNotice, GuidedHistoryModal,
  PrototypeCoverThumb, PrototypeEntrySummary, PrototypePanelModal,
  StoredPhoto,
} from './participacoes';
import {
  CurrentPrototypeHighlight, PrototypeComparison, SponsorshipExport,
} from './historia';
import { LegacySummaryLine } from './legado';

// A aba Projetos (Kanban/detalhe/página do projeto) vive em
// components/modules/projetos.tsx desde o P1+P2 (2026-12-23).
//
// Reorganização no padrão do Dashboard do Início (2026-12-24): cabeçalho
// compacto, faixa de indicadores derivados dos registros reais (clicar
// filtra a lista da própria aba ou abre a origem), blocos SectionBlock e
// vazios compactos. Nenhuma regra/permissão/rota mudou; o SimpleCrud segue
// sendo o CRUD (aqui só filtramos as linhas que ele recebe).

const PROTOTYPE_STATUSES = ['Em projeto', 'Em construção', 'Em testes', 'Competindo', 'Aposentado'] as const;

function prototypeTone(status: string): 'neutral' | 'yellow' | 'green' | 'red' {
  if (status === 'Competindo' || status === 'Em testes') return 'green';
  if (status === 'Aposentado') return 'neutral';
  return 'yellow';
}

export function PrototiposModule() {
  const { data, currentUser } = useHub();
  const canManage = can(currentUser, 'prototypes.manage');
  const canManageCompetition = can(currentUser, 'competitions.manage');
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const panelParam = searchParams.get('carro');
  const [statusFilter, setStatusFilter] =
    useState<readonly string[] | null>(null);
  const [seasonFilter, setSeasonFilter] = useState('');
  const [query, setQuery] = useState('');
  const [viewMode, setViewMode] = useState<'cartoes' | 'tabela'>('cartoes');
  const [panelPrototypeId, setPanelPrototypeId] =
    useState<string | null>(panelParam);
  const [guidedOpen, setGuidedOpen] = useState(false);

  useEffect(() => {
    setPanelPrototypeId(panelParam);
  }, [panelParam]);

  const openPanel = (id: string | null) => {
    setPanelPrototypeId(id);
    const params = new URLSearchParams(searchParams.toString());
    if (id) params.set('carro', id);
    else params.delete('carro');
    const queryString = params.toString();
    router.replace(queryString ? `${pathname}?${queryString}` : pathname,
      { scroll: false });
  };

  // Ordenação declarada (lib/prototypes.ts): temporada mais recente
  // primeiro, sem temporada por último. Filtros entram sobre ela.
  const ordered = sortPrototypes(data.prototypes, data.seasons);
  const seasonResolution = currentSeasonResolution(data.seasons);
  const currentSeason = seasonResolution.season;
  const currentCar = currentSeason
    ? ordered.find((proto) => proto.season_id === currentSeason.id)
    : undefined;
  const byStatus = (statuses: readonly string[]) =>
    data.prototypes.filter((proto) => statuses.includes(proto.status)).length;
  const filtered = filterPrototypes(ordered, data.seasons, {
    query,
    seasonId: seasonFilter,
    status: '',
  });
  const rows = statusFilter
    ? filtered.filter((proto) => statusFilter.includes(proto.status))
    : filtered;
  const statusFilterLabel = statusFilter?.join(' / ');
  const panelPrototype = data.prototypes
    .find((proto) => proto.id === panelPrototypeId) ?? null;
  // Protótipo aberto e temporada do filtro viram referência do
  // launcher (G3), sem botão de perguntar nesta aba.
  useScreenEntityReference('prototipos', [
    ...(panelPrototypeId
      ? [{ kind: 'prototipo', id: panelPrototypeId }] : []),
    ...(seasonFilter
      ? [{ kind: 'temporada', id: seasonFilter }] : []),
  ]);
  const hasFilters = Boolean(query || seasonFilter || statusFilter);
  const clearFilters = () => {
    setQuery(''); setSeasonFilter(''); setStatusFilter(null);
  };

  return (
    <div>
      {/* Slogan de Protótipos: exceção declarada na linha de descrição. */}
      <PageHeader
        {...tabHeader('prototipos', 'prototipos')}
        description="Construir um Baja é nosso evento canônico"
        actions={(
          <>
            {canManage && (
              <CrudNewButton collection="prototypes" newLabel="Novo protótipo" />
            )}
            <SponsorshipExport />
            {canManageCompetition && (
              <button
                type="button" className={btnGhost}
                onClick={() => setGuidedOpen(true)}
              >
                Cadastrar histórico antigo
              </button>
            )}
          </>
        )}
      />
      <EntriesMigrationNotice />
      <CurrentPrototypeHighlight prototype={currentCar} onOpen={openPanel} />
      <div className="mt-4">
        <IndicatorStrip
          label="Protótipos cadastrados"
          items={[
            {
              label: 'Carros cadastrados', value: data.prototypes.length,
              hint: statusFilterLabel ? `filtrando: ${statusFilterLabel}` : undefined,
              onClick: () => setStatusFilter(null),
            },
            {
              label: 'Em projeto / construção',
              value: byStatus(['Em projeto', 'Em construção']),
              tone: 'yellow',
              onClick: () => setStatusFilter(['Em projeto', 'Em construção']),
            },
            {
              label: 'Em testes / competindo',
              value: byStatus(['Em testes', 'Competindo']),
              tone: 'green',
              onClick: () => setStatusFilter(['Em testes', 'Competindo']),
            },
            {
              label: 'Aposentados', value: byStatus(['Aposentado']),
              onClick: () => setStatusFilter(['Aposentado']),
            },
            {
              label: 'Temporadas com carro',
              value: new Set(data.prototypes.map((proto) => proto.season_id).filter(Boolean)).size,
              hint: currentSeason
                ? `${currentSeason.year}${currentCar ? ` · ${currentCar.name}` : ' · sem carro ligado'}`
                : 'sem temporada atual hoje',
            },
          ]}
        />
      </div>
      <SectionBlock
        title="Carros cadastrados"
        subtitle={hasFilters
          ? `${rows.length} de ${data.prototypes.length} neste recorte`
          : 'Temporada mais recente primeiro, sem temporada por último'}
        action={(
          <span className="flex flex-wrap gap-2">
            <button type="button" className={chipCls(viewMode === 'cartoes')}
              aria-pressed={viewMode === 'cartoes'}
              onClick={() => setViewMode('cartoes')}>
              Cartões
            </button>
            <button type="button" className={chipCls(viewMode === 'tabela')}
              aria-pressed={viewMode === 'tabela'}
              onClick={() => setViewMode('tabela')}>
              Tabela
            </button>
            {hasFilters && (
              <button type="button" className={btnGhost} onClick={clearFilters}>
                Limpar filtros
              </button>
            )}
          </span>
        )}
      >
        <FilterBar
          query={query}
          onQuery={setQuery}
          placeholder="Buscar carro, status, temporada ou ano"
          searchLabel="Buscar protótipo"
          count={`${rows.length} de ${data.prototypes.length}`}
        >
          <SeasonYearSelect
            seasons={data.seasons}
            value={seasonFilter}
            onChange={setSeasonFilter}
            emptyLabel="Todos os anos"
            ariaLabel="Filtrar ano do protótipo"
            className="min-h-10 max-w-full rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm dark:border-carbon-700 dark:bg-carbon-850"
            includeArchived
          />
          <select
            aria-label="Filtrar status do protótipo"
            className="min-h-10 max-w-full rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm dark:border-carbon-700 dark:bg-carbon-850"
            value={statusFilter?.length === 1 ? statusFilter[0] : ''}
            onChange={(event) => setStatusFilter(
              event.target.value ? [event.target.value] : null)}
          >
            <option value="">Todos os status</option>
            {PROTOTYPE_STATUSES.map((status) => (
              <option key={status} value={status}>{status}</option>
            ))}
          </select>
        </FilterBar>
        <SimpleCrud
          collection="prototypes"
          rows={rows as unknown as Rec[]}
          searchKeys={['name', 'status']}
          canManage={canManage}
          newLabel="Novo protótipo" newInHeader
          viewMode={viewMode}
          hideSearch
          emptyTitle={hasFilters ? 'Nenhum protótipo neste recorte' : 'Nenhum protótipo cadastrado'}
          renderCard={(r, actions) => {
            const proto = data.prototypes.find((x) => x.id === r.id);
            if (!proto) return null;
            const season = data.seasons.find((x) => x.id === proto.season_id);
            const cover = coverPathOf(proto);
            return (
              <article className="flex h-full min-w-0 flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm dark:border-carbon-700 dark:bg-carbon-850 dark:shadow-none">
                {cover ? (
                  <StoredPhoto
                    bucket={PROTOTYPE_PHOTO_BUCKET}
                    path={cover}
                    alt={`Foto de capa de ${proto.name}`}
                    className="aspect-video w-full bg-neutral-900 object-contain"
                  />
                ) : (
                  <div className="grid aspect-video place-items-center border-b border-dashed border-neutral-300 px-4 text-center text-sm font-semibold text-neutral-600 dark:border-carbon-700 dark:text-neutral-400">
                    Sem foto de capa
                  </div>
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-2 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h3 className="min-w-0 font-title text-lg leading-tight">
                      {proto.name}
                    </h3>
                    <Pill tone={prototypeTone(proto.status)}>{proto.status}</Pill>
                  </div>
                  <p className="break-words text-sm text-neutral-600 dark:text-neutral-400">
                    {season ? season.year : 'Ano não informado'}
                    {currentSeason && proto.season_id === currentSeason.id
                      ? ' · atual' : ''}
                  </p>
                  {proto.description && (
                    <p className="break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                      {proto.description}
                    </p>
                  )}
                  <p className="break-words text-sm">
                    <PrototypeEntrySummary prototypeId={proto.id} />
                  </p>
                  {proto.status !== 'Aposentado' && (() => {
                    const macro = macroSummary({
                      prototype: proto, projects: data.projects,
                      tasks: data.tasks,
                    });
                    return (
                      <p className="break-words text-sm text-neutral-600 dark:text-neutral-400">
                        {macro.targetDate
                          ? `Data alvo ${fmtDate(macro.targetDate)} · ${macro.daysToTarget} dias`
                          : 'Sem data alvo confirmada'}
                        {macro.nextMilestone
                          ? ` · próximo marco: ${macro.nextMilestone.title} em ${fmtDate(macro.nextMilestone.due_at)}`
                          : ''}
                        {macro.lateFronts > 0
                          ? ` · ${macro.lateFronts} frente(s) atrasada(s)` : ''}
                        {' · '}
                        <Link href="/projetos?visao=macro"
                          className="font-bold text-yellow-800 hover:underline dark:text-calango">
                          Cronograma macro
                        </Link>
                      </p>
                    );
                  })()}
                  <div className="mt-auto flex flex-wrap gap-2 pt-2">
                    <button type="button" className={btnPrimary}
                      onClick={() => openPanel(proto.id)}>
                      Legado do protótipo
                    </button>
                    {actions}
                  </div>
                </div>
              </article>
            );
          }}
          columns={[
            {
              key: 'cover_photo_path', label: 'Capa',
              render: (r) => {
                const proto = data.prototypes.find((x) => x.id === r.id);
                return proto ? <PrototypeCoverThumb prototype={proto} /> : null;
              },
            },
            {
              key: 'name', label: 'Protótipo',
              render: (r) => (
                <span className="block min-w-0">
                  <span className="font-semibold">{String(r.name)}</span>
                  {currentSeason && r.season_id === currentSeason.id && (
                    <span className="ml-1.5 align-middle">
                      <Pill tone="yellow">temporada atual</Pill>
                    </span>
                  )}
                  {typeof r.description === 'string' && r.description && (
                    <span className="block break-words text-xs text-neutral-600 dark:text-neutral-400">{r.description}</span>
                  )}
                </span>
              ),
            },
            { key: 'status', label: 'Status', render: (r) => <Pill tone={prototypeTone(String(r.status))}>{String(r.status)}</Pill> },
            {
              key: 'season_id', label: 'Ano',
              render: (r) => {
                const season = data.seasons.find((x) => x.id === r.season_id);
                return season ? String(season.year) : 'não informado';
              },
            },
            {
              key: 'competicoes', label: 'Competições e prêmios',
              render: (r) => <PrototypeEntrySummary prototypeId={r.id} />,
            },
            {
              key: 'id', label: 'Projetos ligados',
              render: (r) => String(data.projects.filter((proj) => proj.prototype_id === r.id).length),
            },
            { key: 'started_at', label: 'Início', render: (r) => dateCell(r.started_at) },
          ]}
          extraActions={(r, variant) => (
            <>
              {/* No cartão a primária amarela já abre o legado;
                  aqui ele só entra na tabela, uma porta por tela. */}
              {variant === 'tabela' && (
                <button
                  type="button"
                  className="density-target inline-flex min-h-10 items-center rounded-lg border border-neutral-300 px-2.5 py-1 text-xs font-bold text-neutral-600 hover:border-calango-dark hover:text-neutral-900 dark:border-carbon-700 dark:text-neutral-300 dark:hover:text-white"
                  onClick={() => openPanel(r.id)}
                >
                  Legado do protótipo
                </button>
              )}
              <ViewInMapLink type="prototipo" id={r.id} compact />
            </>
          )}
          fields={[
            { key: 'name', label: 'Nome', required: true },
            { key: 'status', label: 'Status', type: 'select', required: true, options: PROTOTYPE_STATUSES.map((v) => ({ value: v, label: v })) },
            { key: 'season_id', label: 'Ano', type: 'season' },
            { key: 'started_at', label: 'Início', type: 'date' },
            { key: 'description', label: 'Descrição', type: 'textarea' },
          ]}
        />
      </SectionBlock>
      <LegacySummaryLine />
      <div className="mt-4">
        <PrototypeComparison />
      </div>
      <PrototypePanelModal
        prototype={panelPrototype}
        open={panelPrototype !== null}
        onClose={() => openPanel(null)}
      />
      <GuidedHistoryModal
        open={guidedOpen}
        onClose={() => setGuidedOpen(false)}
      />
    </div>
  );
}

export function SubsistemasModule() {
  const { data, currentUser, updateRecord, toast } = useHub();
  const names = useNames();
  const canManage = can(currentUser, 'subsystems.manage');
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', description: '', leader_id: '', color: '#FFCC00' });
  const [query, setQuery] = useState('');

  const openEdit = (id: string) => {
    const s = data.subsystems.find((x) => x.id === id);
    if (!s) return;
    setForm({ name: s.name, description: s.description ?? '', leader_id: subsystemLeadersOf(s, visibleMembers(data.members, currentUser?.id))[0]?.id ?? '', color: subsystemColor(s) });
    setEditing(id);
  };

  const sorted = useMemo(
    () => [...data.subsystems].sort((a, b) => a.sort_order - b.sort_order),
    [data.subsystems],
  );
  const q = query.trim().toLowerCase();
  const visible = q
    ? sorted.filter((s) => [s.name, s.description ?? '', subsystemLeadersOf(s, visibleMembers(data.members, currentUser?.id))[0]?.full_name]
      .some((text) => (text ?? '').toLowerCase().includes(q)))
    : sorted;

  const openTasks = data.tasks.filter((t) => t.status !== 'concluido');
  const overdue = openTasks.filter((t) => isTaskOverdue(t)).length;
  const blocked = openTasks.filter((t) => (dependencyState(t, data.tasks).blocked || t.status === 'bloqueado')).length;
  const activeMembers = visibleMembers(data.members, currentUser?.id).filter(
    (m) => m.status === 'ativo' && m.subsystem_ids.length > 0,
  ).length;

  return (
    <div>
      <PageHeader {...tabHeader('subsistemas', 'subsistemas')} />
      <IndicatorStrip
        label="Subsistemas e carga de trabalho"
        items={[
          {
            label: 'Subsistemas ativos',
            value: data.subsystems.filter((s) => s.is_active).length,
            hint: `de ${data.subsystems.length} ${data.subsystems.length === 1 ? 'cadastrado' : 'cadastrados'}`,
          },
          {
            label: 'Membros ativos ligados', value: activeMembers,
            hint: 'em ao menos um subsistema',
          },
          {
            label: 'Tarefas abertas', value: openTasks.length,
            hint: `${data.tasks.length - openTasks.length} concluídas no total`,
            href: '/projetos',
          },
          {
            label: 'Em atraso', value: overdue,
            tone: overdue > 0 ? 'red' : 'green',
          },
          {
            label: 'Bloqueadas', value: blocked,
            hint: 'esperando dependências, em lista no Mapa',
            tone: blocked > 0 ? 'yellow' : 'green',
            href: blockedSubsystemHref(),
          },
          {
            label: 'Projetos ligados',
            value: data.projects.filter((p) => p.subsystem_id).length,
          },
        ]}
      />
      <FilterBar
        query={query}
        onQuery={setQuery}
        placeholder="Buscar subsistema ou líder…"
        searchLabel="Buscar subsistema"
        count={`${visible.length} de ${sorted.length}`}
      />
      {sorted.length === 0 ? (
        <CompactEmpty
          title="Nenhum subsistema"
          action={(
            <Link href="/administracao" className={btnPrimary}>
              Abrir Administração
            </Link>
          )}
        />
      ) : visible.length === 0 ? (
        <CompactEmpty
          title="Nenhum subsistema nesta busca."
          action={(
            <button type="button" className={btnGhost} onClick={() => setQuery('')}>
              Limpar busca
            </button>
          )}
        />
      ) : (
        <div className="density-gap grid sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((s) => {
            const members = visibleMembers(data.members, currentUser?.id).filter((m) => m.status === 'ativo' && m.subsystem_ids.includes(s.id));
            const tasks = data.tasks.filter((t) => t.subsystem_id === s.id);
            const open = tasks.filter((t) => t.status !== 'concluido');
            const done = tasks.length - open.length;
            const subOverdue = open.filter((t) => isTaskOverdue(t)).length;
            const subBlocked = open.filter((t) => (dependencyState(t, data.tasks).blocked || t.status === 'bloqueado')).length;
            return (
              <article key={s.id} className={`${cardCls} density-card flex min-w-0 flex-col`}
                style={{ borderTop: `4px solid ${subsystemColor(s)}` }}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="flex min-w-0 items-center gap-2 font-title text-xl leading-tight ">
                    <SubsystemIcon slug={s.slug} size={44} color={subsystemColor(s)} /> {s.name}
                  </h2>
                  {!s.is_active && <Pill>Inativo</Pill>}
                </div>
                {s.description && (
                  <p className="mt-1 flex-1 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                    {s.description}
                  </p>
                )}
                <dl className="mt-3 grid grid-cols-3 gap-2 text-center text-sm">
                  <div className="min-w-0"><dt className="break-words text-[11px] font-bold uppercase leading-snug tracking-wide text-neutral-600 dark:text-neutral-400">Membros</dt><dd className="font-display text-2xl font-bold leading-none">{members.length}</dd></div>
                  <div className="min-w-0"><dt className="break-words text-[11px] font-bold uppercase leading-snug tracking-wide text-neutral-600 dark:text-neutral-400">Tarefas abertas</dt><dd className="font-display text-2xl font-bold leading-none">{open.length}</dd></div>
                  <div className="min-w-0"><dt className="break-words text-[11px] font-bold uppercase leading-snug tracking-wide text-neutral-600 dark:text-neutral-400">Projetos</dt><dd className="font-display text-2xl font-bold leading-none">{data.projects.filter((p) => p.subsystem_id === s.id).length}</dd></div>
                </dl>
                {tasks.length > 0 ? (
                  <>
                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-neutral-200 dark:bg-carbon-800"
                      role="img" aria-label={`${done} de ${tasks.length} tarefas concluídas`}>
                      <div className="h-full" style={{
                        backgroundColor: subsystemColor(s),
                        width: `${(done / tasks.length) * 100}%`,
                      }} />
                    </div>
                    <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                      {done}/{tasks.length} concluídas
                    </p>
                  </>
                ) : (
                  <p className="mt-3 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                    Sem tarefas no recorte
                  </p>
                )}
                {(subOverdue > 0 || subBlocked > 0) && (
                  <p className="mt-1.5 flex flex-wrap gap-1.5">
                    {subOverdue > 0 && <Pill tone="red">{subOverdue} em atraso</Pill>}
                    {subBlocked > 0 && <Pill tone="yellow">{subBlocked} {subBlocked === 1 ? 'bloqueada' : 'bloqueadas'}</Pill>}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  <Link href={`/subsistemas/${s.id}`} className={`${btnPrimary} flex-1 justify-center`}>Abrir</Link>
                  {canManage && (
                    <button type="button" className={btnGhost} onClick={() => openEdit(s.id)}>Editar</button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
      <Modal open={editing !== null} onClose={() => setEditing(null)} title="Editar subsistema">
        <div className="space-y-3">
          <Field label="Nome *">
            <input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Descrição">
            <textarea rows={3} className={inputCls} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <Field label="Cor">
            <span className="flex items-center gap-2">
              <input type="color" aria-label="Cor do subsistema" className="h-10 w-14 shrink-0 cursor-pointer rounded-lg border border-neutral-300 bg-white p-1 dark:border-carbon-700 dark:bg-carbon-900"
                value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} />
              <input className={inputCls} value={form.color} aria-label="Cor em hexadecimal"
                onChange={(e) => setForm({ ...form, color: e.target.value })} />
            </span>
          </Field>
          <Field label="Líder">
            <select className={inputCls} value={form.leader_id} onChange={(e) => setForm({ ...form, leader_id: e.target.value })}>
              <option value="">Sem líder definido</option>
              {visibleMembers(data.members, currentUser?.id).filter((m) => editing
                && isSubsystemLeader(m, editing)).map((m) => (
                <option key={m.id} value={m.id}>{m.full_name}</option>
              ))}
            </select>
          </Field>
          <ScopeNotice target={{
            area: 'engenharia', action: 'editar', subsystemId: editing,
          }} />
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button type="button" className={btnGhost} onClick={() => setEditing(null)}>Cancelar</button>
            <button type="button" className={btnPrimary} onClick={async () => {
              if (!editing || !form.name.trim()) return;
              // Descrição/líder limpos mandam null explícito: undefined
              // seria removido pelo store e o valor antigo ficaria.
              const ok = await updateRecord(
                'subsystems', editing, subsystemEditPatch(form));
              if (ok) { toast('Subsistema atualizado.'); setEditing(null); }
            }}>Salvar</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export function SubsistemaDetalheModule({ id }: { id: string }) {
  const { data, currentUser } = useHub();
  const names = useNames();
  const s = data.subsystems.find((x) => x.id === id);
  if (!s) {
    return (
      <div>
        <PageHeader title="Subsistema" />
        <CompactEmpty
          title="Subsistema não encontrado."
          action={<Link href="/subsistemas" className={btnPrimary}>Voltar aos subsistemas</Link>}
        />
      </div>
    );
  }
  const members = visibleMembers(data.members, currentUser?.id).filter((m) => m.subsystem_ids.includes(s.id));
  const projects = data.projects.filter((p) => p.subsystem_id === s.id);
  const tasks = data.tasks.filter((t) => t.subsystem_id === s.id);
  const openTasks = tasks.filter((t) => t.status !== 'concluido');
  const overdue = openTasks.filter((t) => isTaskOverdue(t)).length;
  const blocked = openTasks.filter((t) => (dependencyState(t, data.tasks).blocked || t.status === 'bloqueado')).length;
  const items = data.inventory_items.filter((i) => i.subsystem_id === s.id);
  const docs = data.documents.filter((d) => d.subsystem_id === s.id);
  const lowStock = items.filter((i) => i.is_active && i.quantity <= i.min_quantity).length;

  return (
    <div>
      {/* Detalhe de registro: título é o nome do registro (exceção
          declarada do título igual à aba). */}
      <PageHeader
        title={(
          <span className="inline-flex items-center gap-2.5">
            <SubsystemIcon slug={s.slug} size={40} color={subsystemColor(s)} />
            {s.name}
          </span>
        )}
        actions={(
          <Link href="/subsistemas" className={btnGhost}>Todos os subsistemas</Link>
        )} />
      <IndicatorStrip
        label={`Indicadores de ${s.name}`}
        items={[
          {
            label: 'Tarefas abertas', value: openTasks.length,
            hint: `${tasks.length - openTasks.length} de ${tasks.length} concluídas`,
          },
          {
            label: 'Em atraso / bloqueadas', value: `${overdue} / ${blocked}`,
            hint: `atrasadas e bloqueadas de ${s.name}, em lista no Mapa`,
            tone: overdue > 0 ? 'red' : blocked > 0 ? 'yellow' : 'green',
            href: subsystemAttentionHref(s.id),
          },
          {
            label: 'Itens de estoque', value: items.length,
            hint: lowStock > 0 ? `${lowStock} no mínimo ou abaixo` : 'nenhum no mínimo',
            tone: lowStock > 0 ? 'yellow' : 'neutral',
          },
          {
            label: 'Documentos', value: docs.length,
            hint: `${docs.filter((d) => d.status === 'Em revisão').length} em revisão`,
          },
        ]}
      />
      <SubsistemaPaginaComum subsystem={s} />
    </div>
  );
}

export function EngenhariaModule() {
  const { data, currentUser } = useHub();
  const names = useNames();
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const byStatus = (status: string) => data.documents.filter((d) => d.status === status).length;
  const needingReview = documentsNeedingReview(data.documents);
  const rows = statusFilter === 'revisao-vencida'
    ? needingReview
    : statusFilter
      ? data.documents.filter((d) => d.status === statusFilter)
      : data.documents;
  const statusTone = (status: string): 'neutral' | 'yellow' | 'green' | 'red' =>
    status === 'Aprovado' ? 'green' : status === 'Em revisão' ? 'yellow' : 'neutral';

  return (
    <div>
      <PageHeader {...tabHeader('engenharia', 'documentacao')}
        actions={can(currentUser, 'engineering.manage') && (
          <CrudNewButton collection="documents" newLabel="Novo documento" />
        )} />
      <IndicatorStrip
        label="Documentos por status"
        items={[
          {
            label: 'Documentos', value: data.documents.length,
            hint: statusFilter ? `filtrando: ${statusFilter}` : undefined,
            onClick: () => setStatusFilter(null),
          },
          {
            label: 'Em revisão', value: byStatus('Em revisão'), tone: 'yellow',
            onClick: () => setStatusFilter('Em revisão'),
          },
          {
            label: 'Aprovados', value: byStatus('Aprovado'), tone: 'green',
            onClick: () => setStatusFilter('Aprovado'),
          },
          {
            label: 'Rascunhos', value: byStatus('Rascunho'),
            onClick: () => setStatusFilter('Rascunho'),
          },
          {
            label: 'Obsoletos', value: byStatus('Obsoleto'),
            onClick: () => setStatusFilter('Obsoleto'),
          },
          {
            label: 'Sem revisão há mais de 1 ano',
            value: needingReview.length,
            hint: needingReview.length
              ? 'documento vigente sem atualização registrada'
              : undefined,
            tone: needingReview.length ? 'red' : 'neutral',
            active: statusFilter === 'revisao-vencida',
            onClick: () => setStatusFilter(
              statusFilter === 'revisao-vencida'
                ? null : 'revisao-vencida'),
          },
          {
            label: 'Sem subsistema',
            value: data.documents.filter((d) => !d.subsystem_id).length,
          },
        ]}
      />
      <SectionBlock
        title="Documentos técnicos"
        subtitle={statusFilter === 'revisao-vencida'
          ? `${rows.length} de ${data.documents.length} sem revisão há mais de 1 ano`
          : statusFilter ? `${rows.length} de ${data.documents.length}` : undefined}
      >
        <SimpleCrud
          collection="documents"
          rows={rows as unknown as Rec[]}
          searchKeys={['title', 'doc_type', 'status']}
          canManage={can(currentUser, 'engineering.manage')}
          newLabel="Novo documento" newInHeader
          emptyTitle={statusFilter === 'revisao-vencida'
          ? 'Nenhum documento vigente sem revisão há mais de 1 ano'
          : statusFilter ? `Nenhum documento em “${statusFilter}”` : 'Nenhum documento registrado'}
                    columns={[
            {
              key: 'title', label: 'Documento',
              render: (r) => (typeof r.external_url === 'string' && r.external_url
                ? (
                  <a href={r.external_url} target="_blank" rel="noreferrer"
                    className="font-semibold text-yellow-800 hover:underline dark:text-calango">
                    {String(r.title)}
                  </a>
                )
                : <span className="font-semibold">{String(r.title)}</span>),
            },
            { key: 'doc_type', label: 'Tipo' },
            {
              key: 'subsystem_id', label: 'Subsistema',
              render: (r) => (r.subsystem_id
                ? <SubsystemChip subsystemId={r.subsystem_id as string} />
                : 'não informado'),
            },
            { key: 'project_id', label: 'Projeto', render: (r) => names.project(r.project_id as string) },
            { key: 'version', label: 'Versão', render: (r) => <Pill tone="yellow">{String(r.version)}</Pill> },
            { key: 'status', label: 'Status', render: (r) => <Pill tone={statusTone(String(r.status))}>{String(r.status)}</Pill> },
            {
              key: 'updated_at', label: 'Revisão',
              render: (r) => {
                const age = documentAge({
                  status: String(r.status),
                  created_at: r.created_at as string | undefined,
                  updated_at: r.updated_at as string | undefined,
                });
                if (!age) return 'não se aplica';
                if (age.level === 'recente') {
                  return <span className="text-neutral-600 dark:text-neutral-400">{age.label}</span>;
                }
                return (
                  <Pill tone={age.level === 'vencida' ? 'red' : 'yellow'}>
                    {age.label}
                  </Pill>
                );
              },
            },
          ]}
          detailActions={(r) => <ViewInMapLink type="documento" id={r.id} />}
          fields={[
            { key: 'title', label: 'Título', required: true },
            { key: 'doc_type', label: 'Tipo', type: 'select', required: true, options: ['Relatório', 'Desenho técnico', 'Memorial de cálculo', 'Procedimento', 'Ata', 'Manual', 'Regulamento', 'Outro'].map((v) => ({ value: v, label: v })) },
            { key: 'subsystem_id', label: 'Subsistema', type: 'select', options: data.subsystems.map((s) => ({ value: s.id, label: s.name })) },
            { key: 'prototype_id', label: 'Protótipo', type: 'select', options: data.prototypes.map((p) => ({ value: p.id, label: p.name })) },
            { key: 'project_id', label: 'Projeto', type: 'select', options: data.projects.map((p) => ({ value: p.id, label: p.name })) },
            { key: 'version', label: 'Versão', required: true },
            { key: 'status', label: 'Status', type: 'select', required: true, options: ['Rascunho', 'Em revisão', 'Aprovado', 'Obsoleto'].map((v) => ({ value: v, label: v })) },
            { key: 'external_url', label: 'Link externo' },
            { key: 'notes', label: 'Observações', type: 'textarea' },
          ]}
          defaults={{ version: 'v0.1', status: 'Rascunho' }}
        />
      </SectionBlock>
    </div>
  );
}

export function TestesModule() {
  const { data, currentUser } = useHub();
  const names = useNames();
  const canManage = can(currentUser, 'quality.manage');
  const [resultFilter, setResultFilter] = useState<string | null>(null);
  const [ncFilter, setNcFilter] = useState<'abertas' | 'criticas' | null>(null);
  const resultTone = { pendente: 'yellow', aprovado: 'green', reprovado: 'red', parcial: 'yellow' } as const;

  const validations = data.validation_records;
  const ncs = data.nonconformities;
  const ncOpen = ncs.filter((n) => n.status !== 'fechada');
  const ncCritical = ncOpen.filter((n) => n.severity === 'critica' || n.severity === 'alta');
  const validationRows = resultFilter
    ? validations.filter((v) => v.result === resultFilter)
    : validations;
  const ncRows = ncFilter === 'abertas' ? ncOpen : ncFilter === 'criticas' ? ncCritical : ncs;

  return (
    <div>
      <PageHeader {...tabHeader('engenharia', 'testes')}
        actions={canManage && (
          <>
            <CrudNewButton collection="validation_records" newLabel="Nova validação" />
            <CrudNewButton collection="nonconformities" newLabel="Nova não conformidade" />
          </>
        )} />
      <IndicatorStrip
        label="Validações e não conformidades"
        items={[
          {
            label: 'Validações', value: validations.length,
            hint: resultFilter ? `filtrando: ${resultFilter}` : undefined,
            onClick: () => setResultFilter(null),
          },
          {
            label: 'Pendentes', value: validations.filter((v) => v.result === 'pendente').length, tone: 'yellow',
            onClick: () => setResultFilter('pendente'),
          },
          {
            label: 'Aprovadas', value: validations.filter((v) => v.result === 'aprovado').length, tone: 'green',
            onClick: () => setResultFilter('aprovado'),
          },
          {
            label: 'Reprovadas / parciais',
            value: validations.filter((v) => v.result === 'reprovado' || v.result === 'parcial').length,
            tone: validations.some((v) => v.result === 'reprovado') ? 'red' : 'yellow',
            onClick: () => setResultFilter('reprovado'),
          },
          {
            label: 'Não conformidades abertas', value: ncOpen.length,
            hint: `${ncs.length - ncOpen.length} de ${ncs.length} fechadas`,
            tone: ncOpen.length > 0 ? 'yellow' : 'green',
            onClick: () => setNcFilter('abertas'),
          },
          {
            label: 'NC altas / críticas abertas', value: ncCritical.length,
            tone: ncCritical.length > 0 ? 'red' : 'green',
            onClick: () => setNcFilter('criticas'),
          },
        ]}
      />
      <div className="space-y-4">
        <SectionBlock
          title="Validações"
          subtitle={resultFilter ? `${validationRows.length} de ${validations.length}` : undefined}
        >
          <SimpleCrud
            collection="validation_records"
            rows={validationRows as unknown as Rec[]}
            searchKeys={['title', 'result']}
            canManage={canManage}
            newLabel="Nova validação" newInHeader
            emptyTitle={resultFilter ? `Nenhuma validação “${resultFilter}”` : 'Nenhuma validação registrada'}
                        columns={[
              { key: 'title', label: 'Validação', render: (r) => <span className="font-semibold">{String(r.title)}</span> },
              {
                key: 'subsystem_id', label: 'Subsistema',
                render: (r) => (r.subsystem_id
                  ? <SubsystemChip subsystemId={r.subsystem_id as string} />
                  : names.subsystem(r.subsystem_id as string)),
              },
              { key: 'result', label: 'Resultado', render: (r) => <Pill tone={resultTone[r.result as keyof typeof resultTone] ?? 'neutral'}>{String(r.result)}</Pill> },
              { key: 'scheduled_at', label: 'Data', render: (r) => dateCell(r.scheduled_at) },
            ]}
            detailActions={(r) => <ViewInMapLink type="validacao" id={r.id} />}
            fields={[
              { key: 'title', label: 'Título', required: true },
              { key: 'subsystem_id', label: 'Subsistema', type: 'select', options: data.subsystems.map((s) => ({ value: s.id, label: s.name })) },
              { key: 'prototype_id', label: 'Protótipo', type: 'select', options: data.prototypes.map((p) => ({ value: p.id, label: p.name })) },
              { key: 'result', label: 'Resultado', type: 'select', required: true, options: ['pendente', 'aprovado', 'reprovado', 'parcial'].map((v) => ({ value: v, label: v })) },
              { key: 'scheduled_at', label: 'Data', type: 'date' },
              { key: 'external_url', label: 'Link externo' },
            { key: 'notes', label: 'Observações', type: 'textarea' },
            ]}
            defaults={{ result: 'pendente' }}
          />
        </SectionBlock>
        <SectionBlock
          title="Não conformidades"
          subtitle={ncFilter ? `${ncRows.length} de ${ncs.length}` : undefined}
          action={ncFilter ? (
            <button type="button" className={btnGhost} onClick={() => setNcFilter(null)}>
              Limpar filtro
            </button>
          ) : undefined}
        >
          <SimpleCrud
            collection="nonconformities"
            rows={ncRows as unknown as Rec[]}
            searchKeys={['title', 'status', 'severity']}
            canManage={canManage}
            newLabel="Nova não conformidade" newInHeader
            emptyTitle={ncFilter ? 'Nenhuma não conformidade neste filtro' : 'Nenhuma não conformidade aberta'}
                        columns={[
              { key: 'title', label: 'Registro', render: (r) => <span className="font-semibold">{String(r.title)}</span> },
              {
                key: 'subsystem_id', label: 'Subsistema',
                render: (r) => (r.subsystem_id
                  ? <SubsystemChip subsystemId={r.subsystem_id as string} />
                  : names.subsystem(r.subsystem_id as string)),
              },
              { key: 'severity', label: 'Severidade', render: (r) => <Pill tone={r.severity === 'critica' || r.severity === 'alta' ? 'red' : 'yellow'}>{String(r.severity)}</Pill> },
              { key: 'status', label: 'Status', render: (r) => String(r.status).replace('_', ' ') },
            ]}
            fields={[
              { key: 'title', label: 'Título', required: true },
              { key: 'subsystem_id', label: 'Subsistema', type: 'select', options: data.subsystems.map((s) => ({ value: s.id, label: s.name })) },
              { key: 'severity', label: 'Severidade', type: 'select', required: true, options: ['baixa', 'media', 'alta', 'critica'].map((v) => ({ value: v, label: v })) },
              { key: 'status', label: 'Status', type: 'select', required: true, options: [{ value: 'aberta', label: 'aberta' }, { value: 'em_tratamento', label: 'em tratamento' }, { value: 'fechada', label: 'fechada' }] },
              { key: 'description', label: 'Descrição', type: 'textarea' },
            ]}
            defaults={{ severity: 'media', status: 'aberta' }}
          />
        </SectionBlock>
      </div>
    </div>
  );
}
