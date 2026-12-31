// Financeiro (0047): lançamentos individuais são exclusivos de
// Capitania, Vice-capitania e liderança do núcleo Financeiro,
// Compras e Logística. Gerente de Gestão, Orientador, membro do
// núcleo sem liderança e selo técnico NÃO entram por cargo ou selo:
// quem é Gerente e também lidera esse núcleo entra pela liderança,
// nunca pelo cargo de Gerente. Os demais leem só agregados.
//
// Este módulo é a regra pura compartilhada pela interface, pelo demo
// e pelos testes. No Supabase quem decide é a RLS e a RPC
// finance_dashboard (migration 0047), com a mesma derivação.

import { singleRoleSlug } from './permissions';
import { isNucleoLeader } from './hierarquia';
import type {
  FinanceDashboard, FinanceGoal, FinancialTransaction,
  FinancialTransactionType, GestaoNucleo,
  Member, NucleoMember, SubsystemSpending,
  Subsystem,
} from './types';

export type { FinancialTransactionType } from './types';

/** Tipos de lançamento (0053), na ordem do formulário e do filtro. */
export const FINANCIAL_TRANSACTION_TYPES: {
  value: FinancialTransactionType; label: string;
}[] = [
  { value: 'receita', label: 'Receita' },
  { value: 'arrecadacao', label: 'Arrecadação' },
  { value: 'despesa', label: 'Despesa' },
];

export const financialTransactionTypeLabel = (
  type: string,
): string => FINANCIAL_TRANSACTION_TYPES
  .find((option) => option.value === type)?.label ?? type;

/** Entrada de caixa: receita genérica ou arrecadação da equipe. */
export const isIncomeTransaction = (type: string): boolean =>
  type === 'receita' || type === 'arrecadacao';

/** Situações do lançamento, com rótulo legível para a tela (L1). */
export const FINANCIAL_TRANSACTION_STATUSES: {
  value: FinancialTransaction['status']; label: string;
}[] = [
  { value: 'previsto', label: 'Previsto' },
  { value: 'realizado', label: 'Realizado' },
  { value: 'cancelado', label: 'Cancelado' },
];

export const financialTransactionStatusLabel = (
  status: string,
): string => FINANCIAL_TRANSACTION_STATUSES
  .find((option) => option.value === status)?.label ?? status;

/**
 * Categorias do lançamento manual (L3): Patrocínio e Arrecadação
 * saem da lista porque patrocínio entra pela Gestão e arrecadação
 * já é tipo próprio. Registro antigo com essas categorias continua
 * legível na lista e editável sem trocar de categoria à força.
 */
export const FINANCIAL_MANUAL_CATEGORIES = [
  'Competição', 'Oficina', 'Peças', 'Transporte', 'Alimentação',
  'Outros',
] as const;

export const FINANCIAL_LEGACY_CATEGORIES = [
  'Patrocínio', 'Arrecadação',
] as const;

/** Distinção de vocabulário (0053): na tela ela vive nos chips de
 *  tipo e na meta de arrecadação, sem repetir no subtítulo (L3). */
export const ARRECADACAO_DISTINCTION =
  'Arrecadação é captação da equipe e alimenta a meta do mês; '
  + 'patrocínio entra pela Gestão e receita é outra entrada.';

export const FINANCE_NUCLEO_SLUG = 'financeiro-compras-logistica';

export const FINANCE_FULL_ACCESS_LABEL =
  'Capitania, Vice-capitania e liderança do núcleo Financeiro, Compras e Logística';

/** Liderança do núcleo Financeiro resolvida dos vínculos reais. */
export function isFinanceNucleoLeader(
  member: Member | null | undefined,
  nucleos: readonly GestaoNucleo[] = [],
  links: readonly NucleoMember[] = [],
  subsystems: readonly Subsystem[] = [],
): boolean {
  if (!member || member.status !== 'ativo') return false;
  if (singleRoleSlug(member.roles) === 'trainee') return false;
  // finance_leader já vem resolvido pelo store como liderança
  // válida, com Gestão principal.
  if (member.finance_leader) return true;
  const nucleo = nucleos.find((n) => n.slug === FINANCE_NUCLEO_SLUG);
  if (!nucleo) return false;
  return isNucleoLeader(member, nucleo.id, links, subsystems);
}

/** Acesso completo aos lançamentos. Espelho de has_permission
 *  (finance.view/finance.manage) na migration 0047. */
export function hasFullFinanceAccess(
  member: Member | null | undefined,
  nucleos: readonly GestaoNucleo[] = [],
  links: readonly NucleoMember[] = [],
  subsystems: readonly Subsystem[] = [],
): boolean {
  if (!member || member.status !== 'ativo') return false;
  const role = singleRoleSlug(member.roles);
  if (role === 'capitania' || role === 'vice-capitania') return true;
  return isFinanceNucleoLeader(member, nucleos, links, subsystems);
}

export type { FinanceDashboard, SubsystemSpending } from './types';

const datePart = (value?: string | null): string | null => {
  if (!value) return null;
  const part = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(part) ? part : null;
};

/** Data que conta para o lançamento realizado: pagamento, depois
 *  vencimento, depois criação. Mesma regra da RPC 0047. */
export function transactionDate(
  tx: Pick<FinancialTransaction, 'paid_at' | 'due_at' | 'created_at'>,
): string | null {
  return datePart(tx.paid_at) ?? datePart(tx.due_at)
    ?? datePart(tx.created_at);
}

/**
 * Ordem declarada da lista de lançamentos (L2): previstos primeiro,
 * pelo vencimento mais próximo (sem data por último entre eles),
 * depois realizados do mais recente para o mais antigo e cancelados
 * por último. Não altera a lista recebida.
 */
export function sortFinancialTransactions<
  T extends Pick<FinancialTransaction,
    'status' | 'due_at' | 'paid_at' | 'created_at' | 'description'>,
>(rows: readonly T[]): T[] {
  const group = (status: string) => (status === 'previsto' ? 0
    : status === 'realizado' ? 1
      : status === 'cancelado' ? 3 : 2);
  return [...rows].sort((a, b) => {
    const byGroup = group(a.status) - group(b.status);
    if (byGroup !== 0) return byGroup;
    if (a.status === 'previsto') {
      const dueA = datePart(a.due_at);
      const dueB = datePart(b.due_at);
      if (dueA !== dueB) {
        if (dueA === null) return 1;
        if (dueB === null) return -1;
        return dueA.localeCompare(dueB);
      }
    } else {
      const dateA = transactionDate(a) ?? '';
      const dateB = transactionDate(b) ?? '';
      if (dateA !== dateB) return dateB.localeCompare(dateA);
    }
    const byCreated = String(b.created_at ?? '')
      .localeCompare(String(a.created_at ?? ''));
    if (byCreated !== 0) return byCreated;
    return a.description.localeCompare(b.description, 'pt-BR');
  });
}

function isoOf(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Agregados do dashboard a partir dos lançamentos. Só números:
 *  nenhuma descrição, categoria ou credor sai daqui. */
export function computeFinanceDashboard(input: {
  transactions: readonly FinancialTransaction[];
  subsystems: readonly Subsystem[];
  goals: readonly FinanceGoal[];
  fullAccess: boolean;
  year?: number;
  now?: Date;
}): FinanceDashboard {
  const now = input.now ?? new Date();
  const today = isoOf(now);
  const year = input.year ?? now.getFullYear();
  const month = `${today.slice(0, 7)}-01`;
  const realized = input.transactions.filter((t) => t.status === 'realizado');
  const balance = realized.reduce(
    (sum, t) => sum + (isIncomeTransaction(t.type) ? t.amount : -t.amount), 0);

  const goalRow = input.goals.find((g) => datePart(g.month) === month);
  // Meta de arrecadação (0053): só arrecadação realizada do mês
  // alimenta. Receita genérica e verba de patrocínio ficam fora.
  const captured = realized
    .filter((t) => t.type === 'arrecadacao'
      && (transactionDate(t) ?? '').slice(0, 7) === month.slice(0, 7))
    .reduce((sum, t) => sum + t.amount, 0);
  const goalAmount = goalRow ? Number(goalRow.amount) : null;

  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const sunday = new Date(monday);
  sunday.setDate(sunday.getDate() + 6);
  const weekStart = isoOf(monday);
  const weekEnd = isoOf(sunday);
  const weekTotal = realized
    .filter((t) => {
      if (t.type !== 'despesa') return false;
      const date = transactionDate(t);
      return date !== null && date >= weekStart && date <= weekEnd;
    })
    .reduce((sum, t) => sum + t.amount, 0);

  const in30 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  in30.setDate(in30.getDate() + 30);
  const in30Iso = isoOf(in30);
  const payables = input.transactions.filter(
    (t) => t.type === 'despesa' && t.status === 'previsto');
  const overdue = payables.filter((t) => {
    const due = datePart(t.due_at);
    return due !== null && due < today;
  });
  const next30 = payables.filter((t) => {
    const due = datePart(t.due_at);
    return due !== null && due >= today && due <= in30Iso;
  });
  const noDue = payables.filter((t) => datePart(t.due_at) === null);
  const futureDues = payables
    .map((t) => datePart(t.due_at))
    .filter((due): due is string => due !== null && due >= today)
    .sort();
  const nextDueAt = futureDues[0] ?? null;

  // Gastos por subsistema no ano, acumulado mês a mês. Despesa
  // sem subsistema não entra no ranking, mas continua no total
  // do ano como parcela declarada. Arrecadação é da equipe e não
  // se reparte por subsistema.
  const bySubsystem = new Map<string, number[]>();
  let withoutSubsystemTotal = 0;
  for (const tx of realized) {
    if (tx.type !== 'despesa') continue;
    const date = transactionDate(tx);
    if (!date || Number(date.slice(0, 4)) !== year) continue;
    if (!tx.subsystem_id) {
      withoutSubsystemTotal += tx.amount;
      continue;
    }
    const months = bySubsystem.get(tx.subsystem_id)
      ?? Array(12).fill(0);
    months[Number(date.slice(5, 7)) - 1] += tx.amount;
    bySubsystem.set(tx.subsystem_id, months);
  }
  const withSubsystemTotal = [...bySubsystem.values()]
    .flat().reduce((sum, value) => sum + value, 0);
  const spendingRows: SubsystemSpending[] = [...bySubsystem.entries()]
    .map(([id, months]) => {
      let running = 0;
      const cumulative = months.map((value) => (running += value));
      const rowTotal = cumulative[11];
      return {
        subsystem_id: id,
        subsystem_name: input.subsystems.find((s) => s.id === id)?.name
          ?? 'Subsistema removido',
        total: rowTotal,
        share: withSubsystemTotal > 0
          ? rowTotal / withSubsystemTotal : 0,
        cumulative_by_month: cumulative,
      };
    })
    .sort((a, b) => b.total - a.total
      || a.subsystem_name.localeCompare(b.subsystem_name, 'pt-BR'));

  return {
    full_access: input.fullAccess,
    year,
    balance,
    goal: {
      month,
      amount: goalAmount,
      captured,
      progress: goalAmount && goalAmount > 0
        ? Math.min(captured / goalAmount, 1) : null,
    },
    week_expenses: { starts_at: weekStart, ends_at: weekEnd, total: weekTotal },
    payables: {
      total: payables.reduce((sum, t) => sum + t.amount, 0),
      count: payables.length,
      overdue_total: overdue.reduce((sum, t) => sum + t.amount, 0),
      overdue_count: overdue.length,
      next_30_total: next30.reduce((sum, t) => sum + t.amount, 0),
      next_30_count: next30.length,
      next_due_at: nextDueAt,
      next_due_total: nextDueAt
        ? payables.filter((t) => datePart(t.due_at) === nextDueAt)
          .reduce((sum, t) => sum + t.amount, 0)
        : 0,
      no_due_total: noDue.reduce((sum, t) => sum + t.amount, 0),
      no_due_count: noDue.length,
    },
    subsystem_spending: spendingRows,
    subsystem_spending_total: withSubsystemTotal
      + withoutSubsystemTotal,
    subsystem_spending_without_subsystem_total: withoutSubsystemTotal,
    // Mesmos campos da RPC desde a 0049: anos e totais do detalhe
    // saem do agregado, para nenhuma tela somar subconjunto.
    years: [...new Set(input.transactions
      .map((t) => Number((transactionDate(t) ?? '').slice(0, 4)))
      .filter((value) => Number.isFinite(value) && value > 2000))]
      .sort((a, b) => b - a),
    totals: (() => {
      const previstos = input.transactions
        .filter((t) => t.status === 'previsto');
      const sum = (
        rows: readonly FinancialTransaction[], type: string,
      ) => rows.filter((t) => t.type === type)
        .reduce((acc, t) => acc + t.amount, 0);
      const previstosReceitas = sum(previstos, 'receita');
      const previstosArrecadacoes = sum(previstos, 'arrecadacao');
      const previstosDespesas = sum(previstos, 'despesa');
      return {
        receitas_realizadas: sum(realized, 'receita'),
        arrecadacoes_realizadas: sum(realized, 'arrecadacao'),
        despesas_realizadas: sum(realized, 'despesa'),
        previstos_count: previstos.length,
        previstos_receitas: previstosReceitas,
        previstos_arrecadacoes: previstosArrecadacoes,
        previstos_despesas: previstosDespesas,
        previstos_net: previstosReceitas + previstosArrecadacoes
          - previstosDespesas,
        lancamentos_count: input.transactions.length,
      };
    })(),
  };
}

/** Anos do seletor do Financeiro: do agregado, com o ano corrente e
 *  o selecionado sempre presentes. Quem só tem agregado não depende
 *  de enxergar lançamento para trocar de ano (OR3). */
export function financeYears(
  dashboard: FinanceDashboard | null | undefined,
  currentYear: number, selectedYear?: number,
): number[] {
  const years = [...new Set([
    currentYear,
    ...(selectedYear ? [selectedYear] : []),
    ...(dashboard?.years ?? []),
  ])].filter((value) => Number.isFinite(value) && value > 2000)
    .sort((a, b) => b - a);
  return years;
}

/**
 * Fonte financeira única (OR3). Decide de onde vêm os números:
 * - agregado presente: é ele, para todo mundo, inclusive quem tem
 *   acesso completo (detalhe individual continua na lista);
 * - agregado ausente com erro declarado: indisponível, nunca zero
 *   calculado de coleção vazia por restrição ou falha da RPC;
 * - agregado ausente sem erro: só o demo, onde o cálculo roda sobre
 *   o seed fictício inteiro em memória.
 */
export function resolveFinanceDashboard(input: {
  dashboard?: FinanceDashboard | null;
  dashboardError?: string | null;
  demoTransactions?: readonly FinancialTransaction[];
  subsystems: readonly Subsystem[];
  goals: readonly FinanceGoal[];
  fullAccess: boolean;
  year?: number;
}): { dashboard: FinanceDashboard | null; unavailable: string | null } {
  if (input.dashboard) {
    return { dashboard: input.dashboard, unavailable: null };
  }
  if (input.dashboardError) {
    return { dashboard: null, unavailable: input.dashboardError };
  }
  if (input.demoTransactions) {
    return {
      dashboard: computeFinanceDashboard({
        transactions: input.demoTransactions,
        subsystems: input.subsystems,
        goals: input.goals,
        fullAccess: input.fullAccess,
        year: input.year,
      }),
      unavailable: null,
    };
  }
  return {
    dashboard: null,
    unavailable: 'Resumo financeiro indisponível agora. '
      + 'Nenhum valor foi estimado.',
  };
}

/** Normaliza o jsonb da RPC finance_dashboard. Campo ausente vira
 *  zero ou null declarado, nunca número inventado. */
export function normalizeFinanceDashboard(
  raw: unknown, year: number,
): FinanceDashboard | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const num = (value: unknown) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  const goal = (row.goal ?? {}) as Record<string, unknown>;
  const week = (row.week_expenses ?? {}) as Record<string, unknown>;
  const payables = (row.payables ?? {}) as Record<string, unknown>;
  const spending = Array.isArray(row.subsystem_spending)
    ? row.subsystem_spending : [];
  const parsedSpending: SubsystemSpending[] =
    spending.map((item) => {
      const entry = item as Record<string, unknown>;
      const rawCumulative = Array.isArray(entry.cumulative_by_month)
        ? entry.cumulative_by_month.map(num) : [];
      // RPC anterior a 0070 duplicava o acumulado: uma cópia dos 12
      // meses por mês com lançamento, ordenadas por mês. Recupera o
      // valor de cada mês pegando a última cópia de cada grupo, para
      // total e acumulado até dezembro nunca divergirem na tela
      // enquanto a migration não roda.
      const step = rawCumulative.length > 12
        && rawCumulative.length % 12 === 0
        ? rawCumulative.length / 12 : 1;
      const cumulative = step > 1
        ? Array.from({ length: 12 },
          (_, month) => rawCumulative[(month + 1) * step - 1] ?? 0)
        : rawCumulative.slice(0, 12);
      while (cumulative.length < 12) cumulative.push(cumulative.at(-1) ?? 0);
      return {
        subsystem_id: entry.subsystem_id ? String(entry.subsystem_id) : null,
        subsystem_name: String(entry.subsystem_name ?? 'Sem subsistema'),
        // Total é o fim do acumulado: os dois números da linha são
        // o mesmo fato e não podem contar histórias diferentes.
        total: cumulative[11],
        share: num(entry.share),
        cumulative_by_month: cumulative,
      };
    });
  // Despesa sem subsistema sai do ranking e vira parcela declarada
  // do total do ano. A RPC atual ainda manda a linha sem
  // subsistema; uma RPC futura pode mandar só a parcela. Nos dois
  // casos o total do ano continua batendo e o share é recalculado
  // sobre o total com subsistema.
  const spendingRows = parsedSpending
    .filter((entry) => entry.subsystem_id !== null);
  const withSubsystemTotal = spendingRows
    .reduce((sum, entry) => sum + entry.total, 0);
  for (const entry of spendingRows) {
    entry.share = withSubsystemTotal > 0
      ? entry.total / withSubsystemTotal : 0;
  }
  const declaredTotal = num(row.subsystem_spending_total);
  const declaredWithout = row
    .subsystem_spending_without_subsystem_total;
  const nullRowTotal = parsedSpending
    .filter((entry) => entry.subsystem_id === null)
    .reduce((sum, entry) => sum + entry.total, 0);
  const withoutSubsystemTotal = declaredWithout === undefined
    || declaredWithout === null
    ? (nullRowTotal > 0
      ? nullRowTotal
      : Math.max(declaredTotal - withSubsystemTotal, 0))
    : num(declaredWithout);
  return {
    full_access: Boolean(row.full_access),
    year: num(row.year) || year,
    balance: num(row.balance),
    goal: {
      month: String(goal.month ?? ''),
      amount: goal.amount === null || goal.amount === undefined
        ? null : num(goal.amount),
      captured: num(goal.captured),
      progress: goal.progress === null || goal.progress === undefined
        ? null : num(goal.progress),
    },
    week_expenses: {
      starts_at: String(week.starts_at ?? ''),
      ends_at: String(week.ends_at ?? ''),
      total: num(week.total),
    },
    payables: {
      total: num(payables.total),
      count: num(payables.count),
      overdue_total: num(payables.overdue_total),
      overdue_count: num(payables.overdue_count),
      next_30_total: num(payables.next_30_total),
      next_30_count: num(payables.next_30_count),
      next_due_at: payables.next_due_at
        ? String(payables.next_due_at).slice(0, 10) : null,
      next_due_total: num(payables.next_due_total),
      no_due_total: payables.no_due_total === undefined
        || payables.no_due_total === null
        ? null : num(payables.no_due_total),
      no_due_count: payables.no_due_count === undefined
        || payables.no_due_count === null
        ? null : num(payables.no_due_count),
    },
    subsystem_spending: spendingRows,
    subsystem_spending_total: declaredTotal > 0
      ? declaredTotal
      : withSubsystemTotal + withoutSubsystemTotal,
    subsystem_spending_without_subsystem_total: withoutSubsystemTotal,
    // 0049: ausente em RPC antiga fica ausente, para a tela declarar
    // a falta em vez de somar a coleção em memória.
    years: Array.isArray(row.years)
      ? [...new Set(row.years.map(num)
        .filter((value) => value > 2000))].sort((a, b) => b - a)
      : undefined,
    totals: row.totals && typeof row.totals === 'object'
      ? (() => {
        const totals = row.totals as Record<string, unknown>;
        return {
          receitas_realizadas: num(totals.receitas_realizadas),
          arrecadacoes_realizadas: num(totals.arrecadacoes_realizadas),
          despesas_realizadas: num(totals.despesas_realizadas),
          previstos_count: num(totals.previstos_count),
          previstos_receitas: num(totals.previstos_receitas),
          previstos_arrecadacoes: num(totals.previstos_arrecadacoes),
          previstos_despesas: num(totals.previstos_despesas),
          previstos_net: num(totals.previstos_net),
          lancamentos_count: num(totals.lancamentos_count),
        };
      })()
      : undefined,
  };
}
