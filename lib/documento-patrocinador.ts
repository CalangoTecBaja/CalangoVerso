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

export interface SponsorDocumentGroup {
  title: string;
  items: string[];
  emptyNote: string;
}

export interface SponsorDocumentSection {
  title: string;
  intro?: string;
  table?: { head: [string, string]; rows: [string, string][] };
  groups?: SponsorDocumentGroup[];
  numbered?: string[];
  notes?: string[];
}

export interface SponsorDocument {
  title: string;
  subtitle: string;
  issuedLabel: string;
  fileName: string;
  dataRows: SponsorDocumentRow[];
  sections: SponsorDocumentSection[];
  closing: string;
}

/** Conquistas reaproveitadas do modelo de história esportiva
 *  (sponsorshipExport em lib/historia.ts), sem participantes,
 *  observações internas ou dado de membro. */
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

  const supportRows: [string, string][] = activeContributions
    .map((contribution) => {
      const parts = [
        clean(contribution.description)
          ?? 'Sem descrição cadastrada.',
      ];
      if (input.financeView) {
        const value = contributionValueLabel(
          contribution, amountByContribution.get(contribution.id));
        if (value) parts.push(value);
      }
      if (clean(contribution.starts_at) || clean(contribution.ends_at)) {
        parts.push(
          `Período: ${periodLabel(
            contribution.starts_at, contribution.ends_at)}.`);
      }
      if (clean(contribution.received_at)) {
        parts.push(`Recebido em ${fmtDate(contribution.received_at)}.`);
      }
      return [
        `${sponsorshipKindLabel(contribution.kind)} · `
          + contributionStatusLabel(contribution.status),
        parts.join(' '),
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

  const achievements = input.achievements ?? null;
  const historyItems = (achievements?.history ?? []).map((row) => {
    const parts = [
      `${row.year ? `${row.year} · ` : ''}${row.competition}, `
        + `protótipo ${row.prototype}. Colocação geral: ${row.overall}. `
        + `Provas: ${row.events}. Premiações: ${row.awards}.`,
    ];
    if (row.sourceUrl) parts.push(`Fonte oficial: ${row.sourceUrl}`);
    return parts.join(' ');
  });

  return {
    title: sponsor.name,
    subtitle: plan
      ? `Plano ${plan.name} · Documento para patrocinador`
      : 'Documento para patrocinador · Sem plano vinculado',
    issuedLabel: `Emitido em ${fmtDate(input.issuedAt)}`,
    fileName: 'calangotec-documento-patrocinador-'
      + `${slugify(sponsor.name)}${issuedCivil ? `-${issuedCivil}` : ''}`,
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
        intro: 'As contrapartidas aparecem separadas pela fonte: '
          + 'catálogo do plano, checklist herdado para esta empresa '
          + 'e promessa ligada a um apoio registrado.',
        groups: [
          {
            title: plan
              ? `Do catálogo do Plano ${plan.name}`
              : 'Do catálogo do plano',
            items: planCounterparties.map((item) =>
              clean(item.description)
                ? `${item.title}. ${clean(item.description)}`
                : item.title),
            emptyNote: plan
              ? 'Contrapartidas do plano ainda não definidas '
                + 'pela equipe.'
              : 'Empresa sem plano vinculado. Não há contrapartidas '
                + 'de plano para listar.',
          },
          {
            title: 'Do checklist herdado para esta empresa',
            items: checklist.map((item) =>
              `${item.title}. ${checklistStatusLabel(item)}.`),
            emptyNote: 'Nenhum item de checklist herdado registrado '
              + 'para esta empresa.',
          },
          {
            title: 'Prometidas por apoio registrado',
            items: promised.map((contribution) => {
              const parts = [
                `${sponsorshipKindLabel(contribution.kind)}: `
                  + (clean(contribution.counterparty_promised)
                    ?? 'contrapartida sem texto cadastrado'),
                counterpartyStatusLabel(
                  contribution.counterparty_status),
              ];
              if (contribution.counterparty_status === 'entregue'
                && clean(contribution.counterparty_delivered_at)) {
                parts.push('entregue em '
                  + fmtDate(contribution.counterparty_delivered_at));
              } else if (clean(contribution.counterparty_due_at)) {
                parts.push('prazo '
                  + fmtDate(contribution.counterparty_due_at));
              }
              return `${parts.join(' · ')}.`;
            }),
            emptyNote: 'Nenhuma contrapartida prometida por apoio '
              + 'registrado.',
          },
        ],
      },
      {
        title: 'Conquistas da equipe',
        intro: 'Histórico esportivo calculado do cadastro da '
          + 'CalangoTec Baja.',
        table: achievements && achievements.facts.length ? {
          head: ['Indicador', 'Registro'],
          rows: achievements.facts.map(
            (fact): [string, string] => [fact.label, fact.value]),
        } : undefined,
        numbered: historyItems.length ? historyItems : undefined,
        notes: historyItems.length === 0
          ? ['Sem histórico de competições cadastrado para listar '
            + 'neste documento.']
          : [],
      },
    ],
    closing: `Documento emitido em ${fmtDate(input.issuedAt)} a partir `
      + 'do cadastro da equipe. Campo sem cadastro aparece declarado '
      + 'como não cadastrado, sem valor ou contrapartida inventados. '
      + 'Toda equipe tem uma história. A nossa tem um verso.',
  };
}
