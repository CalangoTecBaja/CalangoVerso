import { foldText } from './text';
import { blockedTaskIds, isTaskOverdue, wouldCreateCycle } from './schedule';
import {
  TASK_STATUS_LABELS,
  type EngDocument, type Member, type Project, type PurchaseRequest,
  type Task, type TaskChecklistItem, type TaskComment, type TaskStatus,
} from './types';

// Lógica pura da aba Projetos (P1+P2, 2026-12-23): busca/filtros/ordenação,
// validação de datas, conclusão auditável, checklist, links de evidência,
// permissões por tarefa e status/progresso DERIVADOS do projeto.
// Exercitada por scripts/test-projects.mjs (npm run test:projects).

export const TASK_COLUMNS: TaskStatus[] = [
  'backlog', 'a_fazer', 'em_andamento', 'em_revisao', 'bloqueado', 'concluido',
];

export const PRIORITY_LABELS: Record<Task['priority'], string> = {
  baixa: 'Baixa', media: 'Média', alta: 'Alta', critica: 'Crítica',
};

const PRIORITY_WEIGHT: Record<Task['priority'], number> = {
  critica: 0, alta: 1, media: 2, baixa: 3,
};

/** Minúsculas sem acento, para busca tolerante ("soldagem" acha "Soldagem"). */
export function normalizeText(value: string): string {
  return foldText(value).trim();
}

// ---------------------------------------------------------------------------
// Busca + filtros combináveis + ordenação (P1 item 7)
// ---------------------------------------------------------------------------

// Filtro da aba Minhas atividades, compartilhável via URL. Não é status persistido.
export const MY_TASK_FILTERS = ['abertas', 'andamento', 'atraso', 'bloqueadas', 'semana', 'concluidas'] as const;
export type MyTaskFilter = typeof MY_TASK_FILTERS[number];

export function parseMyTaskFilter(value: string | null): MyTaskFilter {
  return MY_TASK_FILTERS.find((filter) => filter === value) ?? 'abertas';
}

export type TaskSort = 'prazo' | 'prioridade';
export type TaskViewMode = 'macro' | 'semana' | 'kanban' | 'lista' | 'calendario' | 'gantt';

export interface TaskFilters {
  /** Busca em título + descrição. */
  q: string;
  subsystemId: string;
  assigneeId: string;
  priority: '' | Task['priority'];
  projectId: string;
  status: '' | 'abertas' | TaskStatus;
  onlyOverdue: boolean;
  onlyBlocked: boolean;
  onlyUnassigned: boolean;
  sort: TaskSort;
  view: TaskViewMode;
  showArchivedProjects: boolean;
}

export const EMPTY_TASK_FILTERS: TaskFilters = {
  q: '', subsystemId: '', assigneeId: '', priority: '', projectId: '',
  status: '', onlyOverdue: false, onlyBlocked: false, onlyUnassigned: false,
  sort: 'prazo', view: 'kanban', showArchivedProjects: false,
};

const VIEWS: TaskViewMode[] = ['macro', 'semana', 'kanban', 'lista', 'calendario', 'gantt'];

/** Lê os filtros da query da URL (?q=&responsavel=&...). Valor inválido cai
 *  no padrão — URL adulterada nunca quebra a tela. */
export function parseTaskFilters(params: URLSearchParams): TaskFilters {
  const priority = params.get('prioridade') ?? '';
  const status = params.get('status') ?? '';
  const view = params.get('visao') ?? '';
  return {
    q: params.get('q') ?? '',
    subsystemId: params.get('subsistema') ?? '',
    assigneeId: params.get('responsavel') ?? '',
    priority: (['baixa', 'media', 'alta', 'critica'].includes(priority)
      ? priority : '') as TaskFilters['priority'],
    projectId: params.get('projeto') ?? '',
    status: (status === 'abertas' || TASK_COLUMNS.includes(status as TaskStatus)
      ? status : '') as TaskFilters['status'],
    onlyOverdue: params.get('atrasadas') === '1',
    onlyBlocked: params.get('bloqueadas') === '1',
    onlyUnassigned: params.get('sem_responsavel') === '1',
    sort: params.get('ordem') === 'prioridade' ? 'prioridade' : 'prazo',
    view: (VIEWS.includes(view as TaskViewMode) ? view : 'kanban') as TaskViewMode,
    showArchivedProjects: params.get('arquivados') === '1',
  };
}

/** Serializa só o que difere do padrão (URL curta e compartilhável). */
export function serializeTaskFilters(filters: TaskFilters): string {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set('q', filters.q.trim());
  if (filters.subsystemId) params.set('subsistema', filters.subsystemId);
  if (filters.assigneeId) params.set('responsavel', filters.assigneeId);
  if (filters.priority) params.set('prioridade', filters.priority);
  if (filters.projectId) params.set('projeto', filters.projectId);
  if (filters.status) params.set('status', filters.status);
  if (filters.onlyOverdue) params.set('atrasadas', '1');
  if (filters.onlyBlocked) params.set('bloqueadas', '1');
  if (filters.onlyUnassigned) params.set('sem_responsavel', '1');
  if (filters.sort !== 'prazo') params.set('ordem', filters.sort);
  if (filters.view !== 'kanban') params.set('visao', filters.view);
  if (filters.showArchivedProjects) params.set('arquivados', '1');
  return params.toString();
}

const TASK_FILTER_PARAMS = [
  'q', 'subsistema', 'responsavel', 'prioridade', 'projeto', 'status',
  'atrasadas', 'bloqueadas', 'sem_responsavel', 'ordem', 'visao',
  'arquivados', 'tarefa',
];

/**
 * Query completa da aba Projetos: filtros e detalhe sem apagar a aba
 * nem parâmetro alheio. Apagar ?aba= fazia a casca do hub recolocar a
 * aba e esta tela apagar de novo, em laço de navegação que puxava a
 * rolagem de volta. Partir da query atual também mantém a ordem já
 * presente, então sincronizar de novo não gera outra navegação.
 */
export function projectTabQuery(
  current: URLSearchParams,
  filters: TaskFilters,
  detailId: string | null,
): string {
  const params = new URLSearchParams(current.toString());
  for (const key of TASK_FILTER_PARAMS) params.delete(key);
  params.set('aba', 'projetos');
  for (const [key, value] of new URLSearchParams(serializeTaskFilters(filters))) {
    params.set(key, value);
  }
  if (detailId) params.set('tarefa', detailId);
  return params.toString();
}

export function hasActiveTaskFilters(filters: TaskFilters): boolean {
  return Boolean(
    filters.q.trim() || filters.subsystemId || filters.assigneeId
    || filters.priority || filters.projectId || filters.status
    || filters.onlyOverdue || filters.onlyBlocked || filters.onlyUnassigned,
  );
}

/**
 * Aplica busca + filtros combináveis. O filtro de protótipo (seletor do
 * topo) é ESTRITO e previsível (decisão P1 item 4): com protótipo
 * selecionado, só aparecem tarefas de projetos daquele protótipo — tarefa
 * sem projeto fica FORA (antes ela vazava sempre, o que confundia). A tela
 * rotula isso e oferece limpar o protótipo.
 */
export function filterTasks(
  tasks: Task[],
  filters: TaskFilters,
  ctx: { projects: Project[]; selectedPrototypeId?: string | null; now?: number },
): Task[] {
  const now = ctx.now ?? Date.now();
  const q = normalizeText(filters.q);
  const projectById = new Map(ctx.projects.map((p) => [p.id, p]));
  const blocked = filters.onlyBlocked ? blockedTaskIds(tasks) : null;
  return tasks.filter((task) => {
    if (ctx.selectedPrototypeId) {
      const project = task.project_id ? projectById.get(task.project_id) : undefined;
      if (!project || project.prototype_id !== ctx.selectedPrototypeId) return false;
    }
    if (q) {
      const haystack = normalizeText(`${task.title} ${task.description ?? ''}`);
      if (!haystack.includes(q)) return false;
    }
    if (filters.subsystemId && task.subsystem_id !== filters.subsystemId) return false;
    if (filters.assigneeId && !task.assignee_ids.includes(filters.assigneeId)) return false;
    if (filters.priority && task.priority !== filters.priority) return false;
    if (filters.projectId && task.project_id !== filters.projectId) return false;
    if (filters.status === 'abertas') {
      if (task.status === 'concluido') return false;
    } else if (filters.status && task.status !== filters.status) return false;
    if (filters.onlyOverdue && !isTaskOverdue(task, now)) return false;
    if (blocked && !blocked.has(task.id)) return false;
    if (filters.onlyUnassigned && task.assignee_ids.length > 0) return false;
    return true;
  });
}

function dueTime(task: Task): number {
  if (!task.due_at) return Number.POSITIVE_INFINITY;
  const t = new Date(task.due_at).getTime();
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
}

/** Ordenação dentro da coluna/lista: por prazo (sem prazo por último) ou
 *  por prioridade (crítica primeiro), desempate pelo outro critério. */
export function sortTasks(tasks: Task[], sort: TaskSort): Task[] {
  return [...tasks].sort((a, b) => {
    if (sort === 'prioridade') {
      const byPriority = PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority];
      if (byPriority !== 0) return byPriority;
      return dueTime(a) - dueTime(b);
    }
    const byDue = dueTime(a) - dueTime(b);
    if (byDue !== 0) return byDue;
    return PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority];
  });
}

// ---------------------------------------------------------------------------
// Validação e conclusão auditável (P1 itens 2–3)
// ---------------------------------------------------------------------------

/** Início ≤ prazo (a 0006 já tem o check no banco; aqui é a mensagem boa).
 *  Datas são 'YYYY-MM-DD' do formulário ou ISO completo. */
export function validateTaskDates(input: {
  startsAt?: string | null; dueAt?: string | null; isMilestone?: boolean;
}): string | null {
  const start = input.startsAt ? new Date(input.startsAt).getTime() : NaN;
  const due = input.dueAt ? new Date(input.dueAt).getTime() : NaN;
  if (input.startsAt && Number.isNaN(start)) return 'Data de início inválida.';
  if (input.dueAt && Number.isNaN(due)) return 'Data de prazo inválida.';
  if (input.isMilestone && !input.dueAt) {
    return 'Marco precisa de data.';
  }
  if (!Number.isNaN(start) && !Number.isNaN(due) && start > due) {
    return 'O início não pode ser depois do prazo.';
  }
  return null;
}

export function validateProjectDates(input: {
  startsAt?: string | null; endsAt?: string | null;
}): string | null {
  const start = input.startsAt ? new Date(input.startsAt).getTime() : NaN;
  const end = input.endsAt ? new Date(input.endsAt).getTime() : NaN;
  if (input.startsAt && Number.isNaN(start)) return 'Data de início inválida.';
  if (input.endsAt && Number.isNaN(end)) return 'Data de prazo inválida.';
  if (!Number.isNaN(start) && !Number.isNaN(end) && start > end) {
    return 'O início do projeto não pode ser depois do prazo.';
  }
  return null;
}

/**
 * Patch de mudança de status com conclusão auditável: concluir grava
 * completed_at/completed_by; qualquer outro status (reabrir) limpa os dois
 * com null EXPLÍCITO — é o que faz o update (demo e Supabase) limpar de
 * verdade em vez de manter o valor antigo.
 */
export function taskStatusPatch(
  status: TaskStatus,
  actorId: string | null | undefined,
  nowIso: string = new Date().toISOString(),
): { status: TaskStatus; completed_at: string | null; completed_by: string | null } {
  if (status === 'concluido') {
    return { status, completed_at: nowIso, completed_by: actorId ?? null };
  }
  return { status, completed_at: null, completed_by: null };
}

/** Status vizinho no fluxo do Kanban (avançar/voltar por toque no mobile). */
export function adjacentTaskStatus(
  status: TaskStatus, direction: 1 | -1,
): TaskStatus | null {
  const idx = TASK_COLUMNS.indexOf(status) + direction;
  return idx >= 0 && idx < TASK_COLUMNS.length ? TASK_COLUMNS[idx] : null;
}

// ---------------------------------------------------------------------------
// Seletores com busca (P1 item 5)
// ---------------------------------------------------------------------------

/**
 * Candidatas a dependência, na ordem útil: abertas do mesmo projeto,
 * abertas do mesmo subsistema, demais abertas, concluídas por último.
 * Exclui a própria tarefa e quem criaria ciclo; busca por título.
 */
export function dependencyCandidates(
  tasks: Task[],
  ctx: {
    editingTaskId?: string | null;
    projectId?: string | null;
    subsystemId?: string | null;
    query?: string;
  },
): Task[] {
  const q = normalizeText(ctx.query ?? '');
  const rank = (task: Task): number => {
    if (task.status === 'concluido') return 3;
    if (ctx.projectId && task.project_id === ctx.projectId) return 0;
    if (ctx.subsystemId && task.subsystem_id === ctx.subsystemId) return 1;
    return 2;
  };
  return tasks
    .filter((task) => task.id !== ctx.editingTaskId)
    .filter((task) => !ctx.editingTaskId
      || !wouldCreateCycle(ctx.editingTaskId, task.id, tasks))
    .filter((task) => !q || normalizeText(task.title).includes(q))
    .sort((a, b) => rank(a) - rank(b) || dueTime(a) - dueTime(b)
      || a.title.localeCompare(b.title));
}

export function searchMembers(members: Member[], query: string): Member[] {
  const q = normalizeText(query);
  const active = members.filter((m) => m.status === 'ativo');
  if (!q) return active;
  // Só nome: e-mail/documento nunca entra em busca (privacidade, 0012).
  return active.filter((m) => normalizeText(m.full_name).includes(q)
    || normalizeText(m.display_name ?? '').includes(q));
}

// ---------------------------------------------------------------------------
// Permissões por tarefa (espelho da RLS 0004/0009 — a UI só reflete)
// ---------------------------------------------------------------------------

/** Editar/mover/checklist/links: tasks.manage OU responsável da tarefa
 *  (mesma regra da policy tasks_update e de can_write_task na 0009). */
export function canEditTask(
  task: Pick<Task, 'assignee_ids'>,
  userId: string | null | undefined,
  hasTasksManage: boolean,
): boolean {
  if (!userId) return false;
  return hasTasksManage || task.assignee_ids.includes(userId);
}

/** Comentar: membro ativo com cargo (policy task_comments_insert:
 *  is_member() e author_id = auth.uid()). Quem só vê (sem cargo ativo)
 *  não comenta. */
export function canCommentOnTask(member: Member | null | undefined): boolean {
  return Boolean(member && member.status === 'ativo' && member.roles.length > 0);
}

/** Excluir comentário: o autor ou quem tem tasks.manage (RLS 0004/0009). */
export function canDeleteComment(
  comment: Pick<TaskComment, 'author_id'>,
  userId: string | null | undefined,
  hasTasksManage: boolean,
): boolean {
  if (!userId) return false;
  return hasTasksManage || comment.author_id === userId;
}

// ---------------------------------------------------------------------------
// Checklist e links de evidência (P2 item 10)
// ---------------------------------------------------------------------------

export function checklistProgress(items: TaskChecklistItem[]): {
  done: number; total: number; ratio: number;
} {
  const done = items.filter((i) => i.is_done).length;
  return { done, total: items.length, ratio: items.length ? done / items.length : 0 };
}

/** Patch ao marcar/desmarcar item: quem e quando, null explícito ao desmarcar. */
export function checklistTogglePatch(
  item: Pick<TaskChecklistItem, 'is_done'>,
  actorId: string | null | undefined,
  nowIso: string = new Date().toISOString(),
): { is_done: boolean; done_at: string | null; done_by: string | null } {
  return item.is_done
    ? { is_done: false, done_at: null, done_by: null }
    : { is_done: true, done_at: nowIso, done_by: actorId ?? null };
}

/** Link de evidência: rótulo obrigatório e URL http(s) válida. */
export function validateEvidenceLink(label: string, url: string): string | null {
  if (!label.trim()) return 'Informe o rótulo do link.';
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return 'URL inválida: comece com https://';
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return 'Só links http:// ou https://.';
  }
  return null;
}

// ---------------------------------------------------------------------------
// Projeto: progresso e status derivados (P2 item 12)
// ---------------------------------------------------------------------------

export interface ProjectProgress {
  total: number; done: number; open: number;
  overdue: number; blocked: number; ratio: number;
}

export function projectTasks(projectId: string, tasks: Task[]): Task[] {
  return tasks.filter((t) => t.project_id === projectId);
}

export function projectProgress(
  projectId: string, tasks: Task[], now: number = Date.now(),
  blockedIds: ReadonlySet<string> = blockedTaskIds(tasks),
): ProjectProgress {
  const own = projectTasks(projectId, tasks);
  const done = own.filter((t) => t.status === 'concluido').length;
  return {
    total: own.length,
    done,
    open: own.length - done,
    overdue: own.filter((t) => isTaskOverdue(t, now)).length,
    blocked: own.filter((t) => blockedIds.has(t.id)).length,
    ratio: own.length ? done / own.length : 0,
  };
}

export type DerivedProjectStatus =
  | 'Arquivado' | 'Pausado' | 'Concluído' | 'Em andamento' | 'Planejado' | 'Sem tarefas';

/**
 * Status do projeto DERIVADO das tarefas. Só 'Pausado' e 'Arquivado' são
 * decisões manuais gravadas que vencem a derivação (declarado na tela);
 * qualquer outro texto gravado (legado) é ignorado.
 */
export function derivedProjectStatus(
  project: Pick<Project, 'id' | 'status'>, tasks: Task[],
): { status: DerivedProjectStatus; manual: boolean } {
  if (project.status === 'Arquivado') return { status: 'Arquivado', manual: true };
  if (project.status === 'Pausado') return { status: 'Pausado', manual: true };
  const own = projectTasks(project.id, tasks);
  if (own.length === 0) return { status: 'Sem tarefas', manual: false };
  if (own.every((t) => t.status === 'concluido')) {
    return { status: 'Concluído', manual: false };
  }
  const started = own.some((t) => t.status !== 'backlog' && t.status !== 'a_fazer');
  return { status: started ? 'Em andamento' : 'Planejado', manual: false };
}

export interface ProjectDeadline {
  kind: 'marco' | 'projeto';
  title: string;
  at: string;
}

/** Próximo marco aberto do projeto ou, sem marco, o prazo do projeto. */
export function nextProjectDeadline(
  project: Pick<Project, 'id' | 'name' | 'ends_at'>,
  tasks: Task[],
  now: number = Date.now(),
): ProjectDeadline | null {
  const milestones = projectTasks(project.id, tasks)
    .filter((t) => t.is_milestone && t.status !== 'concluido' && t.due_at)
    .sort((a, b) => dueTime(a) - dueTime(b));
  const next = milestones.find((t) => dueTime(t) >= now - 24 * 60 * 60 * 1000)
    ?? milestones[0];
  if (next?.due_at) return { kind: 'marco', title: next.title, at: next.due_at };
  if (project.ends_at) {
    return { kind: 'projeto', title: `Prazo do projeto ${project.name}`, at: project.ends_at };
  }
  return null;
}

/** Compras ligadas ao projeto + total estimado (rejeitadas e canceladas fora do total,
 *  mesma regra dos grupos de Compras). */
export function projectPurchases(
  projectId: string, purchases: PurchaseRequest[],
): { items: PurchaseRequest[]; total: number } {
  const items = purchases.filter((p) => p.project_id === projectId);
  const total = items
    .filter((p) => p.status !== 'rejeitada' && p.status !== 'cancelada')
    .reduce((sum, p) => sum + Number(p.estimated_value ?? 0), 0);
  return { items, total };
}

export function projectDocuments(
  projectId: string, documents: EngDocument[],
): EngDocument[] {
  return documents.filter((d) => d.project_id === projectId);
}

export { TASK_STATUS_LABELS };
