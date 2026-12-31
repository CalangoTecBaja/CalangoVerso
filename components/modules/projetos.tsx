'use client';

// Aba Projetos: Kanban, lista, calendário e Gantt com busca e filtros
// na URL, e página própria do projeto (/projetos/[id]). Ações,
// detalhe da tarefa e formulários vivem em projetos-acoes.tsx,
// projetos-tarefa-detalhe.tsx e projetos-formularios.tsx (OR7); este
// arquivo guarda as telas do hub. Lógica pura em lib/projects.ts.

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CalendarDays, CalendarRange, Car, ChevronDown, ChevronLeft, ChevronRight, Flag, GanttChart, LayoutGrid, ListTree, MoreHorizontal, Plus, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { fmtDate, fmtMoney } from '@/lib/format';
import { canHierarquia as can } from '@/lib/hierarquia';
import { adjacentTaskStatus, canEditTask, derivedProjectStatus, EMPTY_TASK_FILTERS, filterTasks, hasActiveTaskFilters, nextProjectDeadline, parseTaskFilters, PRIORITY_LABELS, projectDocuments, projectProgress, projectPurchases, projectTabQuery, projectTasks, serializeTaskFilters, sortTasks, TASK_COLUMNS, type TaskFilters, type TaskViewMode } from '@/lib/projects';
import { blockedTaskIds, colorForSubsystemId, isTaskOverdue, nextDeadline } from '@/lib/schedule';
import { taskDeleteBlocker, taskDeleteSummary } from '@/lib/integracao-operacional';
import { useHub } from '@/lib/store';
import { visibleMembers } from '@/lib/conta-oculta';
import { TASK_STATUS_LABELS, type Project, type Task, type TaskStatus } from '@/lib/types';
import { tabHeader } from '@/lib/nav';
import { btnGhost, btnPrimary, cardCls, ConfirmModal, EmptyState, inputCls, PageHeader } from '../ui';
import { SelfAssignButton, TaskBadges, TaskCalendarView, TaskCounts, TaskGanttView, TaskTreeView } from './projetos-views';
import { CompactEmpty, FilterBar, IndicatorStrip, Pill, SectionBlock, SubsystemChip, SubsystemDot, useNames, ViewInMapLink } from './shared';
import {
  PriorityPill, useTaskActions, type TaskActions,
} from './projetos-acoes';
import { TaskDetailModal } from './projetos-tarefa-detalhe';
import { ProjectFormModal, TaskFormModal } from './projetos-formularios';
import { BaselineProjeto, MacroCronograma, SemanaCronograma } from './projetos-cronograma';
import { purchaseRisk, weightedProgress } from '@/lib/cronogramas';
import { useScreenEntityReference } from '../contexto-entidade';

// Compatibilidade (OR7): PriorityPill continua importável daqui.
export { PriorityPill } from './projetos-acoes';

function TaskActionModals({ actions }: { actions: TaskActions }) {
  return (
    <>
      {actions.detailTask && (
        <TaskDetailModal
          task={actions.detailTask}
          actions={actions}
          onClose={() => actions.setDetailId(null)}
        />
      )}
      {actions.formRequest && (
        <TaskFormModal
          key={actions.formRequest.nonce}
          request={actions.formRequest}
          actions={actions}
          onClose={() => actions.setFormRequest(null)}
        />
      )}
      <ConfirmModal
        open={actions.confirmDelete !== null}
        title="Excluir tarefa?"
        body={actions.confirmDelete ? (
          <div className="space-y-2">
            <p>
              &quot;{actions.confirmDelete.title}&quot; será excluída com
              comentários, checklist, links e histórico. Quem dependia dela
              perde essa dependência. Esta ação não tem desfazer.
            </p>
            <p className="font-semibold">Ligado a esta tarefa no fluxo operacional:</p>
            {actions.deleteCountsLoading ? (
              <p>Contando necessidades, reservas e compras ligadas…</p>
            ) : actions.deleteCounts ? (
              <ul className="list-disc space-y-1 pl-5">
                {taskDeleteSummary(actions.deleteCounts).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            ) : (
              <p>
                Contagem indisponível agora. A exclusão continua protegida:
                com necessidade ativa, reserva ativa ou compra aberta
                ligada, ela é recusada nomeando o impedimento.
              </p>
            )}
            {actions.deleteCounts
              && taskDeleteBlocker(actions.deleteCounts) && (
              <p className="font-semibold text-red-600 dark:text-red-400">
                {taskDeleteBlocker(actions.deleteCounts)}
              </p>
            )}
          </div>
        ) : ''}
        confirmLabel="Excluir tarefa"
        onClose={() => actions.setConfirmDelete(null)}
        onConfirm={async () => {
          if (!actions.confirmDelete) return false;
          return actions.deleteTask(actions.confirmDelete);
        }}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Detalhe da tarefa (P2 item 8): clique abre isto, não o formulário.
// Fecha por X, backdrop ou Esc (pilha de modais em components/ui.tsx) e
// não reabre sozinho: o id sai da URL ao fechar (ver ProjetosModule).
// ---------------------------------------------------------------------------

function TaskCard({ task, actions }: { task: Task; actions: TaskActions }) {
  const { data, currentUser } = useHub();
  const names = useNames();
  const [menuOpen, setMenuOpen] = useState(false);
  // Menu do cartão fecha com Esc e com clique fora (antes só fechava ao
  // escolher uma ação ou tocar de novo no botão — teclado ficava preso
  // com o menu aberto sobre os cartões vizinhos).
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('[data-task-menu]')) setMenuOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [menuOpen]);
  const editable = actions.canEdit(task);
  const prevStatus = adjacentTaskStatus(task.status, -1);
  const nextStatus = adjacentTaskStatus(task.status, 1);

  return (
    <article
      draggable={editable}
      onDragStart={(e) => e.dataTransfer.setData('text/plain', task.id)}
      className="rounded-xl border border-neutral-200 bg-white p-3 shadow-sm dark:border-carbon-700 dark:bg-carbon-900"
      style={{ borderLeft: `5px solid ${colorForSubsystemId(data.subsystems, task.subsystem_id)}` }}
    >
      <div className="flex items-start gap-1">
        <button type="button" className="min-w-0 flex-1 text-left"
          onClick={() => actions.setDetailId(task.id)}>
          <p className="text-sm font-semibold leading-snug">{task.title}</p>
        </button>
        {editable && (
          <div className="relative shrink-0" data-task-menu>
            <button type="button" aria-label={`Ações de ${task.title}`}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              className="grid h-10 w-10 place-items-center rounded-lg border border-neutral-300 dark:border-carbon-700"
              onClick={() => setMenuOpen((v) => !v)}>
              <MoreHorizontal size={15} />
            </button>
            {menuOpen && (
              <div className="absolute right-0 z-30 mt-1 w-52 rounded-xl border border-neutral-200 bg-white p-1.5 shadow-xl dark:border-carbon-700 dark:bg-carbon-850">
                <p className="px-2 py-1 text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
                  Mover para
                </p>
                {/* Adjacentes ficam só no rodapé do cartão; o menu lista
                    os destinos não adjacentes. */}
                {TASK_COLUMNS.filter((s) => s !== task.status
                  && s !== prevStatus && s !== nextStatus).map((s) => (
                  <button key={s} type="button"
                    className="block min-h-10 w-full rounded-lg px-2 py-2 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
                    onClick={() => { setMenuOpen(false); void actions.moveTask(task, s); }}>
                    {TASK_STATUS_LABELS[s]}
                  </button>
                ))}
                <div className="my-1 border-t border-neutral-200 dark:border-carbon-700" />
                <button type="button"
                  className="block min-h-10 w-full rounded-lg px-2 py-2 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
                  onClick={() => { setMenuOpen(false); actions.openEditTask(task); }}>
                  Editar
                </button>
                {actions.canManageTasks && (
                  <button type="button"
                    className="block min-h-10 w-full rounded-lg px-2 py-2 text-left text-sm font-semibold text-red-600 hover:bg-red-500/10 dark:text-red-400"
                    onClick={() => { setMenuOpen(false); actions.setConfirmDelete(task); }}>
                    Excluir
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1">
        <PriorityPill priority={task.priority} />
        <SubsystemChip subsystemId={task.subsystem_id} />
        <TaskBadges task={task} allTasks={data.tasks} />
        <TaskCounts task={task} commentCounts={actions.commentCounts}
          checklistCounts={actions.checklistCounts} />
        <SelfAssignButton task={task} currentUserId={currentUser?.id}
          canManage={actions.canManageTasks}
          onSelfAssign={(t) => void actions.selfAssign(t)} />
      </div>
      <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
        {task.assignee_ids.map((id) => names.member(id)).join(', ') || 'Sem responsável'}
        {task.due_at ? ` · ${fmtDate(task.due_at)}` : ''}
        {task.project_id ? ` · ${names.project(task.project_id)}` : ''}
      </p>
      {editable && (prevStatus || nextStatus) && (
        <div className="mt-2 flex gap-1.5">
          {prevStatus && (
            <button type="button"
              aria-label={`Voltar para ${TASK_STATUS_LABELS[prevStatus]}`}
              className="flex min-h-10 flex-1 items-center justify-center gap-1 rounded-lg border border-neutral-300 px-2 py-1.5 text-xs font-bold dark:border-carbon-700"
              onClick={() => void actions.moveTask(task, prevStatus)}>
              <ChevronLeft size={14} /> {TASK_STATUS_LABELS[prevStatus]}
            </button>
          )}
          {nextStatus && (
            <button type="button"
              aria-label={`Avançar para ${TASK_STATUS_LABELS[nextStatus]}`}
              className="flex min-h-10 flex-1 items-center justify-center gap-1 rounded-lg border border-calango-dark px-2 py-1.5 text-xs font-bold text-yellow-800 dark:border-calango dark:text-calango"
              onClick={() => void actions.moveTask(task, nextStatus)}>
              {TASK_STATUS_LABELS[nextStatus]} <ChevronRight size={14} />
            </button>
          )}
        </div>
      )}
    </article>
  );
}

// ---------------------------------------------------------------------------
// Aba Projetos
// ---------------------------------------------------------------------------

export function ProjetosModule() {
  const hub = useHub();
  const { data, currentUser, selectedPrototypeId, setSelectedPrototypeId } = hub;
  const blockedIds = useMemo(() => blockedTaskIds(data.tasks), [data.tasks]);
  const names = useNames();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const canManageProjects = can(currentUser, 'projects.manage');

  const [filters, setFilters] = useState<TaskFilters>(() =>
    parseTaskFilters(new URLSearchParams(searchParams.toString())));
  const [detailParam, setDetailParam] = useState<string | null>(
    () => searchParams.get('tarefa'));
  const actions = useTaskActions(setDetailParam);
  // Atividade aberta em tela vira referência do launcher (G3).
  useScreenEntityReference('projetos-tarefa', detailParam
    ? [{ kind: 'atividade', id: detailParam }] : []);
  const [projectForm, setProjectForm] = useState<{ editing: Project | null; nonce: number } | null>(null);
  const [confirmDeleteProject, setConfirmDeleteProject] = useState<Project | null>(null);
  const [dragOver, setDragOver] = useState<TaskStatus | null>(null);
  const [collapsedColumns, setCollapsedColumns] = useState<Partial<Record<TaskStatus, boolean>>>({});

  // Deep link ?tarefa=<id> abre o detalhe uma vez; fechar tira da URL.
  const { setDetailId } = actions;
  useEffect(() => {
    if (detailParam) setDetailId(detailParam);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Filtros + detalhe refletidos na query da URL (compartilhável, voltar do
  // projeto preserva). replace: não polui o histórico a cada tecla.
  // A query sai de projectTabQuery, que preserva ?aba=projetos: montar
  // só filtros aqui apagava a aba, a casca do hub recolocava e os dois
  // efeitos navegavam em laço, puxando a rolagem de volta ao topo.
  useEffect(() => {
    const query = projectTabQuery(
      new URLSearchParams(searchParams.toString()), filters, detailParam,
    );
    if (query !== searchParams.toString()) {
      router.replace(`${pathname}?${query}`, { scroll: false });
    }
  }, [filters, detailParam, pathname, router, searchParams]);

  // Mobile: coluna Concluído começa recolhida (arrastar HTML5 não funciona
  // bem no toque; avançar/voltar fica nos botões do cartão).
  useEffect(() => {
    if (window.matchMedia('(max-width: 640px)').matches) {
      setCollapsedColumns((prev) => ({ concluido: true, ...prev }));
    }
  }, []);

  const filtered = useMemo(
    () => sortTasks(
      filterTasks(data.tasks, filters, { projects: data.projects, selectedPrototypeId }),
      filters.sort,
    ),
    [data.tasks, data.projects, filters, selectedPrototypeId],
  );

  // Escopo dos indicadores: protótipo do topo (mesma regra estrita da lista
  // filtrada), sem os filtros de tarefa — clicar num indicador reaplica o
  // filtro dele sobre esse escopo, então o número bate com o que a tela
  // mostra depois do clique.
  const scopedProjects = data.projects.filter((p) =>
    !selectedPrototypeId || p.prototype_id === selectedPrototypeId);
  const scopedTasks = filterTasks(
    data.tasks, EMPTY_TASK_FILTERS,
    { projects: data.projects, selectedPrototypeId },
  );
  const visibleProjects = scopedProjects.filter((p) =>
    filters.showArchivedProjects || p.status !== 'Arquivado');
  const archivedCount = scopedProjects.filter((p) => p.status === 'Arquivado').length;

  const activeProjects = scopedProjects.filter((p) =>
    ['Em andamento', 'Planejado', 'Sem tarefas']
      .includes(derivedProjectStatus(p, data.tasks).status));
  const openTasks = scopedTasks.filter((t) => t.status !== 'concluido');
  const overdueTasks = scopedTasks.filter((t) => isTaskOverdue(t));
  const blockedTasks = scopedTasks.filter((t) => blockedIds.has(t.id));
  const doneLast30d = scopedTasks.filter((t) => {
    if (t.status !== 'concluido' || !t.completed_at) return false;
    const at = new Date(t.completed_at).getTime();
    return !Number.isNaN(at) && at >= Date.now() - 30 * 24 * 60 * 60 * 1000;
  });
  const doneTotal = scopedTasks.filter((t) => t.status === 'concluido').length;

  const scrollToBlock = (id: string) =>
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  // Indicador clicável: limpa os filtros de tarefa (preserva visão,
  // ordenação e arquivados) e aplica só o filtro do indicador — os mesmos
  // parâmetros de URL de sempre.
  const applyIndicator = (patch: Partial<TaskFilters>) => {
    setFilters((prev) => ({
      ...EMPTY_TASK_FILTERS,
      view: prev.view, sort: prev.sort,
      showArchivedProjects: prev.showArchivedProjects,
      ...patch,
    }));
    scrollToBlock('projetos-tarefas');
  };
  const prototypeName = selectedPrototypeId ? names.prototype(selectedPrototypeId) : null;
  const backQuery = serializeTaskFilters(filters);
  const projectHref = (id: string) =>
    `/projetos/${id}${backQuery ? `?voltar=${encodeURIComponent(`?${backQuery}`)}` : ''}`;

  const setFilter = <K extends keyof TaskFilters>(key: K, value: TaskFilters[K]) =>
    setFilters((prev) => ({ ...prev, [key]: value }));

  const filterSelectCls =
    'density-target min-h-10 w-full min-w-0 rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-sm dark:border-carbon-700 dark:bg-carbon-850';

  const viewProps = {
    tasks: filtered,
    allTasks: data.tasks,
    subsystems: data.subsystems,
    canManage: actions.canManageTasks,
    canEditTask: actions.canEdit,
    currentUserId: currentUser?.id,
    onOpen: (t: Task) => actions.setDetailId(t.id),
    onMove: (t: Task, status: TaskStatus) => void actions.moveTask(t, status),
    onSelfAssign: (t: Task) => void actions.selfAssign(t),
    commentCounts: actions.commentCounts,
    checklistCounts: actions.checklistCounts,
  };

  return (
    <div>
      <PageHeader
        {...tabHeader('projetos', 'projetos')}
        actions={(
          <>
            {canManageProjects && (
              <button type="button" className={btnGhost}
                onClick={() => setProjectForm({ editing: null, nonce: Date.now() })}>
                <Plus size={16} /> Projeto
              </button>
            )}
            {actions.canManageTasks && (
              <button type="button" className={btnPrimary}
                onClick={() => actions.openNewTask()}>
                <Plus size={16} /> Tarefa
              </button>
            )}
          </>
        )}
      />

      {/* Indicadores derivados dos registros (escopo do protótipo do topo);
          clicar aplica o filtro existente correspondente. */}
      <IndicatorStrip
        label="Indicadores"
        items={[
          {
            label: 'Projetos ativos',
            value: activeProjects.length,
            hint: `de ${scopedProjects.length} ${scopedProjects.length === 1 ? 'projeto' : 'projetos'} no escopo`,
            onClick: () => scrollToBlock('projetos-lista'),
          },
          {
            label: 'Tarefas abertas',
            value: openTasks.length,
            tone: openTasks.length ? 'yellow' : 'neutral',
            onClick: () => {
              setCollapsedColumns((prev) => ({ ...prev, concluido: true }));
              applyIndicator({ status: 'abertas', view: 'kanban' });
            },
          },
          {
            label: 'Em andamento',
            value: scopedTasks.filter((t) => t.status === 'em_andamento').length,
            onClick: () => applyIndicator({ status: 'em_andamento' }),
          },
          {
            label: 'Em atraso',
            value: overdueTasks.length,
            hint: 'prazo vencido, não concluída',
            tone: overdueTasks.length ? 'red' : 'green',
            onClick: () => applyIndicator({ onlyOverdue: true }),
          },
          {
            label: 'Bloqueadas',
            value: blockedTasks.length,
            hint: 'dependência pendente ou status bloqueado',
            tone: blockedTasks.length ? 'yellow' : 'neutral',
            onClick: () => applyIndicator({ onlyBlocked: true }),
          },
          {
            label: 'Concluídas (30 dias)',
            value: doneLast30d.length,
            hint: `${doneTotal} ${doneTotal === 1 ? 'concluída' : 'concluídas'} no total`,
            tone: 'green',
            onClick: () => applyIndicator({ status: 'concluido' }),
          },
        ]}
      />

      {prototypeName && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/70 bg-amber-50 dark:bg-amber-950 px-3 py-2 text-sm">
          <span>
            Só tarefas de projetos de <strong>{prototypeName}</strong>. Sem projeto: fora.
          </span>
          <button type="button"
            className="rounded-full border border-calango-dark px-2.5 py-0.5 text-xs font-bold text-yellow-800 dark:border-calango dark:text-calango"
            onClick={() => setSelectedPrototypeId(null)}>
            Limpar protótipo
          </button>
        </div>
      )}

      {/* Barra de ferramentas agrupada: busca + contagem à esquerda, visão e
          ações à direita; filtros combináveis logo abaixo (valem nas seis
          visões e continuam na URL). */}
      <FilterBar
        query={filters.q}
        onQuery={(value) => setFilter('q', value)}
        placeholder="Buscar no título ou descrição…"
        searchLabel="Buscar tarefa"
        count={`${filtered.length} de ${scopedTasks.length}`}
        action={(
          <>
            <div className="grid w-full grid-cols-2 gap-1 rounded-lg border border-neutral-300 p-1 sm:grid-cols-3 xl:w-auto xl:grid-cols-6 dark:border-carbon-700" role="group" aria-label="Visão">
              {([
                ['macro', 'Macro do carro', Car],
                ['semana', 'Semana', CalendarRange],
                ['kanban', 'Kanban', LayoutGrid],
                ['lista', 'Lista', ListTree],
                ['calendario', 'Calendário', CalendarDays],
                ['gantt', 'Linha do tempo', GanttChart],
              ] as [TaskViewMode, string, typeof LayoutGrid][]).map(([key, label, Icon]) => (
                <button key={key} type="button" onClick={() => setFilter('view', key)}
                  aria-pressed={filters.view === key}
                  className={`density-target flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-center text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/50 ${filters.view === key ? 'bg-neutral-900 text-white dark:bg-neutral-100 dark:text-black' : 'hover:bg-neutral-100 dark:hover:bg-carbon-800'}`}>
                  <Icon size={15} aria-hidden className="shrink-0" /> <span className="min-w-0 break-normal">{label}</span>
                </button>
              ))}
            </div>
          </>
        )}
      >
        {hasActiveTaskFilters(filters) && (
          <button type="button" className={btnGhost}
            onClick={() => setFilters((prev) => ({
              ...EMPTY_TASK_FILTERS, view: prev.view, sort: prev.sort,
              showArchivedProjects: prev.showArchivedProjects,
            }))}>
            <X size={14} /> Limpar filtros
          </button>
        )}
      </FilterBar>
      <div className="mb-4 rounded-xl border border-neutral-200 p-3 dark:border-carbon-800">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6" role="group" aria-label="Filtros de tarefas">
          <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-neutral-600 dark:text-neutral-300">
            Subsistema
            <select aria-label="Filtrar por subsistema" className={filterSelectCls}
              value={filters.subsystemId}
              onChange={(e) => setFilter('subsystemId', e.target.value)}>
              <option value="">Todos</option>
              {data.subsystems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-neutral-600 dark:text-neutral-300">
            Responsável
            <select aria-label="Filtrar por responsável" className={filterSelectCls}
              value={filters.assigneeId}
              onChange={(e) => setFilter('assigneeId', e.target.value)}>
              <option value="">Todos</option>
              {visibleMembers(data.members, currentUser?.id).filter((m) => m.status === 'ativo').map((m) => (
                <option key={m.id} value={m.id}>{m.full_name}</option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-neutral-600 dark:text-neutral-300">
            Prioridade
            <select aria-label="Filtrar por prioridade" className={filterSelectCls}
              value={filters.priority}
              onChange={(e) => setFilter('priority', e.target.value as TaskFilters['priority'])}>
              <option value="">Todas</option>
              {(Object.keys(PRIORITY_LABELS) as Task['priority'][]).map((p) => (
                <option key={p} value={p}>{PRIORITY_LABELS[p]}</option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-neutral-600 dark:text-neutral-300">
            Projeto
            <select aria-label="Filtrar por projeto" className={filterSelectCls}
              value={filters.projectId}
              onChange={(e) => setFilter('projectId', e.target.value)}>
              <option value="">Todos</option>
              {data.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-neutral-600 dark:text-neutral-300">
            Status
            <select aria-label="Filtrar por status" className={filterSelectCls}
              value={filters.status}
              onChange={(e) => setFilter('status', e.target.value as TaskFilters['status'])}>
              <option value="">Todos</option>
              <option value="abertas">Abertas (não concluídas)</option>
              {TASK_COLUMNS.map((s) => (
                <option key={s} value={s}>{TASK_STATUS_LABELS[s]}</option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-neutral-600 dark:text-neutral-300">
            Ordenar por
            <select aria-label="Ordenação das tarefas" className={filterSelectCls}
              value={filters.sort}
              onChange={(e) => setFilter('sort', e.target.value as TaskFilters['sort'])}>
              <option value="prazo">Prazo</option>
              <option value="prioridade">Prioridade</option>
            </select>
          </label>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label="Filtros rápidos de tarefas">
          {([
            ['onlyOverdue', 'Só atrasadas'],
            ['onlyBlocked', 'Só bloqueadas'],
            ['onlyUnassigned', 'Sem responsável'],
          ] as [keyof TaskFilters, string][]).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={Boolean(filters[key])}
              className={`inline-flex min-h-10 items-center rounded-full border px-3 py-1.5 text-xs font-bold ${
                filters[key]
                  ? 'border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-black'
                  : 'border-neutral-300 dark:border-carbon-700'}`}
              onClick={() => setFilter(key, !filters[key] as never)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <SectionBlock
        id="projetos-lista"
        title="Projetos"
        subtitle={prototypeName ? `Protótipo ${prototypeName}` : undefined}
        className="mb-5 scroll-mt-4"
        action={archivedCount > 0 ? (
          <label className="flex min-h-10 items-center gap-1.5 text-xs">
            <input type="checkbox" checked={filters.showArchivedProjects}
              onChange={(e) => setFilter('showArchivedProjects', e.target.checked)} />
            Mostrar arquivados ({archivedCount})
          </label>
        ) : undefined}
      >
        {visibleProjects.length === 0 ? (
          <CompactEmpty
            title={prototypeName ? 'Nenhum projeto neste protótipo.' : 'Nenhum projeto visível.'}
            hint={archivedCount > 0 && !filters.showArchivedProjects
              ? 'Só arquivados: mostre acima.'
              : undefined}
          />
        ) : (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {visibleProjects.map((p) => {
            const progress = projectProgress(p.id, data.tasks, undefined, blockedIds);
            const weighted = weightedProgress(p.id, data.tasks);
            const derived = derivedProjectStatus(p, data.tasks);
            const deadline = nextProjectDeadline(p, data.tasks);
            return (
              <div key={p.id}
                className={`${cardCls} block min-w-60 p-3 transition hover:border-calango-dark`}
                style={{ borderTop: `4px solid ${colorForSubsystemId(data.subsystems, p.subsystem_id)}` }}>
                <p className="flex items-center gap-2 font-semibold">
                  <SubsystemDot subsystemId={p.subsystem_id} />
                  <Link href={projectHref(p.id)} className="hover:text-yellow-800 dark:hover:text-calango">
                    {p.name}
                  </Link>
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-400">
                  <Pill tone={derived.status === 'Concluído' ? 'green'
                    : derived.manual ? 'neutral' : 'yellow'}>
                    {derived.status}{derived.manual ? ' (manual)' : ''}
                  </Pill>
                  {names.subsystem(p.subsystem_id)} · {progress.done}/{progress.total} tarefas · {Math.round(weighted.ratio * 100)}% ponderado
                  {progress.overdue > 0 && <Pill tone="red">{progress.overdue} em atraso</Pill>}
                </p>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-neutral-200 dark:bg-carbon-800"
                  role="img" aria-label={`${Math.round(weighted.ratio * 100)}% ponderado pela duração`}>
                  <div className="h-full bg-calango" style={{ width: `${weighted.ratio * 100}%` }} />
                </div>
                {deadline && (
                  <p className="mt-1.5 text-xs text-neutral-600 dark:text-neutral-400">
                    {deadline.kind === 'marco' ? 'Próximo marco' : 'Prazo'}: {deadline.title} · {fmtDate(deadline.at)}
                  </p>
                )}
              </div>
            );
          })}
        </div>
        )}
      </SectionBlock>

      {filtered.length === 0 && filters.view === 'kanban' && (
        <div className="mb-4">
          <CompactEmpty
            title={hasActiveTaskFilters(filters)
              ? 'Nenhuma tarefa neste filtro.'
              : 'Nenhuma tarefa cadastrada.'}
          />
        </div>
      )}

      <div id="projetos-tarefas" className="scroll-mt-4">
      {filters.view === 'macro' ? (
        <MacroCronograma />
      ) : filters.view === 'semana' ? (
        <SemanaCronograma />
      ) : filters.view === 'kanban' ? (
        <div className="flex gap-3 overflow-x-auto pb-3">
          {TASK_COLUMNS.map((status) => {
            const columnTasks = filtered.filter((t) => t.status === status);
            const collapsed = Boolean(collapsedColumns[status]);
            const overdueInColumn = columnTasks.filter((t) => isTaskOverdue(t)).length;
            return (
              <section
                key={status}
                aria-label={TASK_STATUS_LABELS[status]}
                onDragOver={(e) => { e.preventDefault(); setDragOver(status); }}
                onDragLeave={() => setDragOver(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(null);
                  const task = data.tasks.find((t) => t.id === e.dataTransfer.getData('text/plain'));
                  if (task) void actions.moveTask(task, status);
                }}
                className={`${collapsed ? 'w-16' : 'w-72'} shrink-0 rounded-2xl border p-2.5 transition ${
                  dragOver === status
                    ? 'border-neutral-900 bg-neutral-900/5 dark:border-neutral-100 dark:bg-neutral-100/10'
                    : 'border-neutral-200 bg-neutral-50 dark:border-carbon-800 dark:bg-carbon-900/60'
                }`}
              >
                <header className="mb-2 flex items-center justify-between gap-1 px-1">
                  <button type="button"
                    aria-expanded={!collapsed}
                    aria-label={`${collapsed ? 'Expandir' : 'Recolher'} coluna ${TASK_STATUS_LABELS[status]}`}
                    className={`flex min-w-0 items-center gap-1 text-left ${collapsed ? 'min-h-40 w-full flex-col justify-start py-1' : ''}`}
                    onClick={() => setCollapsedColumns((prev) => ({ ...prev, [status]: !collapsed }))}>
                    {collapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                    <h2 className={`font-display text-lg font-bold ${collapsed ? 'text-lg [writing-mode:vertical-rl]' : ''}`}>
                      {TASK_STATUS_LABELS[status]}
                    </h2>
                    {collapsed && (
                      <Pill tone={overdueInColumn > 0 ? 'red' : 'yellow'}>
                        {columnTasks.length}
                      </Pill>
                    )}
                  </button>
                  {!collapsed && (
                    <span className="flex items-center gap-1">
                      {overdueInColumn > 0 && <Pill tone="red">{overdueInColumn} atraso</Pill>}
                      <Pill tone="yellow">{columnTasks.length}</Pill>
                    </span>
                  )}
                </header>
                {!collapsed && (
                  <>
                    <div className="space-y-2">
                      {columnTasks.map((task) => (
                        <TaskCard key={task.id} task={task} actions={actions} />
                      ))}
                      {columnTasks.length === 0 && (
                        <CompactEmpty
                          title="Nenhuma tarefa aqui"
                          hint={actions.canManageTasks ? 'Crie a primeira tarefa desta coluna em Nova.' : undefined}
                        />
                      )}
                    </div>
                    {actions.canManageTasks && (
                      <button type="button"
                        className="mt-2 flex w-full items-center justify-center gap-1 rounded-xl border border-dashed border-neutral-300 px-3 py-2 text-sm font-bold text-neutral-600 transition hover:border-calango-dark hover:text-neutral-800 dark:border-carbon-700 dark:text-neutral-400 dark:hover:text-white"
                        onClick={() => actions.openNewTask(status)}>
                        <Plus size={15} /> Nova
                      </button>
                    )}
                  </>
                )}
              </section>
            );
          })}
        </div>
      ) : filters.view === 'lista' ? (
        <TaskTreeView {...viewProps} />
      ) : filters.view === 'calendario' ? (
        <TaskCalendarView {...viewProps} />
      ) : (
        <TaskGanttView {...viewProps}
          deadline={nextDeadline(data.tasks, data.competitions)} />
      )}
      </div>

      <TaskActionModals actions={actions} />
      {projectForm && (
        <ProjectFormModal
          key={projectForm.nonce}
          editing={projectForm.editing}
          onClose={() => setProjectForm(null)}
          onDeleteRequest={(p) => setConfirmDeleteProject(p)}
        />
      )}
      <ConfirmModal
        open={confirmDeleteProject !== null}
        title="Excluir projeto?"
        body={confirmDeleteProject
          ? `"${confirmDeleteProject.name}" será excluído. Ligados são desvinculados, não apagados. Prefira arquivar.`
          : ''}
        confirmLabel="Excluir projeto"
        onClose={() => setConfirmDeleteProject(null)}
        onConfirm={async () => {
          if (confirmDeleteProject
            && await hub.removeRecord('projects', confirmDeleteProject.id)) {
            hub.toast('Projeto excluído.');
            setConfirmDeleteProject(null);
            setProjectForm(null);
            return true;
          }
          return false;
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Página do projeto (/projetos/[id]) — P2 item 12
// ---------------------------------------------------------------------------

export function ProjetoDetalheModule({ id, voltar }: {
  id: string; voltar?: string | null;
}) {
  const hub = useHub();
  const { data, currentUser } = hub;
  const blockedIds = useMemo(() => blockedTaskIds(data.tasks), [data.tasks]);
  const names = useNames();
  const router = useRouter();
  const actions = useTaskActions();
  const canManageProjects = can(currentUser, 'projects.manage');
  const [projectForm, setProjectForm] = useState<{ editing: Project; nonce: number } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Project | null>(null);
  const [taskQuery, setTaskQuery] = useState('');
  // Recorte local da lista de tarefas, aplicado pelos indicadores do
  // Resumo (só apresentação: não muda registro nem permissão).
  const [taskScope, setTaskScope] = useState<
    'todas' | 'abertas' | 'atrasadas' | 'bloqueadas'>('todas');
  // Projeto em tela vira referência do launcher (G3).
  useScreenEntityReference('projeto-detalhe', [
    { kind: 'projeto', id },
  ]);

  // Voltar preserva os filtros da aba (query guardada no link); valor
  // estranho cai para a aba limpa — nunca vira redirect externo.
  const backHref = voltar && /^\?[a-z0-9_=&%+.-]*$/i.test(voltar)
    ? `/projetos${voltar}` : '/projetos';

  const project = data.projects.find((p) => p.id === id);
  if (!project) {
    return (
      <div>
        <PageHeader title="Projeto" />
        <EmptyState title="Projeto não encontrado"
          />
        <Link href={backHref} className={`${btnPrimary} mt-4`}>
          <ChevronLeft size={16} /> Voltar aos projetos
        </Link>
      </div>
    );
  }

  const tasks = sortTasks(projectTasks(project.id, data.tasks), 'prazo');
  const scopedProjectTasks = taskScope === 'abertas'
    ? tasks.filter((t) => t.status !== 'concluido')
    : taskScope === 'atrasadas'
      ? tasks.filter((t) => isTaskOverdue(t))
      : taskScope === 'bloqueadas'
        ? tasks.filter((t) => blockedIds.has(t.id))
        : tasks;
  const visibleTasks = taskQuery.trim()
    ? filterTasks(scopedProjectTasks, { ...EMPTY_TASK_FILTERS, q: taskQuery }, { projects: data.projects })
    : scopedProjectTasks;
  const progress = projectProgress(project.id, data.tasks, undefined, blockedIds);
  const derived = derivedProjectStatus(project, data.tasks);
  const deadline = nextProjectDeadline(project, data.tasks);
  const milestones = tasks.filter((t) => t.is_milestone);
  const purchases = projectPurchases(project.id, data.purchase_requests);
  const documents = projectDocuments(project.id, data.documents);
  const archived = project.status === 'Arquivado';
  const applyScope = (scope: typeof taskScope) => {
    setTaskScope(scope);
    document.getElementById('projeto-tarefas')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const setArchived = async (archive: boolean) => {
    const ok = await hub.updateRecord('projects', project.id, {
      status: archive ? 'Arquivado' : 'Planejado',
      archived_at: archive ? new Date().toISOString() : null,
    });
    if (ok) hub.toast(archive ? 'Projeto arquivado.' : 'Projeto desarquivado.');
  };

  return (
    <div>
      <Link href={backHref}
        className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-yellow-800 hover:underline dark:text-calango">
        <ChevronLeft size={16} /> Voltar aos projetos
      </Link>
      {/* Detalhe de registro: título é o nome do registro (exceção
          declarada do título igual à aba). */}
      <PageHeader
        title={project.name}
        description={project.description ?? undefined}
        actions={(
          <>
            <ViewInMapLink type="projeto" id={project.id} />
            {actions.canManageTasks && !archived && (
              <button type="button" className={btnPrimary}
                onClick={() => actions.openNewTask('a_fazer', project.id)}>
                <Plus size={16} /> Tarefa neste projeto
              </button>
            )}
            {canManageProjects && (
              <>
                <button type="button" className={btnGhost}
                  onClick={() => setProjectForm({ editing: project, nonce: Date.now() })}>
                  Editar
                </button>
                <button type="button" className={btnGhost}
                  onClick={() => void setArchived(!archived)}>
                  {archived ? 'Desarquivar' : 'Arquivar'}
                </button>
              </>
            )}
          </>
        )}
      />

      <SectionBlock
        title="Resumo"
        subtitle={[
          project.prototype_id
            ? `Protótipo: ${names.prototype(project.prototype_id)}`
            : 'Sem protótipo',
          `Responsável: ${names.member(project.owner_id)}`,
          project.starts_at ? `início ${fmtDate(project.starts_at)}` : null,
          project.ends_at ? `prazo ${fmtDate(project.ends_at)}` : null,
          archived && project.archived_at
            ? `arquivado em ${fmtDate(project.archived_at)}` : null,
        ].filter(Boolean).join(' · ')}
        className="mb-5"
        action={(
          <>
            <Pill tone={derived.status === 'Concluído' ? 'green'
              : derived.manual ? 'neutral' : 'yellow'}>
              {derived.status}{derived.manual ? ' (manual)' : ''}
            </Pill>
            <SubsystemChip subsystemId={project.subsystem_id} />
          </>
        )}
      >
        <IndicatorStrip
          label="Indicadores do projeto"
          items={[
            {
              label: 'Progresso',
              value: `${progress.done}/${progress.total}`,
              hint: `${Math.round(progress.ratio * 100)}% concluídas`,
              onClick: () => applyScope('todas'),
            },
            {
              label: 'Abertas',
              value: progress.open,
              tone: progress.open ? 'yellow' : 'neutral',
              onClick: () => applyScope('abertas'),
            },
            {
              label: 'Bloqueadas',
              value: progress.blocked,
              hint: 'dependência pendente ou status bloqueado',
              tone: progress.blocked ? 'yellow' : 'neutral',
              onClick: () => applyScope('bloqueadas'),
            },
            {
              label: 'Em atraso',
              value: progress.overdue,
              tone: progress.overdue ? 'red' : 'green',
              onClick: () => applyScope('atrasadas'),
            },
            {
              label: 'Marcos',
              value: milestones.length,
              hint: `${milestones.filter((t) => t.status === 'concluido').length} de ${milestones.length} concluídos`,
              onClick: () => document.getElementById('projeto-marcos')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
            },
            {
              label: deadline?.kind === 'marco' ? 'Próximo marco' : 'Próximo prazo',
              value: deadline ? fmtDate(deadline.at) : 'Sem prazo',
              hint: deadline?.title,
              onClick: deadline?.kind === 'marco'
                ? () => document.getElementById('projeto-marcos')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                : undefined,
            },
          ]}
        />
        <div className="h-3 overflow-hidden rounded-full bg-neutral-200 dark:bg-carbon-800"
          role="img" aria-label={`${progress.done} de ${progress.total} tarefas concluídas`}>
          <div className="h-full bg-calango transition-all"
            style={{ width: `${progress.ratio * 100}%` }} />
        </div>
      </SectionBlock>

      <div className="mb-5">
        <BaselineProjeto project={project} />
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        <SectionBlock
          id="projeto-tarefas"
          title={`Tarefas do projeto (${tasks.length})`}
          subtitle={taskScope === 'todas' ? undefined : `Só as ${taskScope}: ${visibleTasks.length}`}
          className="scroll-mt-4"
          action={(
            <>
              {taskScope !== 'todas' && (
                <button type="button" className={btnGhost}
                  onClick={() => setTaskScope('todas')}>
                  <X size={14} /> Ver todas
                </button>
              )}
              <div className="relative min-w-44">
                <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-600 dark:text-neutral-400" />
                <input value={taskQuery} onChange={(e) => setTaskQuery(e.target.value)}
                  placeholder="Buscar tarefa…"
                  aria-label="Buscar tarefa do projeto"
                  className={`${inputCls} py-1.5 pl-8`} />
              </div>
            </>
          )}
        >
          {visibleTasks.length === 0
            ? (
              <CompactEmpty
                title={tasks.length === 0
                  ? 'Nenhuma tarefa neste projeto.'
                  : 'Nenhuma tarefa neste recorte.'}
                action={tasks.length > 0 ? (
                  <button type="button" className={btnGhost}
                    onClick={() => { setTaskQuery(''); setTaskScope('todas'); }}>
                    <X size={14} /> Limpar recorte
                  </button>
                ) : undefined}
              />
            )
            : (
              <ul className="divide-y divide-neutral-100 dark:divide-carbon-800">
                {visibleTasks.map((task) => (
                  <li key={task.id} className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
                    <span aria-hidden className="h-8 w-1 shrink-0 rounded"
                      style={{ backgroundColor: colorForSubsystemId(data.subsystems, task.subsystem_id) }} />
                    <div className="min-w-48 flex-1">
                      <button type="button"
                        className="text-left font-medium hover:text-yellow-800 dark:hover:text-calango"
                        onClick={() => actions.setDetailId(task.id)}>
                        {task.title}
                      </button>
                      <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                        {task.assignee_ids.map((a) => names.member(a)).join(', ') || 'Sem responsável'}
                        {task.due_at ? ` · prazo ${fmtDate(task.due_at)}` : ''}
                      </span>
                    </div>
                    <PriorityPill priority={task.priority} />
                    <TaskBadges task={task} allTasks={data.tasks} />
                    <TaskCounts task={task} commentCounts={actions.commentCounts}
                      checklistCounts={actions.checklistCounts} />
                    <SelfAssignButton task={task} currentUserId={currentUser?.id}
                      canManage={actions.canManageTasks}
                      onSelfAssign={(t) => void actions.selfAssign(t)} />
                    {actions.canEdit(task) ? (
                      <select aria-label={`Status de ${task.title}`}
                        className="min-h-10 rounded-md border border-neutral-300 bg-white px-1.5 py-1 text-xs dark:border-carbon-700 dark:bg-carbon-850"
                        value={task.status}
                        onChange={(e) => void actions.moveTask(task, e.target.value as TaskStatus)}>
                        {TASK_COLUMNS.map((s) => (
                          <option key={s} value={s}>{TASK_STATUS_LABELS[s]}</option>
                        ))}
                      </select>
                    ) : <Pill>{TASK_STATUS_LABELS[task.status]}</Pill>}
                  </li>
                ))}
              </ul>
            )}
        </SectionBlock>

        <div className="space-y-5">
          <SectionBlock
            id="projeto-marcos"
            title={`Marcos (${milestones.length})`}
            subtitle="Concluir libera dependentes."
            className="scroll-mt-4"
          >
            {milestones.length === 0
              ? (
                <CompactEmpty
                  title="Nenhum marco neste projeto."
                  hint="Marque “É um marco” numa tarefa com data."
                />
              )
              : (
                <ul className="space-y-2 text-sm">
                  {milestones.map((task) => (
                    <li key={task.id} className="flex flex-wrap items-center gap-2">
                      <Flag size={14} className="shrink-0 text-yellow-800 dark:text-calango" aria-hidden />
                      <button type="button"
                        className="min-w-0 flex-1 text-left font-medium hover:text-yellow-800 dark:hover:text-calango"
                        onClick={() => actions.setDetailId(task.id)}>
                        {task.title}
                        <span className="block text-xs font-normal text-neutral-600 dark:text-neutral-400">
                          {task.due_at ? fmtDate(task.due_at) : 'Sem data'}
                        </span>
                      </button>
                      <TaskBadges task={task} allTasks={data.tasks} />
                      <Pill tone={task.status === 'concluido' ? 'green' : 'yellow'}>
                        {TASK_STATUS_LABELS[task.status]}
                      </Pill>
                    </li>
                  ))}
                </ul>
              )}
          </SectionBlock>

          <SectionBlock
            title="Compras ligadas"
            subtitle={`Total: ${fmtMoney(purchases.total)} · rejeitadas fora · sem orçamento`}
            action={(
              <Link href="/financeiro?aba=compras" className="text-xs font-bold text-yellow-800 hover:underline dark:text-calango">
                Abrir Compras
              </Link>
            )}
          >
            {purchases.items.length === 0
              ? (
                <CompactEmpty title="Nenhuma compra ligada" />
              )
              : (
                <ul className="space-y-2 text-sm">
                  {purchases.items.map((p) => {
                    const risk = purchaseRisk(p, data.tasks, data.projects);
                    return (
                    <li key={p.id} className="flex items-center justify-between gap-2">
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{p.title}</span>
                        <span className="text-xs text-neutral-600 dark:text-neutral-400">
                          {p.status.replace('_', ' ')}
                          {p.needed_by ? ` · precisa ${fmtDate(p.needed_by)}` : ''}
                          {p.expected_delivery_at ? ` · entrega ${fmtDate(p.expected_delivery_at)}` : ''}
                        </span>
                        {risk.late && (
                          <span className="block text-xs font-bold text-red-700 dark:text-red-300">
                            Entrega {risk.daysLate} dias depois de {risk.referenceLabel}.
                          </span>
                        )}
                        {!risk.late && risk.undated && (
                          <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                            Sem data de necessidade ou entrega: fora do cronograma.
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 font-semibold">{fmtMoney(Number(p.estimated_value ?? 0))}</span>
                    </li>
                    );
                  })}
                </ul>
              )}
          </SectionBlock>

          <SectionBlock
            title="Documentos ligados"
            action={(
              <Link href="/engenharia?aba=documentacao" className="text-xs font-bold text-yellow-800 hover:underline dark:text-calango">
                Abrir Documentação
              </Link>
            )}
          >
            {documents.length === 0
              ? (
                <CompactEmpty title="Nenhum documento ligado" />
              )
              : (
                <ul className="space-y-2 text-sm">
                  {documents.map((d) => (
                    <li key={d.id}>
                      <span className="font-medium">{d.title}</span>
                      <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                        {d.doc_type} · {d.version} · {d.status}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
          </SectionBlock>
        </div>
      </div>

      <TaskActionModals actions={actions} />
      {projectForm && (
        <ProjectFormModal
          key={projectForm.nonce}
          editing={projectForm.editing}
          onClose={() => setProjectForm(null)}
          onDeleteRequest={(p) => setConfirmDelete(p)}
        />
      )}
      <ConfirmModal
        open={confirmDelete !== null}
        title="Excluir projeto?"
        body={confirmDelete
          ? `"${confirmDelete.name}" será excluído. Ligados são desvinculados, não apagados. Prefira arquivar.`
          : ''}
        confirmLabel="Excluir projeto"
        onClose={() => setConfirmDelete(null)}
        onConfirm={async () => {
          if (confirmDelete && await hub.removeRecord('projects', confirmDelete.id)) {
            hub.toast('Projeto excluído.');
            router.replace(backHref);
            return true;
          }
          return false;
        }}
      />
    </div>
  );
}
