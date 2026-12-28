'use client';

import {
  Award, Banknote, BadgePercent, Cog, Crown, FileText, Gem,
  GraduationCap, Handshake, History, KeyRound, Medal, Pencil,
  Percent, Plus, Sparkles, Trash2, Wrench, type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { PROTOTYPE_PHOTO_BUCKET } from '@/lib/cover-photo';
import { currentPrototype, currentSeason } from '@/lib/dashboard';
import { sponsorDocument } from '@/lib/documento-patrocinador';
import { fmtDate, fmtDateTime, fmtMoney } from '@/lib/format';
import { sponsorshipExport } from '@/lib/historia';
import { canHierarquia as can } from '@/lib/hierarquia';
import {
  CONTRIBUTION_STATUSES, COUNTERPARTY_STATUSES, SPONSORSHIP_KINDS,
  SPONSOR_STATUSES, SPONSOR_TYPES, activePlanCounterparties,
  contributionStatusLabel, counterpartyStatusLabel,
  filterSponsors, legacyStageForStatus, normalizeSponsorTypes,
  planOfSponsor, projectedTransactionStatus, sponsorStatus,
  sponsorStatusLabel, sponsorTypeLabel, sponsorTypes,
  sponsorshipKindLabel, sponsorshipPlanSummaries, sponsorshipPlans,
  sponsorshipPlanVisual, sponsorshipSummary, sponsorshipVerbaByYear,
  type ContributionStatus, type CounterpartyStatus,
  type SponsorshipKind, type SponsorStatus, type SponsorType,
} from '@/lib/patrocinios';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { useHub } from '@/lib/store';
import type {
  Sponsor, SponsorshipContribution, SponsorshipPlan,
} from '@/lib/types';
import { tabHeader } from '@/lib/nav';
import {
  btnGhost, btnPrimary, cardCls, chipCls, ConfirmDeleteModal, Field,
  inputCls,
  Modal, PageHeader, RestrictedNotice,
} from '../ui';
import { SponsorDocumentDialog } from './documento-patrocinador';
import { ScopeNotice } from './escopo';
import {
  competitionAwards, competitionEntries, competitionResults,
  coverPathOf,
} from './participacoes-base';
import { StoredPhoto } from './participacoes-resumo';
import {
  CompactEmpty, FilterBar, IndicatorStrip, Pill, SectionBlock,
} from './shared';

const statusTone = (status: SponsorStatus) =>
  status === 'ativo' ? 'green' as const
    : status === 'negociacao' ? 'yellow' as const
      : status === 'recusado' || status === 'nao_renovou'
        ? 'red' as const : 'neutral' as const;

/** Ícone de cada plano no selo e no cartão do plano. */
const PLAN_ICONS: Record<string, LucideIcon> = {
  bronze: Medal, prata: Award, ouro: Crown, platina: Gem,
  diamante: Sparkles,
};

/** Ícone de cada tipo de patrocínio fornecido pela empresa. */
const SPONSOR_TYPE_ICONS: Record<SponsorType, LucideIcon> = {
  dinheiro: Banknote, pecas: Cog, ferramentas: Wrench,
  licenca_software: KeyRound, servicos: Handshake,
  desconto_produtos: Percent, desconto_servicos: BadgePercent,
  treinamentos: GraduationCap,
};

function useSponsorshipAccess() {
  const { currentUser, gestaoNucleos, nucleoMembers } = useHub();
  const nucleo = gestaoNucleos.find(
    (n) => n.slug === 'patrocinios-parcerias');
  const inNucleo = Boolean(currentUser && nucleo && nucleoMembers.some(
    (m) => m.user_id === currentUser.id && m.nucleo_id === nucleo.id));
  return {
    inNucleo,
    canManage: can(currentUser, 'sponsors.manage') || inNucleo,
    canSeeContact: can(currentUser, 'sponsors.manage')
      || can(currentUser, 'finance.view') || inNucleo,
    canSeeValue: can(currentUser, 'finance.view'),
  };
}

interface SponsorForm {
  name: string; segment: string; status: SponsorStatus; plan_id: string;
  sponsorship_types: SponsorType[];
  starts_at: string; ends_at: string; renewal_at: string;
  notes: string; contact_name: string; contact_email: string;
  contact_phone: string; private_notes: string;
}

const emptySponsorForm: SponsorForm = {
  name: '', segment: '', status: 'negociacao', plan_id: '',
  sponsorship_types: [], starts_at: '',
  ends_at: '', renewal_at: '', notes: '', contact_name: '',
  contact_email: '', contact_phone: '', private_notes: '',
};

interface ContributionForm {
  kind: SponsorshipKind; description: string;
  estimated_value: string; financial_amount: string;
  status: ContributionStatus; starts_at: string; ends_at: string;
  received_at: string; counterparty_promised: string;
  counterparty_status: CounterpartyStatus;
  counterparty_due_at: string; counterparty_delivered_at: string;
}

const emptyContributionForm: ContributionForm = {
  kind: 'financeiro', description: '', estimated_value: '',
  financial_amount: '', status: 'previsto', starts_at: '',
  ends_at: '', received_at: '', counterparty_promised: '',
  counterparty_status: 'nao_aplica', counterparty_due_at: '',
  counterparty_delivered_at: '',
};

interface PlanForm {
  name: string; color: string; contribution_description: string;
  expected_amount: string; counterparties: string;
}

const dateInput = (value?: string | null) =>
  value ? value.slice(0, 10) : '';
const orNull = (value: string) => value.trim() ? value.trim() : null;
const numberOrNull = (value: string) => {
  if (!value.trim()) return null;
  const parsed = Number(value.replace(',', '.'));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

export function GestaoPatrociniosModule() {
  const {
    mode, data, addRecordReturning, updateRecord, removeRecord,
    refreshCollections, toast,
  } = useHub();
  const access = useSponsorshipAccess();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [planFilter, setPlanFilter] = useState('');
  const [groupByPlan, setGroupByPlan] = useState(true);
  const [editingPlan, setEditingPlan] =
    useState<SponsorshipPlan | null>(null);
  const [planForm, setPlanForm] = useState<PlanForm>({
    name: '', color: '#FFCC00', contribution_description: '',
    expected_amount: '', counterparties: '',
  });
  const [editingSponsor, setEditingSponsor] =
    useState<Sponsor | 'new' | null>(null);
  const [sponsorForm, setSponsorForm] = useState(emptySponsorForm);
  const [detail, setDetail] = useState<Sponsor | null>(null);
  const [editingContribution, setEditingContribution] = useState<{
    sponsor: Sponsor;
    contribution: SponsorshipContribution | 'new';
  } | null>(null);
  const [contributionForm, setContributionForm] =
    useState(emptyContributionForm);
  const [deleteSponsor, setDeleteSponsor] = useState<Sponsor | null>(null);
  const [deleteContribution, setDeleteContribution] =
    useState<SponsorshipContribution | null>(null);
  const [saving, setSaving] = useState(false);

  const summary = useMemo(() => sponsorshipSummary({
    sponsors: data.sponsors,
    contributions: data.sponsorship_contributions,
    financialAmounts: data.sponsorship_financial_amounts,
    transactions: data.financial_transactions,
  }), [data]);
  const plans = useMemo(
    () => sponsorshipPlans(data.sponsorship_plans),
    [data.sponsorship_plans]);
  const planSummaries = useMemo(() => sponsorshipPlanSummaries({
    plans: data.sponsorship_plans,
    sponsors: data.sponsors,
    checklist: data.sponsor_plan_counterparties,
  }), [data]);
  const expectedByPlan = useMemo(() => new Map(
    data.sponsorship_plan_amounts.map(
      (a) => [a.plan_id, a.expected_amount])),
  [data.sponsorship_plan_amounts]);
  const sponsors = useMemo(() => filterSponsors({
    sponsors: data.sponsors,
    contributions: data.sponsorship_contributions,
    query, status: statusFilter, type: typeFilter, planId: planFilter,
  }).sort((a, b) => {
    const order = ['ativo', 'negociacao', 'nao_renovou', 'encerrado', 'recusado'];
    // Agrupado, o melhor plano vem primeiro e quem não tem plano
    // fica por último: nível maior primeiro, sem plano vale zero.
    const planOrder = (sponsor: Sponsor) => groupByPlan
      ? planOfSponsor(sponsor, data.sponsorship_plans)?.sort_order ?? 0
      : 0;
    return planOrder(b) - planOrder(a)
      || order.indexOf(sponsorStatus(a)) - order.indexOf(sponsorStatus(b))
      || a.name.localeCompare(b.name);
  }), [data, query, statusFilter, typeFilter, planFilter, groupByPlan]);
  const amountByContribution = useMemo(() => new Map(
    data.sponsorship_financial_amounts.map(
      (a) => [a.contribution_id, a.amount])),
  [data.sponsorship_financial_amounts]);
  const detailSponsor = detail
    ? data.sponsors.find((s) => s.id === detail.id) ?? null : null;
  // Documento para patrocinador: porta única no cartão da empresa.
  // A data de emissão nasce no clique e fica fixa enquanto a folha
  // estiver aberta.
  const [documentFor, setDocumentFor] = useState<{
    sponsorId: string; issuedAt: string;
  } | null>(null);
  const documentSponsor = documentFor
    ? data.sponsors.find((s) => s.id === documentFor.sponsorId)
      ?? null
    : null;
  const sponsorDoc = documentFor && documentSponsor
    ? sponsorDocument({
      sponsor: documentSponsor,
      plans: data.sponsorship_plans,
      // Sem finance.view o valor nem é entregue ao modelo, e o
      // modelo também trava por dentro: defesa em duas camadas.
      planAmount: access.canSeeValue
        ? data.sponsorship_plan_amounts.find(
          (a) => a.plan_id === documentSponsor.plan_id) ?? null
        : null,
      planCounterparties: data.sponsorship_plan_counterparties,
      checklist: data.sponsor_plan_counterparties,
      contributions: data.sponsorship_contributions,
      financialAmounts: access.canSeeValue
        ? data.sponsorship_financial_amounts : [],
      financeView: access.canSeeValue,
      issuedAt: documentFor.issuedAt,
      achievements: sponsorshipExport({
        seasons: data.seasons,
        prototypes: data.prototypes,
        competitions: data.competitions,
        entries: competitionEntries(data),
        results: competitionResults(data),
        awards: competitionAwards(data),
      }),
    })
    : null;
  // Foto do protótipo atual (D3): só com capa cadastrada, pequena,
  // sem imagem inventada quando não houver foto.
  const documentPrototype = documentFor
    ? currentPrototype(data, currentSeason(data)) : null;
  const documentCover = documentPrototype
    ? coverPathOf(documentPrototype) : null;

  const openSponsor = (sponsor: Sponsor | 'new') => {
    if (sponsor === 'new') {
      setSponsorForm(emptySponsorForm);
    } else {
      const contact = data.sponsor_contacts.find(
        (c) => c.sponsor_id === sponsor.id);
      setSponsorForm({
        name: sponsor.name,
        segment: sponsor.segment ?? '',
        status: sponsorStatus(sponsor),
        plan_id: sponsor.plan_id ?? '',
        sponsorship_types: sponsorTypes(
          sponsor, data.sponsorship_contributions),
        starts_at: dateInput(sponsor.starts_at),
        ends_at: dateInput(sponsor.ends_at),
        renewal_at: dateInput(sponsor.renewal_at),
        notes: sponsor.notes ?? '',
        contact_name: contact?.contact_name ?? '',
        contact_email: contact?.contact_email ?? '',
        contact_phone: contact?.contact_phone ?? '',
        private_notes: contact?.private_notes ?? '',
      });
    }
    setEditingSponsor(sponsor);
  };

  const saveSponsor = async () => {
    if (!sponsorForm.name.trim()) {
      toast('Informe a empresa.', 'erro');
      return;
    }
    if (sponsorForm.starts_at && sponsorForm.ends_at
      && sponsorForm.ends_at < sponsorForm.starts_at) {
      toast('O fim do período não pode ser antes do início.', 'erro');
      return;
    }
    setSaving(true);
    const patch = {
      name: sponsorForm.name.trim(),
      segment: orNull(sponsorForm.segment),
      status: sponsorForm.status,
      plan_id: sponsorForm.plan_id || null,
      sponsorship_types: normalizeSponsorTypes(
        sponsorForm.sponsorship_types),
      stage: legacyStageForStatus(sponsorForm.status),
      starts_at: orNull(sponsorForm.starts_at),
      ends_at: orNull(sponsorForm.ends_at),
      renewal_at: orNull(sponsorForm.renewal_at),
      notes: orNull(sponsorForm.notes),
    };
    const sponsorId = editingSponsor === 'new'
      ? await addRecordReturning('sponsors', patch)
      : editingSponsor
        && await updateRecord('sponsors', editingSponsor.id, patch)
        ? editingSponsor.id : null;
    if (!sponsorId) { setSaving(false); return; }
    if (access.canSeeContact) {
      const contactPatch = {
        sponsor_id: sponsorId,
        contact_name: orNull(sponsorForm.contact_name),
        contact_email: orNull(sponsorForm.contact_email),
        contact_phone: orNull(sponsorForm.contact_phone),
        private_notes: orNull(sponsorForm.private_notes),
      };
      const existing = data.sponsor_contacts.find(
        (c) => c.sponsor_id === sponsorId);
      const contactOk = existing
        ? await updateRecord('sponsor_contacts', existing.id, contactPatch)
        : Boolean(await addRecordReturning('sponsor_contacts', contactPatch));
      if (!contactOk) {
        setSaving(false);
        toast('Empresa salva, mas o contato restrito não gravou. Confira e salve de novo.', 'erro');
        return;
      }
    }
    setSaving(false);
    setEditingSponsor(null);
    toast(editingSponsor === 'new'
      ? 'Patrocinador cadastrado.' : 'Patrocinador atualizado.');
    if (mode === 'supabase') {
      await refreshCollections([
        'sponsors', 'sponsor_contacts', 'sponsor_status_history',
        'sponsor_plan_history', 'sponsor_plan_counterparties',
      ]);
    }
  };

  const openContribution = (
    sponsor: Sponsor,
    contribution: SponsorshipContribution | 'new',
  ) => {
    if (contribution === 'new') {
      setContributionForm(emptyContributionForm);
    } else {
      setContributionForm({
        kind: contribution.kind,
        description: contribution.description ?? '',
        estimated_value: contribution.estimated_value == null
          ? '' : String(contribution.estimated_value),
        financial_amount: access.canSeeValue
          && amountByContribution.has(contribution.id)
          ? String(amountByContribution.get(contribution.id)) : '',
        status: contribution.status,
        starts_at: dateInput(contribution.starts_at),
        ends_at: dateInput(contribution.ends_at),
        received_at: dateInput(contribution.received_at),
        counterparty_promised: contribution.counterparty_promised ?? '',
        counterparty_status: contribution.counterparty_status ?? 'nao_aplica',
        counterparty_due_at: dateInput(contribution.counterparty_due_at),
        counterparty_delivered_at:
          dateInput(contribution.counterparty_delivered_at),
      });
    }
    setEditingContribution({ sponsor, contribution });
  };

  const saveContributionDemo = async (
    sponsor: Sponsor,
    contribution: SponsorshipContribution | 'new',
  ): Promise<boolean> => {
    const patch = {
      sponsor_id: sponsor.id,
      kind: contributionForm.kind,
      description: orNull(contributionForm.description),
      estimated_value: contributionForm.kind === 'financeiro'
        ? null : numberOrNull(contributionForm.estimated_value),
      status: contributionForm.status,
      starts_at: orNull(contributionForm.starts_at),
      ends_at: orNull(contributionForm.ends_at),
      received_at: orNull(contributionForm.received_at),
      counterparty_promised: orNull(contributionForm.counterparty_promised),
      counterparty_status: contributionForm.counterparty_status,
      counterparty_due_at: orNull(contributionForm.counterparty_due_at),
      counterparty_delivered_at:
        orNull(contributionForm.counterparty_delivered_at),
    };
    const contributionId = contribution === 'new'
      ? await addRecordReturning('sponsorship_contributions', patch)
      : await updateRecord('sponsorship_contributions', contribution.id, patch)
        ? contribution.id : null;
    if (!contributionId) return false;
    const amount = numberOrNull(contributionForm.financial_amount)
      ?? amountByContribution.get(contributionId) ?? null;
    const existingAmount = data.sponsorship_financial_amounts.find(
      (a) => a.contribution_id === contributionId);
    if (contributionForm.kind === 'financeiro' && amount !== null) {
      if (existingAmount) {
        await updateRecord(
          'sponsorship_financial_amounts', existingAmount.id, { amount });
      } else {
        await addRecordReturning('sponsorship_financial_amounts', {
          contribution_id: contributionId, amount,
        });
      }
    } else if (existingAmount) {
      await removeRecord('sponsorship_financial_amounts', existingAmount.id);
    }
    const txStatus = contributionForm.kind === 'financeiro'
      ? projectedTransactionStatus(contributionForm.status) : null;
    const existingTx = data.financial_transactions.find(
      (t) => t.sponsorship_contribution_id === contributionId);
    if (txStatus && amount !== null) {
      const txPatch = {
        description: `Patrocínio de ${sponsor.name}`
          + (contributionForm.description.trim()
            ? `: ${contributionForm.description.trim()}` : ''),
        category: 'Patrocínio', type: 'receita' as const, amount,
        status: txStatus,
        due_at: txStatus === 'previsto'
          ? contributionForm.received_at || contributionForm.ends_at || undefined
          : undefined,
        paid_at: txStatus === 'realizado'
          ? contributionForm.received_at
            || new Date().toISOString().slice(0, 10)
          : undefined,
        sponsor_id: sponsor.id,
        sponsorship_contribution_id: contributionId,
      };
      if (existingTx) {
        await updateRecord('financial_transactions', existingTx.id, txPatch);
      } else {
        await addRecordReturning('financial_transactions', txPatch);
      }
    } else if (existingTx && existingTx.status !== 'cancelado') {
      await updateRecord('financial_transactions', existingTx.id, {
        status: 'cancelado',
      });
    }
    return true;
  };

  const saveContribution = async () => {
    if (!editingContribution) return;
    const { sponsor, contribution } = editingContribution;
    if (contributionForm.kind === 'financeiro'
      && contribution === 'new'
      && numberOrNull(contributionForm.financial_amount) === null) {
      toast('Informe o valor da contribuição financeira.', 'erro');
      return;
    }
    if (contributionForm.starts_at && contributionForm.ends_at
      && contributionForm.ends_at < contributionForm.starts_at) {
      toast('O fim do período não pode ser antes do início.', 'erro');
      return;
    }
    setSaving(true);
    let ok = false;
    if (mode === 'demo') {
      ok = await saveContributionDemo(sponsor, contribution);
    } else {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) {
        toast('Supabase não configurado neste ambiente.', 'erro');
      } else {
        const { error } = await supabase.rpc(
          'save_sponsorship_contribution', {
            p_id: contribution === 'new' ? null : contribution.id,
            p_sponsor_id: sponsor.id,
            p_kind: contributionForm.kind,
            p_description: orNull(contributionForm.description),
            p_estimated_value: contributionForm.kind === 'financeiro'
              ? null : numberOrNull(contributionForm.estimated_value),
            p_financial_amount: contributionForm.kind === 'financeiro'
              ? numberOrNull(contributionForm.financial_amount) : null,
            p_status: contributionForm.status,
            p_starts_at: orNull(contributionForm.starts_at),
            p_ends_at: orNull(contributionForm.ends_at),
            p_received_at: orNull(contributionForm.received_at),
            p_counterparty_promised:
              orNull(contributionForm.counterparty_promised),
            p_counterparty_status: contributionForm.counterparty_status,
            p_counterparty_due_at:
              orNull(contributionForm.counterparty_due_at),
            p_counterparty_delivered_at:
              orNull(contributionForm.counterparty_delivered_at),
          });
        if (error) {
          toast(/save_sponsorship_contribution|function .* does not exist/i
            .test(error.message)
            ? 'Patrocínios na Gestão indisponível neste ambiente: falta aplicar a migration 0046 no Supabase. Nada foi gravado.'
            : `Erro ao salvar: ${error.message}`, 'erro');
        } else {
          ok = true;
          await refreshCollections([
            'sponsors', 'sponsorship_contributions',
            'sponsorship_financial_amounts', 'financial_transactions',
            'finance_dashboard', 'sponsor_status_history',
          ]);
        }
      }
    }
    setSaving(false);
    if (ok) {
      setEditingContribution(null);
      toast(contributionForm.kind === 'financeiro'
        && (contributionForm.status === 'confirmado'
          || contributionForm.status === 'entregue')
        ? 'Contribuição salva e verba projetada no Financeiro.'
        : 'Contribuição salva.');
    }
  };

  const removeContribution = async (
    contribution: SponsorshipContribution,
  ): Promise<boolean> => {
    if (mode === 'demo') {
      return removeRecord('sponsorship_contributions', contribution.id);
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return false;
    const { error } = await supabase.rpc(
      'delete_sponsorship_contribution', { p_id: contribution.id });
    if (error) {
      toast(`Erro ao excluir: ${error.message}`, 'erro');
      return false;
    }
    await refreshCollections([
      'sponsors', 'sponsorship_contributions',
      'sponsorship_financial_amounts', 'financial_transactions',
      'finance_dashboard', 'sponsor_status_history',
    ]);
    return true;
  };

  const openPlan = (plan: SponsorshipPlan) => {
    setPlanForm({
      name: plan.name,
      color: plan.color,
      contribution_description: plan.contribution_description ?? '',
      expected_amount: access.canSeeValue
        && expectedByPlan.has(plan.id)
        ? String(expectedByPlan.get(plan.id)) : '',
      counterparties: activePlanCounterparties(
        plan.id, data.sponsorship_plan_counterparties)
        .map((c) => c.title).join('\n'),
    });
    setEditingPlan(plan);
  };

  const savePlan = async () => {
    if (!editingPlan) return;
    if (!/^#[0-9A-Fa-f]{6}$/.test(planForm.color.trim())) {
      toast('Informe a cor do plano em hexadecimal, como #D4AF37.', 'erro');
      return;
    }
    const titles = [...new Set(planForm.counterparties
      .split('\n').map((t) => t.trim()).filter(Boolean))];
    const expected = numberOrNull(planForm.expected_amount);
    setSaving(true);
    let ok = false;
    if (mode === 'demo') {
      ok = await updateRecord('sponsorship_plans', editingPlan.id, {
        name: planForm.name.trim() || editingPlan.name,
        color: planForm.color.trim(),
        contribution_description:
          orNull(planForm.contribution_description),
      });
      if (ok && access.canSeeValue) {
        const existingAmount = data.sponsorship_plan_amounts.find(
          (a) => a.plan_id === editingPlan.id);
        if (expected !== null && existingAmount) {
          await updateRecord('sponsorship_plan_amounts',
            existingAmount.id, { expected_amount: expected });
        } else if (expected !== null) {
          await addRecordReturning('sponsorship_plan_amounts', {
            plan_id: editingPlan.id, expected_amount: expected,
          });
        } else if (existingAmount) {
          await removeRecord(
            'sponsorship_plan_amounts', existingAmount.id);
        }
      }
      if (ok) {
        const current = data.sponsorship_plan_counterparties
          .filter((c) => c.plan_id === editingPlan.id);
        for (const item of current) {
          const wanted = titles.some((t) =>
            t.toLowerCase() === item.title.trim().toLowerCase());
          if (item.is_active !== false && !wanted) {
            await updateRecord('sponsorship_plan_counterparties',
              item.id, { is_active: false });
          }
        }
        for (const [index, title] of titles.entries()) {
          const existing = current.find((c) =>
            c.title.trim().toLowerCase() === title.toLowerCase());
          if (existing) {
            await updateRecord('sponsorship_plan_counterparties',
              existing.id, { is_active: true, sort_order: index + 1 });
          } else {
            await addRecordReturning(
              'sponsorship_plan_counterparties', {
                plan_id: editingPlan.id, title,
                sort_order: index + 1, is_active: true,
              });
          }
        }
      }
    } else {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) {
        toast('Supabase não configurado neste ambiente.', 'erro');
      } else {
        const { error } = await supabase.rpc('save_sponsorship_plan', {
          p_plan_id: editingPlan.id,
          p_name: planForm.name.trim() || editingPlan.name,
          p_color: planForm.color.trim(),
          p_contribution_description:
            orNull(planForm.contribution_description),
          p_expected_amount: access.canSeeValue ? expected : null,
          p_counterparties: titles,
          p_clear_expected: access.canSeeValue && expected === null,
        });
        if (error) {
          toast(/save_sponsorship_plan|function .* does not exist/i
            .test(error.message)
            ? 'Planos de patrocínio indisponíveis neste ambiente: falta aplicar a migration 0051 no Supabase. Nada foi gravado.'
            : `Erro ao salvar o plano: ${error.message}`, 'erro');
        } else {
          ok = true;
          await refreshCollections([
            'sponsorship_plans', 'sponsorship_plan_amounts',
            'sponsorship_plan_counterparties',
            'sponsor_plan_counterparties',
          ]);
        }
      }
    }
    setSaving(false);
    if (ok) {
      setEditingPlan(null);
      toast(`Plano ${planForm.name.trim() || editingPlan.name} atualizado.`);
    }
  };

  const toggleChecklist = async (
    itemId: string, status: 'pendente' | 'entregue',
  ) => {
    const ok = await updateRecord('sponsor_plan_counterparties', itemId, {
      status,
      delivered_at: status === 'entregue'
        ? new Date().toISOString().slice(0, 10) : null,
    });
    if (ok) {
      toast(status === 'entregue'
        ? 'Contrapartida do plano marcada como entregue.'
        : 'Contrapartida do plano voltou para pendente.');
    }
  };


  return (
    <div>
      <PageHeader
        {...tabHeader('patrocinios', 'patrocinios')}
        actions={access.canManage && (
          <button type="button" className={btnPrimary}
            onClick={() => openSponsor('new')}>
            <Plus size={16} /> Novo patrocinador
          </button>
        )}
      />
      <IndicatorStrip label="Patrocínios em números" items={[
        {
          label: 'Ativos', value: summary.ativos, tone: 'green',
          active: statusFilter === 'ativo',
          onClick: () => setStatusFilter(
            statusFilter === 'ativo' ? '' : 'ativo'),
        },
        {
          label: 'Em negociação', value: summary.negociacao, tone: 'yellow',
          active: statusFilter === 'negociacao',
          onClick: () => setStatusFilter(
            statusFilter === 'negociacao' ? '' : 'negociacao'),
        },
        {
          label: 'Não renovaram', value: summary.naoRenovaram, tone: 'red',
          active: statusFilter === 'nao_renovou',
          onClick: () => setStatusFilter(
            statusFilter === 'nao_renovou' ? '' : 'nao_renovou'),
        },
        {
          label: 'Verba recebida',
          value: access.canSeeValue
            ? fmtMoney(summary.verbaRecebida) : 'Restrito',
          hint: access.canSeeValue
            ? `${fmtMoney(summary.verbaConfirmada)} confirmado a receber`
            : 'Valor só com acesso ao Financeiro',
          tone: 'green',
        },
        {
          label: 'Contrapartidas pendentes',
          value: summary.contrapartidasPendentes,
          hint: `${summary.contrapartidasEntregues} entregues`,
          tone: summary.contrapartidasPendentes ? 'yellow' : 'neutral',
        },
      ]} />
      {access.canManage && (
        <ScopeNotice className="mb-4"
          target={{ area: 'patrocinio', action: 'editar' }} />
      )}
      <SectionBlock title="Planos de patrocínio"
        subtitle="Valor esperado só aparece com acesso ao Financeiro."
        className="mb-4">
        <details>
          <summary className="flex min-h-10 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold">
            {planSummaries.map((sp) => (
              <span key={sp.plan.id}>
                <span aria-hidden="true" className="mr-1 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ backgroundColor: sp.plan.color }} />
                {sp.plan.name}: {sp.empresas} {sp.empresas === 1 ? 'empresa' : 'empresas'}
              </span>
            ))}
            <span className="text-neutral-600 dark:text-neutral-400">Ver níveis e contrapartidas</span>
          </summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {planSummaries.map((summaryPlan) => {
            const plan = summaryPlan.plan;
            const counterparties = activePlanCounterparties(
              plan.id, data.sponsorship_plan_counterparties);
            const active = planFilter === plan.id;
            const visual = sponsorshipPlanVisual(plan);
            const PlanIcon = PLAN_ICONS[plan.slug] ?? Award;
            return (
              <article key={plan.id}
                className="relative overflow-hidden rounded-xl border border-neutral-200 p-3 shadow-sm dark:border-carbon-700 dark:shadow-none"
                style={{
                  borderTop: `4px solid ${plan.color}`,
                  backgroundImage: visual?.softGradient,
                  boxShadow: visual
                    ? `inset 0 0 0 1px ${visual.ring}` : undefined,
                }}>
                <div aria-hidden="true"
                  className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full opacity-25 blur-2xl"
                  style={{ background: visual?.gradient ?? plan.color }} />
                <div className="relative flex items-start justify-between gap-2">
                  <h3 className="flex items-center gap-2 font-title text-lg leading-tight">
                    <span aria-hidden="true"
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full shadow-sm"
                      style={{
                        background: visual?.gradient ?? plan.color,
                        color: visual?.badgeText ?? '#111827',
                      }}>
                      <PlanIcon size={17} strokeWidth={2.4} />
                    </span>
                    {plan.name}
                  </h3>
                  <Pill tone={summaryPlan.ativas ? 'green' : 'neutral'}>
                    {summaryPlan.empresas}{' '}
                    {summaryPlan.empresas === 1 ? 'empresa' : 'empresas'}
                  </Pill>
                </div>
                <p className="relative mt-1.5 break-words text-sm text-neutral-600 dark:text-neutral-300">
                  {plan.contribution_description
                    || 'Nível de contribuição esperado ainda não definido pela equipe.'}
                </p>
                <p className="relative mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                  {access.canSeeValue
                    ? expectedByPlan.has(plan.id)
                      ? `Valor esperado: ${fmtMoney(expectedByPlan.get(plan.id)!)}`
                      : 'Valor esperado ainda não definido.'
                    : 'Valor esperado restrito ao Financeiro.'}
                </p>
                <p className="relative mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                  {summaryPlan.ativas} ativas, {summaryPlan.negociacao} em
                  negociação. Contrapartidas do plano:{' '}
                  {summaryPlan.contrapartidasPendentes} pendentes,{' '}
                  {summaryPlan.contrapartidasEntregues} entregues.
                </p>
                {counterparties.length === 0 ? (
                  <p className="relative mt-2 text-xs text-neutral-600 dark:text-neutral-400">
                    Contrapartidas do plano ainda não definidas.
                  </p>
                ) : (
                  <ul className="relative mt-2 list-disc space-y-0.5 pl-4 text-xs">
                    {counterparties.map((item) => (
                      <li key={item.id} className="break-words">
                        {item.title}
                      </li>
                    ))}
                  </ul>
                )}
                {access.canManage && (
                  <div className="relative mt-3 flex flex-wrap gap-2">
                    <button type="button" className={btnGhost}
                      onClick={() => openPlan(plan)}>
                      <Pencil size={14} /> Editar plano
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
        </details>
      </SectionBlock>
      <FilterBar
        query={query} onQuery={setQuery}
        placeholder="Buscar empresa, segmento ou apoio"
        searchLabel="Buscar patrocínios"
        count={`${sponsors.length} ${sponsors.length === 1 ? 'empresa' : 'empresas'}`}
      >
        <select className={`${inputCls} w-auto`} value={statusFilter}
          aria-label="Filtrar por status"
          onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">Todos os status</option>
          {SPONSOR_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>
        <select className={`${inputCls} w-auto`} value={planFilter}
          aria-label="Filtrar por plano"
          onChange={(e) => setPlanFilter(e.target.value)}>
          <option value="">Todos os planos</option>
          {plans.map((plan) => (
            <option key={plan.id} value={plan.id}>
              Plano {plan.name}
            </option>
          ))}
          <option value="sem-plano">Sem plano</option>
        </select>
        <button type="button" className={btnGhost}
          aria-pressed={groupByPlan}
          onClick={() => setGroupByPlan(!groupByPlan)}>
          {groupByPlan ? 'Agrupado por plano' : 'Agrupar por plano'}
        </button>
        <select className={`${inputCls} w-auto`} value={typeFilter}
          aria-label="Filtrar por tipo de patrocínio"
          onChange={(e) => setTypeFilter(e.target.value)}>
          <option value="">Todos os tipos de patrocínio</option>
          {SPONSOR_TYPES.map((t) => (
            <option key={t.value} value={t.value}>{t.label}</option>
          ))}
        </select>
      </FilterBar>

      {sponsors.length === 0 ? (
        <CompactEmpty
          title={data.sponsors.length
            ? 'Nenhum patrocínio neste recorte'
            : 'Nenhum patrocinador cadastrado'}
          hint={data.sponsors.length
            ? 'Limpe busca, status, plano ou tipo para ver a lista completa.'
            : 'Cadastre a primeira empresa e o que ela patrocina.'}
        />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {sponsors.map((sponsor, sponsorIndex) => {
            const contributions = data.sponsorship_contributions
              .filter((c) => c.sponsor_id === sponsor.id);
            const contact = access.canSeeContact
              ? data.sponsor_contacts.find(
                (c) => c.sponsor_id === sponsor.id) : undefined;
            const status = sponsorStatus(sponsor);
            const plan = planOfSponsor(sponsor, data.sponsorship_plans);
            const previousPlanId = sponsorIndex > 0
              ? sponsors[sponsorIndex - 1].plan_id ?? null : undefined;
            const showPlanHeading = groupByPlan
              && (sponsor.plan_id ?? null) !== previousPlanId;
            const checklist = data.sponsor_plan_counterparties
              .filter((item) => item.sponsor_id === sponsor.id);
            const visual = sponsorshipPlanVisual(plan);
            const PlanIcon = plan
              ? PLAN_ICONS[plan.slug] ?? Award : Handshake;
            const types = sponsorTypes(sponsor, contributions);
            return (
              <>
              {showPlanHeading && (
                <h2 className="col-span-full mt-2 flex items-center gap-2.5 font-title text-xl leading-tight">
                  {plan ? (
                    <>
                      <span aria-hidden="true"
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full shadow-sm"
                        style={{
                          background: visual?.gradient ?? plan.color,
                          color: visual?.badgeText ?? '#111827',
                        }}>
                        <PlanIcon size={19} strokeWidth={2.4} />
                      </span>
                      Plano {plan.name}
                      <span aria-hidden="true"
                        className="h-1 min-w-8 flex-1 rounded-full opacity-70"
                        style={{
                          background: visual?.gradient ?? plan.color,
                        }} />
                    </>
                  ) : 'Sem plano vinculado'}
                </h2>
              )}
              <article key={sponsor.id}
                className={`${cardCls} density-card relative overflow-hidden`}
                style={plan ? {
                  borderColor: visual?.ring,
                  borderTop: `4px solid ${plan.color}`,
                  backgroundImage: visual?.softGradient,
                  boxShadow: visual
                    ? `inset 0 0 0 1px ${visual.ring}` : undefined,
                } : undefined}>
                {plan && (
                  <div aria-hidden="true"
                    className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full opacity-20 blur-3xl"
                    style={{
                      background: visual?.gradient ?? plan.color,
                    }} />
                )}
                <div className="relative flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span aria-hidden="true"
                      className={`mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl shadow-sm ${plan ? '' : 'bg-neutral-500/15 text-neutral-600 dark:text-neutral-300'}`}
                      style={plan ? {
                        background: visual?.gradient ?? plan.color,
                        color: visual?.badgeText ?? '#111827',
                      } : undefined}>
                      <PlanIcon size={21} strokeWidth={2.3} />
                    </span>
                    <div className="min-w-0">
                    <h3 className="font-title text-lg leading-tight">
                      {sponsor.name}
                    </h3>
                    <p className="mt-0.5 text-xs text-neutral-600 dark:text-neutral-400">
                      {[sponsor.segment,
                        sponsor.starts_at || sponsor.ends_at
                          ? `${fmtDate(sponsor.starts_at)} a ${fmtDate(sponsor.ends_at)}`
                          : null,
                        sponsor.renewal_at
                          ? `Renovação ${fmtDate(sponsor.renewal_at)}` : null,
                      ].filter(Boolean).join(' · ') || 'Período não informado'}
                    </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {plan && (
                      <span
                        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide shadow-sm"
                        style={{
                          background: visual?.gradient ?? plan.color,
                          color: visual?.badgeText ?? '#111827',
                        }}>
                        <PlanIcon size={13} strokeWidth={2.6} />
                        Plano {plan.name}
                      </span>
                    )}
                    <Pill tone={statusTone(status)}>
                      {sponsorStatusLabel(status)}
                    </Pill>
                  </div>
                </div>
                <div className="relative mt-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                    Tipos de patrocínio
                  </p>
                  {types.length === 0 ? (
                    <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                      Ainda não informados no cadastro da empresa.
                    </p>
                  ) : (
                    <ul className="mt-1.5 flex flex-wrap gap-1.5"
                      aria-label={`Tipos de patrocínio de ${sponsor.name}`}>
                      {types.map((type) => {
                        const TypeIcon = SPONSOR_TYPE_ICONS[type];
                        return (
                          <li key={type}
                            className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold"
                            style={plan ? {
                              borderColor: visual?.ring,
                              backgroundColor: 'rgba(127,127,127,0.10)',
                            } : {
                              borderColor: 'rgba(127,127,127,0.35)',
                            }}>
                            <TypeIcon size={14} aria-hidden="true"
                              style={plan
                                ? { color: plan.color } : undefined} />
                            {sponsorTypeLabel(type)}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
                {contact?.contact_name && (
                  <p className="relative mt-2 break-words text-sm">
                    Contato: {contact.contact_name}
                    {contact.contact_email ? ` · ${contact.contact_email}` : ''}
                    {contact.contact_phone ? ` · ${contact.contact_phone}` : ''}
                  </p>
                )}
                {sponsor.notes && (
                  <p className="relative mt-2 break-words text-sm text-neutral-600 dark:text-neutral-300">
                    {sponsor.notes}
                  </p>
                )}
                <div className="relative mt-3 space-y-2">
                  {contributions.length === 0 ? (
                    <p className="text-sm text-neutral-600 dark:text-neutral-400">
                      Apoio ainda não registrado.
                    </p>
                  ) : contributions.map((contribution) => (
                    <div key={contribution.id}
                      className="rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Pill tone="yellow">
                          {sponsorshipKindLabel(contribution.kind)}
                        </Pill>
                        <Pill>
                          {contributionStatusLabel(contribution.status)}
                        </Pill>
                        {contribution.counterparty_status === 'pendente' && (
                          <Pill tone="red">Contrapartida pendente</Pill>
                        )}
                        {contribution.counterparty_status === 'entregue' && (
                          <Pill tone="green">Contrapartida entregue</Pill>
                        )}
                      </div>
                      <p className="mt-1.5 break-words text-sm">
                        {contribution.description || 'Sem descrição.'}
                        {contribution.kind === 'financeiro'
                          ? access.canSeeValue
                            && amountByContribution.has(contribution.id)
                            ? ` ${fmtMoney(amountByContribution.get(contribution.id)!)}`
                            : ' Valor restrito ao Financeiro.'
                          : contribution.estimated_value != null
                            ? ` Estimado em ${fmtMoney(contribution.estimated_value)}.`
                            : ''}
                      </p>
                      {contribution.counterparty_promised && (
                        <p className="mt-1 break-words text-xs text-neutral-600 dark:text-neutral-400">
                          Contrapartida: {contribution.counterparty_promised}
                          {contribution.counterparty_due_at
                            ? ` Prazo ${fmtDate(contribution.counterparty_due_at)}.`
                            : ''}
                        </p>
                      )}
                      {access.canManage && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          <button type="button" className={btnGhost}
                            onClick={() => openContribution(sponsor, contribution)}>
                            <Pencil size={14} /> Editar apoio
                          </button>
                          <button type="button" className={btnGhost}
                            onClick={() => setDeleteContribution(contribution)}>
                            <Trash2 size={14} /> Excluir apoio
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                {checklist.length > 0 && (
                  <div className="relative mt-3 rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700">
                    <p className="text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                      Contrapartidas do plano
                    </p>
                    <ul className="mt-1.5 space-y-1.5">
                      {checklist.map((item) => (
                        <li key={item.id}
                          className="flex flex-wrap items-center justify-between gap-2 text-sm">
                          <span className="min-w-0 break-words">
                            {item.title}
                            {item.status === 'entregue'
                              && item.delivered_at
                              ? ` · entregue em ${fmtDate(item.delivered_at)}`
                              : item.due_at
                                ? ` · prazo ${fmtDate(item.due_at)}` : ''}
                          </span>
                          <span className="flex items-center gap-1.5">
                            <Pill tone={item.status === 'entregue'
                              ? 'green' : item.status === 'pendente'
                                ? 'red' : 'neutral'}>
                              {item.status === 'entregue' ? 'Entregue'
                                : item.status === 'pendente'
                                  ? 'Pendente' : 'Não se aplica'}
                            </Pill>
                            {access.canManage
                              && item.status !== 'nao_aplica' && (
                              <button type="button" className={btnGhost}
                                onClick={() => void toggleChecklist(
                                  item.id,
                                  item.status === 'entregue'
                                    ? 'pendente' : 'entregue')}>
                                {item.status === 'entregue'
                                  ? 'Voltar para pendente'
                                  : 'Marcar entregue'}
                              </button>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="relative mt-3 flex flex-wrap gap-2">
                  <button type="button" className={btnGhost}
                    onClick={() => setDetail(sponsor)}>
                    <History size={14} /> Histórico
                  </button>
                  <button type="button" className={btnGhost}
                    onClick={() => setDocumentFor({
                      sponsorId: sponsor.id,
                      issuedAt: new Date().toISOString(),
                    })}>
                    <FileText size={14} /> Documento do patrocinador
                  </button>
                  {access.canManage && (
                    <>
                      <button type="button" className={btnGhost}
                        onClick={() => openContribution(sponsor, 'new')}>
                        <Plus size={14} /> Adicionar apoio
                      </button>
                      <button type="button" className={btnGhost}
                        onClick={() => openSponsor(sponsor)}>
                        <Pencil size={14} /> Editar empresa
                      </button>
                      <button type="button" className={btnGhost}
                        onClick={() => setDeleteSponsor(sponsor)}>
                        <Trash2 size={14} /> Excluir
                      </button>
                    </>
                  )}
                </div>
              </article>
              </>
            );
          })}
        </div>
      )}

      <Modal open={editingSponsor !== null}
        onClose={() => setEditingSponsor(null)}
        title={editingSponsor === 'new'
          ? 'Novo patrocinador' : 'Editar patrocinador'} wide>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Empresa *">
            <input className={inputCls} value={sponsorForm.name}
              onChange={(e) => setSponsorForm(
                { ...sponsorForm, name: e.target.value })} />
          </Field>
          <Field label="Segmento">
            <input className={inputCls} value={sponsorForm.segment}
              onChange={(e) => setSponsorForm(
                { ...sponsorForm, segment: e.target.value })} />
          </Field>
          <Field label="Status *">
            <select className={inputCls} value={sponsorForm.status}
              onChange={(e) => setSponsorForm({
                ...sponsorForm, status: e.target.value as SponsorStatus,
              })}>
              {SPONSOR_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Plano aderido">
            <select className={inputCls} value={sponsorForm.plan_id}
              onChange={(e) => setSponsorForm({
                ...sponsorForm, plan_id: e.target.value,
              })}>
              <option value="">Sem plano vinculado</option>
              {plans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  Plano {plan.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="sm:col-span-2">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
              Tipos de patrocínio fornecidos
            </span>
            <div className="flex flex-wrap gap-2" role="group"
              aria-label="Tipos de patrocínio fornecidos pela empresa">
              {SPONSOR_TYPES.map((type) => {
                const active = sponsorForm.sponsorship_types
                  .includes(type.value);
                const TypeIcon = SPONSOR_TYPE_ICONS[type.value];
                return (
                  <button key={type.value} type="button"
                    className={chipCls(active)} aria-pressed={active}
                    onClick={() => setSponsorForm({
                      ...sponsorForm,
                      sponsorship_types: active
                        ? sponsorForm.sponsorship_types.filter(
                          (t) => t !== type.value)
                        : normalizeSponsorTypes([
                          ...sponsorForm.sponsorship_types, type.value]),
                    })}>
                    <TypeIcon size={15} aria-hidden="true" />
                    {type.label}
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              Selecione quantos tipos a empresa fornecer. Dinheiro aqui
              classifica o patrocínio e não cria lançamento: a verba
              entra no Financeiro pela contribuição financeira registrada
              abaixo, em Adicionar apoio.
            </p>
          </div>
          <Field label="Renovação prevista">
            <input type="date" className={inputCls}
              value={sponsorForm.renewal_at}
              onChange={(e) => setSponsorForm(
                { ...sponsorForm, renewal_at: e.target.value })} />
          </Field>
          <Field label="Início do período">
            <input type="date" className={inputCls}
              value={sponsorForm.starts_at}
              onChange={(e) => setSponsorForm(
                { ...sponsorForm, starts_at: e.target.value })} />
          </Field>
          <Field label="Fim do período">
            <input type="date" className={inputCls}
              value={sponsorForm.ends_at}
              onChange={(e) => setSponsorForm(
                { ...sponsorForm, ends_at: e.target.value })} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Observação visível para a equipe">
              <textarea rows={3} className={inputCls}
                value={sponsorForm.notes}
                onChange={(e) => setSponsorForm(
                  { ...sponsorForm, notes: e.target.value })} />
            </Field>
          </div>
          {access.canSeeContact && (
            <>
              <Field label="Contato restrito">
                <input className={inputCls} value={sponsorForm.contact_name}
                  onChange={(e) => setSponsorForm(
                    { ...sponsorForm, contact_name: e.target.value })} />
              </Field>
              <Field label="E-mail do contato">
                <input type="email" className={inputCls}
                  value={sponsorForm.contact_email}
                  onChange={(e) => setSponsorForm(
                    { ...sponsorForm, contact_email: e.target.value })} />
              </Field>
              <Field label="Telefone do contato">
                <input className={inputCls} value={sponsorForm.contact_phone}
                  onChange={(e) => setSponsorForm(
                    { ...sponsorForm, contact_phone: e.target.value })} />
              </Field>
              <Field label="Observação restrita">
                <input className={inputCls} value={sponsorForm.private_notes}
                  onChange={(e) => setSponsorForm(
                    { ...sponsorForm, private_notes: e.target.value })} />
              </Field>
            </>
          )}
        </div>
        <ScopeNotice className="mt-3"
          target={{ area: 'patrocinio', action: 'editar' }} />
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className={btnGhost}
            onClick={() => setEditingSponsor(null)}>Cancelar</button>
          <button type="button" className={btnPrimary} disabled={saving}
            onClick={() => void saveSponsor()}>
            {saving ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
      </Modal>

      <Modal open={editingPlan !== null}
        onClose={() => setEditingPlan(null)}
        title={editingPlan
          ? `Editar plano ${editingPlan.name}` : 'Editar plano'} wide>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nome do plano">
            <input className={inputCls} value={planForm.name}
              onChange={(e) => setPlanForm(
                { ...planForm, name: e.target.value })} />
          </Field>
          <Field label="Cor de identidade">
            <span className="flex items-center gap-2">
              <input type="color" aria-label="Cor do plano"
                className="h-10 w-14 shrink-0 cursor-pointer rounded border border-neutral-300 bg-transparent dark:border-carbon-700"
                value={/^#[0-9A-Fa-f]{6}$/.test(planForm.color)
                  ? planForm.color : '#FFCC00'}
                onChange={(e) => setPlanForm(
                  { ...planForm, color: e.target.value })} />
              <input className={inputCls} value={planForm.color}
                aria-label="Cor do plano em hexadecimal"
                onChange={(e) => setPlanForm(
                  { ...planForm, color: e.target.value })} />
            </span>
          </Field>
          <div className="sm:col-span-2">
            <Field label="Nível de contribuição esperado">
              <textarea rows={2} className={inputCls}
                placeholder="Exemplo: apoio anual com verba, materiais ou licenças equivalentes ao nível do plano."
                value={planForm.contribution_description}
                onChange={(e) => setPlanForm({
                  ...planForm,
                  contribution_description: e.target.value,
                })} />
            </Field>
          </div>
          {access.canSeeValue && (
            <Field label="Valor esperado (R$), restrito ao Financeiro">
              <input type="number" min="0" step="0.01" className={inputCls}
                placeholder="Vazio apaga o valor esperado"
                value={planForm.expected_amount}
                onChange={(e) => setPlanForm(
                  { ...planForm, expected_amount: e.target.value })} />
            </Field>
          )}
          <div className="sm:col-span-2">
            <Field label="Contrapartidas do plano, uma por linha">
              <textarea rows={5} className={inputCls}
                placeholder={'Logo no carro\nPost de agradecimento'}
                value={planForm.counterparties}
                onChange={(e) => setPlanForm(
                  { ...planForm, counterparties: e.target.value })} />
            </Field>
            <p className="mt-1 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              Contrapartida nova entra no checklist de quem já aderiu ao
              plano. Tirar uma da lista desativa no plano sem apagar o
              checklist já herdado nem contrapartida própria registrada.
            </p>
          </div>
        </div>
        <ScopeNotice className="mt-3"
          target={{ area: 'patrocinio', action: 'editar' }} />
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className={btnGhost}
            onClick={() => setEditingPlan(null)}>Cancelar</button>
          <button type="button" className={btnPrimary} disabled={saving}
            onClick={() => void savePlan()}>
            {saving ? 'Salvando…' : 'Salvar plano'}
          </button>
        </div>
      </Modal>

      <Modal open={editingContribution !== null}
        onClose={() => setEditingContribution(null)}
        title={editingContribution
          ? `Apoio de ${editingContribution.sponsor.name}` : 'Apoio'} wide>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Tipo do apoio registrado *">
            <select className={inputCls} value={contributionForm.kind}
              onChange={(e) => setContributionForm({
                ...contributionForm,
                kind: e.target.value as SponsorshipKind,
              })}>
              {SPONSORSHIP_KINDS.map((k) => (
                <option key={k.value} value={k.value}>{k.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Status do apoio *">
            <select className={inputCls} value={contributionForm.status}
              onChange={(e) => setContributionForm({
                ...contributionForm,
                status: e.target.value as ContributionStatus,
              })}>
              {CONTRIBUTION_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
          </Field>
          <div className="sm:col-span-2">
            <Field label="O que foi patrocinado">
              <textarea rows={3} className={inputCls}
                value={contributionForm.description}
                onChange={(e) => setContributionForm(
                  { ...contributionForm, description: e.target.value })} />
            </Field>
          </div>
          {contributionForm.kind === 'financeiro' ? (
            <Field label={access.canSeeValue
              ? 'Valor financeiro (R$) *'
              : 'Valor financeiro (R$), restrito ao Financeiro'}>
              <input type="number" min="0" step="0.01" className={inputCls}
                value={contributionForm.financial_amount}
                placeholder={editingContribution?.contribution !== 'new'
                  && !access.canSeeValue
                  ? 'Deixe vazio para manter o valor atual' : undefined}
                onChange={(e) => setContributionForm(
                  { ...contributionForm, financial_amount: e.target.value })} />
            </Field>
          ) : (
            <Field label="Valor estimado do apoio (R$)">
              <input type="number" min="0" step="0.01" className={inputCls}
                value={contributionForm.estimated_value}
                onChange={(e) => setContributionForm(
                  { ...contributionForm, estimated_value: e.target.value })} />
            </Field>
          )}
          <Field label="Recebido ou entregue em">
            <input type="date" className={inputCls}
              value={contributionForm.received_at}
              onChange={(e) => setContributionForm(
                { ...contributionForm, received_at: e.target.value })} />
          </Field>
          <Field label="Início do apoio">
            <input type="date" className={inputCls}
              value={contributionForm.starts_at}
              onChange={(e) => setContributionForm(
                { ...contributionForm, starts_at: e.target.value })} />
          </Field>
          <Field label="Fim do apoio">
            <input type="date" className={inputCls}
              value={contributionForm.ends_at}
              onChange={(e) => setContributionForm(
                { ...contributionForm, ends_at: e.target.value })} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Contrapartida prometida">
              <textarea rows={2} className={inputCls}
                value={contributionForm.counterparty_promised}
                onChange={(e) => setContributionForm({
                  ...contributionForm,
                  counterparty_promised: e.target.value,
                })} />
            </Field>
          </div>
          <Field label="Contrapartida">
            <select className={inputCls}
              value={contributionForm.counterparty_status}
              onChange={(e) => setContributionForm({
                ...contributionForm,
                counterparty_status: e.target.value as CounterpartyStatus,
              })}>
              {COUNTERPARTY_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Prazo da contrapartida">
            <input type="date" className={inputCls}
              value={contributionForm.counterparty_due_at}
              onChange={(e) => setContributionForm({
                ...contributionForm,
                counterparty_due_at: e.target.value,
              })} />
          </Field>
          <Field label="Contrapartida entregue em">
            <input type="date" className={inputCls}
              value={contributionForm.counterparty_delivered_at}
              onChange={(e) => setContributionForm({
                ...contributionForm,
                counterparty_delivered_at: e.target.value,
              })} />
          </Field>
        </div>
        {contributionForm.kind === 'financeiro' && (
          <p className="mt-3 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            Confirmado ou recebido projeta a verba no Financeiro a partir
            deste registro. Previsto fica como pipeline e não entra no saldo.
          </p>
        )}
        <ScopeNotice className="mt-3"
          target={{ area: 'patrocinio', action: 'editar' }} />
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className={btnGhost}
            onClick={() => setEditingContribution(null)}>Cancelar</button>
          <button type="button" className={btnPrimary} disabled={saving}
            onClick={() => void saveContribution()}>
            {saving ? 'Salvando…' : 'Salvar apoio'}
          </button>
        </div>
      </Modal>

      <Modal open={detailSponsor !== null}
        onClose={() => setDetail(null)}
        title={detailSponsor ? `Histórico de ${detailSponsor.name}` : 'Histórico'}>
        {detailSponsor && (
          <div className="space-y-3">
            {data.sponsor_plan_history
              .filter((h) => h.sponsor_id === detailSponsor.id)
              .sort((a, b) => b.created_at.localeCompare(a.created_at))
              .map((history) => {
                const from = plans.find(
                  (plan) => plan.id === history.from_plan_id);
                const to = plans.find(
                  (plan) => plan.id === history.to_plan_id);
                return (
                  <div key={history.id}
                    className="rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700">
                    <p className="text-sm font-semibold">
                      Plano: {from ? from.name : 'sem plano'}
                      {' para '}
                      {to ? to.name : 'sem plano'}
                    </p>
                    <p className="mt-0.5 text-xs text-neutral-600 dark:text-neutral-400">
                      {fmtDateTime(history.created_at)}
                      {history.note ? ` · ${history.note}` : ''}
                    </p>
                  </div>
                );
              })}
            {data.sponsor_status_history
              .filter((h) => h.sponsor_id === detailSponsor.id)
              .sort((a, b) => b.created_at.localeCompare(a.created_at))
              .map((history) => (
                <div key={history.id}
                  className="rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700">
                  <p className="text-sm font-semibold">
                    {history.from_status
                      ? `${sponsorStatusLabel(history.from_status)} para `
                      : ''}
                    {sponsorStatusLabel(history.to_status)}
                  </p>
                  <p className="mt-0.5 text-xs text-neutral-600 dark:text-neutral-400">
                    {fmtDateTime(history.created_at)}
                    {history.note ? ` · ${history.note}` : ''}
                  </p>
                </div>
              ))}
            {!data.sponsor_status_history.some(
              (h) => h.sponsor_id === detailSponsor.id)
              && !data.sponsor_plan_history.some(
                (h) => h.sponsor_id === detailSponsor.id) && (
              <CompactEmpty
                title="Sem mudança de status ou de plano registrada" />
            )}
          </div>
        )}
      </Modal>

      {sponsorDoc && documentSponsor && (
        <SponsorDocumentDialog
          open
          onClose={() => setDocumentFor(null)}
          title={`Documento para patrocinador: ${documentSponsor.name}`}
          note={'A folha leva só o cadastro da empresa, o plano, '
            + 'os apoios, as contrapartidas numa lista só e as '
            + 'conquistas da equipe. Contato e observação interna '
            + 'ficam fora.'
            + (access.canSeeValue
              ? ' Valores entram nomeados pelo estado do apoio.'
              : ' Sem acesso ao Financeiro, nenhum valor em dinheiro '
                + 'entra na folha.')}
          doc={sponsorDoc}
          coverCompact
          coverCaption={documentPrototype
            ? `Protótipo atual: ${documentPrototype.name}` : undefined}
          cover={documentCover && documentPrototype ? (
            <StoredPhoto
              bucket={PROTOTYPE_PHOTO_BUCKET}
              path={documentCover}
              alt={`Foto de capa de ${documentPrototype.name}`}
              className="h-full w-full bg-neutral-900 object-cover"
            />
          ) : undefined}
        />
      )}
      <ConfirmDeleteModal
        open={deleteSponsor !== null}
        title="Excluir patrocinador?"
        body={deleteSponsor ? (
          <p>
            Exclui <strong>{deleteSponsor.name}</strong>, contato,
            apoios, histórico e a verba projetada ligada. Para preservar
            a história, prefira marcar como encerrado ou não renovou.
          </p>
        ) : null}
        onClose={() => setDeleteSponsor(null)}
        onConfirm={async () => {
          if (!deleteSponsor) return false;
          const ok = await removeRecord('sponsors', deleteSponsor.id);
          if (ok) toast('Patrocinador excluído.');
          return ok;
        }}
      />
      <ConfirmDeleteModal
        open={deleteContribution !== null}
        title="Excluir apoio?"
        body={deleteContribution ? (
          <p>
            Exclui o apoio de{' '}
            <strong>
              {sponsorshipKindLabel(deleteContribution.kind)}
            </strong>
            {deleteContribution.kind === 'financeiro'
              ? ' e a verba projetada no Financeiro.' : '.'}
          </p>
        ) : null}
        onClose={() => setDeleteContribution(null)}
        onConfirm={async () => {
          if (!deleteContribution) return false;
          const ok = await removeContribution(deleteContribution);
          if (ok) toast('Apoio excluído.');
          return ok;
        }}
      />
    </div>
  );
}

export function FinanceiroPatrociniosModule() {
  const { data, currentUser } = useHub();
  const summary = useMemo(() => sponsorshipSummary({
    sponsors: data.sponsors,
    contributions: data.sponsorship_contributions,
    financialAmounts: data.sponsorship_financial_amounts,
    transactions: data.financial_transactions,
  }), [data]);
  const byYear = useMemo(
    () => sponsorshipVerbaByYear(data.financial_transactions), [data]);
  if (!can(currentUser, 'finance.view')) {
    return (
      <div>
        <PageHeader title={tabHeader('financeiro', 'patrocinios').title} />
        <RestrictedNotice what="ver a verba de patrocínios" />
      </div>
    );
  }
  const amountByContribution = new Map(
    data.sponsorship_financial_amounts.map(
      (a) => [a.contribution_id, a.amount]));
  const sponsorName = (id?: string | null) =>
    data.sponsors.find((s) => s.id === id)?.name ?? 'Sem empresa ligada';
  const financialRows = data.financial_transactions
    .filter((t) => t.sponsorship_contribution_id
      || (t.type === 'receita'
        && t.category.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
          .toLowerCase() === 'patrocinio'))
    .sort((a, b) => (b.paid_at ?? b.due_at ?? b.created_at)
      .localeCompare(a.paid_at ?? a.due_at ?? a.created_at));
  const pipeline = data.sponsorship_contributions
    .filter((c) => c.kind === 'financeiro' && c.status === 'previsto');
  return (
    <div>
      <PageHeader
        {...tabHeader('financeiro', 'patrocinios')}
        actions={(
          <Link href="/patrocinios" className={btnGhost}>
            <Handshake size={16} /> Abrir na Gestão
          </Link>
        )}
      />
      <IndicatorStrip label="Verba de patrocínios" items={[
        {
          label: 'Recebida', value: fmtMoney(summary.verbaRecebida),
          tone: 'green',
        },
        {
          label: 'Confirmada a receber',
          value: fmtMoney(summary.verbaConfirmada), tone: 'yellow',
        },
        {
          label: 'Pipeline em negociação',
          value: fmtMoney(summary.pipeline),
          hint: 'Fora do saldo até confirmar',
        },
        {
          label: 'Patrocinadores ativos', value: summary.ativos,
          hint: `${summary.negociacao} em negociação`,
        },
      ]} />
      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <SectionBlock title="Verba por empresa"
          subtitle="Lançamento ligado nasce da contribuição financeira da Gestão. Legado sem vínculo é lançamento antigo preservado, contado uma vez.">
          {financialRows.length === 0 ? (
            <CompactEmpty title="Nenhuma verba de patrocínio registrada"
              hint="Confirme uma contribuição financeira em Patrocínios, na Gestão." />
          ) : (
            <div className="space-y-2">
              {financialRows.map((tx) => (
                <div key={tx.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-semibold">
                      {tx.sponsor_id ? sponsorName(tx.sponsor_id) : tx.description}
                    </p>
                    <p className="break-words text-xs text-neutral-600 dark:text-neutral-400">
                      {(() => {
                        const sponsor = data.sponsors.find(
                          (s) => s.id === tx.sponsor_id);
                        const plan = sponsor
                          ? planOfSponsor(sponsor, data.sponsorship_plans)
                          : null;
                        return plan ? `Plano ${plan.name} · ` : '';
                      })()}
                      {tx.description} · {fmtDate(
                        tx.paid_at ?? tx.due_at ?? tx.created_at)}
                      {tx.sponsorship_contribution_id
                        ? ' · fonte: Gestão' : ' · legado sem vínculo'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Pill tone={tx.status === 'realizado'
                      ? 'green' : tx.status === 'previsto'
                        ? 'yellow' : 'red'}>
                      {tx.status === 'realizado' ? 'Recebido'
                        : tx.status === 'previsto' ? 'A receber' : 'Cancelado'}
                    </Pill>
                    <strong>{fmtMoney(tx.amount)}</strong>
                  </div>
                </div>
              ))}
            </div>
          )}
          {pipeline.length > 0 && (
            <div className="mt-4">
              <h3 className="mb-2 text-sm font-bold">
                Pipeline ainda sem confirmação
              </h3>
              <div className="space-y-2">
                {pipeline.map((contribution) => (
                  <div key={contribution.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-neutral-300 px-3 py-2 dark:border-carbon-700">
                    <span className="break-words text-sm">
                      {sponsorName(contribution.sponsor_id)}
                      {contribution.description
                        ? `: ${contribution.description}` : ''}
                    </span>
                    <strong>
                      {amountByContribution.has(contribution.id)
                        ? fmtMoney(amountByContribution.get(contribution.id)!)
                        : 'Valor não informado'}
                    </strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </SectionBlock>
        <SectionBlock title="Por período">
          {byYear.length === 0 ? (
            <CompactEmpty title="Sem período com verba registrada" />
          ) : (
            <div className="space-y-2">
              {byYear.map((row) => (
                <div key={row.year}
                  className="rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700">
                  <p className="font-display text-2xl font-bold">{row.year}</p>
                  <p className="text-sm">
                    Recebido {fmtMoney(row.received)}
                  </p>
                  <p className="text-xs text-neutral-600 dark:text-neutral-400">
                    Confirmado a receber {fmtMoney(row.confirmed)}
                  </p>
                </div>
              ))}
            </div>
          )}
          <p className="mt-3 text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            {summary.naoRenovaram} não renovaram, {summary.encerrados}{' '}
            encerrados e {summary.recusados} recusados na Gestão.
            Contrapartidas: {summary.contrapartidasPendentes} pendentes
            e {summary.contrapartidasEntregues} entregues.
          </p>
        </SectionBlock>
      </div>
    </div>
  );
}
