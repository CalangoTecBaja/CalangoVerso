'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  CalendarDays, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight,
  ExternalLink, Flag, GanttChart, LayoutGrid, ListTree, MoreHorizontal,
  Plus, RotateCcw, Search, Trash2, X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { fmtDate, fmtDateTime, fmtMoney } from '@/lib/format';
import { canHierarquia as can } from '@/lib/hierarquia';
import {
  adjacentTaskStatus, canCommentOnTask, canDeleteComment, canEditTask,
  checklistProgress, checklistTogglePatch, dependencyCandidates,
  derivedProjectStatus, EMPTY_TASK_FILTERS, filterTasks, hasActiveTaskFilters,
  nextProjectDeadline, parseTaskFilters, PRIORITY_LABELS, projectDocuments,
  projectProgress, projectPurchases, projectTasks, searchMembers,
  serializeTaskFilters, sortTasks, TASK_COLUMNS, taskStatusPatch,
  validateEvidenceLink, validateProjectDates, validateTaskDates,
  type TaskFilters, type TaskViewMode,
} from '@/lib/projects';
import {
  canCompleteTask, colorForSubsystemId, dependencyState, isTaskOverdue,
  nextDeadline,
} from '@/lib/schedule';
import {
  taskDeleteBlocker, taskDeleteSummary, type TaskDeleteCounts,
} from '@/lib/integracao-operacional';
import { useHub } from '@/lib/store';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import {
  TASK_STATUS_LABELS, type Project, type Task, type TaskStatus,
} from '@/lib/types';
import { AskCaliButton } from '../cali/cali-shared';
import { btnGhost, btnPrimary, cardCls, EmptyState, Field, inputCls, Modal, PageHeader } from '../ui';
import {
  SelfAssignButton, TaskBadges, TaskCalendarView, TaskCounts, TaskGanttView,
  TaskTreeView,
} from './projetos-views';
import {
  CompactEmpty, FilterBar, IndicatorStrip, Pill, SectionBlock,
  SubsystemChip, SubsystemDot, useNames, ViewInMapLink,
} from './shared';
import { ScopeNotice } from './escopo';

// Aba Projetos (P1+P2, 2026-12-23): Kanban/lista/calendário/Gantt com busca
// e filtros combináveis na URL, detalhe da tarefa (comentários, checklist,
// links de evidência, histórico) e página própria do projeto
// (/projetos/[id]). Lógica pura em lib/projects.ts; permissões espelham a
// RLS (tasks.manage ou responsável edita; membro ativo comenta).
// Reorganização 2026-12-24 (padrão do Dashboard do Início): faixa de
// indicadores derivados clicáveis (aplicam os filtros existentes da URL),
// barra de ferramentas agrupada (busca/contagem/visão/ações) e blocos
// SectionBlock — só layout, sem mudar lógica, permissões nem parâmetros.

const PRIORITY_CLS: Record<Task['priority'], string> = {
  baixa: 'bg-neutral-500/15 text-neutral-600 dark:text-neutral-300',
  media: 'bg-calango/20 text-yellow-800 dark:text-calango',
  alta: 'bg-orange-500/20 text-orange-700 dark:text-orange-300',
  critica: 'bg-red-600 text-white',
};

export function PriorityPill({ priority }: { priority: Task['priority'] }) {
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${PRIORITY_CLS[priority]}`}>
      {PRIORITY_LABELS[priority]}
    </span>
  );
}

function ConfirmModal({ open, title, body, confirmLabel, onCancel, onConfirm }: {
  open: boolean; title: string; body: ReactNode; confirmLabel: string;
  onCancel: () => void; onConfirm: () => void;
}) {
  return (
    <Modal open={open} onClose={onCancel} title={title}>
      <div className="text-sm text-neutral-600 dark:text-neutral-300">{body}</div>
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" className={btnGhost} onClick={onCancel}>Cancelar</button>
        <button
          type="button"
          className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700"
          onClick={onConfirm}
        >
          <Trash2 size={15} /> {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Ações compartilhadas da tarefa (aba Projetos e página do projeto)
// ---------------------------------------------------------------------------

interface TaskFormRequest {
  editing: Task | null;
  initialStatus: TaskStatus;
  initialProjectId: string;
  nonce: number;
}

interface DemoOps {
  needs?: Array<{ id: string; task_id: string; status: string }>;
  reservations?: Array<{ material_need_id: string; status: string }>;
}

function readDemoOps(): DemoOps {
  try {
    const raw = localStorage.getItem('calangoverso-integracao-demo-v1');
    return raw ? JSON.parse(raw) as DemoOps : {};
  } catch {
    return {};
  }
}

/**
 * Contagens do fluxo operacional ligadas à tarefa (0030): necessidades
 * ativas, reservas ativas e compras abertas. Supabase lê as tabelas
 * do fluxo; demo lê o estado local do painel. Compras vêm do store
 * nos dois modos. Erro de leitura retorna null: a tela declara a
 * contagem indisponível e quem decide é a RPC delete_task.
 */
async function fetchTaskDeleteCounts(
  mode: 'demo' | 'supabase',
  taskId: string,
  purchases: { id: string; status: string; task_id?: string | null; material_need_id?: string | null }[],
): Promise<TaskDeleteCounts | null> {
  const openStatuses = ['solicitada', 'em_cotacao', 'aprovada', 'comprada'];
  if (mode === 'demo') {
    const ops = readDemoOps();
    const needs = (ops.needs ?? []).filter((n) => n.task_id === taskId);
    const needIds = new Set(needs.map((n) => n.id));
    return {
      activeNeeds: needs.filter(
        (n) => n.status === 'aberta' || n.status === 'aguardando_compra').length,
      activeReservations: (ops.reservations ?? []).filter(
        (r) => needIds.has(r.material_need_id) && r.status === 'ativa').length,
      openPurchases: purchases.filter((purchase) =>
        openStatuses.includes(purchase.status)
        && (purchase.task_id === taskId
          || (purchase.material_need_id != null
            && needIds.has(purchase.material_need_id)))).length,
    };
  }
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return null;
  const needsResult = await supabase.from('material_needs')
    .select('id, status').eq('task_id', taskId);
  if (needsResult.error) return null;
  const needs = (needsResult.data ?? []) as { id: string; status: string }[];
  const needIds = needs.map((n) => n.id);
  let activeReservations = 0;
  if (needIds.length > 0) {
    const reservationsResult = await supabase.from('inventory_reservations')
      .select('id', { count: 'exact', head: true })
      .in('material_need_id', needIds).eq('status', 'ativa');
    if (reservationsResult.error) return null;
    activeReservations = reservationsResult.count ?? 0;
  }
  const needIdSet = new Set(needIds);
  return {
    activeNeeds: needs.filter(
      (n) => n.status === 'aberta' || n.status === 'aguardando_compra').length,
    activeReservations,
    openPurchases: purchases.filter((purchase) =>
      openStatuses.includes(purchase.status)
      && (purchase.task_id === taskId
        || (purchase.material_need_id != null
          && needIdSet.has(purchase.material_need_id)))).length,
  };
}

/** Necessidades de material pendentes da tarefa (trava de conclusão, 0030). */
async function pendingMaterialNeeds(
  mode: 'demo' | 'supabase', taskId: string,
): Promise<number> {
  if (mode === 'demo') {
    return (readDemoOps().needs ?? []).filter(
      (n) => n.task_id === taskId
        && n.status !== 'atendida' && n.status !== 'cancelada').length;
  }
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return 0;
  const { count, error } = await supabase.from('material_needs')
    .select('id', { count: 'exact', head: true })
    .eq('task_id', taskId)
    .not('status', 'in', '("atendida","cancelada")');
  // Erro de leitura não bloqueia aqui: o trigger do banco é a trava.
  return error ? 0 : (count ?? 0);
}

function useTaskActions(onDetailChange?: (taskId: string | null) => void) {
  const hub = useHub();
  const { mode, data, currentUser, updateRecord, removeRecord, toast } = hub;
  const canManageTasks = can(currentUser, 'tasks.manage');
  const [detailId, setDetailIdState] = useState<string | null>(null);
  const [formRequest, setFormRequest] = useState<TaskFormRequest | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Task | null>(null);
  const [deleteCounts, setDeleteCounts] = useState<TaskDeleteCounts | null>(null);
  const [deleteCountsLoading, setDeleteCountsLoading] = useState(false);

  // Contagens do fluxo para o modal de exclusão (0030): necessidades,
  // reservas e compras ligadas aparecem antes de confirmar.
  useEffect(() => {
    if (!confirmDelete) {
      setDeleteCounts(null);
      setDeleteCountsLoading(false);
      return;
    }
    let cancelled = false;
    setDeleteCountsLoading(true);
    void fetchTaskDeleteCounts(mode, confirmDelete.id, data.purchase_requests)
      .then((counts) => {
        if (!cancelled) {
          setDeleteCounts(counts);
          setDeleteCountsLoading(false);
        }
      });
    return () => { cancelled = true; };
    // data.purchase_requests entra na abertura do modal; recarregar a
    // cada mudança da coleção reiniciaria a contagem sem necessidade.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [confirmDelete, mode]);

  const setDetailId = (id: string | null) => {
    setDetailIdState(id);
    onDetailChange?.(id);
  };

  const canEdit = (task: Task) =>
    canEditTask(task, currentUser?.id, canManageTasks);

  const moveTask = async (task: Task, status: TaskStatus) => {
    if (task.status === status) return;
    if (!canEdit(task)) {
      toast('Você não tem permissão para mover esta tarefa.', 'erro');
      return;
    }
    // Regra de bloqueio: dependência aberta não conclui (trigger na 0006).
    if (status === 'concluido' && !canCompleteTask(task, data.tasks)) {
      const waiting = dependencyState(task, data.tasks).pending
        .map((t) => t.title).join('; ');
      toast(`Bloqueada: conclua antes ${waiting || 'as dependências'}.`, 'erro');
      return;
    }
    if (status === 'concluido' && task.status !== 'concluido') {
      const pending = await pendingMaterialNeeds(mode, task.id);
      if (pending > 0) {
        toast(`Tarefa com ${pending} ${pending === 1 ? 'necessidade de material pendente' : 'necessidades de material pendentes'} não conclui. Atenda ou cancele a necessidade no fluxo operacional.`, 'erro');
        return;
      }
    }
    // Concluir grava quando/quem; reabrir limpa com null explícito. No
    // banco, o carimbo final é sempre auth.uid() e now() (0030).
    const ok = await updateRecord(
      'tasks', task.id, taskStatusPatch(status, currentUser?.id),
    );
    if (ok) toast(`"${task.title}" → ${TASK_STATUS_LABELS[status]}.`);
  };

  // "+ Sou eu": exige tasks.manage (a RLS de update só libera responsável
  // já existente ou quem gerencia — quem não gerencia não se autoatribui).
  const selfAssign = async (task: Task) => {
    if (!currentUser || !canManageTasks || task.assignee_ids.includes(currentUser.id)) return;
    const ok = await updateRecord('tasks', task.id, {
      assignee_ids: [...task.assignee_ids, currentUser.id],
    });
    if (ok) toast(`Você entrou em "${task.title}".`);
  };

  const openNewTask = (status: TaskStatus = 'a_fazer', projectId = '') => {
    setFormRequest({
      editing: null, initialStatus: status, initialProjectId: projectId,
      nonce: Date.now(),
    });
  };

  const openEditTask = (task: Task) => {
    setFormRequest({
      editing: task, initialStatus: task.status,
      initialProjectId: task.project_id ?? '', nonce: Date.now(),
    });
  };

  const deleteTask = async (task: Task) => {
    // Com contagem conhecida e vínculo aberto, a recusa chega antes,
    // nomeando o que impede. No Supabase a RPC delete_task repete a
    // trava; no demo, esta é a trava (espelho da 0030).
    const blocker = deleteCounts ? taskDeleteBlocker(deleteCounts) : null;
    if (blocker) {
      toast(blocker, 'erro');
      return;
    }
    if (await removeRecord('tasks', task.id)) {
      toast('Tarefa excluída.');
      setConfirmDelete(null);
      setFormRequest(null);
      if (detailId === task.id) setDetailId(null);
    }
  };

  const detailTask = detailId
    ? data.tasks.find((t) => t.id === detailId) ?? null
    : null;

  const commentCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const c of data.task_comments) counts[c.task_id] = (counts[c.task_id] ?? 0) + 1;
    return counts;
  }, [data.task_comments]);

  const checklistCounts = useMemo(() => {
    const counts: Record<string, { done: number; total: number }> = {};
    for (const item of data.task_checklist_items) {
      const entry = counts[item.task_id] ?? { done: 0, total: 0 };
      entry.total += 1;
      if (item.is_done) entry.done += 1;
      counts[item.task_id] = entry;
    }
    return counts;
  }, [data.task_checklist_items]);

  return {
    hub, canManageTasks, canEdit, moveTask, selfAssign,
    detailId, setDetailId, detailTask,
    formRequest, setFormRequest, openNewTask, openEditTask,
    confirmDelete, setConfirmDelete, deleteTask,
    deleteCounts, deleteCountsLoading,
    commentCounts, checklistCounts,
  };
}

type TaskActions = ReturnType<typeof useTaskActions>;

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
        onCancel={() => actions.setConfirmDelete(null)}
        onConfirm={() => {
          if (actions.confirmDelete) void actions.deleteTask(actions.confirmDelete);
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

function TaskDetailModal({ task, actions, onClose }: {
  task: Task; actions: TaskActions; onClose: () => void;
}) {
  const { data, currentUser, addRecord, updateRecord, removeRecord, toast } = useHub();
  const names = useNames();
  const editable = actions.canEdit(task);
  const [commentBody, setCommentBody] = useState('');
  const [checklistTitle, setChecklistTitle] = useState('');
  const [linkLabel, setLinkLabel] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const deps = dependencyState(task, data.tasks);
  const dependents = data.tasks.filter((t) => t.depends_on_ids.includes(task.id));
  const comments = data.task_comments
    .filter((c) => c.task_id === task.id)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const checklist = data.task_checklist_items
    .filter((i) => i.task_id === task.id)
    .sort((a, b) => a.sort_order - b.sort_order
      || a.created_at.localeCompare(b.created_at));
  const progress = checklistProgress(checklist);
  const links = data.task_links
    .filter((l) => l.task_id === task.id)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const history = data.task_history
    .filter((h) => h.task_id === task.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const overdueDays = isTaskOverdue(task) && task.due_at
    ? Math.max(1, Math.ceil((Date.now() - new Date(task.due_at).getTime()) / 86400000))
    : 0;
  const prevStatus = adjacentTaskStatus(task.status, -1);
  const nextStatus = adjacentTaskStatus(task.status, 1);

  const submitComment = async () => {
    if (!commentBody.trim() || !currentUser) return;
    setSaving(true);
    const ok = await addRecord('task_comments', {
      task_id: task.id, author_id: currentUser.id, body: commentBody.trim(),
    });
    setSaving(false);
    if (ok) { setCommentBody(''); toast('Comentário publicado.'); }
  };

  const submitChecklist = async () => {
    if (!checklistTitle.trim()) return;
    const ok = await addRecord('task_checklist_items', {
      task_id: task.id, title: checklistTitle.trim(), is_done: false,
      sort_order: checklist.length, created_by: currentUser?.id,
    });
    if (ok) setChecklistTitle('');
  };

  const submitLink = async () => {
    const error = validateEvidenceLink(linkLabel, linkUrl);
    if (error) { toast(error, 'erro'); return; }
    const ok = await addRecord('task_links', {
      task_id: task.id, label: linkLabel.trim(), url: linkUrl.trim(),
      created_by: currentUser?.id,
    });
    if (ok) { setLinkLabel(''); setLinkUrl(''); toast('Link de evidência adicionado.'); }
  };

  const removeWithConfirm = async (
    collection: 'task_comments' | 'task_checklist_items' | 'task_links',
    id: string,
  ) => {
    if (confirmRemove !== id) { setConfirmRemove(id); return; }
    setConfirmRemove(null);
    await removeRecord(collection, id);
  };

  const removeButton = (
    collection: 'task_comments' | 'task_checklist_items' | 'task_links',
    id: string, label: string,
  ) => (
    <button
      type="button"
      aria-label={label}
      className={`min-h-10 shrink-0 rounded-lg border px-2.5 py-1 text-xs font-bold ${
        confirmRemove === id
          ? 'border-red-500 bg-red-600 text-white'
          : 'border-neutral-300 text-red-600 dark:border-carbon-700 dark:text-red-400'}`}
      onClick={() => void removeWithConfirm(collection, id)}
    >
      {confirmRemove === id ? 'Excluir?' : <Trash2 size={13} />}
    </button>
  );

  const meta: [string, ReactNode][] = [
    ['Status', TASK_STATUS_LABELS[task.status]],
    ['Prioridade', PRIORITY_LABELS[task.priority]],
    ['Projeto', task.project_id
      ? <Link className="font-semibold text-yellow-800 hover:underline dark:text-calango"
          href={`/projetos/${task.project_id}`}>{names.project(task.project_id)}</Link>
      : 'Sem projeto'],
    ['Subsistema', names.subsystem(task.subsystem_id)],
    ['Responsáveis', task.assignee_ids.map((id) => names.member(id)).join(', ') || 'Sem responsável'],
    ['Início', fmtDate(task.starts_at)],
    ['Prazo', task.due_at
      ? `${fmtDate(task.due_at)}${overdueDays ? `, em atraso há ${overdueDays} ${overdueDays === 1 ? 'dia' : 'dias'}` : ''}`
      : 'Sem prazo'],
    ['Marco', task.is_milestone ? 'Sim' : 'Não'],
    ['Criada por', `${names.member(task.created_by)} · ${fmtDateTime(task.created_at)}`],
    ...(task.status === 'concluido'
      ? [['Concluída', task.completed_at
        ? `${fmtDateTime(task.completed_at)}${task.completed_by ? ` por ${names.member(task.completed_by)}` : ''}`
        : 'Sem registro de quando (concluída antes do histórico)'] as [string, ReactNode]]
      : []),
  ];

  return (
    <Modal open onClose={onClose} title="Detalhe da tarefa" wide>
      <div className="space-y-5">
        <div>
          <h3 className="text-lg font-bold leading-snug">{task.title}</h3>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <PriorityPill priority={task.priority} />
            <SubsystemChip subsystemId={task.subsystem_id} />
            <TaskBadges task={task} allTasks={data.tasks} />
            <TaskCounts task={task} commentCounts={actions.commentCounts}
              checklistCounts={actions.checklistCounts} />
          </div>
          {task.description && (
            <p className="mt-3 whitespace-pre-wrap text-sm text-neutral-600 dark:text-neutral-300">
              {task.description}
            </p>
          )}
        </div>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
          {meta.map(([label, value]) => (
            <div key={label}>
              <dt className="text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">{label}</dt>
              <dd className="mt-0.5">{value}</dd>
            </div>
          ))}
        </dl>

        {editable && (
          <ScopeNotice target={{
            area: 'tarefa', action: 'mover',
            subsystemId: task.subsystem_id ?? null,
            nucleoId: (task as unknown as { nucleo_id?: string }).nucleo_id ?? null,
            assigneeIds: task.assignee_ids,
            ownerId: task.created_by ?? null,
          }} />
        )}

        {/* Ações: editar/mover/concluir/+ Sou eu conforme permissão */}
        <div className="flex flex-wrap items-center gap-2 border-y border-neutral-200 py-3 dark:border-carbon-700">
          {editable && (
            <>
              <button type="button" className={btnPrimary}
                onClick={() => actions.openEditTask(task)}>
                Editar
              </button>
              <label className="flex items-center gap-1.5 text-sm">
                Mover para
                <select
                  aria-label="Mover tarefa para"
                  className="rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm dark:border-carbon-700 dark:bg-carbon-900"
                  value={task.status}
                  onChange={(e) => void actions.moveTask(task, e.target.value as TaskStatus)}
                >
                  {TASK_COLUMNS.map((s) => (
                    <option key={s} value={s}>{TASK_STATUS_LABELS[s]}</option>
                  ))}
                </select>
              </label>
              {prevStatus && (
                <button type="button" className={btnGhost}
                  onClick={() => void actions.moveTask(task, prevStatus)}>
                  <ChevronLeft size={15} /> {TASK_STATUS_LABELS[prevStatus]}
                </button>
              )}
              {nextStatus && (
                <button type="button" className={btnGhost}
                  onClick={() => void actions.moveTask(task, nextStatus)}>
                  {TASK_STATUS_LABELS[nextStatus]} <ChevronRight size={15} />
                </button>
              )}
              {task.status !== 'concluido' ? (
                <button type="button"
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800"
                  onClick={() => void actions.moveTask(task, 'concluido')}>
                  <CheckCircle2 size={15} /> Concluir
                </button>
              ) : (
                <button type="button" className={btnGhost}
                  onClick={() => void actions.moveTask(task, 'em_andamento')}>
                  <RotateCcw size={15} /> Reabrir
                </button>
              )}
            </>
          )}
          <SelfAssignButton task={task} currentUserId={currentUser?.id}
            canManage={actions.canManageTasks}
            onSelfAssign={(t) => void actions.selfAssign(t)} />
          <ViewInMapLink type={task.is_milestone ? 'marco' : 'tarefa'} id={task.id} />
          {actions.canManageTasks && (
            <button type="button"
              className="ml-auto inline-flex min-h-10 items-center text-sm font-semibold text-red-600 hover:underline dark:text-red-400"
              onClick={() => actions.setConfirmDelete(task)}>
              Excluir tarefa
            </button>
          )}
          {!editable && (
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              Só leitura e comentários para você.
            </p>
          )}
        </div>

        {/* Dependências e dependentes com estado */}
        {(deps.total > 0 || dependents.length > 0) && (
          <section>
            <h4 className="mb-2 font-title text-xl ">
              Dependências
            </h4>
            {deps.total > 0 && (
              <>
                {deps.blocked && (
                  <p className="mb-2 text-sm text-neutral-600 dark:text-neutral-400">
                    Bloqueada por {deps.pending.length + deps.missingIds.length}{' '}
                    {deps.pending.length + deps.missingIds.length === 1 ? 'dependência' : 'dependências'}.
                  </p>
                )}
                <ul className="space-y-1.5 text-sm">
                  {task.depends_on_ids.map((id) => {
                    const dep = data.tasks.find((t) => t.id === id);
                    if (!dep) {
                      return <li key={id} className="text-red-600 dark:text-red-400">Dependência removida</li>;
                    }
                    return (
                      <li key={id} className="flex flex-wrap items-center gap-2">
                        <SubsystemDot subsystemId={dep.subsystem_id} />
                        <button type="button"
                          className="text-left font-medium hover:text-yellow-800 dark:hover:text-calango"
                          onClick={() => actions.setDetailId(dep.id)}>
                          {dep.is_milestone ? 'Marco: ' : ''}{dep.title}
                        </button>
                        <Pill tone={dep.status === 'concluido' ? 'green' : 'red'}>
                          {TASK_STATUS_LABELS[dep.status]}
                        </Pill>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
            {dependents.length > 0 && (
              <>
                <p className="mb-2 mt-3 text-sm font-semibold">
                  Libera ao concluir ({dependents.length}):
                </p>
                <ul className="space-y-1.5 text-sm">
                  {dependents.map((dep) => (
                    <li key={dep.id} className="flex flex-wrap items-center gap-2">
                      <SubsystemDot subsystemId={dep.subsystem_id} />
                      <button type="button"
                        className="text-left font-medium hover:text-yellow-800 dark:hover:text-calango"
                        onClick={() => actions.setDetailId(dep.id)}>
                        {dep.title}
                      </button>
                      <Pill>{TASK_STATUS_LABELS[dep.status]}</Pill>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        )}

        {/* Checklist estruturado (decisão P2: sem subtarefa por enquanto) */}
        <section>
          <h4 className="mb-2 font-title text-xl ">
            Checklist {checklist.length > 0 && `(${progress.done}/${progress.total})`}
          </h4>
          {checklist.length > 0 && (
            <div className="mb-2 h-2 overflow-hidden rounded-full bg-neutral-200 dark:bg-carbon-800">
              <div className="h-full bg-emerald-500 transition-all"
                style={{ width: `${progress.ratio * 100}%` }} />
            </div>
          )}
          {checklist.length === 0
            ? <p className="text-sm text-neutral-600 dark:text-neutral-400">Sem itens.</p>
            : (
              <ul className="space-y-1.5">
                {checklist.map((item) => (
                  <li key={item.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="h-4 w-4 shrink-0 accent-yellow-500"
                      checked={item.is_done}
                      disabled={!editable}
                      aria-label={`Marcar "${item.title}"`}
                      onChange={() => void updateRecord(
                        'task_checklist_items', item.id,
                        checklistTogglePatch(item, currentUser?.id),
                      )}
                    />
                    <span className={`min-w-0 flex-1 ${item.is_done ? 'text-neutral-600 dark:text-neutral-400 line-through' : ''}`}>
                      {item.title}
                      {item.is_done && item.done_by && (
                        <span className="block text-xs text-neutral-600 dark:text-neutral-400 no-underline">
                          {names.member(item.done_by)} · {fmtDateTime(item.done_at)}
                        </span>
                      )}
                    </span>
                    {editable && removeButton('task_checklist_items', item.id, `Remover "${item.title}"`)}
                  </li>
                ))}
              </ul>
            )}
          {editable && (
            <div className="mt-2 flex gap-2">
              <input
                className={inputCls} value={checklistTitle}
                placeholder="Novo item do checklist…"
                aria-label="Novo item do checklist"
                onChange={(e) => setChecklistTitle(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void submitChecklist(); }}
              />
              <button type="button" className={btnGhost} onClick={() => void submitChecklist()}>
                <Plus size={15} /> Item
              </button>
            </div>
          )}
        </section>

        {/* Links de evidência (upload de anexo: limite declarado) */}
        <section>
          <h4 className="mb-2 font-title text-xl ">
            Evidências (links)
          </h4>
          {links.length === 0
            ? <p className="text-sm text-neutral-600 dark:text-neutral-400">Sem links.</p>
            : (
              <ul className="space-y-1.5 text-sm">
                {links.map((link) => (
                  <li key={link.id} className="flex items-center gap-2">
                    <a href={link.url} target="_blank" rel="noreferrer"
                      className="flex min-w-0 flex-1 items-center gap-1.5 font-medium text-yellow-800 hover:underline dark:text-calango">
                      <ExternalLink size={14} className="shrink-0" />
                      <span className="truncate">{link.label}</span>
                    </a>
                    <span className="hidden shrink-0 text-xs text-neutral-600 dark:text-neutral-400 sm:block">
                      {names.member(link.created_by)} · {fmtDate(link.created_at)}
                    </span>
                    {editable && removeButton('task_links', link.id, `Remover link "${link.label}"`)}
                  </li>
                ))}
              </ul>
            )}
          {editable && (
            <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <input className={inputCls} value={linkLabel} placeholder="Rótulo (ex.: foto do teste)"
                aria-label="Rótulo do link" onChange={(e) => setLinkLabel(e.target.value)} />
              <input className={inputCls} value={linkUrl} placeholder="https://…"
                aria-label="URL do link" inputMode="url"
                onChange={(e) => setLinkUrl(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void submitLink(); }} />
              <button type="button" className={btnGhost} onClick={() => void submitLink()}>
                <Plus size={15} /> Link
              </button>
            </div>
          )}
        </section>

        {/* Comentários (task_comments) */}
        <section>
          <h4 className="mb-2 font-title text-xl ">
            Comentários ({comments.length})
          </h4>
          {comments.length === 0
            ? <p className="text-sm text-neutral-600 dark:text-neutral-400">Sem comentários.</p>
            : (
              <ul className="space-y-3">
                {comments.map((comment) => (
                  <li key={comment.id} className="rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
                    <p className="flex items-center justify-between gap-2 text-xs text-neutral-600 dark:text-neutral-400">
                      <span>
                        <strong className="text-neutral-600 dark:text-neutral-300">
                          {names.member(comment.author_id)}
                        </strong>
                        {' · '}{fmtDateTime(comment.created_at)}
                      </span>
                      {canDeleteComment(comment, currentUser?.id, actions.canManageTasks)
                        && removeButton('task_comments', comment.id, 'Excluir comentário')}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-sm">{comment.body}</p>
                  </li>
                ))}
              </ul>
            )}
          {canCommentOnTask(currentUser) ? (
            <div className="mt-3 space-y-2">
              <textarea
                rows={2} className={inputCls} value={commentBody}
                placeholder="Comentar como você…"
                aria-label="Novo comentário"
                onChange={(e) => setCommentBody(e.target.value)}
              />
              <div className="flex justify-end">
                <button type="button" className={btnPrimary} disabled={saving || !commentBody.trim()}
                  onClick={() => void submitComment()}>
                  {saving ? 'Publicando…' : 'Comentar'}
                </button>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
              Comentar exige membro ativo com cargo.
            </p>
          )}
        </section>

        {/* Histórico auditável (sem passado inventado) */}
        <section>
          <h4 className="mb-2 font-title text-xl ">
            Histórico
          </h4>
          {history.length === 0
            ? (
              <p className="text-sm text-neutral-600 dark:text-neutral-400"
                title="Criação e conclusão acima vêm dos campos da tarefa, sem passado inventado.">
                Sem eventos ainda. Registro a partir de agora.
              </p>
            )
            : (
              <ul className="space-y-1.5 text-sm">
                {history.map((event) => (
                  <li key={event.id} className="flex flex-wrap gap-x-2 text-neutral-600 dark:text-neutral-300">
                    <span className="text-xs text-neutral-600 dark:text-neutral-400">{fmtDateTime(event.created_at)}</span>
                    <span className="font-medium">{names.member(event.actor_id)}</span>
                    <span>{event.detail}</span>
                  </li>
                ))}
              </ul>
            )}
        </section>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Formulário da tarefa (criar na coluna certa, status editável, herança de
// subsistema do projeto, seletores com busca, validação de datas)
// ---------------------------------------------------------------------------

function TaskFormModal({ request, actions, onClose }: {
  request: TaskFormRequest; actions: TaskActions; onClose: () => void;
}) {
  const {
    mode, data, currentUser, addRecord, updateRecord, toast,
    gestaoNucleos, scopeFence,
  } = useHub();
  const editing = request.editing;
  const initialProject = data.projects.find((p) => p.id === request.initialProjectId);
  const [form, setForm] = useState({
    title: editing?.title ?? '',
    description: editing?.description ?? '',
    project_id: editing?.project_id ?? request.initialProjectId,
    subsystem_id: editing?.subsystem_id ?? initialProject?.subsystem_id ?? '',
    nucleo_id: (editing as unknown as { nucleo_id?: string } | null)?.nucleo_id ?? '',
    status: editing?.status ?? request.initialStatus,
    priority: editing?.priority ?? ('media' as Task['priority']),
    starts_at: editing?.starts_at?.slice(0, 10) ?? '',
    due_at: editing?.due_at?.slice(0, 10) ?? '',
    assignee_ids: editing?.assignee_ids ?? (currentUser ? [currentUser.id] : []),
    is_milestone: editing?.is_milestone ?? false,
    depends_on_ids: editing?.depends_on_ids ?? [],
  });
  const [depQuery, setDepQuery] = useState('');
  const [memberQuery, setMemberQuery] = useState('');
  const [saving, setSaving] = useState(false);

  const candidates = dependencyCandidates(data.tasks, {
    editingTaskId: editing?.id,
    projectId: form.project_id || null,
    subsystemId: form.subsystem_id || null,
    query: depQuery,
  });
  const selectedDeps = form.depends_on_ids
    .map((id) => data.tasks.find((t) => t.id === id))
    .filter((t): t is Task => Boolean(t));
  const memberOptions = searchMembers(data.members, memberQuery);
  const selectedMembers = form.assignee_ids
    .map((id) => data.members.find((m) => m.id === id))
    .filter(Boolean);

  const toggleIn = (list: string[], id: string) =>
    (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  const submit = async () => {
    if (!form.title.trim()) { toast('Informe o título da tarefa.', 'erro'); return; }
    const startsAt = form.starts_at
      ? new Date(`${form.starts_at}T09:00:00`).toISOString() : null;
    const dueAt = form.due_at
      ? new Date(`${form.due_at}T23:59:00`).toISOString() : null;
    const dateError = validateTaskDates({
      startsAt, dueAt, isMilestone: form.is_milestone,
    });
    if (dateError) { toast(dateError, 'erro'); return; }
    if (form.status === 'concluido' && editing?.status !== 'concluido') {
      // União das dependências antigas com as novas (0030): remover a
      // dependência e concluir no mesmo salvamento não libera.
      const allDeps = [...new Set([
        ...(editing?.depends_on_ids ?? []), ...form.depends_on_ids,
      ])];
      const open = allDeps.filter((id) =>
        data.tasks.find((t) => t.id === id)?.status !== 'concluido');
      if (open.length > 0) {
        toast('Tarefa bloqueada: conclua antes as dependências (ou o marco). Remover a dependência no mesmo salvamento não libera a conclusão.', 'erro');
        return;
      }
      if (editing) {
        const pending = await pendingMaterialNeeds(mode, editing.id);
        if (pending > 0) {
          toast(`Tarefa com ${pending} ${pending === 1 ? 'necessidade de material pendente' : 'necessidades de material pendentes'} não conclui. Atenda ou cancele a necessidade no fluxo operacional.`, 'erro');
          return;
        }
      }
    }
    // null explícito limpa campo no update (demo e Supabase).
    const payload: Record<string, unknown> = {
      title: form.title.trim(),
      description: form.description.trim() || null,
      project_id: form.project_id || null,
      subsystem_id: form.subsystem_id || null,
      // Núcleo de Gestão só grava com a cerca ativa neste ambiente:
      // sem a coluna da H3, mandar nucleo_id quebraria o salvamento.
      ...(scopeFence.available
        ? { nucleo_id: form.nucleo_id || null }
        : {}),
      priority: form.priority,
      starts_at: startsAt,
      due_at: dueAt,
      assignee_ids: form.assignee_ids,
      is_milestone: form.is_milestone,
      depends_on_ids: form.depends_on_ids.filter((id) => id !== editing?.id),
    };
    // Status: só mexe em completed_at/completed_by se o status mudou
    // (concluir grava quando/quem; reabrir limpa com null).
    if (!editing || editing.status !== form.status) {
      Object.assign(payload, taskStatusPatch(form.status, currentUser?.id));
    }
    setSaving(true);
    const ok = editing
      ? await updateRecord('tasks', editing.id, payload as Partial<Task>)
      : await addRecord('tasks', { ...payload, created_by: currentUser?.id });
    setSaving(false);
    if (ok) {
      toast(editing ? 'Tarefa atualizada.' : `Tarefa criada em "${TASK_STATUS_LABELS[form.status]}".`);
      onClose();
    }
  };

  const chipCls = (checked: boolean) =>
    `flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-sm ${
      checked
        ? 'border-calango bg-calango/15 font-semibold'
        : 'border-neutral-300 dark:border-carbon-700'}`;

  return (
    <Modal open onClose={onClose} wide
      title={editing ? 'Editar tarefa' : `Nova tarefa: ${TASK_STATUS_LABELS[request.initialStatus]}`}>
      <div className="space-y-3">
        <Field label="Título *">
          <input className={inputCls} value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </Field>
        <Field label="Descrição">
          <textarea rows={3} className={inputCls} value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Projeto">
            <select className={inputCls} value={form.project_id}
              onChange={(e) => {
                const project = data.projects.find((p) => p.id === e.target.value);
                // Herda o subsistema do projeto (continua editável abaixo).
                setForm({
                  ...form,
                  project_id: e.target.value,
                  subsystem_id: project?.subsystem_id ?? form.subsystem_id,
                });
              }}>
              <option value="">Sem projeto</option>
              {data.projects
                .filter((p) => p.status !== 'Arquivado' || p.id === form.project_id)
                .map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label="Subsistema">
            <select className={inputCls} value={form.subsystem_id}
              onChange={(e) => setForm({ ...form, subsystem_id: e.target.value })}>
              <option value="">Geral (sem subsistema)</option>
              {data.subsystems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          {data.subsystems.find((sub) => sub.id === form.subsystem_id)?.slug === 'gestao'
            && gestaoNucleos.length > 0 && (
            <Field label="Núcleo de Gestão">
              <select className={inputCls} value={form.nucleo_id}
                onChange={(e) => setForm({ ...form, nucleo_id: e.target.value })}>
                <option value="">Sem núcleo definido</option>
                {gestaoNucleos.map((n) => (
                  <option key={n.id} value={n.id}>{n.name}</option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Status">
            <select className={inputCls} value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value as TaskStatus })}>
              {TASK_COLUMNS.map((s) => (
                <option key={s} value={s}>{TASK_STATUS_LABELS[s]}</option>
              ))}
            </select>
          </Field>
          <Field label="Prioridade">
            <select className={inputCls} value={form.priority}
              onChange={(e) => setForm({ ...form, priority: e.target.value as Task['priority'] })}>
              {(Object.keys(PRIORITY_LABELS) as Task['priority'][]).map((p) => (
                <option key={p} value={p}>{PRIORITY_LABELS[p]}</option>
              ))}
            </select>
          </Field>
          <Field label="Início">
            <input type="date" className={inputCls} value={form.starts_at}
              max={form.due_at || undefined}
              onChange={(e) => setForm({ ...form, starts_at: e.target.value })} />
          </Field>
          <Field label="Prazo">
            <input type="date" className={inputCls} value={form.due_at}
              min={form.starts_at || undefined}
              onChange={(e) => setForm({ ...form, due_at: e.target.value })} />
          </Field>
        </div>
        <label className="flex items-start gap-2 rounded-lg border border-calango/50 bg-calango/10 p-3 text-sm">
          <input type="checkbox" className="mt-0.5" checked={form.is_milestone}
            onChange={(e) => setForm({ ...form, is_milestone: e.target.checked })} />
          <span>
            <strong className="flex items-center gap-1"><Flag size={14} /> É um marco</strong>
            <span className="text-neutral-600 dark:text-neutral-400">
              Com data. Concluir libera dependentes.
            </span>
          </span>
        </label>

        <fieldset>
          <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
            Depende de
          </legend>
          {selectedDeps.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {selectedDeps.map((t) => (
                <button key={t.id} type="button" className={chipCls(true)}
                  title="Remover dependência"
                  onClick={() => setForm({ ...form, depends_on_ids: toggleIn(form.depends_on_ids, t.id) })}>
                  <SubsystemDot subsystemId={t.subsystem_id} />
                  {t.is_milestone ? 'Marco: ' : ''}{t.title} <X size={13} />
                </button>
              ))}
            </div>
          )}
          <input className={`${inputCls} mb-2`} value={depQuery}
            placeholder="Buscar tarefa para depender…"
            aria-label="Buscar dependência"
            onChange={(e) => setDepQuery(e.target.value)} />
          <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto rounded-lg border border-neutral-200 p-2 dark:border-carbon-700">
            {candidates.map((t) => {
              const checked = form.depends_on_ids.includes(t.id);
              return (
                <label key={t.id} className={chipCls(checked)}>
                  <input type="checkbox" className="sr-only" checked={checked}
                    onChange={() => setForm({ ...form, depends_on_ids: toggleIn(form.depends_on_ids, t.id) })} />
                  <SubsystemDot subsystemId={t.subsystem_id} />
                  {t.is_milestone ? 'Marco: ' : ''}{t.title}
                  {t.status === 'concluido' ? ' (concluída)' : ''}
                </label>
              );
            })}
            {candidates.length === 0 && (
              <span className="text-sm text-neutral-600 dark:text-neutral-400">
                Nenhuma tarefa encontrada{depQuery ? ' para essa busca' : ''}.
              </span>
            )}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
            Responsáveis
          </legend>
          {currentUser && !form.assignee_ids.includes(currentUser.id) && (
            <button type="button"
              className="mb-2 rounded-full border border-calango-dark px-3 py-1 text-xs font-bold text-yellow-800 transition hover:bg-calango hover:text-black dark:border-calango dark:text-calango"
              onClick={() => setForm({ ...form, assignee_ids: [...form.assignee_ids, currentUser.id] })}>
              + Sou eu ({currentUser.full_name})
            </button>
          )}
          {selectedMembers.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {selectedMembers.map((m) => m && (
                <button key={m.id} type="button" className={chipCls(true)}
                  title="Remover responsável"
                  onClick={() => setForm({ ...form, assignee_ids: toggleIn(form.assignee_ids, m.id) })}>
                  {m.full_name} <X size={13} />
                </button>
              ))}
            </div>
          )}
          <input className={`${inputCls} mb-2`} value={memberQuery}
            placeholder="Buscar membro…"
            aria-label="Buscar responsável"
            onChange={(e) => setMemberQuery(e.target.value)} />
          <div className="flex max-h-36 flex-wrap gap-2 overflow-y-auto rounded-lg border border-neutral-200 p-2 dark:border-carbon-700">
            {memberOptions.map((m) => {
              const checked = form.assignee_ids.includes(m.id);
              return (
                <label key={m.id} className={chipCls(checked)}>
                  <input type="checkbox" className="sr-only" checked={checked}
                    onChange={() => setForm({ ...form, assignee_ids: toggleIn(form.assignee_ids, m.id) })} />
                  {m.full_name}
                </label>
              );
            })}
            {memberOptions.length === 0 && (
              <span className="text-sm text-neutral-600 dark:text-neutral-400">Nenhum membro encontrado.</span>
            )}
          </div>
        </fieldset>

        <ScopeNotice target={{
          area: 'tarefa',
          action: editing ? 'editar' : 'criar',
          subsystemId: form.subsystem_id || null,
          nucleoId: form.nucleo_id || null,
          assigneeIds: editing?.assignee_ids ?? form.assignee_ids,
          ownerId: editing?.created_by ?? null,
        }} />
        <div className="flex flex-wrap justify-between gap-2 pt-1">
          {editing && actions.canManageTasks ? (
            <button type="button" className="inline-flex min-h-10 items-center text-sm font-semibold text-red-600 hover:underline dark:text-red-400"
              onClick={() => actions.setConfirmDelete(editing)}>
              Excluir tarefa
            </button>
          ) : <span />}
          <span className="flex gap-2">
            <button type="button" className={btnGhost} onClick={onClose}>Cancelar</button>
            <button type="button" className={btnPrimary} disabled={saving} onClick={() => void submit()}>
              {saving ? 'Salvando…' : 'Salvar'}
            </button>
          </span>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Formulário do projeto (criar/editar; status derivado, pausa manual)
// ---------------------------------------------------------------------------

function ProjectFormModal({ editing, onClose, onDeleteRequest }: {
  editing: Project | null;
  onClose: () => void;
  onDeleteRequest: (project: Project) => void;
}) {
  const {
    data, currentUser, addRecord, updateRecord, toast,
    gestaoNucleos, scopeFence,
  } = useHub();
  const [form, setForm] = useState({
    name: editing?.name ?? '',
    description: editing?.description ?? '',
    subsystem_id: editing?.subsystem_id ?? '',
    nucleo_id: (editing as unknown as { nucleo_id?: string } | null)?.nucleo_id ?? '',
    prototype_id: editing?.prototype_id ?? '',
    owner_id: editing?.owner_id ?? currentUser?.id ?? '',
    starts_at: editing?.starts_at?.slice(0, 10) ?? '',
    ends_at: editing?.ends_at?.slice(0, 10) ?? '',
    manual: editing?.status === 'Pausado' ? 'pausado' : 'automatico',
  });
  const [saving, setSaving] = useState(false);
  const derived = editing ? derivedProjectStatus(editing, data.tasks) : null;

  const submit = async () => {
    if (!form.name.trim()) { toast('Informe o nome do projeto.', 'erro'); return; }
    const startsAt = form.starts_at
      ? new Date(`${form.starts_at}T09:00:00`).toISOString() : null;
    const endsAt = form.ends_at
      ? new Date(`${form.ends_at}T23:59:00`).toISOString() : null;
    const dateError = validateProjectDates({ startsAt, endsAt });
    if (dateError) { toast(dateError, 'erro'); return; }
    const archived = editing?.status === 'Arquivado';
    const payload: Record<string, unknown> = {
      name: form.name.trim(),
      description: form.description.trim() || null,
      subsystem_id: form.subsystem_id || null,
      ...(scopeFence.available
        ? { nucleo_id: form.nucleo_id || null }
        : {}),
      prototype_id: form.prototype_id || null,
      owner_id: form.owner_id || null,
      starts_at: startsAt,
      ends_at: endsAt,
      // Só pausa/arquivo são manuais; o resto é derivado das tarefas.
      status: archived ? 'Arquivado'
        : form.manual === 'pausado' ? 'Pausado' : 'Planejado',
    };
    setSaving(true);
    const ok = editing
      ? await updateRecord('projects', editing.id, payload as Partial<Project>)
      : await addRecord('projects', payload);
    setSaving(false);
    if (ok) {
      toast(editing ? 'Projeto atualizado.' : 'Projeto criado.');
      onClose();
    }
  };

  return (
    <Modal open onClose={onClose} title={editing ? 'Editar projeto' : 'Novo projeto'} wide>
      <div className="space-y-3">
        <Field label="Nome *">
          <input className={inputCls} value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label="Descrição">
          <textarea rows={3} className={inputCls} value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Subsistema">
            <select className={inputCls} value={form.subsystem_id}
              onChange={(e) => setForm({ ...form, subsystem_id: e.target.value })}>
              <option value="">Geral (sem subsistema)</option>
              {data.subsystems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          {data.subsystems.find((sub) => sub.id === form.subsystem_id)?.slug === 'gestao'
            && gestaoNucleos.length > 0 && (
            <Field label="Núcleo de Gestão">
              <select className={inputCls} value={form.nucleo_id}
                onChange={(e) => setForm({ ...form, nucleo_id: e.target.value })}>
                <option value="">Sem núcleo definido</option>
                {gestaoNucleos.map((n) => (
                  <option key={n.id} value={n.id}>{n.name}</option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Protótipo">
            <select className={inputCls} value={form.prototype_id}
              onChange={(e) => setForm({ ...form, prototype_id: e.target.value })}>
              <option value="">Sem protótipo</option>
              {data.prototypes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          <Field label="Responsável">
            <select className={inputCls} value={form.owner_id}
              onChange={(e) => setForm({ ...form, owner_id: e.target.value })}>
              <option value="">Sem responsável definido</option>
              {data.members.filter((m) => m.status === 'ativo').map((m) => (
                <option key={m.id} value={m.id}>{m.full_name}</option>
              ))}
            </select>
          </Field>
          <Field label="Status">
            <select className={inputCls} value={form.manual}
              onChange={(e) => setForm({ ...form, manual: e.target.value })}>
              <option value="automatico">
                Automático{derived && !derived.manual ? ` (hoje: ${derived.status})` : ''}
              </option>
              <option value="pausado">Pausado</option>
            </select>
          </Field>
          <Field label="Início">
            <input type="date" className={inputCls} value={form.starts_at}
              max={form.ends_at || undefined}
              onChange={(e) => setForm({ ...form, starts_at: e.target.value })} />
          </Field>
          <Field label="Prazo">
            <input type="date" className={inputCls} value={form.ends_at}
              min={form.starts_at || undefined}
              onChange={(e) => setForm({ ...form, ends_at: e.target.value })} />
          </Field>
        </div>
        <p className="text-xs text-neutral-600 dark:text-neutral-400">
          Status e progresso derivados das tarefas. Pausado e arquivado são manuais.
        </p>
        <ScopeNotice target={{
          area: 'projeto',
          action: editing ? 'editar' : 'criar',
          subsystemId: form.subsystem_id || null,
          nucleoId: form.nucleo_id || null,
          ownerId: editing?.owner_id ?? null,
        }} />
        <div className="flex flex-wrap justify-between gap-2 pt-1">
          {editing ? (
            <button type="button" className="inline-flex min-h-10 items-center text-sm font-semibold text-red-600 hover:underline dark:text-red-400"
              onClick={() => onDeleteRequest(editing)}>
              Excluir projeto
            </button>
          ) : <span />}
          <span className="flex gap-2">
            <button type="button" className={btnGhost} onClick={onClose}>Cancelar</button>
            <button type="button" className={btnPrimary} disabled={saving} onClick={() => void submit()}>
              {saving ? 'Salvando…' : editing ? 'Salvar' : 'Criar projeto'}
            </button>
          </span>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Cartão leve do Kanban: "Mover para" vive no menu, avançar/voltar por toque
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
                {TASK_COLUMNS.filter((s) => s !== task.status).map((s) => (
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
  useEffect(() => {
    const params = new URLSearchParams(serializeTaskFilters(filters));
    if (detailParam) params.set('tarefa', detailParam);
    const query = params.toString();
    if (query !== searchParams.toString()) {
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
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
  const blockedTasks = scopedTasks.filter((t) =>
    t.status !== 'concluido' && dependencyState(t, data.tasks).blocked);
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
    'min-h-10 rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-sm dark:border-carbon-700 dark:bg-carbon-850';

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
        title="Projetos e atividades" status="completo"
        description="Bloqueada só conclui após as dependências."
        actions={(
          <AskCaliButton contextKind="geral" contextLabel="Projetos"
            question="Como está o progresso dos projetos e o que está bloqueado?" specialty="gestao" />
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
              applyIndicator({ view: 'kanban' });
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
            hint: 'dependência aberta',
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
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-calango/60 bg-calango/10 px-3 py-2 text-sm">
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
          ações à direita; filtros combináveis logo abaixo (valem nas 4
          visões e continuam na URL). */}
      <FilterBar
        query={filters.q}
        onQuery={(value) => setFilter('q', value)}
        placeholder="Buscar no título ou descrição…"
        searchLabel="Buscar tarefa"
        count={`${filtered.length} de ${scopedTasks.length}`}
        action={(
          <>
            <div className="flex flex-wrap overflow-hidden rounded-lg border border-neutral-300 dark:border-carbon-700" role="group" aria-label="Visão">
              {([
                ['kanban', 'Kanban', LayoutGrid],
                ['lista', 'Lista', ListTree],
                ['calendario', 'Calendário', CalendarDays],
                ['gantt', 'Linha do tempo', GanttChart],
              ] as [TaskViewMode, string, typeof LayoutGrid][]).map(([key, label, Icon]) => (
                <button key={key} type="button" onClick={() => setFilter('view', key)}
                  aria-pressed={filters.view === key}
                  className={`flex min-h-10 items-center gap-1.5 px-3 py-2 text-sm font-semibold ${filters.view === key ? 'bg-calango text-black' : ''}`}>
                  <Icon size={15} /> {label}
                </button>
              ))}
            </div>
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
      <div className="mb-4">
        <div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="Filtros de tarefas">
          <label className="flex items-center gap-1.5">
            Subsistema
            <select aria-label="Filtrar por subsistema" className={filterSelectCls}
              value={filters.subsystemId}
              onChange={(e) => setFilter('subsystemId', e.target.value)}>
              <option value="">Todos</option>
              {data.subsystems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-1.5">
            Responsável
            <select aria-label="Filtrar por responsável" className={filterSelectCls}
              value={filters.assigneeId}
              onChange={(e) => setFilter('assigneeId', e.target.value)}>
              <option value="">Todos</option>
              {data.members.filter((m) => m.status === 'ativo').map((m) => (
                <option key={m.id} value={m.id}>{m.full_name}</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1.5">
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
          <label className="flex items-center gap-1.5">
            Projeto
            <select aria-label="Filtrar por projeto" className={filterSelectCls}
              value={filters.projectId}
              onChange={(e) => setFilter('projectId', e.target.value)}>
              <option value="">Todos</option>
              {data.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-1.5">
            Status
            <select aria-label="Filtrar por status" className={filterSelectCls}
              value={filters.status}
              onChange={(e) => setFilter('status', e.target.value as TaskFilters['status'])}>
              <option value="">Todos</option>
              {TASK_COLUMNS.map((s) => (
                <option key={s} value={s}>{TASK_STATUS_LABELS[s]}</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1.5">
            Ordenar por
            <select aria-label="Ordenação das tarefas" className={filterSelectCls}
              value={filters.sort}
              onChange={(e) => setFilter('sort', e.target.value as TaskFilters['sort'])}>
              <option value="prazo">Prazo</option>
              <option value="prioridade">Prioridade</option>
            </select>
          </label>
          {([
            ['onlyOverdue', 'Só atrasadas'],
            ['onlyBlocked', 'Só bloqueadas'],
            ['onlyUnassigned', 'Sem responsável'],
          ] as [keyof TaskFilters, string][]).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={Boolean(filters[key])}
              className={`inline-flex min-h-10 items-center rounded-full border px-3 py-1.5 text-xs font-bold ${
                filters[key]
                  ? 'border-calango bg-calango text-black'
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
            action={canManageProjects ? (
              <button type="button" className={btnPrimary}
                onClick={() => setProjectForm({ editing: null, nonce: Date.now() })}>
                <Plus size={16} /> Novo projeto
              </button>
            ) : undefined}
          />
        ) : (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {visibleProjects.map((p) => {
            const progress = projectProgress(p.id, data.tasks);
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
                  {names.subsystem(p.subsystem_id)} · {progress.done}/{progress.total} tarefas
                  {progress.overdue > 0 && <Pill tone="red">{progress.overdue} em atraso</Pill>}
                </p>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-neutral-200 dark:bg-carbon-800"
                  role="img" aria-label={`${progress.done} de ${progress.total} tarefas concluídas`}>
                  <div className="h-full bg-calango" style={{ width: `${progress.ratio * 100}%` }} />
                </div>
                {deadline && (
                  <p className="mt-1.5 text-xs text-neutral-600 dark:text-neutral-400">
                    {deadline.kind === 'marco' ? 'Próximo marco' : 'Prazo'}: {deadline.title} · {fmtDate(deadline.at)}
                  </p>
                )}
                <p className="mt-2 flex gap-2">
                  <ViewInMapLink type="projeto" id={p.id} compact />
                </p>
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
            action={hasActiveTaskFilters(filters) ? (
              <button type="button" className={btnGhost}
                onClick={() => setFilters((prev) => ({
                  ...EMPTY_TASK_FILTERS, view: prev.view, sort: prev.sort,
                  showArchivedProjects: prev.showArchivedProjects,
                }))}>
                <X size={14} /> Limpar filtros
              </button>
            ) : actions.canManageTasks ? (
              <button type="button" className={btnPrimary}
                onClick={() => actions.openNewTask()}>
                <Plus size={16} /> Nova tarefa
              </button>
            ) : undefined}
          />
        </div>
      )}

      <div id="projetos-tarefas" className="scroll-mt-4">
      {filters.view === 'kanban' ? (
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
                    ? 'border-calango bg-calango/10'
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
                    <h2 className={`font-title text-lg ${collapsed ? 'text-lg [writing-mode:vertical-rl]' : ''}`}>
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
                        <CompactEmpty title="Nenhuma tarefa aqui" />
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
        onCancel={() => setConfirmDeleteProject(null)}
        onConfirm={async () => {
          if (confirmDeleteProject
            && await hub.removeRecord('projects', confirmDeleteProject.id)) {
            hub.toast('Projeto excluído.');
            setConfirmDeleteProject(null);
            setProjectForm(null);
          }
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

  // Voltar preserva os filtros da aba (query guardada no link); valor
  // estranho cai para a aba limpa — nunca vira redirect externo.
  const backHref = voltar && /^\?[a-z0-9_=&%+.-]*$/i.test(voltar)
    ? `/projetos${voltar}` : '/projetos';

  const project = data.projects.find((p) => p.id === id);
  if (!project) {
    return (
      <div>
        <PageHeader title="Projeto" status="completo" />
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
        ? tasks.filter((t) => t.status !== 'concluido'
          && dependencyState(t, data.tasks).blocked)
        : tasks;
  const visibleTasks = taskQuery.trim()
    ? filterTasks(scopedProjectTasks, { ...EMPTY_TASK_FILTERS, q: taskQuery }, { projects: data.projects })
    : scopedProjectTasks;
  const progress = projectProgress(project.id, data.tasks);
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
      <PageHeader
        title={project.name}
        status="completo"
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
              hint: 'dependência aberta',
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
                action={tasks.length === 0
                  ? (actions.canManageTasks && !archived ? (
                    <button type="button" className={btnPrimary}
                      onClick={() => actions.openNewTask('a_fazer', project.id)}>
                      <Plus size={16} /> Nova tarefa
                    </button>
                  ) : undefined)
                  : (
                    <button type="button" className={btnGhost}
                      onClick={() => { setTaskQuery(''); setTaskScope('todas'); }}>
                      <X size={14} /> Limpar recorte
                    </button>
                  )}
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
                  {purchases.items.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-2">
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{p.title}</span>
                        <span className="text-xs text-neutral-600 dark:text-neutral-400">{p.status.replace('_', ' ')}</span>
                      </span>
                      <span className="shrink-0 font-semibold">{fmtMoney(Number(p.estimated_value ?? 0))}</span>
                    </li>
                  ))}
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
        onCancel={() => setConfirmDelete(null)}
        onConfirm={async () => {
          if (confirmDelete && await hub.removeRecord('projects', confirmDelete.id)) {
            hub.toast('Projeto excluído.');
            router.replace(backHref);
          }
        }}
      />
    </div>
  );
}
