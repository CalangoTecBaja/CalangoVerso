'use client';

import { Handshake, History, Pencil, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { fmtDate, fmtDateTime, fmtMoney } from '@/lib/format';
import { canHierarquia as can } from '@/lib/hierarquia';
import {
  CONTRIBUTION_STATUSES, COUNTERPARTY_STATUSES, SPONSORSHIP_KINDS,
  SPONSOR_STATUSES, contributionStatusLabel, counterpartyStatusLabel,
  filterSponsors, legacyStageForStatus, projectedTransactionStatus,
  sponsorStatus, sponsorStatusLabel, sponsorshipKindLabel,
  sponsorshipSummary, sponsorshipVerbaByYear,
  type ContributionStatus, type CounterpartyStatus,
  type SponsorshipKind, type SponsorStatus,
} from '@/lib/patrocinios';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { useHub } from '@/lib/store';
import type {
  Sponsor, SponsorshipContribution,
} from '@/lib/types';
import { AskCaliButton } from '../cali/cali-shared';
import {
  btnGhost, btnPrimary, cardCls, ConfirmDeleteModal, Field, inputCls,
  Modal, PageHeader, RestrictedNotice,
} from '../ui';
import { ScopeNotice } from './escopo';
import {
  CompactEmpty, FilterBar, IndicatorStrip, Pill, SectionBlock,
} from './shared';

const statusTone = (status: SponsorStatus) =>
  status === 'ativo' ? 'green' as const
    : status === 'negociacao' ? 'yellow' as const
      : status === 'recusado' || status === 'nao_renovou'
        ? 'red' as const : 'neutral' as const;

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
  name: string; segment: string; status: SponsorStatus;
  starts_at: string; ends_at: string; renewal_at: string;
  notes: string; contact_name: string; contact_email: string;
  contact_phone: string; private_notes: string;
}

const emptySponsorForm: SponsorForm = {
  name: '', segment: '', status: 'negociacao', starts_at: '',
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
  const [kindFilter, setKindFilter] = useState('');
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
  const sponsors = useMemo(() => filterSponsors({
    sponsors: data.sponsors,
    contributions: data.sponsorship_contributions,
    query, status: statusFilter, kind: kindFilter,
  }).sort((a, b) => {
    const order = ['ativo', 'negociacao', 'nao_renovou', 'encerrado', 'recusado'];
    return order.indexOf(sponsorStatus(a)) - order.indexOf(sponsorStatus(b))
      || a.name.localeCompare(b.name);
  }), [data, query, statusFilter, kindFilter]);
  const amountByContribution = useMemo(() => new Map(
    data.sponsorship_financial_amounts.map(
      (a) => [a.contribution_id, a.amount])),
  [data.sponsorship_financial_amounts]);
  const detailSponsor = detail
    ? data.sponsors.find((s) => s.id === detail.id) ?? null : null;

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

  return (
    <div>
      <PageHeader
        title="Patrocínios"
        description="Todos os patrocínios e em que pé estão. A verba financeira entra no Financeiro a partir daqui, sem cadastro duplicado."
        actions={(
          <AskCaliButton contextKind="geral" contextLabel="Patrocínios"
            question="Quais patrocínios estão ativos, em negociação ou não renovaram?"
            specialty="gestao" />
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
      <FilterBar
        query={query} onQuery={setQuery}
        placeholder="Buscar empresa, segmento ou apoio"
        searchLabel="Buscar patrocínios"
        count={`${sponsors.length} ${sponsors.length === 1 ? 'empresa' : 'empresas'}`}
        action={access.canManage ? (
          <button type="button" className={btnPrimary}
            onClick={() => openSponsor('new')}>
            <Plus size={16} /> Novo patrocinador
          </button>
        ) : undefined}
      >
        <select className={`${inputCls} w-auto`} value={statusFilter}
          aria-label="Filtrar por status"
          onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">Todos os status</option>
          {SPONSOR_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>
        <select className={`${inputCls} w-auto`} value={kindFilter}
          aria-label="Filtrar por tipo de apoio"
          onChange={(e) => setKindFilter(e.target.value)}>
          <option value="">Todos os tipos</option>
          {SPONSORSHIP_KINDS.map((k) => (
            <option key={k.value} value={k.value}>{k.label}</option>
          ))}
        </select>
      </FilterBar>

      {sponsors.length === 0 ? (
        <CompactEmpty
          title={data.sponsors.length
            ? 'Nenhum patrocínio neste recorte'
            : 'Nenhum patrocinador cadastrado'}
          hint={data.sponsors.length
            ? 'Limpe busca, status ou tipo para ver a lista completa.'
            : 'Cadastre a primeira empresa e o que ela patrocina.'}
          action={access.canManage && !data.sponsors.length ? (
            <button type="button" className={btnPrimary}
              onClick={() => openSponsor('new')}>
              <Plus size={16} /> Novo patrocinador
            </button>
          ) : undefined}
        />
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {sponsors.map((sponsor) => {
            const contributions = data.sponsorship_contributions
              .filter((c) => c.sponsor_id === sponsor.id);
            const contact = access.canSeeContact
              ? data.sponsor_contacts.find(
                (c) => c.sponsor_id === sponsor.id) : undefined;
            const status = sponsorStatus(sponsor);
            return (
              <article key={sponsor.id} className={`${cardCls} density-card`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="font-title text-xl leading-tight">
                      {sponsor.name}
                    </h2>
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
                  <Pill tone={statusTone(status)}>
                    {sponsorStatusLabel(status)}
                  </Pill>
                </div>
                {contact?.contact_name && (
                  <p className="mt-2 break-words text-sm">
                    Contato: {contact.contact_name}
                    {contact.contact_email ? ` · ${contact.contact_email}` : ''}
                    {contact.contact_phone ? ` · ${contact.contact_phone}` : ''}
                  </p>
                )}
                {sponsor.notes && (
                  <p className="mt-2 break-words text-sm text-neutral-600 dark:text-neutral-300">
                    {sponsor.notes}
                  </p>
                )}
                <div className="mt-3 space-y-2">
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
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className={btnGhost}
                    onClick={() => setDetail(sponsor)}>
                    <History size={14} /> Histórico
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

      <Modal open={editingContribution !== null}
        onClose={() => setEditingContribution(null)}
        title={editingContribution
          ? `Apoio de ${editingContribution.sponsor.name}` : 'Apoio'} wide>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Tipo de apoio *">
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
              (h) => h.sponsor_id === detailSponsor.id) && (
              <CompactEmpty title="Sem mudança de status registrada" />
            )}
          </div>
        )}
      </Modal>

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
        <PageHeader title="Patrocínios" />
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
        title="Patrocínios"
        description="Verba conseguida por patrocínio, lida do registro da Gestão. Cadastro e status ficam em Patrocínios, no grupo Gestão."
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
