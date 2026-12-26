'use client';

import { ChevronDown, ChevronRight, Flag, ListChecks, Lock, MessageSquare, Unlock } from 'lucide-react';
import { useMemo, useState } from 'react';
import { fmtDate, fmtDayMonth, fmtMonthYear } from '@/lib/format';
import {
  colorForSubsystemId, dayTaskStats, dependencyState, isTaskOverdue,
  readableTextOn,
  subsystemColor, type NextDeadline,
} from '@/lib/schedule';
import { TASK_STATUS_LABELS, type Subsystem, type Task, type TaskStatus } from '@/lib/types';
import { btnGhost, cardCls } from '../ui';
import {
  CompactEmpty, Pill, SectionBlock, SubsystemChip, SubsystemDot, useNames,
} from './shared';

// Visões do cronograma em Projetos/Atividades (além do Kanban): calendário
// mensal, linha do tempo/Gantt e lista em árvore por subsistema. Cor fixa
// por subsistema em tudo; atraso e bloqueio derivados (lib/schedule.ts).
// Blocos e vazios no padrão do Dashboard do Início (2026-12-24).

export interface TaskViewProps {
  /** Já filtradas e ordenadas (lib/projects.ts) — a visão não reordena. */
  tasks: Task[];
  allTasks: Task[];
  subsystems: Subsystem[];
  /** Criar tarefa e "+ Sou eu" exigem tasks.manage (RLS de insert/update). */
  canManage: boolean;
  /** Editar/mover esta tarefa: tasks.manage ou responsável (RLS 0004). */
  canEditTask: (task: Task) => boolean;
  currentUserId?: string;
  /** Clique abre o DETALHE da tarefa (P2), não o formulário. */
  onOpen: (task: Task) => void;
  onMove: (task: Task, status: TaskStatus) => void;
  onSelfAssign: (task: Task) => void;
  commentCounts?: Record<string, number>;
  checklistCounts?: Record<string, { done: number; total: number }>;
}

/** Contagens leves do cartão/linha: comentários e checklist x/y. */
export function TaskCounts({ task, commentCounts, checklistCounts }: {
  task: Task;
  commentCounts?: Record<string, number>;
  checklistCounts?: Record<string, { done: number; total: number }>;
}) {
  const comments = commentCounts?.[task.id] ?? 0;
  const checklist = checklistCounts?.[task.id];
  if (!comments && !checklist?.total) return null;
  return (
    <>
      {comments > 0 && (
        <span className="inline-flex items-center gap-1 rounded-full bg-neutral-500/15 px-2 py-0.5 text-[11px] font-bold text-neutral-600 dark:text-neutral-300"
          title={`${comments} ${comments === 1 ? 'comentário' : 'comentários'}`}>
          <MessageSquare size={11} /> {comments}
        </span>
      )}
      {checklist && checklist.total > 0 && (
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${
          checklist.done === checklist.total
            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
            : 'bg-neutral-500/15 text-neutral-600 dark:text-neutral-300'}`}
          title={`Checklist: ${checklist.done} de ${checklist.total}`}>
          <ListChecks size={11} /> {checklist.done}/{checklist.total}
        </span>
      )}
    </>
  );
}

export function DependencyBadge({ task, allTasks }: { task: Task; allTasks: Task[] }) {
  const state = dependencyState(task, allTasks);
  if (state.total === 0) return null;
  if (!state.blocked) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
        <Unlock size={11} /> Liberada
      </span>
    );
  }
  const waiting = [
    ...state.pending.map((t) => t.title),
    ...state.missingIds.map(() => 'dependência removida'),
  ].join('; ');
  return (
    <span
      title={`Bloqueada por: ${waiting}`}
      className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2 py-0.5 text-[11px] font-bold text-red-700 dark:text-red-300"
    >
      <Lock size={11} /> Bloqueada ({state.pending.length + state.missingIds.length})
    </span>
  );
}

export function TaskBadges({ task, allTasks }: { task: Task; allTasks: Task[] }) {
  return (
    <>
      {task.is_milestone && (
        <span className="inline-flex items-center gap-1 rounded-full bg-calango px-2 py-0.5 text-[11px] font-bold text-black">
          <Flag size={11} /> Marco
        </span>
      )}
      {isTaskOverdue(task) && <Pill tone="red">Em atraso</Pill>}
      <DependencyBadge task={task} allTasks={allTasks} />
    </>
  );
}

export function SelfAssignButton({ task, currentUserId, canManage, onSelfAssign }: {
  task: Task; currentUserId?: string; canManage: boolean;
  onSelfAssign: (task: Task) => void;
}) {
  if (!canManage || !currentUserId || task.assignee_ids.includes(currentUserId)) return null;
  return (
    <button
      type="button"
      onClick={() => onSelfAssign(task)}
      className="rounded-full border border-neutral-300 px-2 py-0.5 text-[11px] font-bold text-neutral-700 transition hover:bg-neutral-900 hover:text-white dark:border-carbon-700 dark:text-neutral-200 dark:hover:bg-neutral-100 dark:hover:text-black"
    >
      + Sou eu
    </button>
  );
}

const STATUS_OPTIONS = Object.entries(TASK_STATUS_LABELS) as [TaskStatus, string][];

function StatusSelect({ task, canManage, onMove }: {
  task: Task; canManage: boolean; onMove: (task: Task, status: TaskStatus) => void;
}) {
  if (!canManage) return <Pill>{TASK_STATUS_LABELS[task.status]}</Pill>;
  return (
    <select
      aria-label={`Status de ${task.title}`}
      className="min-h-10 rounded-md border border-neutral-300 bg-white px-1.5 py-1 text-xs dark:border-carbon-700 dark:bg-carbon-850"
      value={task.status}
      onChange={(e) => onMove(task, e.target.value as TaskStatus)}
    >
      {STATUS_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}

/** Lista em árvore recolhível agrupada por subsistema (cor fixa). */
export function TaskTreeView(props: TaskViewProps) {
  const names = useNames();
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const groups = useMemo(() => {
    const ordered = [...props.subsystems].sort((a, b) => a.sort_order - b.sort_order);
    const out = ordered.map((subsystem) => ({
      subsystem: subsystem as Subsystem | null,
      tasks: props.tasks.filter((t) => t.subsystem_id === subsystem.id),
    }));
    const general = props.tasks.filter(
      (t) => !t.subsystem_id || !props.subsystems.some((s) => s.id === t.subsystem_id),
    );
    if (general.length) out.push({ subsystem: null, tasks: general });
    return out.filter((g) => g.tasks.length > 0);
  }, [props.tasks, props.subsystems]);

  if (props.tasks.length === 0) {
    return (
      <CompactEmpty
        title="Nenhuma tarefa neste filtro."
      />
    );
  }
  return (
    <div className="space-y-3">
      {groups.map(({ subsystem, tasks }) => {
        const key = subsystem?.id ?? 'geral';
        const done = tasks.filter((t) => t.status === 'concluido').length;
        const overdue = tasks.filter((t) => isTaskOverdue(t)).length;
        const blocked = tasks.filter((t) => t.status !== 'concluido'
          && dependencyState(t, props.allTasks).blocked).length;
        const isCollapsed = collapsed[key];
        return (
          <section key={key} className={`${cardCls} overflow-hidden`}>
            <button
              type="button"
              aria-expanded={!isCollapsed}
              onClick={() => setCollapsed({ ...collapsed, [key]: !isCollapsed })}
              className="flex min-h-12 w-full flex-wrap items-center gap-2 px-4 py-3 text-left"
              style={{ borderLeft: `6px solid ${subsystemColor(subsystem)}` }}
            >
              {isCollapsed ? <ChevronRight size={16} /> : <ChevronDown size={16} />}
              <SubsystemDot subsystemId={subsystem?.id} size={12} />
              <span className="font-display text-xl font-bold uppercase tracking-wide">
                {subsystem?.name ?? 'Geral'}
              </span>
              {overdue > 0 && <Pill tone="red">{overdue} em atraso</Pill>}
              {blocked > 0 && <Pill tone="yellow">{blocked} {blocked === 1 ? 'bloqueada' : 'bloqueadas'}</Pill>}
              <span className="ml-auto text-xs text-neutral-600 dark:text-neutral-400">
                {done}/{tasks.length} concluídas
              </span>
            </button>
            {!isCollapsed && (
              <ul className="divide-y divide-neutral-100 dark:divide-carbon-800">
                {tasks.map((task) => (
                    <li key={task.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm">
                      <span
                        aria-hidden
                        className="h-8 w-1 shrink-0 rounded"
                        style={{ backgroundColor: colorForSubsystemId(props.subsystems, task.subsystem_id) }}
                      />
                      <div className="min-w-52 flex-1">
                        <button
                          type="button"
                          className="text-left font-medium hover:text-yellow-800 dark:hover:text-calango"
                          onClick={() => props.onOpen(task)}
                        >
                          {task.title}
                        </button>
                        <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                          {task.assignee_ids.map((id) => names.member(id)).join(', ') || 'Sem responsável'}
                          {task.due_at ? ` · prazo ${fmtDate(task.due_at)}` : ''}
                        </span>
                      </div>
                      <TaskBadges task={task} allTasks={props.allTasks} />
                      <TaskCounts task={task} commentCounts={props.commentCounts}
                        checklistCounts={props.checklistCounts} />
                      <SelfAssignButton task={task} currentUserId={props.currentUserId}
                        canManage={props.canManage} onSelfAssign={props.onSelfAssign} />
                      <StatusSelect task={task} canManage={props.canEditTask(task)} onMove={props.onMove} />
                    </li>
                  ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** Calendário mensal de tarefas: fração concluída/total por dia, mini-barra,
 *  pontos na cor dos subsistemas, painel "Hoje" e atalho pendentes/atrasadas. */
export function TaskCalendarView(props: TaskViewProps) {
  const names = useNames();
  const [monthOffset, setMonthOffset] = useState(0);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [shortcut, setShortcut] = useState<'hoje' | 'pendentes' | 'atrasadas'>('hoje');

  const base = new Date();
  base.setDate(1);
  base.setMonth(base.getMonth() + monthOffset);
  const year = base.getFullYear();
  const month = base.getMonth();
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  const today = new Date();
  const isTodayCell = (dayNum: number) =>
    year === today.getFullYear() && month === today.getMonth() && dayNum === today.getDate();

  const todayStats = dayTaskStats(props.tasks, today.getFullYear(), today.getMonth(), today.getDate());
  const overdue = props.tasks.filter((t) => isTaskOverdue(t));
  const pending = props.tasks.filter((t) => t.status !== 'concluido');
  const panelTasks = shortcut === 'hoje' ? todayStats.tasks
    : shortcut === 'atrasadas' ? overdue : pending;
  const selectedStats = selectedDay ? dayTaskStats(props.tasks, year, month, selectedDay) : null;

  const taskLine = (task: Task) => (
    <li key={task.id} className="flex flex-wrap items-center gap-2 border-b border-neutral-100 pb-2 last:border-0 dark:border-carbon-800">
      <SubsystemDot subsystemId={task.subsystem_id} />
      <div className="min-w-40 flex-1">
        <button type="button" className="text-left text-sm font-medium hover:text-yellow-800 dark:hover:text-calango"
          onClick={() => props.onOpen(task)}>
          {task.title}
        </button>
        <span className="block text-xs text-neutral-600 dark:text-neutral-400">
          {names.subsystem(task.subsystem_id)} · {fmtDate(task.due_at)}
          {task.assignee_ids.length ? ` · ${task.assignee_ids.map((id) => names.member(id)).join(', ')}` : ''}
        </span>
      </div>
      <TaskBadges task={task} allTasks={props.allTasks} />
      <TaskCounts task={task} commentCounts={props.commentCounts}
        checklistCounts={props.checklistCounts} />
      <SelfAssignButton task={task} currentUserId={props.currentUserId}
        canManage={props.canManage} onSelfAssign={props.onSelfAssign} />
    </li>
  );

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
      <SectionBlock
        title={fmtMonthYear(base)}
        action={(
          <>
            <button type="button" className={btnGhost} onClick={() => { setMonthOffset((m) => m - 1); setSelectedDay(null); }}>
              ← Anterior
            </button>
            <button type="button" className={btnGhost} onClick={() => { setMonthOffset((m) => m + 1); setSelectedDay(null); }}>
              Próximo →
            </button>
          </>
        )}
      >
        <div className="mb-2 flex flex-wrap gap-1.5" title="Fração concluída/total por dia do prazo; ponto na cor do subsistema.">
          <span className="inline-flex items-center gap-1 rounded-full bg-neutral-500/15 px-2 py-0.5 text-[11px] font-bold"><Flag size={11} /> Marco</span>
          <span className="inline-flex items-center gap-1 rounded-full bg-calango/20 px-2 py-0.5 text-[11px] font-bold">Hoje</span>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
          {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((d) => <span key={d} className="py-1">{d}</span>)}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {cells.map((dayNum, i) => {
            if (dayNum === null) return <div key={i} className="min-h-16 sm:min-h-20" />;
            const stats = dayTaskStats(props.tasks, year, month, dayNum);
            const colors = [...new Set(stats.tasks.map((t) =>
              colorForSubsystemId(props.subsystems, t.subsystem_id)))].slice(0, 5);
            const hasMilestone = stats.tasks.some((t) => t.is_milestone);
            return (
              <button
                key={i}
                type="button"
                onClick={() => setSelectedDay(dayNum)}
                aria-label={`Dia ${dayNum}: ${stats.done} de ${stats.total} tarefas concluídas`}
                className={`min-h-16 rounded-lg border p-1.5 text-left align-top sm:min-h-20 ${
                  isTodayCell(dayNum)
                    ? 'border-neutral-900 bg-neutral-900/5 dark:border-neutral-100 dark:bg-neutral-100/10'
                    : selectedDay === dayNum
                      ? 'border-calango-dark dark:border-calango'
                      : 'border-neutral-200 dark:border-carbon-800'
                }`}
              >
                <span className={`flex items-center gap-1 text-xs font-bold ${isTodayCell(dayNum) ? 'text-yellow-800 dark:text-calango' : ''}`}>
                  {dayNum}
                  {hasMilestone && <Flag size={11} className="text-yellow-800 dark:text-calango" />}
                </span>
                {stats.total > 0 && (
                  <>
                    <span className="mt-0.5 block text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">
                      {stats.done}/{stats.total}
                    </span>
                    <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-carbon-800">
                      <span className="block h-full bg-emerald-500" style={{ width: `${stats.ratio * 100}%` }} />
                    </span>
                    <span className="mt-1.5 flex gap-1">
                      {colors.map((c) => (
                        <span key={c} aria-hidden className="h-2 w-2 rounded-full" style={{ backgroundColor: c }} />
                      ))}
                    </span>
                  </>
                )}
              </button>
            );
          })}
        </div>
        {selectedStats && selectedDay && (
          <div className="mt-4 border-t border-neutral-100 pt-3 dark:border-carbon-800">
            <h3 className="mb-2 font-title text-xl ">
              {fmtDate(new Date(year, month, selectedDay).toISOString())}: {selectedStats.done}/{selectedStats.total} concluídas
            </h3>
            {selectedStats.tasks.length === 0
              ? <CompactEmpty title="Nenhuma tarefa com prazo neste dia" />
              : <ul className="space-y-2">{selectedStats.tasks.map(taskLine)}</ul>}
          </div>
        )}
      </SectionBlock>

      <SectionBlock
        title="Hoje"
        subtitle={`${todayStats.done}/${todayStats.total} concluídas · ${overdue.length} em atraso`}
      >
        <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Atalho de tarefas">
          {([['hoje', 'Hoje'], ['pendentes', `Pendentes (${pending.length})`], ['atrasadas', `Em atraso (${overdue.length})`]] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={shortcut === key}
              onClick={() => setShortcut(key)}
              className={`inline-flex min-h-10 items-center rounded-lg border px-2.5 py-1.5 text-xs font-bold ${
                shortcut === key
                  ? 'border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-black'
                  : 'border-neutral-300 dark:border-carbon-700'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {panelTasks.length === 0
          ? <CompactEmpty title="Pista livre." />
          : (
            <ul className="max-h-[480px] space-y-2 overflow-y-auto pr-1">
              {panelTasks.map(taskLine)}
            </ul>
          )}
      </SectionBlock>
    </div>
  );
}

const DAY_MS = 24 * 60 * 60 * 1000;
type GanttScale = 'semana' | 'mes' | 'trimestre';
const SCALE_PX_PER_DAY: Record<GanttScale, number> = { semana: 36, mes: 14, trimestre: 6 };

/** Linha do tempo/Gantt: barras agrupadas por subsistema na cor fixa,
 *  marcos destacados, linha de hoje e do próximo prazo, zoom por escala. */
export function TaskGanttView(props: TaskViewProps & { deadline: NextDeadline | null }) {
  const names = useNames();
  const [scale, setScale] = useState<GanttScale>('mes');
  const dated = props.tasks.filter((t) => t.due_at);
  const undated = props.tasks.length - dated.length;

  const { start, end } = useMemo(() => {
    const now = Date.now();
    let min = now - 7 * DAY_MS;
    let max = now + 30 * DAY_MS;
    for (const t of dated) {
      const due = new Date(t.due_at as string).getTime();
      const begin = new Date(t.starts_at ?? t.created_at).getTime();
      if (!Number.isNaN(begin)) min = Math.min(min, begin);
      if (!Number.isNaN(due)) max = Math.max(max, due);
    }
    if (props.deadline) max = Math.max(max, new Date(props.deadline.at).getTime());
    // margem de 2 dias nas pontas
    return { start: min - 2 * DAY_MS, end: max + 2 * DAY_MS };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.tasks, props.deadline]);

  const pxPerDay = SCALE_PX_PER_DAY[scale];
  const width = Math.max(640, Math.ceil(((end - start) / DAY_MS) * pxPerDay));
  const x = (iso: string) => ((new Date(iso).getTime() - start) / DAY_MS) * pxPerDay;
  const todayX = ((Date.now() - start) / DAY_MS) * pxPerDay;

  const groups = useMemo(() => {
    const ordered = [...props.subsystems].sort((a, b) => a.sort_order - b.sort_order);
    const out = ordered.map((subsystem) => ({
      subsystem: subsystem as Subsystem | null,
      tasks: dated.filter((t) => t.subsystem_id === subsystem.id),
    }));
    const general = dated.filter(
      (t) => !t.subsystem_id || !props.subsystems.some((s) => s.id === t.subsystem_id),
    );
    if (general.length) out.push({ subsystem: null, tasks: general });
    return out.filter((g) => g.tasks.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.tasks, props.subsystems]);

  // Marcas de semana no eixo.
  const ticks: { left: number; label: string }[] = [];
  for (let t = start; t <= end; t += 7 * DAY_MS) {
    ticks.push({
      left: ((t - start) / DAY_MS) * pxPerDay,
      label: fmtDayMonth(t),
    });
  }

  if (dated.length === 0) {
    return (
      <CompactEmpty
        title="Nenhuma tarefa com prazo."
      />
    );
  }
  return (
    <SectionBlock
      title="Linha do tempo"
      subtitle={undated > 0 ? `${undated} sem prazo, fora da vista.` : undefined}
      action={(
        <div className="flex overflow-hidden rounded-lg border border-neutral-300 dark:border-carbon-700" role="group" aria-label="Zoom da linha do tempo">
          {([['semana', 'Semana'], ['mes', 'Mês'], ['trimestre', 'Trimestre']] as [GanttScale, string][]).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={scale === key}
              onClick={() => setScale(key)}
              className={`min-h-10 px-3 py-1.5 text-xs font-bold ${scale === key ? 'bg-neutral-900 text-white dark:bg-neutral-100 dark:text-black' : ''}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    >
      <div className="mb-2 flex flex-wrap gap-1.5" title="Barra: início (ou criação) até o prazo, na cor do subsistema.">
        <span className="inline-flex items-center gap-1 rounded-full bg-calango/20 px-2 py-0.5 text-[11px] font-bold"><span aria-hidden className="inline-block h-2.5 w-2.5 rotate-45 bg-calango" /> Marco</span>
        <span className="inline-flex items-center gap-1 rounded-full bg-calango/20 px-2 py-0.5 text-[11px] font-bold"><span aria-hidden className="inline-block h-3 w-0.5 bg-calango" /> Hoje</span>
        {props.deadline && (
          <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2 py-0.5 text-[11px] font-bold"
            title={`${props.deadline.title}, ${fmtDate(props.deadline.at)}`}>
            <span aria-hidden className="inline-block h-3 w-0.5 bg-red-500" /> Próximo prazo
          </span>
        )}
      </div>
      <div className="overflow-x-auto pb-2">
        <div className="relative" style={{ width }}>
          <div className="relative mb-1 h-5 border-b border-neutral-200 dark:border-carbon-800">
            {ticks.map((tick) => (
              <span key={tick.left} className="absolute top-0 text-[10px] font-semibold text-neutral-600 dark:text-neutral-400" style={{ left: tick.left }}>
                {tick.label}
              </span>
            ))}
          </div>
          <div
            aria-hidden
            className="absolute bottom-0 top-5 z-10 w-0.5 bg-calango"
            style={{ left: todayX }}
            title="Hoje"
          />
          {props.deadline && (
            <div
              aria-hidden
              className="absolute bottom-0 top-5 z-10 w-0.5 bg-red-500"
              style={{ left: x(props.deadline.at) }}
              title={`Prazo: ${props.deadline.title}`}
            />
          )}
          {groups.map(({ subsystem, tasks }) => (
            <div key={subsystem?.id ?? 'geral'} className="mb-3">
              <p className="mb-1 flex items-center gap-2 text-xs font-bold uppercase tracking-widest"
                style={{ color: subsystemColor(subsystem) }}>
                <SubsystemDot subsystemId={subsystem?.id} />
                {subsystem?.name ?? 'Geral'}
              </p>
              <ul className="space-y-1">
                {tasks.map((task) => {
                    const beginIso = task.starts_at ?? task.created_at;
                    const left = Math.max(0, x(beginIso));
                    const barWidth = Math.max(10, x(task.due_at as string) - left);
                    const color = colorForSubsystemId(props.subsystems, task.subsystem_id);
                    const overdueTask = isTaskOverdue(task);
                    return (
                      <li key={task.id} className="relative h-7">
                        {task.is_milestone ? (
                          <button
                            type="button"
                            title={`${task.title}: marco em ${fmtDate(task.due_at)}`}
                            onClick={() => props.onOpen(task)}
                            className="absolute top-1/2 z-20 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rotate-45 border-2 border-black bg-calango"
                            style={{ left: x(task.due_at as string) }}
                          />
                        ) : (
                          <button
                            type="button"
                            title={`${task.title}: ${names.subsystem(task.subsystem_id)} · até ${fmtDate(task.due_at)}${overdueTask ? ' · EM ATRASO' : ''}`}
                            onClick={() => props.onOpen(task)}
                            className={`absolute top-1/2 flex h-5 -translate-y-1/2 items-center overflow-hidden rounded px-1.5 text-left text-[10px] font-bold ${
                              task.status === 'concluido' ? 'opacity-45' : ''
                            } ${overdueTask ? 'ring-2 ring-red-500' : ''}`}
                            style={{ left, width: barWidth, backgroundColor: color, color: readableTextOn(color) }}
                          >
                            <span className="truncate">{task.title}</span>
                          </button>
                        )}
                        <span
                          className="absolute top-1/2 -translate-y-1/2 whitespace-nowrap text-[11px] text-neutral-600 dark:text-neutral-400"
                          style={{ left: (task.is_milestone ? x(task.due_at as string) + 12 : left + barWidth + 6) }}
                        >
                          {task.is_milestone ? `${task.title} · ` : ''}{fmtDate(task.due_at)}
                          {overdueTask ? ' · em atraso' : ''}
                        </span>
                      </li>
                    );
                  })}
              </ul>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {props.subsystems.map((s) => <SubsystemChip key={s.id} subsystemId={s.id} />)}
      </div>
    </SectionBlock>
  );
}
