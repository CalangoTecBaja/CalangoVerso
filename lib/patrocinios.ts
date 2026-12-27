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

/** Tipos de patrocínio que a empresa fornece (0057), seleção
 *  múltipla no cadastro da empresa. Classificação do
 *  relacionamento: dinheiro marcado aqui não cria lançamento, a
 *  verba continua nascendo da contribuição financeira (0046). */
export const SPONSOR_TYPES = [
  { value: 'dinheiro', label: 'Dinheiro' },
  { value: 'pecas', label: 'Peças' },
  { value: 'ferramentas', label: 'Ferramentas' },
  { value: 'licenca_software', label: 'Licença de software' },
  { value: 'servicos', label: 'Serviços' },
  { value: 'desconto_produtos', label: 'Descontos em produtos' },
  { value: 'desconto_servicos', label: 'Descontos em serviços' },
  { value: 'treinamentos', label: 'Treinamentos' },
] as const;
export type SponsorType = typeof SPONSOR_TYPES[number]['value'];

/** Contribuição registrada soma o tipo correspondente à empresa,
 *  na migração da 0057 e no gatilho dela. Outro não tem tipo da
 *  empresa correspondente e continua só como apoio registrado. */
export const CONTRIBUTION_KIND_TO_SPONSOR_TYPE: Partial<
  Record<SponsorshipKind, SponsorType>> = {
  financeiro: 'dinheiro',
  materiais: 'pecas',
  licencas: 'licenca_software',
  mentoria: 'treinamentos',
  servicos: 'servicos',
  equipamentos: 'ferramentas',
};

export function normalizeSponsorTypes(
  values: readonly (string | null | undefined)[] | null | undefined,
): SponsorType[] {
  const picked = new Set(values ?? []);
  return SPONSOR_TYPES
    .map((t) => t.value)
    .filter((value) => picked.has(value));
}

/** Tipos vigentes da empresa. Campo ausente é ambiente anterior à
 *  0057 ou demo antigo: deriva das contribuições não canceladas.
 *  Lista vazia gravada é escolha da equipe e fica vazia. */
export function sponsorTypes(
  sponsor: Sponsor,
  contributions: SponsorshipContribution[] = [],
): SponsorType[] {
  if (Array.isArray(sponsor.sponsorship_types)) {
    return normalizeSponsorTypes(sponsor.sponsorship_types);
  }
  return normalizeSponsorTypes(contributions
    .filter((c) => c.sponsor_id === sponsor.id
      && c.status !== 'cancelado')
    .map((c) => CONTRIBUTION_KIND_TO_SPONSOR_TYPE[c.kind]));
}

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
export const sponsorTypeLabel = (v?: string | null) =>
  labelOf(SPONSOR_TYPES, v);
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
  type?: string;
  planId?: string;
}): Sponsor[] {
  const q = (input.query ?? '').trim().toLowerCase();
  return input.sponsors.filter((sponsor) => {
    if (input.status && sponsorStatus(sponsor) !== input.status) return false;
    if (input.planId === 'sem-plano' && sponsor.plan_id) return false;
    if (input.planId && input.planId !== 'sem-plano'
      && sponsor.plan_id !== input.planId) return false;
    if (input.type && !sponsorTypes(sponsor, input.contributions)
      .includes(input.type as SponsorType)) {
      return false;
    }
    if (input.kind && !input.contributions.some(
      (c) => c.sponsor_id === sponsor.id && c.kind === input.kind)) {
      return false;
    }
    if (!q) return true;
    const hay = [
      sponsor.name, sponsor.segment ?? '',
      ...sponsorTypes(sponsor, input.contributions)
        .map((t) => sponsorTypeLabel(t)),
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
// Planos de patrocínio (0051 e 0057), do melhor para o pior na
// tela: Diamante, Platina, Ouro, Prata e Bronze. O sort_order do
// banco continua sendo o nível do plano, de 1 no Bronze a 5 no
// Diamante, e a apresentação ordena do maior nível para o menor.
// Catálogo fixo e editável; nenhum valor ou contrapartida nasce
// inventado, os campos começam vazios para a equipe preencher.
// ---------------------------------------------------------------------------

import type {
  SponsorPlanCounterparty, SponsorshipPlan,
  SponsorshipPlanCounterparty,
} from './types';

export const SPONSORSHIP_PLAN_SLUGS = [
  'diamante', 'platina', 'ouro', 'prata', 'bronze',
] as const;
export type SponsorshipPlanSlug = typeof SPONSORSHIP_PLAN_SLUGS[number];

/** Catálogo padrão quando a 0051 ainda não existe no ambiente ou no
 *  demo antigo: os cinco planos com cor de identidade, nível e
 *  contrapartidas vazios declarados, nunca valor inventado. */
export const DEFAULT_SPONSORSHIP_PLANS: SponsorshipPlan[] = [
  { id: 'plan-diamante', slug: 'diamante', name: 'Diamante', sort_order: 5, color: '#38BDF8', contribution_description: null, is_active: true, created_at: '' },
  { id: 'plan-platina', slug: 'platina', name: 'Platina', sort_order: 4, color: '#B8C9D9', contribution_description: null, is_active: true, created_at: '' },
  { id: 'plan-ouro', slug: 'ouro', name: 'Ouro', sort_order: 3, color: '#D4AF37', contribution_description: null, is_active: true, created_at: '' },
  { id: 'plan-prata', slug: 'prata', name: 'Prata', sort_order: 2, color: '#9CA3AF', contribution_description: null, is_active: true, created_at: '' },
  { id: 'plan-bronze', slug: 'bronze', name: 'Bronze', sort_order: 1, color: '#CD7F32', contribution_description: null, is_active: true, created_at: '' },
];

/** Planos vigentes do melhor para o pior, completando com o padrão
 *  o que ainda não veio do banco para a aba nunca abrir sem o
 *  catálogo. Cartões, agrupamento, seletores, filtros e o
 *  CalangoGPT leem esta ordem. */
export function sponsorshipPlans(
  plans: SponsorshipPlan[],
): SponsorshipPlan[] {
  const bySlug = new Map(plans.map((p) => [p.slug, p]));
  return DEFAULT_SPONSORSHIP_PLANS
    .map((fallback) => bySlug.get(fallback.slug) ?? fallback)
    .sort((a, b) => b.sort_order - a.sort_order);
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

/** Identidade visual de cada plano no card da empresa e no cartão
 *  do plano: gradiente metálico ou cristalino próprio, sempre com
 *  texto escuro no selo para manter leitura. A cor editável do
 *  plano continua mandando na borda e nos pontos de cor. */
export interface SponsorshipPlanVisual {
  gradient: string;
  softGradient: string;
  badgeText: string;
  ring: string;
}

const PLAN_VISUALS: Record<SponsorshipPlanSlug, SponsorshipPlanVisual> = {
  bronze: {
    gradient: 'linear-gradient(120deg, #8C4A1F 0%, #CD7F32 45%, #F0B27A 100%)',
    softGradient: 'linear-gradient(135deg, rgba(205,127,50,0.20), rgba(205,127,50,0.04) 55%, transparent)',
    badgeText: '#1F1206',
    ring: 'rgba(205,127,50,0.55)',
  },
  prata: {
    gradient: 'linear-gradient(120deg, #6B7280 0%, #C7CDD6 48%, #F3F4F6 100%)',
    softGradient: 'linear-gradient(135deg, rgba(156,163,175,0.22), rgba(156,163,175,0.05) 55%, transparent)',
    badgeText: '#111827',
    ring: 'rgba(156,163,175,0.60)',
  },
  ouro: {
    gradient: 'linear-gradient(120deg, #8A6D1F 0%, #D4AF37 45%, #FFE98A 100%)',
    softGradient: 'linear-gradient(135deg, rgba(212,175,55,0.22), rgba(212,175,55,0.05) 55%, transparent)',
    badgeText: '#241A02',
    ring: 'rgba(212,175,55,0.60)',
  },
  platina: {
    gradient: 'linear-gradient(120deg, #7E97AC 0%, #B8C9D9 42%, #EAF3FA 78%, #9FB8CC 100%)',
    softGradient: 'linear-gradient(135deg, rgba(184,201,217,0.26), rgba(184,201,217,0.06) 55%, transparent)',
    badgeText: '#10202E',
    ring: 'rgba(148,178,201,0.65)',
  },
  diamante: {
    gradient: 'linear-gradient(120deg, #0284C7 0%, #38BDF8 42%, #CFFAFE 78%, #7DD3FC 100%)',
    softGradient: 'linear-gradient(135deg, rgba(56,189,248,0.24), rgba(56,189,248,0.05) 55%, transparent)',
    badgeText: '#062A3D',
    ring: 'rgba(56,189,248,0.60)',
  },
};

export function sponsorshipPlanVisual(
  plan: SponsorshipPlan | null | undefined,
): SponsorshipPlanVisual | null {
  if (!plan) return null;
  return PLAN_VISUALS[plan.slug as SponsorshipPlanSlug] ?? null;
}
