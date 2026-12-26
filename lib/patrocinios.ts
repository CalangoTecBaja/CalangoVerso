// Patrocínios na Gestão (0046): fonte única do relacionamento com a
// empresa. O Financeiro não tem cadastro próprio de patrocínio: a
// verba dele nasce da contribuição financeira registrada aqui e é
// projetada em financial_transactions pelo banco (RPC
// save_sponsorship_contribution), com vínculo único por contribuição.
// Lançamento antigo de categoria Patrocínio sem vínculo continua
// existindo como legado e entra uma vez só nos totais do Financeiro.

import type {
  FinancialTransaction, Sponsor, SponsorshipContribution,
  SponsorshipFinancialAmount,
} from './types';

export const SPONSOR_STATUSES = [
  { value: 'ativo', label: 'Ativo' },
  { value: 'negociacao', label: 'Em negociação' },
  { value: 'nao_renovou', label: 'Não renovou' },
  { value: 'encerrado', label: 'Encerrado' },
  { value: 'recusado', label: 'Recusado' },
] as const;
export type SponsorStatus = typeof SPONSOR_STATUSES[number]['value'];

export const SPONSORSHIP_KINDS = [
  { value: 'financeiro', label: 'Financeiro' },
  { value: 'materiais', label: 'Materiais' },
  { value: 'licencas', label: 'Licenças' },
  { value: 'mentoria', label: 'Mentoria' },
  { value: 'servicos', label: 'Serviços' },
  { value: 'equipamentos', label: 'Equipamentos' },
  { value: 'outro', label: 'Outro' },
] as const;
export type SponsorshipKind = typeof SPONSORSHIP_KINDS[number]['value'];

export const CONTRIBUTION_STATUSES = [
  { value: 'previsto', label: 'Previsto' },
  { value: 'confirmado', label: 'Confirmado' },
  { value: 'entregue', label: 'Entregue ou recebido' },
  { value: 'cancelado', label: 'Cancelado' },
] as const;
export type ContributionStatus =
  typeof CONTRIBUTION_STATUSES[number]['value'];

export const COUNTERPARTY_STATUSES = [
  { value: 'nao_aplica', label: 'Sem contrapartida' },
  { value: 'pendente', label: 'Prometida, pendente' },
  { value: 'entregue', label: 'Entregue' },
] as const;
export type CounterpartyStatus =
  typeof COUNTERPARTY_STATUSES[number]['value'];

const labelOf = (
  options: readonly { value: string; label: string }[],
  value: string | null | undefined,
) => options.find((o) => o.value === value)?.label ?? 'Não informado';

export const sponsorStatusLabel = (v?: string | null) =>
  labelOf(SPONSOR_STATUSES, v);
export const sponsorshipKindLabel = (v?: string | null) =>
  labelOf(SPONSORSHIP_KINDS, v);
export const contributionStatusLabel = (v?: string | null) =>
  labelOf(CONTRIBUTION_STATUSES, v);
export const counterpartyStatusLabel = (v?: string | null) =>
  labelOf(COUNTERPARTY_STATUSES, v);

/** Status canônico, com queda para a etapa antiga do funil quando o
 *  registro ainda não passou pela 0046 (demo antigo, leitura parcial). */
export function sponsorStatus(sponsor: Sponsor): SponsorStatus {
  if (sponsor.status
    && SPONSOR_STATUSES.some((s) => s.value === sponsor.status)) {
    return sponsor.status;
  }
  switch (sponsor.stage) {
    case 'fechado': return 'ativo';
    case 'encerrado': return 'encerrado';
    default: return 'negociacao';
  }
}

/** Etapa legada equivalente, mantida sincronizada pelo banco para
 *  leitura antiga não quebrar. */
export function legacyStageForStatus(status: SponsorStatus): Sponsor['stage'] {
  if (status === 'ativo') return 'fechado';
  if (status === 'negociacao') return 'negociacao';
  return 'encerrado';
}

export interface SponsorshipSummary {
  ativos: number;
  negociacao: number;
  naoRenovaram: number;
  encerrados: number;
  recusados: number;
  /** Verba financeira recebida (contribuição entregue ou lançamento
   *  legado realizado de categoria Patrocínio), contada uma vez. */
  verbaRecebida: number;
  /** Verba confirmada ainda não recebida (lançamento previsto ligado
   *  ou legado previsto). */
  verbaConfirmada: number;
  /** Pipeline em negociação: valor financeiro previsto ainda sem
   *  confirmação. Só existe para quem pode ler o valor restrito. */
  pipeline: number;
  contrapartidasPendentes: number;
  contrapartidasEntregues: number;
  /** Lançamentos antigos de patrocínio sem vínculo com empresa. */
  legadoSemVinculo: number;
}

const isSponsorshipCategory = (t: FinancialTransaction) =>
  t.type === 'receita'
  && t.category.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase() === 'patrocinio';

export function sponsorshipSummary(input: {
  sponsors: Sponsor[];
  contributions: SponsorshipContribution[];
  financialAmounts?: SponsorshipFinancialAmount[];
  transactions: FinancialTransaction[];
}): SponsorshipSummary {
  const byStatus = (status: SponsorStatus) => input.sponsors
    .filter((s) => sponsorStatus(s) === status).length;
  const linkedTx = input.transactions.filter(
    (t) => t.sponsorship_contribution_id);
  const legacyTx = input.transactions.filter(
    (t) => !t.sponsorship_contribution_id && isSponsorshipCategory(t));
  const sumTx = (rows: FinancialTransaction[], status: string) => rows
    .filter((t) => t.status === status)
    .reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const amountByContribution = new Map(
    (input.financialAmounts ?? []).map((a) => [a.contribution_id, a.amount]));
  const pipeline = input.contributions
    .filter((c) => c.kind === 'financeiro' && c.status === 'previsto')
    .reduce((sum, c) => sum + Number(amountByContribution.get(c.id) ?? 0), 0);
  return {
    ativos: byStatus('ativo'),
    negociacao: byStatus('negociacao'),
    naoRenovaram: byStatus('nao_renovou'),
    encerrados: byStatus('encerrado'),
    recusados: byStatus('recusado'),
    verbaRecebida: sumTx(linkedTx, 'realizado') + sumTx(legacyTx, 'realizado'),
    verbaConfirmada: sumTx(linkedTx, 'previsto') + sumTx(legacyTx, 'previsto'),
    pipeline,
    contrapartidasPendentes: input.contributions
      .filter((c) => c.counterparty_status === 'pendente').length,
    contrapartidasEntregues: input.contributions
      .filter((c) => c.counterparty_status === 'entregue').length,
    legadoSemVinculo: legacyTx.filter((t) => t.status !== 'cancelado').length,
  };
}

/** Verba recebida por ano do recebimento, do lançamento projetado ou
 *  legado. Ano sem recebimento não aparece: ausência declarada na tela,
 *  nunca zero inventado como fato. */
export function sponsorshipVerbaByYear(
  transactions: FinancialTransaction[],
): { year: number; received: number; confirmed: number }[] {
  const rows = transactions.filter((t) =>
    t.sponsorship_contribution_id || isSponsorshipCategory(t));
  const byYear = new Map<number, { received: number; confirmed: number }>();
  for (const t of rows) {
    if (t.status === 'cancelado') continue;
    const when = t.paid_at ?? t.due_at ?? t.created_at;
    const year = new Date(when).getFullYear();
    if (!Number.isFinite(year)) continue;
    const entry = byYear.get(year) ?? { received: 0, confirmed: 0 };
    if (t.status === 'realizado') entry.received += Number(t.amount || 0);
    if (t.status === 'previsto') entry.confirmed += Number(t.amount || 0);
    byYear.set(year, entry);
  }
  return [...byYear.entries()]
    .map(([year, v]) => ({ year, ...v }))
    .sort((a, b) => b.year - a.year);
}

export function filterSponsors(input: {
  sponsors: Sponsor[];
  contributions: SponsorshipContribution[];
  query?: string;
  status?: string;
  kind?: string;
  planId?: string;
}): Sponsor[] {
  const q = (input.query ?? '').trim().toLowerCase();
  return input.sponsors.filter((sponsor) => {
    if (input.status && sponsorStatus(sponsor) !== input.status) return false;
    if (input.planId === 'sem-plano' && sponsor.plan_id) return false;
    if (input.planId && input.planId !== 'sem-plano'
      && sponsor.plan_id !== input.planId) return false;
    if (input.kind && !input.contributions.some(
      (c) => c.sponsor_id === sponsor.id && c.kind === input.kind)) {
      return false;
    }
    if (!q) return true;
    const hay = [
      sponsor.name, sponsor.segment ?? '',
      ...input.contributions
        .filter((c) => c.sponsor_id === sponsor.id)
        .map((c) => `${sponsorshipKindLabel(c.kind)} ${c.description ?? ''}`),
    ].join(' ').toLowerCase();
    return hay.includes(q);
  });
}

/** Status do lançamento projetado a partir da contribuição. Previsto
 *  ainda é pipeline e não vira lançamento: verba só entra no
 *  Financeiro quando confirmada ou recebida. */
export function projectedTransactionStatus(
  status: ContributionStatus,
): 'previsto' | 'realizado' | 'cancelado' | null {
  if (status === 'confirmado') return 'previsto';
  if (status === 'entregue') return 'realizado';
  if (status === 'cancelado') return 'cancelado';
  return null;
}

// ---------------------------------------------------------------------------
// Planos de patrocínio (0051): Bronze, Prata, Ouro e Diamante.
// Catálogo fixo e editável; nenhum valor ou contrapartida nasce
// inventado, os campos começam vazios para a equipe preencher.
// ---------------------------------------------------------------------------

import type {
  SponsorPlanCounterparty, SponsorshipPlan,
  SponsorshipPlanCounterparty,
} from './types';

export const SPONSORSHIP_PLAN_SLUGS = [
  'bronze', 'prata', 'ouro', 'diamante',
] as const;
export type SponsorshipPlanSlug = typeof SPONSORSHIP_PLAN_SLUGS[number];

/** Catálogo padrão quando a 0051 ainda não existe no ambiente ou no
 *  demo antigo: os quatro planos com cor de identidade, nível e
 *  contrapartidas vazios declarados, nunca valor inventado. */
export const DEFAULT_SPONSORSHIP_PLANS: SponsorshipPlan[] = [
  { id: 'plan-bronze', slug: 'bronze', name: 'Bronze', sort_order: 1, color: '#CD7F32', contribution_description: null, is_active: true, created_at: '' },
  { id: 'plan-prata', slug: 'prata', name: 'Prata', sort_order: 2, color: '#9CA3AF', contribution_description: null, is_active: true, created_at: '' },
  { id: 'plan-ouro', slug: 'ouro', name: 'Ouro', sort_order: 3, color: '#D4AF37', contribution_description: null, is_active: true, created_at: '' },
  { id: 'plan-diamante', slug: 'diamante', name: 'Diamante', sort_order: 4, color: '#38BDF8', contribution_description: null, is_active: true, created_at: '' },
];

/** Planos vigentes em ordem, completando com o padrão o que ainda
 *  não veio do banco para a aba nunca abrir sem o catálogo. */
export function sponsorshipPlans(
  plans: SponsorshipPlan[],
): SponsorshipPlan[] {
  const bySlug = new Map(plans.map((p) => [p.slug, p]));
  return DEFAULT_SPONSORSHIP_PLANS
    .map((fallback) => bySlug.get(fallback.slug) ?? fallback)
    .sort((a, b) => a.sort_order - b.sort_order);
}

export function planOfSponsor(
  sponsor: Sponsor,
  plans: SponsorshipPlan[],
): SponsorshipPlan | null {
  if (!sponsor.plan_id) return null;
  return sponsorshipPlans(plans)
    .find((p) => p.id === sponsor.plan_id) ?? null;
}

export interface SponsorshipPlanSummary {
  plan: SponsorshipPlan;
  empresas: number;
  ativas: number;
  negociacao: number;
  contrapartidasPendentes: number;
  contrapartidasEntregues: number;
}

/** Indicadores por plano, contados do vínculo atual da empresa.
 *  Empresa sem plano fica fora daqui e declarada à parte na tela. */
export function sponsorshipPlanSummaries(input: {
  plans: SponsorshipPlan[];
  sponsors: Sponsor[];
  checklist: SponsorPlanCounterparty[];
}): SponsorshipPlanSummary[] {
  return sponsorshipPlans(input.plans).map((plan) => {
    const linked = input.sponsors.filter((s) => s.plan_id === plan.id);
    const linkedIds = new Set(linked.map((s) => s.id));
    const items = input.checklist.filter(
      (item) => linkedIds.has(item.sponsor_id));
    return {
      plan,
      empresas: linked.length,
      ativas: linked.filter((s) => sponsorStatus(s) === 'ativo').length,
      negociacao: linked.filter(
        (s) => sponsorStatus(s) === 'negociacao').length,
      contrapartidasPendentes: items.filter(
        (item) => item.status === 'pendente').length,
      contrapartidasEntregues: items.filter(
        (item) => item.status === 'entregue').length,
    };
  });
}

/** Contrapartidas vigentes do plano, em ordem. */
export function activePlanCounterparties(
  planId: string,
  counterparties: SponsorshipPlanCounterparty[],
): SponsorshipPlanCounterparty[] {
  return counterparties
    .filter((c) => c.plan_id === planId && c.is_active !== false)
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)
      || a.title.localeCompare(b.title));
}

/** Títulos que faltam herdar para a empresa, espelhando o gatilho da
 *  0051 no demo: soma o novo sem apagar nem resetar o já herdado. */
export function missingPlanChecklist(input: {
  sponsorId: string;
  planId: string | null | undefined;
  planCounterparties: SponsorshipPlanCounterparty[];
  checklist: SponsorPlanCounterparty[];
}): SponsorshipPlanCounterparty[] {
  if (!input.planId) return [];
  const have = new Set(input.checklist
    .filter((item) => item.sponsor_id === input.sponsorId)
    .map((item) => item.plan_counterparty_id));
  return activePlanCounterparties(input.planId, input.planCounterparties)
    .filter((c) => !have.has(c.id));
}
