import { civilDateOf, civilToday } from './format';
import type { CalendarEvent, Competition, Prototype, PurchaseRequest, Subsystem, Task } from './types';

// Lógica derivada do cronograma (ideias incorporadas em 2026-12-23 do
// Cronograma Pré-Teste Baja, sem importar tarefas nem nomes reais dele).
// Tudo aqui é função pura sobre os registros: atraso, bloqueio por
// dependência, progresso e totais NUNCA são status digitado à mão.

// Cor fixa por subsistema. As 5 primeiras vêm do cronograma observado
// (Powertrain laranja, Suspensão azul, Freio rosa/vermelho, Eletrônica
// ciano, Estrutura verde; "Geral" amarelo). Cálculo Estrutural (roxo,
// herdado da antiga Ergonomia na correção de 2026-12-24) e Gestão
// (amarelo, a cor da equipe/geral) são os 2 extras dos 7 subsistemas do
// Calangoverso — decisão documentada no README. A cor cadastrada no
// subsistema (campo `color`, editável) vence o padrão do slug.
export const SUBSYSTEM_COLORS: Record<string, string> = {
  powertrain: '#F97316',
  'suspensao-direcao': '#3B82F6',
  freios: '#EC4899',
  eletronica: '#06B6D4',
  estrutura: '#22C55E',
  'calculo-estrutural': '#A855F7',
  // Alias pré-migration 0027: banco ainda com slug antigo mantém o roxo.
  ergonomia: '#A855F7',
  gestao: '#FFCC00',
};

/** Cor de itens sem subsistema ("Geral"), como no cronograma. */
export const GENERAL_COLOR = '#FFCC00';

const HEX = /^#[0-9a-fA-F]{6}$/;

export function subsystemColor(subsystem?: Pick<Subsystem, 'slug' | 'color'> | null): string {
  if (!subsystem) return GENERAL_COLOR;
  if (subsystem.color && HEX.test(subsystem.color)) return subsystem.color;
  return SUBSYSTEM_COLORS[subsystem.slug] ?? GENERAL_COLOR;
}

export function colorForSubsystemId(subsystems: Subsystem[], id?: string | null): string {
  return subsystemColor(subsystems.find((s) => s.id === id) ?? null);
}

/** Texto legível (preto ou branco, o de maior contraste WCAG) sobre uma
 *  cor de fundo qualquer — a cor do subsistema é editável, então texto
 *  preto fixo sobre cor escura cadastrada ficaria ilegível (chip do
 *  calendário, barra do Gantt). Cor inválida cai no preto. */
export function readableTextOn(background: string): '#000000' | '#FFFFFF' {
  if (!HEX.test(background)) return '#000000';
  const luminance = [1, 3, 5]
    .map((i) => parseInt(background.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const withBlack = (luminance + 0.05) / 0.05;
  const withWhite = 1.05 / (luminance + 0.05);
  return withWhite > withBlack ? '#FFFFFF' : '#000000';
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * Definição única de atrasada (C1): tarefa não concluída cujo dia civil
 * do prazo, em America/Bahia, já passou. Prazo de hoje não é atraso,
 * qualquer que seja a hora gravada; o atraso começa no dia civil
 * seguinte. Não existe status manual de atraso; concluir tira do
 * atraso. Dashboard, mascote, Minhas atividades e indicadores usam
 * esta função, nunca uma conta própria.
 */
export function isTaskOverdue(task: Pick<Task, 'status' | 'due_at'>, now = Date.now()): boolean {
  if (task.status === 'concluido' || !task.due_at) return false;
  const dueDay = civilDateOf(task.due_at);
  return dueDay !== null && dueDay < civilToday(new Date(now));
}

export interface DependencyState {
  /** true quando alguma dependência ainda não está concluída. */
  blocked: boolean;
  /** Dependências pendentes (ainda não concluídas ou removidas). */
  pending: Task[];
  /** Ids de dependências que não existem mais. */
  missingIds: string[];
  total: number;
}

/** Estado liberado/bloqueado derivado das dependências. Marco concluído
 *  libera os dependentes porque a dependência passa a estar concluída. */
export function dependencyState(task: Task, allTasks: Task[]): DependencyState {
  const ids = task.depends_on_ids ?? [];
  if (ids.length === 0) return { blocked: false, pending: [], missingIds: [], total: 0 };
  const byId = new Map(allTasks.map((t) => [t.id, t]));
  const pending: Task[] = [];
  const missingIds: string[] = [];
  for (const id of ids) {
    const dep = byId.get(id);
    if (!dep) missingIds.push(id);
    else if (dep.status !== 'concluido') pending.push(dep);
  }
  return {
    blocked: pending.length > 0 || missingIds.length > 0,
    pending,
    missingIds,
    total: ids.length,
  };
}

/**
 * Definição única de bloqueada (C1): tarefa não concluída com
 * dependência pendente ou removida (derivado) OU com status manual
 * 'bloqueado'. O motivo acompanha para não fingir que os dois são a
 * mesma coisa. Tarefa concluída nunca está bloqueada. Dashboard,
 * mascote, Minhas atividades e indicadores usam esta função; contar
 * só dependência em alguma tela fazia o número mudar ao clicar.
 */
export function taskBlockReason(task: Task, allTasks: Task[]): string | null {
  if (task.status === 'concluido') return null;
  const dep = dependencyState(task, allTasks);
  if (dep.blocked) {
    const waiting = dep.pending.map((t) => t.title);
    if (dep.missingIds.length) waiting.push('dependência removida');
    return `aguardando: ${waiting.join('; ')}`;
  }
  if (task.status === 'bloqueado') return 'status Bloqueado registrado na tarefa';
  return null;
}

export function isTaskBlocked(task: Task, allTasks: Task[]): boolean {
  return taskBlockReason(task, allTasks) !== null;
}

/** Conjunto de bloqueadas numa passada só, pela mesma definição única.
 *  Para quem conta muitas tarefas sem remontar o mapa por tarefa. */
export function blockedTaskIds(allTasks: Task[]): ReadonlySet<string> {
  const byId = new Map(allTasks.map((t) => [t.id, t]));
  const blocked = new Set<string>();
  for (const task of allTasks) {
    if (task.status === 'concluido') continue;
    const waiting = (task.depends_on_ids ?? []).some((id) => {
      const dep = byId.get(id);
      return !dep || dep.status !== 'concluido';
    });
    if (waiting || task.status === 'bloqueado') blocked.add(task.id);
  }
  return blocked;
}

/** Regra de conclusão: tarefa bloqueada por dependência NÃO pode ser
 *  concluída (UI impede e a migration 0006 repete a regra no banco). */
export function canCompleteTask(task: Task, allTasks: Task[]): boolean {
  return !dependencyState(task, allTasks).blocked;
}

/** Impede ciclo ao editar dependências: `candidateId` já depende (direta ou
 *  indiretamente) de `taskId`? */
export function wouldCreateCycle(taskId: string, candidateId: string, allTasks: Task[]): boolean {
  if (taskId === candidateId) return true;
  const byId = new Map(allTasks.map((t) => [t.id, t]));
  const seen = new Set<string>();
  const stack = [candidateId];
  while (stack.length) {
    const id = stack.pop() as string;
    if (id === taskId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const dep of byId.get(id)?.depends_on_ids ?? []) stack.push(dep);
  }
  return false;
}

export interface SubsystemProgress {
  subsystem: Subsystem;
  total: number;
  done: number;
  overdue: number;
  blocked: number;
  /** done/total (0 quando não há tarefas). */
  ratio: number;
}

export function subsystemProgress(
  subsystems: Subsystem[], tasks: Task[], now = Date.now(),
): SubsystemProgress[] {
  const blockedIds = blockedTaskIds(tasks);
  const counts = new Map<string, { total: number; done: number; overdue: number; blocked: number }>();
  for (const task of tasks) {
    if (!task.subsystem_id) continue;
    const row = counts.get(task.subsystem_id) ?? { total: 0, done: 0, overdue: 0, blocked: 0 };
    row.total += 1;
    if (task.status === 'concluido') row.done += 1;
    if (isTaskOverdue(task, now)) row.overdue += 1;
    if (blockedIds.has(task.id)) row.blocked += 1;
    counts.set(task.subsystem_id, row);
  }
  return [...subsystems]
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((subsystem) => {
      const row = counts.get(subsystem.id) ?? { total: 0, done: 0, overdue: 0, blocked: 0 };
      return { subsystem, ...row, ratio: row.total ? row.done / row.total : 0 };
    });
}

export interface NextDeadline {
  kind: 'marco' | 'competicao';
  title: string;
  at: string;
  /** Dias inteiros até a data (0 = hoje, negativo = passou). */
  days: number;
  task?: Task;
  competition?: Competition;
}

/** Próximo marco/competição derivado dos registros (marco = tarefa com
 *  is_milestone aberta e prazo futuro; competição com starts_at futuro).
 *  Vence o que estiver mais perto. Nada de data fixa no código. */
export function nextDeadline(
  tasks: Task[], competitions: Competition[], now = Date.now(),
): NextDeadline | null {
  const candidates: NextDeadline[] = [];
  for (const task of tasks) {
    if (!task.is_milestone || task.status === 'concluido' || !task.due_at) continue;
    const at = new Date(task.due_at).getTime();
    if (Number.isNaN(at) || at < now - DAY) continue;
    candidates.push({
      kind: 'marco', title: task.title, at: task.due_at,
      days: Math.ceil((at - now) / DAY), task,
    });
  }
  for (const competition of competitions) {
    if (!competition.starts_at) continue;
    const at = new Date(competition.starts_at).getTime();
    if (Number.isNaN(at) || at < now - DAY) continue;
    candidates.push({
      kind: 'competicao', title: competition.name, at: competition.starts_at,
      days: Math.ceil((at - now) / DAY), competition,
    });
  }
  candidates.sort((a, b) => a.at.localeCompare(b.at));
  return candidates[0] ?? null;
}

export interface PurchaseGroup {
  subsystem: Subsystem | null;
  color: string;
  items: PurchaseRequest[];
  /** Soma estimada do grupo, excluindo rejeitadas e canceladas. */
  total: number;
}

/** Compras agrupadas por subsistema com total estimado derivado.
 *  Rejeitadas ficam visíveis no grupo, mas fora do total. */
export function purchaseGroups(
  purchases: PurchaseRequest[], subsystems: Subsystem[],
): { groups: PurchaseGroup[]; grandTotal: number } {
  const byKey = new Map<string, PurchaseGroup>();
  const ordered = [...subsystems].sort((a, b) => a.sort_order - b.sort_order);
  for (const subsystem of ordered) {
    byKey.set(subsystem.id, { subsystem, color: subsystemColor(subsystem), items: [], total: 0 });
  }
  byKey.set('', { subsystem: null, color: GENERAL_COLOR, items: [], total: 0 });
  for (const purchase of purchases) {
    const group = byKey.get(purchase.subsystem_id ?? '') ?? byKey.get('') as PurchaseGroup;
    group.items.push(purchase);
    // Rascunho em revisão ainda não é pedido: fora do total.
    if (purchase.status !== 'rejeitada' && purchase.status !== 'cancelada' && purchase.status !== 'rascunho') group.total += Number(purchase.estimated_value ?? 0);
  }
  const groups = [...byKey.values()].filter((g) => g.items.length > 0);
  return { groups, grandTotal: groups.reduce((sum, g) => sum + g.total, 0) };
}

/** Fração concluída/total das tarefas com prazo num dia (calendário). */
export function dayTaskStats(tasks: Task[], year: number, month: number, dayNum: number) {
  const ofDay = tasks.filter((t) => {
    if (!t.due_at) return false;
    const d = new Date(t.due_at);
    return d.getFullYear() === year && d.getMonth() === month && d.getDate() === dayNum;
  });
  const done = ofDay.filter((t) => t.status === 'concluido').length;
  return { tasks: ofDay, done, total: ofDay.length, ratio: ofDay.length ? done / ofDay.length : 0 };
}

export type CalendarItemKind = 'evento' | 'tarefa' | 'marco' | 'aniversario';

export interface CalendarItem {
  kind: CalendarItemKind;
  id: string;
  title: string;
  /** Instante do item (starts_at do evento / due_at da tarefa ou marco). */
  at: string;
  subsystem_id?: string | null;
  /** Categoria do evento ou status da tarefa, para o rótulo na tela. */
  detail?: string;
  location?: string;
  description?: string;
  /** Destino ao clicar: tarefa/marco abrem o detalhe em Projetos. */
  href: string;
}

/**
 * Calendário único (R1, Início › Calendário): eventos + tarefas com prazo
 * + marcos, derivados dos registros existentes — nenhuma fonte de dados
 * nova nem duplicada. Marco é a tarefa com is_milestone e aparece UMA vez,
 * como marco (não também como tarefa). Tarefa sem prazo ou com data
 * inválida fica fora (prazo não é inventado). `includeTasks=false` esconde
 * tarefas/marcos de quem não tem projects.view, sem vazar título.
 * A visão calendário de Projetos continua sendo a visão de tarefas.
 */
export function calendarItems(
  events: CalendarEvent[],
  tasks: Task[],
  options: { includeTasks?: boolean; prototypes?: Prototype[] } = {},
): CalendarItem[] {
  const items: CalendarItem[] = [];
  for (const event of events) {
    if (Number.isNaN(new Date(event.starts_at).getTime())) continue;
    items.push({
      kind: 'evento',
      id: event.id,
      title: event.title,
      at: event.starts_at,
      subsystem_id: event.subsystem_id,
      detail: event.category,
      location: event.location,
      description: event.description,
      href: '/inicio?aba=calendario',
    });
  }
  if (options.includeTasks !== false) {
    for (const task of tasks) {
      if (!task.due_at || Number.isNaN(new Date(task.due_at).getTime())) continue;
      items.push({
        kind: task.is_milestone ? 'marco' : 'tarefa',
        id: task.id,
        title: task.title,
        at: task.due_at,
        subsystem_id: task.subsystem_id,
        detail: task.integration_key
          ? 'marco de integração' : task.status,
        href: task.integration_key
          ? '/projetos?visao=macro' : `/projetos?tarefa=${task.id}`,
      });
    }
  }
  // Data alvo do carro (C2): item derivado do protótipo ativo, sem
  // fonte nova. Aposentado não entra.
  if (options.includeTasks !== false) {
    for (const prototype of options.prototypes ?? []) {
      if (!prototype.target_date || prototype.status === 'Aposentado') continue;
      items.push({
        kind: 'marco',
        id: `data-alvo-${prototype.id}`,
        title: `Data alvo: ${prototype.name}`,
        at: prototype.target_date,
        detail: prototype.target_source === 'competicao'
          ? 'data alvo da competição' : 'data alvo manual',
        href: '/projetos?visao=macro',
      });
    }
  }
  const kindOrder: Record<CalendarItemKind, number> = {
    marco: 0, aniversario: 1, evento: 2, tarefa: 3,
  };
  items.sort((a, b) => a.at.localeCompare(b.at) || kindOrder[a.kind] - kindOrder[b.kind]);
  return items;
}
