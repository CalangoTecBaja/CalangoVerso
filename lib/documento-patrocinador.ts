// Documento para patrocinador (papel timbrado CalangoTec): modelo
// puro montado só do cadastro real da empresa na aba Patrocínios.
// Contato não entra por construção: o modelo nem recebe a tabela de
// contatos. Observação interna da empresa, dono do relacionamento e
// notas de checklist também ficam fora, campo a campo. Valor em
// dinheiro só entra com finance.view, travado aqui no modelo: sem a
// permissão os valores recebidos são ignorados, não apenas
// escondidos na tela, então nada de valor chega ao DOM do documento.

import { civilDateOf, fmtDate, fmtMoney } from './format';
import {
  activePlanCounterparties, contributionStatusLabel,
  counterpartyStatusLabel, planOfSponsor, sponsorStatus,
  sponsorStatusLabel, sponsorTypeLabel, sponsorTypes,
  sponsorshipKindLabel,
} from './patrocinios';
import type {
  Sponsor, SponsorPlanCounterparty, SponsorshipContribution,
  SponsorshipFinancialAmount, SponsorshipPlan,
  SponsorshipPlanAmount, SponsorshipPlanCounterparty,
} from './types';

export interface SponsorDocumentRow {
  label: string;
  value: string;
}

/** Linha de célula da tabela de apoios: descrição, valor e período
 *  cada um na sua linha, com o valor em negrito (D2). */
export interface SponsorDocumentCellLine {
  text: string;
  strong?: boolean;
}

export type SponsorDocumentTableCell =
  | string
  | SponsorDocumentCellLine[];

/** Contrapartida unificada para o patrocinador (D2): uma lista só,
 *  item igual em mais de uma fonte aparece uma vez com o estado
 *  mais avançado, e a origem fica como marca discreta ao fim. */
export interface SponsorDocumentCounterparty {
  title: string;
  detail?: string;
  status?: string;
  origin: string;
}

/** Item do histórico em três linhas (D3): título, resultado e
 *  premiações com a fonte oficial, como no modelo anterior do site. */
export interface SponsorDocumentHistoryItem {
  title: string;
  result: string;
  awards: string;
  sourceUrl: string | null;
}

export interface SponsorDocumentSection {
  title: string;
  intro?: string;
  /** Indicadores como cartões de número grande (D3). */
  highlights?: SponsorDocumentRow[];
  table?: {
    head: [string, string];
    rows: [string, SponsorDocumentTableCell][];
  };
  counterparties?: SponsorDocumentCounterparty[];
  history?: SponsorDocumentHistoryItem[];
  notes?: string[];
}

export interface SponsorDocument {
  title: string;
  subtitle: string;
  issuedLabel: string;
  fileName: string;
  /** Frase de destaque da abertura (D2), montada só do cadastro,
   *  com o nome da empresa em negrito. */
  opening?: { strong: string; text: string };
  /** Indicadores de abertura em cartões, folha de conquistas (D3). */
  highlights?: SponsorDocumentRow[];
  dataRows: SponsorDocumentRow[];
  sections: SponsorDocumentSection[];
  /** Fechamento (D2): slogan em destaque e contato público, sem
   *  regra de sistema na folha do patrocinador. */
  closing: { slogan: string; contact: string };
}

export const SPONSOR_DOCUMENT_CLOSING = {
  slogan: 'Toda equipe tem uma história. A nossa tem um verso.',
  contact: 'calangotecbaja@gmail.com · @calangotecbaja',
};

/** Conquistas reaproveitadas do modelo de história esportiva
 *  (sponsorshipExport em lib/historia.ts), sem participantes,
 *  observações internas ou dado de membro. Os cinco primeiros
 *  fatos são os indicadores principais e viram cartões; o restante
 *  (melhores por prova) segue em tabela curta. */
export interface SponsorDocumentAchievements {
  facts: SponsorDocumentRow[];
  history: {
    competition: string;
    year: number | null;
    prototype: string;
    overall: string;
    events: string;
    awards: string;
    sourceUrl: string | null;
  }[];
}

const slugify = (value: string) => value
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '') || 'empresa';

const clean = (value?: string | null) => {
  const text = (value ?? '').trim();
  return text || null;
};

function periodLabel(
  startsAt?: string | null,
  endsAt?: string | null,
): string {
  const start = clean(startsAt);
  const end = clean(endsAt);
  if (start && end) return `${fmtDate(start)} a ${fmtDate(end)}`;
  if (start) return `Início em ${fmtDate(start)}. Fim não cadastrado`;
  if (end) return `Início não cadastrado. Fim em ${fmtDate(end)}`;
  return 'Não cadastrado';
}

/** Nome do valor pelo estado real do apoio: previsto, confirmado e
 *  entregue são fatos diferentes e o documento diz qual é. */
function contributionValueLabel(
  contribution: SponsorshipContribution,
  amount: number | undefined,
): string | null {
  if (contribution.kind === 'financeiro') {
    if (amount == null) return 'Valor financeiro não cadastrado.';
    const state = contribution.status === 'entregue'
      ? 'entregue ou recebido'
      : contribution.status === 'confirmado'
        ? 'confirmado' : 'previsto';
    return `Valor financeiro ${state}: ${fmtMoney(amount)}.`;
  }
  if (contribution.estimated_value != null) {
    return 'Valor estimado do apoio não financeiro: '
      + `${fmtMoney(contribution.estimated_value)}.`;
  }
  return null;
}

function checklistStatusLabel(
  item: SponsorPlanCounterparty,
): string {
  if (item.status === 'entregue') {
    return item.delivered_at
      ? `Entregue em ${fmtDate(item.delivered_at)}` : 'Entregue';
  }
  if (item.status === 'pendente') {
    return item.due_at
      ? `Pendente, prazo ${fmtDate(item.due_at)}` : 'Pendente';
  }
  return 'Não se aplica';
}

/** Frase de destaque da abertura (D2): empresa, plano e período em
 *  uma frase, só do cadastro e sem promessa nova. O verbo segue o
 *  status registrado, para não chamar de parceria ativa o que está
 *  em negociação, encerrado ou recusado. */
function openingLine(input: {
  sponsor: Sponsor;
  plan: SponsorshipPlan | null;
}): { strong: string; text: string } {
  const { sponsor, plan } = input;
  const status = sponsorStatus(sponsor);
  const planPart = plan ? ` no Plano ${plan.name}` : '';
  const period = clean(sponsor.starts_at) && clean(sponsor.ends_at)
    ? `, de ${fmtDate(sponsor.starts_at)} a ${fmtDate(sponsor.ends_at)}`
    : clean(sponsor.starts_at)
      ? `, desde ${fmtDate(sponsor.starts_at)}`
      : clean(sponsor.ends_at)
        ? `, até ${fmtDate(sponsor.ends_at)}` : '';
  const verb = status === 'ativo'
    ? `é parceira da CalangoTec Baja${planPart}${period}.`
    : status === 'negociacao'
      ? `está em negociação de parceria com a CalangoTec Baja${planPart}${period}.`
      : status === 'recusado'
        ? `teve proposta de parceria registrada com a CalangoTec Baja${planPart}${period}, sem fechamento.`
        : `foi parceira da CalangoTec Baja${planPart}${period}.`;
  return { strong: sponsor.name, text: ` ${verb}` };
}

const normalizeTitle = (value: string) => value
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ')
  .trim();

/** Estado mais avançado vence na unificação: entregue acima de
 *  pendente, pendente acima de prevista no catálogo. */
const STATUS_RANK: Record<string, number> = {
  entregue: 3, pendente: 2, prevista: 1, nao_aplica: 0,
};

interface CounterpartyDraft extends SponsorDocumentCounterparty {
  rank: number;
  origins: string[];
}

function unifyCounterparties(input: {
  plan: SponsorshipPlan | null;
  planCounterparties: SponsorshipPlanCounterparty[];
  checklist: SponsorPlanCounterparty[];
  promised: SponsorshipContribution[];
}): SponsorDocumentCounterparty[] {
  const byTitle = new Map<string, CounterpartyDraft>();
  const add = (item: CounterpartyDraft) => {
    const key = normalizeTitle(item.title);
    if (!key) return;
    const existing = byTitle.get(key);
    if (!existing) {
      byTitle.set(key, item);
      return;
    }
    for (const origin of item.origins) {
      if (!existing.origins.includes(origin)) {
        existing.origins.push(origin);
      }
    }
    if (item.rank > existing.rank) {
      existing.rank = item.rank;
      existing.status = item.status;
    }
    if (!existing.detail && item.detail) {
      existing.detail = item.detail;
    }
  };

  for (const item of input.planCounterparties) {
    add({
      title: item.title,
      detail: clean(item.description) ?? undefined,
      status: 'Prevista no plano',
      origin: 'plano',
      origins: ['plano'],
      rank: STATUS_RANK.prevista,
    });
  }
  for (const item of input.checklist) {
    add({
      title: item.title,
      status: checklistStatusLabel(item),
      origin: 'checklist',
      origins: ['checklist'],
      rank: STATUS_RANK[item.status] ?? 0,
    });
  }
  for (const contribution of input.promised) {
    const status = contribution.counterparty_status ?? 'nao_aplica';
    const parts = [counterpartyStatusLabel(status)];
    if (status === 'entregue'
      && clean(contribution.counterparty_delivered_at)) {
      parts.push('entregue em '
        + fmtDate(contribution.counterparty_delivered_at));
    } else if (clean(contribution.counterparty_due_at)) {
      parts.push('prazo ' + fmtDate(contribution.counterparty_due_at));
    }
    add({
      title: clean(contribution.counterparty_promised)
        ?? 'Contrapartida sem texto cadastrado',
      detail: `Ligada ao apoio de `
        + sponsorshipKindLabel(contribution.kind).toLowerCase(),
      status: parts.join(' · '),
      origin: 'apoio',
      origins: ['apoio'],
      rank: STATUS_RANK[status] ?? 0,
    });
  }

  return [...byTitle.values()].map((item) => ({
    title: item.title,
    detail: item.detail,
    status: item.status,
    origin: item.origins.join(' · '),
  }));
}

export function sponsorDocument(input: {
  sponsor: Sponsor;
  plans: SponsorshipPlan[];
  planAmount?: SponsorshipPlanAmount | null;
  planCounterparties: SponsorshipPlanCounterparty[];
  checklist: SponsorPlanCounterparty[];
  contributions: SponsorshipContribution[];
  financialAmounts: SponsorshipFinancialAmount[];
  /** finance.view de quem emite. Sem ela, nenhum valor em dinheiro
   *  entra no documento, mesmo que as linhas tenham sido lidas. */
  financeView: boolean;
  issuedAt: string;
  achievements?: SponsorDocumentAchievements | null;
}): SponsorDocument {
  const { sponsor } = input;
  const plan = planOfSponsor(sponsor, input.plans);
  const contributions = input.contributions
    .filter((c) => c.sponsor_id === sponsor.id);
  const activeContributions = contributions
    .filter((c) => c.status !== 'cancelado');
  const cancelledCount = contributions.length
    - activeContributions.length;
  const amountByContribution = input.financeView
    ? new Map(input.financialAmounts
      .map((a) => [a.contribution_id, a.amount]))
    : new Map<string, number>();
  const types = sponsorTypes(sponsor, contributions);
  const issuedCivil = civilDateOf(input.issuedAt);

  const dataRows: SponsorDocumentRow[] = [
    { label: 'Empresa', value: sponsor.name },
    {
      label: 'Segmento',
      value: clean(sponsor.segment) ?? 'Não cadastrado',
    },
    {
      label: 'Status do patrocínio',
      value: sponsorStatusLabel(sponsorStatus(sponsor)),
    },
    {
      label: 'Plano',
      value: plan ? `Plano ${plan.name}` : 'Sem plano vinculado',
    },
    {
      label: 'Tipos de apoio fornecidos',
      value: types.length
        ? types.map((t) => sponsorTypeLabel(t)).join(' · ')
        : 'Não cadastrados',
    },
    {
      label: 'Período',
      value: periodLabel(sponsor.starts_at, sponsor.ends_at),
    },
    {
      label: 'Renovação',
      value: clean(sponsor.renewal_at)
        ? fmtDate(sponsor.renewal_at) : 'Não cadastrada',
    },
  ];
  if (plan) {
    dataRows.push({
      label: 'Nível de contribuição esperado do plano',
      value: clean(plan.contribution_description)
        ?? 'Ainda não definido pela equipe',
    });
    if (input.financeView) {
      const expected = input.planAmount
        && input.planAmount.plan_id === plan.id
        ? input.planAmount.expected_amount : null;
      dataRows.push({
        label: 'Valor esperado do plano',
        value: expected != null
          ? fmtMoney(expected)
          : 'Ainda não definido pela equipe',
      });
    }
  }

  // Detalhe do apoio em linhas (D2): descrição, valor nomeado em
  // negrito e período ou recebimento, cada um na sua linha.
  const supportRows: [string, SponsorDocumentCellLine[]][] =
    activeContributions.map((contribution) => {
      const lines: SponsorDocumentCellLine[] = [{
        text: clean(contribution.description)
          ?? 'Sem descrição cadastrada.',
      }];
      if (input.financeView) {
        const value = contributionValueLabel(
          contribution, amountByContribution.get(contribution.id));
        if (value) lines.push({ text: value, strong: true });
      }
      if (clean(contribution.starts_at) || clean(contribution.ends_at)) {
        lines.push({
          text: `Período: ${periodLabel(
            contribution.starts_at, contribution.ends_at)}.`,
        });
      }
      if (clean(contribution.received_at)) {
        lines.push({
          text: `Recebido em ${fmtDate(contribution.received_at)}.`,
        });
      }
      return [
        `${sponsorshipKindLabel(contribution.kind)} · `
          + contributionStatusLabel(contribution.status),
        lines,
      ];
    });

  const planCounterparties = plan
    ? activePlanCounterparties(plan.id, input.planCounterparties)
    : [];
  const checklist = input.checklist
    .filter((item) => item.sponsor_id === sponsor.id);
  const promised = activeContributions.filter((c) =>
    clean(c.counterparty_promised)
    || (c.counterparty_status
      && c.counterparty_status !== 'nao_aplica'));
  const counterparties = unifyCounterparties({
    plan, planCounterparties, checklist, promised,
  });
  // Fonte vazia continua declarada, sem repetir item: a declaração
  // fica em nota curta abaixo da lista unificada.
  const counterpartyNotes: string[] = [];
  if (counterparties.length === 0) {
    counterpartyNotes.push(plan
      ? 'Contrapartidas ainda não definidas pela equipe '
        + 'para esta empresa.'
      : 'Empresa sem plano vinculado e sem contrapartida '
        + 'registrada para listar.');
  } else {
    if (plan && planCounterparties.length === 0) {
      counterpartyNotes.push(
        'Contrapartidas do plano ainda não definidas pela equipe.');
    }
    if (!plan) {
      counterpartyNotes.push(
        'Empresa sem plano vinculado. A lista traz só o que está '
        + 'registrado para esta empresa.');
    }
    if (checklist.length === 0) {
      counterpartyNotes.push(
        'Nenhum item de checklist herdado registrado '
        + 'para esta empresa.');
    }
    if (promised.length === 0) {
      counterpartyNotes.push(
        'Nenhuma contrapartida prometida por apoio registrado.');
    }
  }

  const achievements = input.achievements ?? null;
  const highlightFacts = achievements?.facts.slice(0, 5) ?? [];
  const extraFacts = achievements?.facts.slice(5) ?? [];
  const history: SponsorDocumentHistoryItem[] =
    (achievements?.history ?? []).map((row) => ({
      title: `${row.year ? `${row.year} · ` : ''}${row.competition}`
        + `, protótipo ${row.prototype}`,
      result: `Colocação geral: ${row.overall}. `
        + `Provas: ${row.events}.`,
      awards: `Premiações: ${row.awards}.`,
      sourceUrl: row.sourceUrl,
    }));

  return {
    title: sponsor.name,
    subtitle: plan
      ? `Plano ${plan.name} · Documento para patrocinador`
      : 'Documento para patrocinador · Sem plano vinculado',
    issuedLabel: `Emitido em ${fmtDate(input.issuedAt)}`,
    fileName: 'calangotec-documento-patrocinador-'
      + `${slugify(sponsor.name)}${issuedCivil ? `-${issuedCivil}` : ''}`,
    opening: openingLine({ sponsor, plan }),
    dataRows,
    sections: [
      {
        title: 'Apoio registrado',
        intro: 'Apoios cadastrados pela equipe para esta empresa, '
          + 'cada um com o estado atual do registro.',
        table: supportRows.length ? {
          head: ['Apoio', 'Detalhe'],
          rows: supportRows,
        } : undefined,
        notes: [
          ...(supportRows.length === 0
            ? ['Nenhum apoio registrado para esta empresa '
              + 'no cadastro da equipe.']
            : []),
          ...(cancelledCount > 0
            ? [`${cancelledCount} ${cancelledCount === 1
              ? 'apoio cancelado ficou' : 'apoios cancelados ficaram'} `
              + 'fora deste documento.']
            : []),
        ],
      },
      {
        title: 'Contrapartidas',
        intro: 'O que a equipe entrega em troca do apoio, numa '
          + 'lista só, com o estado de cada item.',
        counterparties: counterparties.length
          ? counterparties : undefined,
        notes: counterpartyNotes,
      },
      {
        title: 'Conquistas da equipe',
        intro: 'Histórico esportivo calculado do cadastro da '
          + 'CalangoTec Baja.',
        highlights: highlightFacts.length ? highlightFacts : undefined,
        table: extraFacts.length ? {
          head: ['Melhor por prova', 'Registro'],
          rows: extraFacts.map(
            (fact): [string, string] => [fact.label, fact.value]),
        } : undefined,
        history: history.length ? history : undefined,
        notes: history.length === 0
          ? ['Sem histórico de competições cadastrado para listar '
            + 'neste documento.']
          : [],
      },
    ],
    closing: SPONSOR_DOCUMENT_CLOSING,
  };
}
