'use client';

// Ações da tarefa (OR7: separado de projetos.tsx): selo de
// prioridade, pedido de formulário e o hook compartilhado entre a
// aba Projetos e a página do projeto.

import { useEffect, useMemo, useState } from 'react';
import { canHierarquia as can } from '@/lib/hierarquia';
import { canEditTask, PRIORITY_LABELS, taskStatusPatch } from '@/lib/projects';
import { canCompleteTask, dependencyState } from '@/lib/schedule';
import { taskDeleteBlocker, type TaskDeleteCounts } from '@/lib/integracao-operacional';
import { useHub } from '@/lib/store';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { TASK_STATUS_LABELS, type Task, type TaskStatus } from '@/lib/types';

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

// ---------------------------------------------------------------------------
// Ações compartilhadas da tarefa (aba Projetos e página do projeto)
// ---------------------------------------------------------------------------

export interface TaskFormRequest {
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
export async function pendingMaterialNeeds(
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

export function useTaskActions(onDetailChange?: (taskId: string | null) => void) {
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
      return false;
    }
    if (await removeRecord('tasks', task.id)) {
      toast('Tarefa excluída.');
      setConfirmDelete(null);
      setFormRequest(null);
      if (detailId === task.id) setDetailId(null);
      return true;
    }
    return false;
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

export type TaskActions = ReturnType<typeof useTaskActions>;
