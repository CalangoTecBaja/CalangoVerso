// Cronogramas micro e macro (C1 a C5, revisão 2026-12-27): lógica
// pura das três escalas com um cadastro só. Macro é o protótipo,
// micro é o projeto, tarefa é o trabalho. Nada aqui inventa prazo,
// responsável ou duração: buraco de cadastro aparece declarado como
// fora do cálculo, nunca como zero nem como no prazo.

import { dependencyState, isTaskOverdue } from './schedule';
import type {
  Competition, CompetitionEntry, Idea, Project, ProjectBaseline,
  Prototype, PurchaseRequest, ScheduleSettings, SubsystemWipLimit,
  Task,
} from './types';

const DAY_MS = 24 * 60 * 60 * 1000;

export function civilDay(value?: string | null): string | null {
  if (!value) return null;
  const day = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

function dayTime(value?: string | null): number | null {
  const day = civilDay(value);
  if (!day) return null;
  const t = Date.parse(`${day}T12:00:00Z`);
  return Number.isNaN(t) ? null : t;
}

/** Dias civis de a até b (b menos a). Null sem as duas datas. */
export function daysBetween(a?: string | null, b?: string | null): number | null {
  const ta = dayTime(a); const tb = dayTime(b);
  if (ta === null || tb === null) return null;
  return Math.round((tb - ta) / DAY_MS);
}

// ---------------------------------------------------------------------------
// C1: passos do template do RIC viram tarefas rascunho
// ---------------------------------------------------------------------------

/** Um passo por linha, sem numeração nem marcador. Linha vazia fora.
 *  O texto é o da ideia: nada é reescrito nem completado. */
export function parseActionSteps(actionSteps?: string | null): string[] {
  if (!actionSteps) return [];
  return actionSteps
    .split(/\r?\n/)
    .map((line) => line
      .replace(/^\s*(?:[-*•]|\d+\s*[.)-])\s*/, '')
      .trim())
    .filter((line) => line.length > 0)
    .map((line) => line.slice(0, 280));
}

/** Nome do projeto nascido da ideia: número do RIC na frente, para a
 *  origem ficar visível em Projetos sem abrir a ideia. */
export function ricProjectName(
  idea: Pick<Idea, 'ric_number' | 'title'>,
): string {
  return idea.ric_number
    ? `RIC nº ${idea.ric_number}: ${idea.title}`
    : `RIC: ${idea.title}`;
}

// ---------------------------------------------------------------------------
// Micro: barra e progresso ponderado do projeto
// ---------------------------------------------------------------------------

export interface ProjectBar {
  start: string | null;
  end: string | null;
  /** De onde vieram as pontas, declarado na tela. */
  source: 'tarefas' | 'projeto' | 'sem_datas';
  datedTasks: number;
  totalTasks: number;
}

/** Barra do projeto: do menor início ao maior prazo das tarefas
 *  datadas; sem tarefa datada, as datas do projeto; sem nada,
 *  sem_datas declarado. */
export function projectBar(
  project: Pick<Project, 'id' | 'starts_at' | 'ends_at'>,
  tasks: Task[],
): ProjectBar {
  const own = tasks.filter((t) => t.project_id === project.id);
  const starts = own.map((t) => civilDay(t.starts_at)).filter(Boolean) as string[];
  const ends = own.map((t) => civilDay(t.due_at)).filter(Boolean) as string[];
  const datedTasks = own.filter((t) => t.starts_at || t.due_at).length;
  if (starts.length || ends.length) {
    return {
      start: starts.length ? starts.sort()[0] : ends.sort()[0],
      end: ends.length ? ends.sort()[ends.length - 1] : starts.sort()[starts.length - 1],
      source: 'tarefas', datedTasks, totalTasks: own.length,
    };
  }
  const start = civilDay(project.starts_at);
  const end = civilDay(project.ends_at);
  if (start || end) {
    return {
      start: start ?? end, end: end ?? start,
      source: 'projeto', datedTasks, totalTasks: own.length,
    };
  }
  return {
    start: null, end: null, source: 'sem_datas',
    datedTasks, totalTasks: own.length,
  };
}

export interface WeightedProgress {
  /** 0 a 1, ponderado pela duração cadastrada. */
  ratio: number;
  done: number;
  total: number;
  /** Tarefas com início e prazo: são as que pesam por duração. */
  datedTasks: number;
}

/** Progresso ponderado pela duração: tarefa com início e prazo pesa
 *  os dias dela (mínimo 1); sem as duas datas pesa 1, declarado pelo
 *  datedTasks. Nove fáceis feitas e a difícil aberta não viram 90%. */
export function weightedProgress(
  projectId: string, tasks: Task[],
): WeightedProgress {
  const own = tasks.filter((t) => t.project_id === projectId);
  let totalWeight = 0; let doneWeight = 0; let datedTasks = 0;
  for (const task of own) {
    const span = daysBetween(task.starts_at, task.due_at);
    const weight = span !== null ? Math.max(1, span + 1) : 1;
    if (span !== null) datedTasks += 1;
    totalWeight += weight;
    if (task.status === 'concluido') doneWeight += weight;
  }
  return {
    ratio: totalWeight ? doneWeight / totalWeight : 0,
    done: own.filter((t) => t.status === 'concluido').length,
    total: own.length,
    datedTasks,
  };
}

// ---------------------------------------------------------------------------
// C2: macro do protótipo
// ---------------------------------------------------------------------------

/** Catálogo padrão da escada de integração (semeado na 0061, editável
 *  pela Capitania). A ordem é a da integração física do carro. */
export const DEFAULT_INTEGRATION_MILESTONES = [
  { key: 'projeto_congelado', label: 'Projeto congelado' },
  { key: 'estrutura_pronta', label: 'Estrutura pronta' },
  { key: 'carro_montado', label: 'Carro montado' },
  { key: 'carro_andando', label: 'Carro andando' },
  { key: 'testes', label: 'Testes' },
  { key: 'caixa_fechada', label: 'Caixa fechada' },
] as const;

/** Competição futura ligada ao protótipo mais próxima: é a sugestão
 *  de data alvo. Sugestão não grava nada: a pessoa confirma. */
export function suggestedTargetCompetition(
  prototypeId: string,
  competitions: Competition[],
  entries: CompetitionEntry[],
  now: number = Date.now(),
): Competition | null {
  const linked = new Set(entries
    .filter((e) => e.prototype_id === prototypeId)
    .map((e) => e.competition_id));
  const future = competitions
    .filter((c) => linked.has(c.id) && c.starts_at
      && new Date(c.starts_at).getTime() >= now - DAY_MS)
    .sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at)));
  return future[0] ?? null;
}

export interface MacroFront {
  project: Project;
  bar: ProjectBar;
  progress: WeightedProgress;
  overdue: number;
  blocked: number;
  late: boolean;
}

export interface MacroSummary {
  prototype: Prototype;
  targetDate: string | null;
  targetSource: 'competicao' | 'manual' | null;
  /** Dias de hoje até a data alvo. Negativo: já passou. */
  daysToTarget: number | null;
  fronts: MacroFront[];
  /** Marcos de integração: tarefas marco com chave do catálogo nas
   *  frentes do protótipo, na ordem da data. */
  integrationMilestones: Task[];
  nextMilestone: Task | null;
  milestonesOnTime: number;
  milestonesTotal: number;
  lateFronts: number;
  /** Fim do trabalho aberto datado: maior prazo entre tarefas abertas
   *  das frentes. Sem tarefa datada aberta, null declarado. */
  openWorkEnd: string | null;
  /** Folga do fim do trabalho aberto contra a data alvo, em dias.
   *  Positivo: termina antes. Negativo: passa da data alvo. */
  slackDays: number | null;
  undatedFronts: number;
}

/** Macro montado dos micros, sem digitar duas vezes: frentes são os
 *  projetos ligados ao protótipo e não arquivados. */
export function macroSummary(input: {
  prototype: Prototype;
  projects: Project[];
  tasks: Task[];
  now?: number;
}): MacroSummary {
  const now = input.now ?? Date.now();
  const fronts = input.projects
    .filter((p) => p.prototype_id === input.prototype.id
      && p.status !== 'Arquivado')
    .map((project) => {
      const own = input.tasks.filter((t) => t.project_id === project.id);
      const overdue = own.filter((t) => isTaskOverdue(t, now)).length;
      const blocked = own.filter((t) => t.status !== 'concluido'
        && dependencyState(t, input.tasks).blocked).length;
      return {
        project,
        bar: projectBar(project, input.tasks),
        progress: weightedProgress(project.id, input.tasks),
        overdue,
        blocked,
        late: overdue > 0,
      };
    })
    .sort((a, b) => (a.bar.start ?? '9999').localeCompare(b.bar.start ?? '9999')
      || a.project.name.localeCompare(b.project.name));
  const frontIds = new Set(fronts.map((f) => f.project.id));
  const integrationMilestones = input.tasks
    .filter((t) => t.is_milestone && t.integration_key
      && t.project_id && frontIds.has(t.project_id))
    .sort((a, b) => String(a.due_at ?? '').localeCompare(String(b.due_at ?? '')));
  const openMilestones = integrationMilestones
    .filter((t) => t.status !== 'concluido');
  const targetDate = civilDay(input.prototype.target_date);
  const openEnds = input.tasks
    .filter((t) => t.project_id && frontIds.has(t.project_id)
      && t.status !== 'concluido' && t.due_at)
    .map((t) => civilDay(t.due_at) as string)
    .sort();
  const openWorkEnd = openEnds.length ? openEnds[openEnds.length - 1] : null;
  const today = new Date(now).toISOString().slice(0, 10);
  return {
    prototype: input.prototype,
    targetDate,
    targetSource: input.prototype.target_source ?? null,
    daysToTarget: targetDate ? daysBetween(today, targetDate) : null,
    fronts,
    integrationMilestones,
    nextMilestone: openMilestones[0] ?? null,
    milestonesOnTime: integrationMilestones.filter(
      (t) => t.status === 'concluido' || !isTaskOverdue(t, now)).length,
    milestonesTotal: integrationMilestones.length,
    lateFronts: fronts.filter((f) => f.late).length,
    openWorkEnd,
    slackDays: targetDate && openWorkEnd
      ? daysBetween(openWorkEnd, targetDate) : null,
    undatedFronts: fronts.filter((f) => f.bar.source === 'sem_datas').length,
  };
}

// ---------------------------------------------------------------------------
// C3: linha de base e escorregamento
// ---------------------------------------------------------------------------

/** Quem guarda linha de base (decisão 6): frente do macro (projeto
 *  ligado a protótipo) ou projeto nascido do RIC. Projeto menor de
 *  subsistema sem protótipo não é burocratizado. */
export function baselineExpected(
  project: Pick<Project, 'id' | 'prototype_id'>,
  ideas: Pick<Idea, 'project_id'>[],
): boolean {
  return Boolean(project.prototype_id)
    || ideas.some((idea) => idea.project_id === project.id);
}

/** Foto do plano para gravar: prazos do projeto e das tarefas dele. */
export function baselineSnapshot(
  project: Project, tasks: Task[],
): ProjectBaseline['snapshot'] {
  return {
    project: {
      starts_at: civilDay(project.starts_at),
      ends_at: civilDay(project.ends_at),
    },
    tasks: tasks
      .filter((t) => t.project_id === project.id)
      .map((t) => ({
        id: t.id, title: t.title,
        starts_at: civilDay(t.starts_at),
        due_at: civilDay(t.due_at),
        is_milestone: t.is_milestone,
      })),
  };
}

export type BaselineReading = 'adiantado' | 'no_ritmo' | 'atrasado' | 'sem_base';

export interface BaselineStatus {
  reading: BaselineReading;
  /** Maior escorregamento de prazo contra a foto, em dias. Positivo:
   *  prazo empurrado para depois. Null sem comparação possível. */
  slipDays: number | null;
  slippedTasks: { id: string; title: string; days: number }[];
  /** Avanço esperado pelo tempo entre início e prazo da foto. */
  expectedRatio: number | null;
  progressRatio: number;
}

/** Leitura simples contra a foto mais recente: escorregamento manda;
 *  sem escorregamento, avanço ponderado contra o tempo decorrido. */
export function baselineStatus(input: {
  baseline: ProjectBaseline | null;
  project: Project;
  tasks: Task[];
  now?: number;
}): BaselineStatus {
  const progress = weightedProgress(input.project.id, input.tasks);
  if (!input.baseline) {
    return {
      reading: 'sem_base', slipDays: null, slippedTasks: [],
      expectedRatio: null, progressRatio: progress.ratio,
    };
  }
  const currentById = new Map(input.tasks.map((t) => [t.id, t]));
  const slippedTasks: BaselineStatus['slippedTasks'] = [];
  for (const frozen of input.baseline.snapshot.tasks) {
    const current = currentById.get(frozen.id);
    if (!current || !frozen.due_at) continue;
    const days = daysBetween(frozen.due_at, current.due_at);
    if (days !== null && days !== 0) {
      slippedTasks.push({ id: frozen.id, title: current.title, days });
    }
  }
  const projectSlip = daysBetween(
    input.baseline.snapshot.project.ends_at, input.project.ends_at);
  const slips = [
    ...slippedTasks.map((t) => t.days),
    ...(projectSlip !== null && projectSlip !== 0 ? [projectSlip] : []),
  ];
  const slipDays = slips.length ? Math.max(...slips) : 0;
  const start = input.baseline.snapshot.project.starts_at;
  const end = input.baseline.snapshot.project.ends_at;
  const span = daysBetween(start, end);
  const elapsed = daysBetween(
    start, new Date(input.now ?? Date.now()).toISOString().slice(0, 10));
  const expectedRatio = span !== null && span > 0 && elapsed !== null
    ? Math.min(1, Math.max(0, elapsed / span)) : null;
  const reading: BaselineReading = slipDays > 0
    ? 'atrasado'
    : expectedRatio !== null && progress.ratio + 0.1 < expectedRatio
      ? 'atrasado'
      : expectedRatio !== null && progress.ratio > expectedRatio + 0.1
        ? 'adiantado'
        : 'no_ritmo';
  return {
    reading, slipDays, slippedTasks,
    expectedRatio, progressRatio: progress.ratio,
  };
}

export const BASELINE_READING_LABELS: Record<BaselineReading, string> = {
  adiantado: 'Adiantado',
  no_ritmo: 'No ritmo',
  atrasado: 'Atrasado',
  sem_base: 'Sem linha de base',
};

// ---------------------------------------------------------------------------
// C4: cadência semanal, WIP e capacidade
// ---------------------------------------------------------------------------

/** Padrão conservador de em andamento por subsistema, sem linha de
 *  configuração. Aviso sem trava, sempre. */
export const DEFAULT_SUBSYSTEM_WIP_LIMIT = 6;
export const DEFAULT_PERSON_WIP_LIMIT = 3;
export const DEFAULT_WEEK_START_DAY = 1; // segunda

export interface WeekWindow { start: string; end: string }

/** Semana do ciclo da reunião: começa no dia de virada configurado
 *  (0 domingo a 6 sábado) e dura sete dias civis. */
export function weekWindow(
  now: number = Date.now(),
  weekStartDay: number = DEFAULT_WEEK_START_DAY,
): WeekWindow {
  const today = new Date(now);
  const civil = new Date(Date.UTC(
    today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const diff = (civil.getUTCDay() - weekStartDay + 7) % 7;
  const start = new Date(civil.getTime() - diff * DAY_MS);
  const end = new Date(start.getTime() + 6 * DAY_MS);
  return {
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10),
  };
}

export function scheduleConfig(
  settings: ScheduleSettings[],
): { weekStartDay: number; personWipLimit: number } {
  const row = settings[0];
  return {
    weekStartDay: row && row.week_start_day >= 0 && row.week_start_day <= 6
      ? row.week_start_day : DEFAULT_WEEK_START_DAY,
    personWipLimit: row && row.person_wip_limit > 0
      ? row.person_wip_limit : DEFAULT_PERSON_WIP_LIMIT,
  };
}

export function subsystemWipLimit(
  subsystemId: string | null | undefined,
  limits: SubsystemWipLimit[],
): number {
  const row = limits.find((l) => l.subsystem_id === subsystemId);
  return row && row.wip_limit > 0 ? row.wip_limit : DEFAULT_SUBSYSTEM_WIP_LIMIT;
}

export interface WeekSummary {
  window: WeekWindow;
  /** Compromisso escolhido para esta semana, ainda aberto. */
  committed: Task[];
  /** Bloqueadas abertas: topo da conversa da reunião. */
  blocked: Task[];
  /** Prazo dentro da semana, abertas, fora do compromisso. */
  dueThisWeek: Task[];
  /** Concluídas dentro da semana. */
  doneThisWeek: Task[];
  /** Em andamento por subsistema contra o limite. */
  wip: { subsystemId: string | null; doing: number; limit: number; over: boolean }[];
  /** Capacidade simples por pessoa: abertas, em andamento e vencendo
   *  na semana. Sem alocação percentual. */
  capacity: {
    memberId: string; open: number; doing: number;
    dueThisWeek: number; overPersonLimit: boolean;
  }[];
}

export function weekSummary(input: {
  tasks: Task[];
  settings: ScheduleSettings[];
  wipLimits: SubsystemWipLimit[];
  now?: number;
}): WeekSummary {
  const now = input.now ?? Date.now();
  const config = scheduleConfig(input.settings);
  const window = weekWindow(now, config.weekStartDay);
  const inWeek = (value?: string | null) => {
    const day = civilDay(value);
    return Boolean(day && day >= window.start && day <= window.end);
  };
  const open = input.tasks.filter((t) => t.status !== 'concluido');
  const committed = open.filter(
    (t) => civilDay(t.committed_week_start) === window.start);
  const blocked = open.filter(
    (t) => dependencyState(t, input.tasks).blocked);
  const dueThisWeek = open.filter((t) => inWeek(t.due_at)
    && civilDay(t.committed_week_start) !== window.start);
  const doneThisWeek = input.tasks.filter(
    (t) => t.status === 'concluido' && inWeek(t.completed_at));
  const doingBySubsystem = new Map<string | null, number>();
  for (const task of open.filter((t) => t.status === 'em_andamento')) {
    const key = task.subsystem_id ?? null;
    doingBySubsystem.set(key, (doingBySubsystem.get(key) ?? 0) + 1);
  }
  const wip = [...doingBySubsystem.entries()].map(([subsystemId, doing]) => {
    const limit = subsystemWipLimit(subsystemId, input.wipLimits);
    return { subsystemId, doing, limit, over: doing > limit };
  }).sort((a, b) => b.doing - a.doing);
  const byPerson = new Map<string, WeekSummary['capacity'][number]>();
  for (const task of open) {
    for (const memberId of task.assignee_ids) {
      const row = byPerson.get(memberId) ?? {
        memberId, open: 0, doing: 0, dueThisWeek: 0,
        overPersonLimit: false,
      };
      row.open += 1;
      if (task.status === 'em_andamento') row.doing += 1;
      if (inWeek(task.due_at)) row.dueThisWeek += 1;
      byPerson.set(memberId, row);
    }
  }
  const capacity = [...byPerson.values()]
    .map((row) => ({
      ...row, overPersonLimit: row.doing > config.personWipLimit,
    }))
    .sort((a, b) => b.dueThisWeek - a.dueThisWeek || b.open - a.open);
  return { window, committed, blocked, dueThisWeek, doneThisWeek, wip, capacity };
}

// ---------------------------------------------------------------------------
// C5: compra com data e risco declarado
// ---------------------------------------------------------------------------

export interface PurchaseRisk {
  /** Entrega prevista depois da necessidade ou do prazo ligado. */
  late: boolean;
  daysLate: number | null;
  /** Sem data de necessidade ou de entrega: fora do cálculo. */
  undated: boolean;
  referenceDate: string | null;
  referenceLabel: string | null;
}

/** Risco da compra: entrega prevista contra a data de necessidade e,
 *  havendo tarefa ou projeto ligado com prazo, contra o menor deles.
 *  Compra recebida, rejeitada ou cancelada não é risco. */
export function purchaseRisk(
  purchase: PurchaseRequest,
  tasks: Task[],
  projects: Project[],
): PurchaseRisk {
  const closed = ['recebida', 'rejeitada', 'cancelada'].includes(purchase.status);
  const expected = civilDay(purchase.expected_delivery_at);
  const needed = civilDay(purchase.needed_by);
  const linkedTask = purchase.task_id
    ? tasks.find((t) => t.id === purchase.task_id) : undefined;
  const linkedProject = purchase.project_id
    ? projects.find((p) => p.id === purchase.project_id) : undefined;
  const references: { date: string; label: string }[] = [];
  if (needed) references.push({ date: needed, label: 'data de necessidade' });
  const taskDue = civilDay(linkedTask?.due_at);
  if (taskDue) {
    references.push({
      date: taskDue,
      label: linkedTask?.is_milestone
        ? `marco ${linkedTask.title}` : `tarefa ${linkedTask?.title}`,
    });
  }
  const projectEnd = civilDay(linkedProject?.ends_at);
  if (projectEnd) {
    references.push({ date: projectEnd, label: `prazo do projeto ${linkedProject?.name}` });
  }
  references.sort((a, b) => a.date.localeCompare(b.date));
  const reference = references[0] ?? null;
  if (closed || !expected || !reference) {
    return {
      late: false, daysLate: null,
      undated: !closed && (!expected || !needed),
      referenceDate: reference?.date ?? null,
      referenceLabel: reference?.label ?? null,
    };
  }
  const daysLate = daysBetween(reference.date, expected);
  return {
    late: (daysLate ?? 0) > 0,
    daysLate,
    undated: !needed,
    referenceDate: reference.date,
    referenceLabel: reference.label,
  };
}
