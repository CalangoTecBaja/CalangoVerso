'use client';

// Módulo de Membros — "Nossa equipe" (redesign 2026-12-23, migration 0012).
// Diretório/cards/tabela/organograma/busca mostram SÓ dado institucional.
// CPF/RG/saúde/emergência vivem em coleções separadas com permissão
// granular (lib/permissions.ts + RLS); aqui eles só aparecem no formulário
// de quem pode editar a categoria (ou da própria pessoa), no modo
// emergência autorizado e na exportação sensível auditada.

import {
  Archive, ArchiveRestore, ChevronDown, ChevronRight, CreditCard, Download,
  LayoutGrid, List, MoreVertical, Network, Pencil, Plus, Printer,
  RefreshCw, ShieldCheck, Siren, SlidersHorizontal, Upload, X,
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { inviteMember } from '@/app/actions';
import { ageLabel, validateBirthDate } from '@/lib/birthdays';
import { fmtDate, fmtDateTime } from '@/lib/format';
import {
  ALLERGY_STATUSES, BLOOD_TYPES, COMPLETENESS_LABELS,
  DATA_REQUEST_KIND_LABELS, DATA_REQUEST_STATUS_LABELS, DEFAULT_EXPORT_KEYS,
  DEFAULT_PRIVACY_POLICY, EMERGENCY_PURPOSE_SUGGESTIONS, EMPTY_FILTERS,
  EXPORT_FIELDS, IMPORT_FIELDS, SITUATION_LABELS,
  buildExport, buildOrgChart, canAccessCategory, canTransitionDataRequest,
  computeCompleteness, cpfInputMask, dataRequestPatch, displayName,
  emergencyCardData, emergencyQuickList, entryLabel, exportAuditEntries,
  filterMembers, formatPhoneBR, importTemplateCsv, initials, internalId,
  isDataRequestOpen, isLeadership, isValidCpf, isValidEmail, isValidPhoneBR,
  maskCpf, memberStats, normalizeCpf, normalizePhoneBR, parseCsv,
  phoneInputMask, primaryRole, privacyPolicyPending, sortDataRequests,
  sortMembers, toCsv, validateDataRequestDecision, validateImportRows,
  validatePrivacyPolicy, verificationCode,
  type CompletenessDetail, type DataRequestStatus, type DirectoryFilters,
  type MemberDataRequestDetail, type MemberPrivacyPolicy, type MemberSortKey,
  type OrgNode,
} from '@/lib/members';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { can, memberPermissions } from '@/lib/permissions';
import { useHub } from '@/lib/store';
import {
  ROLE_LABELS,
  type AllergyStatus, type BloodType, type Member, type RoleSlug,
  type SensitiveCategory,
} from '@/lib/types';
import {
  btnGhost, btnPrimary, cardCls, Field, inputCls, Modal,
  RestrictedNotice,
} from '../ui';
import { CompactEmpty, FilterBar, IndicatorStrip, Pill, SubsystemChip } from './shared';

// ---------------------------------------------------------------------------
// Derivados compartilhados com o perfil individual (membro-perfil.tsx).
// ---------------------------------------------------------------------------

export function useMemberDerived() {
  const { data, mode, currentUser } = useHub();
  return useMemo(() => {
    const personalBy = new Map(data.member_personal_data.map((x) => [x.member_id, x]));
    const healthBy = new Map(data.member_health_data.map((x) => [x.member_id, x]));
    const emergencyBy = new Map<string, typeof data.member_emergency_contacts>();
    for (const c of data.member_emergency_contacts) {
      emergencyBy.set(c.member_id, [...(emergencyBy.get(c.member_id) ?? []), c]);
    }
    const completenessBy = new Map(data.member_completeness.map((x) => [x.member_id, x]));
    const detailOf = (m: Member): CompletenessDetail => {
      // Demo: derivada ao vivo das coleções fictícias. Supabase: view do
      // banco (percentual/status sem expor categoria sensível); campos
      // pendentes nomeados só existem no cálculo local (autocadastro).
      if (mode === 'supabase' && completenessBy.has(m.id)
        && currentUser?.id !== m.id) {
        const row = completenessBy.get(m.id)!;
        return { ...row, pending_fields: [] };
      }
      return computeCompleteness(
        m, personalBy.get(m.id), healthBy.get(m.id),
        emergencyBy.get(m.id)?.length ?? 0,
      );
    };
    return {
      personalOf: (m: Member) => personalBy.get(m.id),
      healthOf: (m: Member) => healthBy.get(m.id),
      emergencyOf: (m: Member) => emergencyBy.get(m.id) ?? [],
      detailOf,
    };
  }, [data, mode, currentUser]);
}

export function MemberAvatar({ member, size = 44 }: { member: Member; size?: number }) {
  if (member.photo_url) {
    return (
      // Foto pode ser data URL (demo) ou URL do Storage: <img> simples.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={member.photo_url} alt={`Foto de ${displayName(member)}`}
        width={size} height={size}
        className="shrink-0 rounded-full border-2 border-calango object-cover"
        style={{ width: size, height: size }} />
    );
  }
  return (
    <span aria-hidden
      className="flex shrink-0 items-center justify-center rounded-full bg-calango font-display font-bold text-black"
      style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {initials(member)}
    </span>
  );
}

function downloadText(filename: string, text: string, type = 'text/csv;charset=utf-8') {
  const blob = new Blob([`﻿${text}`], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function CompletenessPill({ detail }: { detail: CompletenessDetail }) {
  const tone = detail.status === 'completo' ? 'green'
    : detail.status === 'aguardando' ? 'neutral' : 'yellow';
  return (
    <Pill tone={tone}>
      {COMPLETENESS_LABELS[detail.status]} · {detail.percent}%
    </Pill>
  );
}


// ---------------------------------------------------------------------------
// LGPD (Fase 7, migration 0023): política declarada configurável pela
// Capitania, fila de solicitações do titular com decisão registrada e
// auditoria de exportações. Compartilhado com o perfil (membro-perfil.tsx).
// ---------------------------------------------------------------------------

export function usePrivacyPolicy() {
  const { mode, currentUser, toast } = useHub();
  const [policy, setPolicy] = useState<MemberPrivacyPolicy>(DEFAULT_PRIVACY_POLICY);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(mode === 'demo');

  useEffect(() => {
    if (mode !== 'supabase') return;
    let cancelled = false;
    void (async () => {
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return;
      const { data: row, error } = await supabase
        .from('member_privacy_policy')
        .select('purpose_text, retention_text, legal_basis_text, updated_by, updated_at')
        .eq('id', true)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        // Antes da 0023 a tabela não existe: mostra o texto padrão
        // declarado e diz que a configuração ainda não está disponível —
        // nunca finge que o texto veio do banco.
        setLoadError('Política configurável indisponível neste ambiente '
          + '(migration 0023 pendente); exibindo o texto padrão declarado.');
      } else if (row) {
        setPolicy(row as MemberPrivacyPolicy);
      }
      setLoaded(true);
    })();
    return () => { cancelled = true; };
  }, [mode]);

  const save = async (next: MemberPrivacyPolicy): Promise<boolean> => {
    const invalid = validatePrivacyPolicy(next);
    if (invalid) { toast(invalid, 'erro'); return false; }
    if (mode !== 'supabase') {
      toast('Modo demonstração: a política não é gravada aqui. '
        + 'Nunca registre dado real sensível no demo.', 'erro');
      return false;
    }
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return false;
    const { error } = await supabase.from('member_privacy_policy').upsert({
      id: true,
      purpose_text: next.purpose_text.trim(),
      retention_text: next.retention_text.trim(),
      legal_basis_text: next.legal_basis_text.trim(),
      updated_by: currentUser?.id ?? null,
      updated_at: new Date().toISOString(),
    });
    if (error) {
      toast(`Não foi possível salvar a política: ${error.message}`, 'erro');
      return false;
    }
    setPolicy({ ...next, updated_by: currentUser?.id, updated_at: new Date().toISOString() });
    setLoadError(null);
    toast('Política de privacidade atualizada e visível para a equipe.');
    return true;
  };

  return { policy, loadError, loaded, save };
}

export function PrivacyPolicyPanel({ compact = false }: { compact?: boolean }) {
  const { data, mode, currentUser } = useHub();
  const { policy, loadError, save } = usePrivacyPolicy();
  const isCapitania = Boolean(currentUser?.roles.includes('capitania'));
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<MemberPrivacyPolicy>(policy);
  const [saving, setSaving] = useState(false);
  const pending = privacyPolicyPending(policy);
  const updatedBy = data.members.find((m) => m.id === policy.updated_by);

  const rows: [string, string][] = [
    ['Finalidade', policy.purpose_text],
    ['Retenção', policy.retention_text],
    ['Base legal', policy.legal_basis_text],
  ];

  return (
    <section className={`${cardCls} p-4`} aria-label="Privacidade e retenção">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold uppercase leading-tight tracking-wide">
          <ShieldCheck size={18} className="text-yellow-800 dark:text-calango" />
          Privacidade e retenção
        </h2>
        {pending && <Pill tone="yellow">retenção/base legal a definir</Pill>}
        {isCapitania && mode === 'supabase' && !editing && (
          <button type="button" className={`${btnGhost} ml-auto`}
            onClick={() => { setDraft(policy); setEditing(true); }}>
            <Pencil size={14} /> Editar política (Capitania)
          </button>
        )}
      </div>
      {mode === 'demo' && (
        <p role="alert" className="mb-3 rounded-lg border border-red-500/50 bg-red-50 px-3 py-2 text-sm font-semibold text-red-800 dark:bg-red-950 dark:text-red-200">
          Modo demonstração: dados fictícios [DEMO]. Nunca registre dado real
          sensível (CPF, RG, saúde, emergência) neste ambiente.
        </p>
      )}
      {loadError && (
        <p className="mb-3 rounded-lg border border-calango/60 bg-calango/10 px-3 py-2 text-sm">
          {loadError}
        </p>
      )}
      {!editing ? (
        <>
          <dl className={`grid gap-3 ${compact ? '' : 'md:grid-cols-3'}`}>
            {rows.map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                  {label}
                </dt>
                <dd className="mt-0.5 text-sm">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs text-neutral-600 dark:text-neutral-400">
            Dado sensível fica em categoria separada, com permissão própria,
            mascaramento e auditoria sem gravar o valor, nem o administrador
            geral acessa saúde por ser administrador. Para corrigir ou excluir
            seus dados, abra seu perfil em Configurações: a solicitação é
            tratada com decisão registrada, nada é apagado automaticamente.
            {policy.updated_at && (
              <> Política atualizada em {fmtDate(policy.updated_at)}
                {updatedBy ? ` por ${displayName(updatedBy)}` : ''}.</>
            )}
          </p>
        </>
      ) : (
        <div className="space-y-3">
          {([
            ['purpose_text', 'Finalidade'],
            ['retention_text', 'Retenção (prazo e o que acontece ao fim dele)'],
            ['legal_basis_text', 'Base legal'],
          ] as const).map(([key, label]) => (
            <Field key={key} label={label}>
              <textarea rows={3} className={inputCls} value={draft[key]}
                onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} />
            </Field>
          ))}
          <p className="text-xs text-neutral-600 dark:text-neutral-400">
            Só a Capitania edita; o texto fica visível para toda a equipe.
            Não invente prazo/base legal: enquanto não houver decisão da
            equipe, declare “ainda não definido”.
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" className={btnGhost}
              onClick={() => setEditing(false)}>Cancelar</button>
            <button type="button" className={btnPrimary} disabled={saving}
              onClick={async () => {
                setSaving(true);
                if (await save(draft)) setEditing(false);
                setSaving(false);
              }}>
              {saving ? 'Salvando…' : 'Salvar política'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * Solicitações de dados: fila da gestão (sem memberId) ou histórico de uma
 * pessoa (com memberId — o próprio titular vê status e decisão). Decisão
 * exige justificativa; exclusão só a Capitania decide; nada é apagado aqui.
 */
export function DataRequestsPanel({ memberId }: { memberId?: string }) {
  const { data, currentUser, updateRecord, addRecord, toast } = useHub();
  const canManage = can(currentUser, 'members.manage');
  const actor = {
    id: currentUser?.id,
    canManage,
    isCapitania: Boolean(currentUser?.roles.includes('capitania')),
  };
  const [onlyOpen, setOnlyOpen] = useState(true);
  const [deciding, setDeciding] = useState<{
    req: MemberDataRequestDetail; next: 'atendida' | 'recusada'; note: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  const requests = sortDataRequests(
    (data.member_data_requests as MemberDataRequestDetail[])
      .filter((r) => !memberId || r.member_id === memberId)
      .filter((r) => memberId || !onlyOpen || isDataRequestOpen(r.status)),
  );
  const openCount = (data.member_data_requests as MemberDataRequestDetail[])
    .filter((r) => (!memberId || r.member_id === memberId)
      && isDataRequestOpen(r.status)).length;
  const nameOf = (id?: string) => {
    const m = data.members.find((x) => x.id === id);
    return m ? displayName(m) : 'Sem registro';
  };

  const transition = async (
    req: MemberDataRequestDetail,
    next: DataRequestStatus,
    note: string,
  ): Promise<boolean> => {
    const invalid = validateDataRequestDecision(req, next, note, actor);
    if (invalid) { toast(invalid, 'erro'); return false; }
    setSaving(true);
    try {
      const decided = next === 'atendida' || next === 'recusada';
      const ok = await updateRecord('member_data_requests', req.id,
        dataRequestPatch({
          status: next,
          ...(decided ? {
            decision_note: note.trim(),
            decided_by: currentUser?.id,
            decided_at: new Date().toISOString(),
          } : {}),
        }));
      if (!ok) return false;
      if (decided && req.member_id !== currentUser?.id) {
        // Notificação sem nenhum dado sensível: só o desfecho e o caminho.
        await addRecord('notifications', {
          title: `Solicitação de ${DATA_REQUEST_KIND_LABELS[req.kind].toLowerCase()} ${DATA_REQUEST_STATUS_LABELS[next].toLowerCase()}`,
          body: 'Abra seu perfil em Equipe › Membros › Configurações para ver a decisão registrada.',
          href: `/equipe/membros/${req.member_id}`,
          user_id: req.member_id, is_read: false,
        });
      }
      toast(next === 'em_analise'
        ? 'Solicitação em análise.'
        : `Solicitação ${DATA_REQUEST_STATUS_LABELS[next].toLowerCase()} com decisão registrada.`);
      return true;
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={`${cardCls} p-4`} aria-label="Solicitações de dados">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="font-display text-lg font-bold uppercase leading-tight tracking-wide">
          {memberId ? 'Minhas solicitações de dados' : 'Solicitações de dados da equipe'}
        </h2>
        <Pill tone={openCount ? 'yellow' : 'neutral'}>
          {openCount} aberta(s)
        </Pill>
        {!memberId && (
          <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={onlyOpen}
              onChange={(e) => setOnlyOpen(e.target.checked)} />
            Só abertas
          </label>
        )}
      </div>
      <p className="mb-3 text-xs text-neutral-600 dark:text-neutral-400">
        Correção/exclusão pedidas pelo titular são tratadas aqui com decisão
        registrada (justificativa, autor e data). Atender uma exclusão
        registra a decisão. A remoção do dado é ato separado da Capitania,
        nunca automática. Decisão de exclusão é só da Capitania.
      </p>
      {requests.length === 0 ? (
        <CompactEmpty title="Nenhuma solicitação"
          hint={memberId
            ? 'Correções e exclusões que você solicitar aparecem aqui com o desfecho.'
            : 'Solicitações de correção/exclusão/atualização aparecem aqui.'} />
      ) : (
        <ul className="space-y-2">
          {requests.map((req) => {
            const open = isDataRequestOpen(req.status);
            const canDecide = canManage
              && canTransitionDataRequest(req, 'atendida', actor);
            const exclusionLocked = open && canManage && req.kind === 'exclusao'
              && !actor.isCapitania;
            return (
              <li key={req.id}
                className="rounded-xl border border-neutral-200 p-3 text-sm dark:border-carbon-700">
                <div className="flex flex-wrap items-center gap-2">
                  <Pill tone={req.kind === 'exclusao' ? 'red' : 'yellow'}>
                    {DATA_REQUEST_KIND_LABELS[req.kind]}
                  </Pill>
                  <Pill tone={req.status === 'atendida' ? 'green'
                    : req.status === 'recusada' ? 'red'
                      : req.status === 'em_analise' ? 'yellow' : 'neutral'}>
                    {DATA_REQUEST_STATUS_LABELS[req.status]}
                  </Pill>
                  {!memberId && (
                    <Link href={`/equipe/membros/${req.member_id}`}
                      className="font-bold hover:text-yellow-800 dark:hover:text-calango">
                      {nameOf(req.member_id)}
                    </Link>
                  )}
                  <span className="text-xs text-neutral-600 dark:text-neutral-400">
                    {fmtDateTime(req.created_at)}
                    {req.requested_by && req.requested_by !== req.member_id
                      ? ` · pedida por ${nameOf(req.requested_by)}` : ''}
                  </span>
                </div>
                {req.message && <p className="mt-1.5">{req.message}</p>}
                {!open && (
                  <p className="mt-1.5 rounded-lg bg-neutral-100 px-3 py-2 text-xs dark:bg-carbon-800">
                    <strong>Decisão:</strong> {req.decision_note ?? 'Sem nota registrada'}
                    {' · '}{nameOf(req.decided_by)}
                    {req.decided_at ? ` · ${fmtDateTime(req.decided_at)}` : ''}
                  </p>
                )}
                {open && canManage && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {req.status === 'aberta' && (
                      <button type="button" className={btnGhost} disabled={saving}
                        onClick={() => void transition(req, 'em_analise', '')}>
                        Marcar em análise
                      </button>
                    )}
                    <button type="button" className={btnPrimary}
                      disabled={saving || !canDecide}
                      onClick={() => setDeciding({ req, next: 'atendida', note: '' })}>
                      Atender
                    </button>
                    <button type="button" className={btnGhost}
                      disabled={saving || !canDecide}
                      onClick={() => setDeciding({ req, next: 'recusada', note: '' })}>
                      Recusar
                    </button>
                    {exclusionLocked && (
                      <span className="text-xs font-semibold text-red-600 dark:text-red-400">
                        Decisão de exclusão é só da Capitania.
                      </span>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {deciding && (
        <Modal open onClose={() => setDeciding(null)}
          title={`${deciding.next === 'atendida' ? 'Atender' : 'Recusar'} solicitação`}>
          <div className="space-y-3 text-sm">
            <p>
              {DATA_REQUEST_KIND_LABELS[deciding.req.kind]} de{' '}
              <strong>{nameOf(deciding.req.member_id)}</strong>. A decisão e a
              justificativa ficam registradas e visíveis para o titular.
              {deciding.req.kind === 'exclusao' && deciding.next === 'atendida'
                && ' Atender NÃO apaga o dado agora: registra a decisão; a remoção é ato separado, após conferir retenção e obrigações.'}
            </p>
            <Field label="Justificativa da decisão *">
              <textarea rows={3} className={inputCls} value={deciding.note}
                placeholder="Ex.: dado corrigido no cadastro em 24/12 (sem escrever o valor aqui)"
                onChange={(e) => setDeciding({ ...deciding, note: e.target.value })} />
            </Field>
            <div className="flex justify-end gap-2">
              <button type="button" className={btnGhost}
                onClick={() => setDeciding(null)}>Cancelar</button>
              <button type="button" className={btnPrimary}
                disabled={saving || !deciding.note.trim()}
                onClick={async () => {
                  if (await transition(deciding.req, deciding.next, deciding.note)) {
                    setDeciding(null);
                  }
                }}>
                Registrar decisão
              </button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}

/**
 * Auditoria de exportações (members.view_access_logs): quem exportou, o quê
 * (campos/escopo/registros, da finalidade gravada) e quando. Exportação
 * geral não tem pessoa-alvo — é aqui que ela fica visível. Sem valores.
 */
export function ExportAuditPanel() {
  const { data, currentUser, loadSensitiveCollections } = useHub();
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  if (!can(currentUser, 'members.view_access_logs')) return null;
  const entries = exportAuditEntries(data.sensitive_access_logs);
  const nameOf = (id?: string) => {
    const m = data.members.find((x) => x.id === id);
    return m ? displayName(m) : 'Sem registro';
  };
  return (
    <section className={`${cardCls} p-4`} aria-label="Auditoria de exportações">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="font-display text-lg font-bold uppercase leading-tight tracking-wide">
          Auditoria de exportações
        </h2>
        <button type="button" className={`${btnGhost} ml-auto`} disabled={loading}
          onClick={async () => {
            setLoading(true);
            const ok = await loadSensitiveCollections({
              categories: [], includeAccessLogs: true,
            });
            if (ok) setLoaded(true);
            setLoading(false);
          }}>
          <RefreshCw size={14} /> {loading ? 'Carregando…' : loaded ? 'Atualizar' : 'Carregar auditoria'}
        </button>
      </div>
      <p className="mb-3 text-xs text-neutral-600 dark:text-neutral-400">
        Quem exportou, quais campos/escopo e quando. O log nunca guarda o
        valor exportado. Visível só para quem tem a permissão de logs de
        acesso (Capitania e Administrador, sem acesso ao conteúdo sensível).
      </p>
      {!loaded ? (
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          A auditoria é carregada sob demanda pelo botão acima.
        </p>
      ) : entries.length === 0 ? (
        <CompactEmpty title="Nenhuma exportação registrada" />
      ) : (
        <ul className="space-y-2 text-sm">
          {entries.slice(0, 30).map((log) => (
            <li key={log.id}
              className="border-b border-neutral-100 pb-2 last:border-0 dark:border-carbon-800">
              <strong>{nameOf(log.actor_id)}</strong>
              {' · '}{log.target_member_id
                ? `ficha de ${nameOf(log.target_member_id)}` : 'escopo geral'}
              {' · '}{fmtDateTime(log.created_at)}
              {log.purpose && (
                <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                  Finalidade/campos: {log.purpose}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {loaded && entries.length > 30 && (
        <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
          Mostrando as 30 exportações mais recentes de {entries.length}.
        </p>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Diretório "Nossa equipe"
// ---------------------------------------------------------------------------

type DirectoryView = 'cards' | 'tabela' | 'organograma';

const TABLE_COLUMNS = [
  { key: 'nome', label: 'Nome' },
  { key: 'cargo', label: 'Cargo' },
  { key: 'subsistema', label: 'Subsistema' },
  { key: 'situacao', label: 'Situação' },
  { key: 'ingresso', label: 'Ingresso' },
  { key: 'temporada', label: 'Temporada' },
  { key: 'email', label: 'E-mail (autorizado)' },
  { key: 'competencias', label: 'Competências' },
  { key: 'completude', label: 'Completude' },
] as const;

export function MembrosModule() {
  const {
    data, mode, loading, loadError, currentUser, updateRecord, addRecord,
    toast, pendingRegistrations, loadSensitiveCollections,
  } = useHub();
  // Sensíveis sob demanda (0018): a carga inicial traz só a própria
  // linha; a tela Equipe (formulário/importação/exportação/emergência)
  // completa as categorias que o ator pode ver ao abrir.
  const sensitiveLoadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!currentUser || sensitiveLoadedFor.current === currentUser.id) return;
    sensitiveLoadedFor.current = currentUser.id;
    void loadSensitiveCollections();
  }, [currentUser, loadSensitiveCollections]);
  const derived = useMemberDerived();
  const searchParams = useSearchParams();
  const canManage = can(currentUser, 'members.manage');
  const canEmergency = can(currentUser, 'members.view_health_data')
    && can(currentUser, 'members.view_emergency_contacts');

  const [view, setView] = useState<DirectoryView>(
    (searchParams.get('visao') as DirectoryView) || 'cards');
  const [filters, setFilters] = useState<DirectoryFilters>({
    ...EMPTY_FILTERS,
    query: searchParams.get('q') ?? '',
    subsystemId: searchParams.get('sub') ?? '',
    role: searchParams.get('cargo') ?? '',
    situation: searchParams.get('sit') ?? '',
    entrySeasonId: searchParams.get('temp') ?? '',
    leadership: (searchParams.get('lid') as DirectoryFilters['leadership']) ?? '',
    trainee: (searchParams.get('trainee') as DirectoryFilters['trainee']) ?? '',
    completeness: searchParams.get('comp') ?? '',
  });
  const [showFilters, setShowFilters] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [sortKey, setSortKey] = useState<MemberSortKey>('nome');
  const [sortDir, setSortDir] = useState<1 | -1>(1);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [columns, setColumns] = useState<Set<string>>(
    new Set(['nome', 'cargo', 'subsistema', 'situacao', 'ingresso', 'completude']));
  const [showColumns, setShowColumns] = useState(false);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [formMember, setFormMember] = useState<Member | 'new' | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [exportState, setExportState] = useState<
    { scope: ExportScope; memberId?: string } | null>(null);
  const [cardMember, setCardMember] = useState<Member | null>(null);
  const [emergencyMember, setEmergencyMember] = useState<Member | 'choose' | null>(null);

  // Contexto (busca/filtros/visão) preservado na URL entre visões e no
  // retorno do perfil (?voltar=), sem recarregar a página.
  const queryString = useMemo(() => {
    const params = new URLSearchParams({ aba: 'membros' });
    if (view !== 'cards') params.set('visao', view);
    if (filters.query) params.set('q', filters.query);
    if (filters.subsystemId) params.set('sub', filters.subsystemId);
    if (filters.role) params.set('cargo', filters.role);
    if (filters.situation) params.set('sit', filters.situation);
    if (filters.entrySeasonId) params.set('temp', filters.entrySeasonId);
    if (filters.leadership) params.set('lid', filters.leadership);
    if (filters.trainee) params.set('trainee', filters.trainee);
    if (filters.completeness) params.set('comp', filters.completeness);
    return params.toString();
  }, [view, filters]);

  useEffect(() => {
    window.history.replaceState(null, '', `/equipe?${queryString}`);
  }, [queryString]);

  useEffect(() => { setPage(1); }, [filters, pageSize]);

  const stats = useMemo(
    () => memberStats(data.members, data.subsystems), [data]);
  // Modo real: pendentes são cadastros sem perfil (fila da Administração).
  const pendentesCount = mode === 'supabase' ? pendingRegistrations.length : stats.pendentes;
  const canSeeCompleteness = (m: Member) => canManage || currentUser?.id === m.id;
  const filtered = useMemo(() => filterMembers(data.members, filters, {
    subsystems: data.subsystems,
    canSeeEmail: (m) => canManage || currentUser?.id === m.id,
    completenessOf: (m) => derived.detailOf(m).status,
  }), [data, filters, canManage, currentUser, derived]);
  const sorted = useMemo(() => sortMembers(filtered, sortKey, sortDir, {
    subsystems: data.subsystems,
    completenessOf: (m) => derived.detailOf(m).percent,
  }), [filtered, sortKey, sortDir, data.subsystems, derived]);
  const pageRows = sorted.slice((page - 1) * pageSize, page * pageSize);
  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const org = useMemo(
    () => buildOrgChart(data.members, data.subsystems), [data]);
  const ownDetail = currentUser ? derived.detailOf(currentUser) : null;
  const profileHref = (m: Member) =>
    `/equipe/membros/${m.id}?voltar=${encodeURIComponent(queryString)}`;

  const requestUpdate = async (m: Member) => {
    const ok = await addRecord('member_data_requests', {
      member_id: m.id, requested_by: currentUser?.id, kind: 'atualizacao',
      status: 'aberta',
      message: 'Solicitação de atualização de cadastro.',
    });
    if (ok) {
      await addRecord('notifications', {
        title: 'Atualização de cadastro solicitada',
        body: 'Abra seu perfil em Equipe › Membros para revisar seus dados.',
        href: `/equipe/membros/${m.id}`, user_id: m.id, is_read: false,
      });
      toast(`Atualização solicitada para ${displayName(m)} (sem dado sensível na notificação).`);
    }
    setOpenMenu(null);
  };

  const toggleStatus = async (m: Member) => {
    const next = m.status === 'arquivado' ? 'ativo' : 'arquivado';
    if (await updateRecord('members', m.id, { status: next })) {
      toast(next === 'arquivado'
        ? 'Membro arquivado (histórico preservado).'
        : 'Membro reativado.');
    }
    setOpenMenu(null);
  };

  if (!can(currentUser, 'members.view_directory')) {
    return (
      <div>
        <h1 className="font-display text-3xl font-bold uppercase tracking-wide">Nossa equipe</h1>
        <div className="mt-5"><RestrictedNotice what="ver o diretório de membros" /></div>
      </div>
    );
  }

  const filterControls = (
    <div className="grid gap-3">
      <Field label="Subsistema">
        <select className={inputCls} value={filters.subsystemId}
          onChange={(e) => setFilters({ ...filters, subsystemId: e.target.value })}>
          <option value="">Todos</option>
          {data.subsystems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </Field>
      <Field label="Cargo">
        <select className={inputCls} value={filters.role}
          onChange={(e) => setFilters({ ...filters, role: e.target.value })}>
          <option value="">Todos</option>
          {(Object.keys(ROLE_LABELS) as RoleSlug[]).map((r) => (
            <option key={r} value={r}>{ROLE_LABELS[r]}</option>
          ))}
        </select>
      </Field>
      <Field label="Situação">
        <select className={inputCls} value={filters.situation}
          onChange={(e) => setFilters({ ...filters, situation: e.target.value })}>
          <option value="">Todas</option>
          <option value="ativo">Ativos</option>
          <option value="pendente">Pendentes</option>
          <option value="arquivado">Inativos</option>
        </select>
      </Field>
      <Field label="Temporada de ingresso">
        <select className={inputCls} value={filters.entrySeasonId}
          onChange={(e) => setFilters({ ...filters, entrySeasonId: e.target.value })}>
          <option value="">Todas</option>
          {data.seasons.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </Field>
      <Field label="Liderança">
        <select className={inputCls} value={filters.leadership}
          onChange={(e) => setFilters({
            ...filters, leadership: e.target.value as DirectoryFilters['leadership'],
          })}>
          <option value="">Todos</option>
          <option value="liderancas">Só lideranças</option>
          <option value="sem_lideranca">Sem liderança</option>
        </select>
      </Field>
      <Field label="Trainees">
        <select className={inputCls} value={filters.trainee}
          onChange={(e) => setFilters({
            ...filters, trainee: e.target.value as DirectoryFilters['trainee'],
          })}>
          <option value="">Todos</option>
          <option value="trainees">Só trainees</option>
          <option value="sem_trainees">Sem trainees</option>
        </select>
      </Field>
      {canManage && (
        <Field label="Completude do cadastro">
          <select className={inputCls} value={filters.completeness}
            onChange={(e) => setFilters({ ...filters, completeness: e.target.value })}>
            <option value="">Todas</option>
            {Object.entries(COMPLETENESS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </Field>
      )}
      <button type="button" className={btnGhost}
        onClick={() => setFilters(EMPTY_FILTERS)}>
        Limpar filtros
      </button>
    </div>
  );

  const memberMenu = (m: Member) => (
    <div className="relative">
      <button type="button" aria-label={`Ações de ${displayName(m)}`}
        aria-expanded={openMenu === m.id}
        className="rounded-lg border border-neutral-300 p-1.5 dark:border-carbon-700"
        onClick={() => setOpenMenu(openMenu === m.id ? null : m.id)}>
        <MoreVertical size={16} />
      </button>
      {openMenu === m.id && (
        <div className="absolute right-0 z-30 mt-1 w-56 rounded-xl border border-neutral-200 bg-white p-1.5 shadow-xl dark:border-carbon-700 dark:bg-carbon-850"
          role="menu">
          <Link href={profileHref(m)} role="menuitem"
            className="block rounded-lg px-3 py-2 text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800">
            Ver perfil
          </Link>
          {(canManage || currentUser?.id === m.id) && (
            <button type="button" role="menuitem"
              className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
              onClick={() => { setFormMember(m); setOpenMenu(null); }}>
              {currentUser?.id === m.id && !canManage ? 'Completar meu cadastro' : 'Editar cadastro'}
            </button>
          )}
          <button type="button" role="menuitem"
            className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
            onClick={() => { setCardMember(m); setOpenMenu(null); }}>
            Carteirinha digital
          </button>
          {(canManage || currentUser?.id === m.id) && (
            <button type="button" role="menuitem"
              className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
              onClick={() => { setExportState({ scope: 'ficha', memberId: m.id }); setOpenMenu(null); }}>
              Exportar ficha
            </button>
          )}
          {canManage && currentUser?.id !== m.id && (
            <button type="button" role="menuitem"
              className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
              onClick={() => void requestUpdate(m)}>
              Solicitar atualização
            </button>
          )}
          {canEmergency && (
            <button type="button" role="menuitem"
              className="block w-full rounded-lg px-3 py-2 text-left text-sm font-semibold text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950"
              onClick={() => { setEmergencyMember(m); setOpenMenu(null); }}>
              Modo emergência
            </button>
          )}
          {canManage && (
            <button type="button" role="menuitem"
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
              onClick={() => void toggleStatus(m)}>
              {m.status === 'arquivado'
                ? <><ArchiveRestore size={14} /> Reativar</>
                : <><Archive size={14} /> Arquivar (preserva histórico)</>}
            </button>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div>
      {/* Cabeçalho */}
      <div className="dark relative mb-4 overflow-hidden rounded-2xl bg-neutral-950 text-neutral-50">
        <div className="hazard-stripe h-2" aria-hidden />
        <div className="flex flex-wrap items-center gap-4 p-4 sm:p-5">
          <Image src="/mascote-calangotec.png" alt="" width={72} height={108}
            className="hidden h-24 w-auto rounded-lg object-cover sm:block" />
          <div className="min-w-0 flex-1">
            <h1 className="break-words font-display text-4xl font-bold uppercase leading-none tracking-wide sm:text-5xl">
              Nossa <span className="text-calango">equipe</span>
            </h1>
            <p className="mt-1.5 text-sm text-neutral-300">
              As pessoas que fazem a CalangoTec acontecer: sete times, um carro, uma plataforma.
              {mode === 'demo' && ' Dados de demonstração [DEMO], fictícios.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {canEmergency && (
              <button type="button"
                className="inline-flex items-center gap-2 rounded-lg border border-red-500/60 px-3 py-2 text-sm font-bold text-red-300 hover:bg-red-950"
                onClick={() => setEmergencyMember('choose')}>
                <Siren size={16} /> Emergência
              </button>
            )}
            {canManage && (
              <>
                <button type="button" className={btnGhost} onClick={() => setImportOpen(true)}>
                  <Upload size={16} /> Importar
                </button>
                <button type="button" className={btnGhost}
                  onClick={() => setExportState({ scope: selected.size ? 'selecionados' : 'geral' })}>
                  <Download size={16} /> Exportar{selected.size ? ` (${selected.size})` : ''}
                </button>
                <button type="button" className={btnPrimary} onClick={() => setFormMember('new')}>
                  <Plus size={16} /> Novo membro
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {loadError && (
        <p role="alert" className="mb-4 rounded-xl border border-red-500/50 bg-red-50 px-4 py-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">
          Erro ao carregar: {loadError}
        </p>
      )}

      {/* Indicadores derivados dos registros; clique aplica o filtro
          correspondente do diretório (pendentes não filtra: no modo real
          são cadastros sem perfil, na fila da Administração). */}
      <IndicatorStrip label="Equipe em números" items={[
        {
          label: 'Total', value: stats.total,
          hint: `${stats.subsistemas} subsistema(s) · toque para limpar situação/cargo`,
          onClick: () => setFilters({ ...filters, situation: '', leadership: '', trainee: '' }),
        },
        {
          label: 'Ativos', value: stats.ativos, tone: 'green',
          hint: 'Toque para filtrar',
          onClick: () => setFilters({ ...filters, situation: filters.situation === 'ativo' ? '' : 'ativo' }),
        },
        {
          label: 'Inativos', value: stats.inativos,
          hint: 'Arquivados, histórico preservado · toque para filtrar',
          onClick: () => setFilters({ ...filters, situation: filters.situation === 'arquivado' ? '' : 'arquivado' }),
        },
        {
          label: 'Trainees', value: stats.trainees, tone: 'yellow',
          hint: 'Toque para filtrar',
          onClick: () => setFilters({ ...filters, trainee: filters.trainee === 'trainees' ? '' : 'trainees' }),
        },
        {
          label: 'Lideranças', value: stats.liderancas,
          hint: 'Toque para filtrar',
          onClick: () => setFilters({ ...filters, leadership: filters.leadership === 'liderancas' ? '' : 'liderancas' }),
        },
        {
          label: 'Cadastros pendentes', value: pendentesCount,
          hint: pendentesCount ? 'Aguardando aprovação na Administração' : 'Nenhum aguardando aprovação',
          tone: pendentesCount ? 'yellow' : 'neutral',
        },
      ]} />

      {/* Autocadastro: campos pendentes da própria pessoa */}
      {currentUser && ownDetail && ownDetail.status !== 'completo' && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-calango/60 bg-calango/10 px-4 py-3">
          <Image src="/mascote-calangotec.png" alt="" width={36} height={54}
            className="h-12 w-auto rounded object-cover" />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-bold">
              Seu cadastro está {COMPLETENESS_LABELS[ownDetail.status].toLowerCase()} ({ownDetail.percent}%)
            </p>
            <p className="text-neutral-600 dark:text-neutral-300">
              Pendente: {ownDetail.pending_fields.join(', ') || 'revisar dados'}.
              {ownDetail.last_updated_at
                && ` Última atualização em ${fmtDate(ownDetail.last_updated_at)}.`}
              {' '}Dados de saúde são opcionais e só pessoas autorizadas acessam.
            </p>
          </div>
          <button type="button" className={btnPrimary}
            onClick={() => setFormMember(currentUser)}>
            <Pencil size={15} /> Completar meu cadastro
          </button>
        </div>
      )}

      {/* Busca + visões + filtros */}
      <FilterBar
        query={filters.query}
        onQuery={(query) => setFilters({ ...filters, query })}
        placeholder="Buscar nome, cargo, subsistema…"
        searchLabel="Buscar membros por nome, cargo ou subsistema"
        count={`${filtered.length} pessoa(s)`}
      >
        <div className="flex rounded-lg border border-neutral-300 p-0.5 dark:border-carbon-700"
          role="tablist" aria-label="Visão do diretório">
          {([
            ['cards', LayoutGrid, 'Cards'],
            ['tabela', List, 'Tabela'],
            ['organograma', Network, 'Organograma'],
          ] as const).map(([value, Icon, label]) => (
            <button key={value} type="button" role="tab" aria-selected={view === value}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold ${view === value ? 'bg-calango text-black' : 'text-neutral-600 dark:text-neutral-300'}`}
              onClick={() => setView(value)}>
              <Icon size={15} /> <span className="hidden sm:inline">{label}</span>
            </button>
          ))}
        </div>
        <button type="button" className={`${btnGhost} lg:hidden`}
          onClick={() => setShowFilters(true)}>
          <SlidersHorizontal size={15} /> Filtros
        </button>
      </FilterBar>

      <div className="grid gap-4 lg:grid-cols-[220px_1fr]">
        <aside className="hidden lg:block" aria-label="Filtros do diretório">
          <div className={`${cardCls} sticky top-4 p-4`}>{filterControls}</div>
        </aside>

        <section aria-label="Membros">
          {loading ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className={`${cardCls} animate-pulse p-4`}>
                  <div className="h-11 w-11 rounded-full bg-neutral-200 dark:bg-carbon-700" />
                  <div className="mt-3 h-4 w-2/3 rounded bg-neutral-200 dark:bg-carbon-700" />
                  <div className="mt-2 h-3 w-1/2 rounded bg-neutral-200 dark:bg-carbon-700" />
                </div>
              ))}
            </div>
          ) : view === 'organograma' ? (
            <div className={`${cardCls} p-4`}>
              <p className="mb-3 text-sm text-neutral-600 dark:text-neutral-400">
                Estrutura real derivada de cargos e subsistemas. Expanda os ramos
                e clique numa pessoa para abrir o perfil.
              </p>
              <OrgTree node={org} profileHref={profileHref} />
            </div>
          ) : filtered.length === 0 ? (
            <CompactEmpty title="Ninguém por aqui ainda"
              hint="O mascote procurou e não achou: ajuste a busca/filtros ou cadastre o primeiro membro da equipe."
              action={(
                <>
                  <button type="button" className={btnGhost}
                    onClick={() => setFilters(EMPTY_FILTERS)}>
                    Limpar filtros
                  </button>
                  {canManage && (
                    <button type="button" className={btnPrimary}
                      onClick={() => setFormMember('new')}>
                      <Plus size={16} /> Novo membro
                    </button>
                  )}
                </>
              )} />
          ) : view === 'cards' ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {filtered.map((m) => {
                const detail = derived.detailOf(m);
                const primary = m.primary_subsystem_id ?? m.subsystem_ids[0];
                return (
                  <article key={m.id} className={`${cardCls} p-4`}>
                    <div className="flex items-start gap-3">
                      <MemberAvatar member={m} />
                      <div className="min-w-0 flex-1">
                        <Link href={profileHref(m)}
                          className="block break-words font-display text-xl font-bold uppercase leading-tight tracking-wide hover:text-yellow-800 dark:hover:text-calango">
                          {displayName(m)}
                        </Link>
                        {displayName(m) !== m.full_name && (
                          <p className="break-words text-xs text-neutral-600 dark:text-neutral-400">{m.full_name}</p>
                        )}
                        <p className="text-sm font-semibold">
                          {primaryRole(m) ? ROLE_LABELS[primaryRole(m)!] : 'Sem cargo'}
                          {isLeadership(m) && <span className="text-yellow-800 dark:text-calango"> · liderança</span>}
                        </p>
                      </div>
                      <Pill tone={m.status === 'ativo' ? 'green' : m.status === 'pendente' ? 'yellow' : 'neutral'}>
                        {SITUATION_LABELS[m.status]}
                      </Pill>
                      {canEmergency && (
                        <button type="button"
                          aria-label={`Modo emergência de ${displayName(m)}`}
                          title="Modo emergência (finalidade + log antes de revelar)"
                          className="rounded-lg border border-red-500/60 p-1.5 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950"
                          onClick={() => setEmergencyMember(m)}>
                          <Siren size={16} />
                        </button>
                      )}
                      {memberMenu(m)}
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      {primary
                        ? <SubsystemChip subsystemId={primary} />
                        : <Pill>Sem subsistema</Pill>}
                      {m.subsystem_ids.length > 1 && (
                        <Pill>+{m.subsystem_ids.length - 1} subsistema(s)</Pill>
                      )}
                      {m.roles.filter((r) => r !== primaryRole(m)).map((r) => (
                        <Pill key={r} tone="yellow">{ROLE_LABELS[r]}</Pill>
                      ))}
                    </div>
                    <p className="mt-2.5 text-xs text-neutral-600 dark:text-neutral-400">
                      Ingresso: {entryLabel(m, data.seasons)}
                      {m.course ? ` · ${m.course}` : ''}
                    </p>
                    <div className="mt-3 flex items-center justify-between gap-2">
                      {canSeeCompleteness(m)
                        ? <CompletenessPill detail={detail} />
                        : <span />}
                      <Link href={profileHref(m)}
                        className="text-sm font-bold text-yellow-800 hover:underline dark:text-calango">
                        Ver perfil →
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className={`${cardCls} overflow-hidden`}>
              <div className="flex flex-wrap items-center gap-2 border-b border-neutral-200 px-4 py-3 dark:border-carbon-700">
                <span className="text-sm text-neutral-600 dark:text-neutral-400">
                  {selected.size} selecionado(s)
                </span>
                {canManage && selected.size > 0 && (
                  <button type="button" className={btnGhost}
                    onClick={() => setExportState({ scope: 'selecionados' })}>
                    <Download size={14} /> Exportar selecionados
                  </button>
                )}
                <div className="relative ml-auto">
                  <button type="button" className={btnGhost}
                    aria-expanded={showColumns}
                    onClick={() => setShowColumns(!showColumns)}>
                    <SlidersHorizontal size={14} /> Colunas
                  </button>
                  {showColumns && (
                    <div className="absolute right-0 z-30 mt-1 w-52 rounded-xl border border-neutral-200 bg-white p-2 shadow-xl dark:border-carbon-700 dark:bg-carbon-850">
                      {TABLE_COLUMNS.map((col) => (
                        <label key={col.key}
                          className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800">
                          <input type="checkbox" checked={columns.has(col.key)}
                            disabled={col.key === 'nome'}
                            onChange={() => {
                              const next = new Set(columns);
                              if (next.has(col.key)) next.delete(col.key);
                              else next.add(col.key);
                              setColumns(next);
                            }} />
                          {col.label}
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-neutral-200 text-xs uppercase tracking-wide text-neutral-600 dark:text-neutral-400 dark:border-carbon-700">
                      <th className="px-4 py-2.5">
                        <input type="checkbox" aria-label="Selecionar página"
                          checked={pageRows.length > 0
                            && pageRows.every((m) => selected.has(m.id))}
                          onChange={(e) => {
                            const next = new Set(selected);
                            for (const m of pageRows) {
                              if (e.target.checked) next.add(m.id);
                              else next.delete(m.id);
                            }
                            setSelected(next);
                          }} />
                      </th>
                      {TABLE_COLUMNS.filter((c) => columns.has(c.key)).map((col) => {
                        const sortable: Partial<Record<string, MemberSortKey>> = {
                          nome: 'nome', cargo: 'cargo', subsistema: 'subsistema',
                          situacao: 'situacao', ingresso: 'ingresso',
                          completude: 'completude',
                        };
                        const key = sortable[col.key];
                        return (
                          <th key={col.key} className="px-3 py-2.5">
                            {key ? (
                              <button type="button" className="font-bold uppercase"
                                onClick={() => {
                                  if (sortKey === key) setSortDir(sortDir === 1 ? -1 : 1);
                                  else { setSortKey(key); setSortDir(1); }
                                }}>
                                {col.label}{sortKey === key ? (sortDir === 1 ? ' ↑' : ' ↓') : ''}
                              </button>
                            ) : col.label}
                          </th>
                        );
                      })}
                      <th className="px-3 py-2.5"><span className="sr-only">Ações</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((m) => {
                      const detail = derived.detailOf(m);
                      const primary = m.primary_subsystem_id ?? m.subsystem_ids[0];
                      const cells: Record<string, ReactNode> = {
                        nome: (
                          <Link href={profileHref(m)} className="flex items-center gap-2 font-semibold hover:text-yellow-800 dark:hover:text-calango">
                            <MemberAvatar member={m} size={30} /> {displayName(m)}
                          </Link>
                        ),
                        cargo: primaryRole(m) ? ROLE_LABELS[primaryRole(m)!] : 'Sem cargo',
                        subsistema: primary
                          ? <SubsystemChip subsystemId={primary} /> : 'Sem subsistema',
                        situacao: (
                          <Pill tone={m.status === 'ativo' ? 'green' : m.status === 'pendente' ? 'yellow' : 'neutral'}>
                            {SITUATION_LABELS[m.status]}
                          </Pill>
                        ),
                        ingresso: entryLabel(m, data.seasons),
                        temporada: data.seasons.find((s) => s.id === m.entry_season_id)?.name ?? 'Não informada',
                        email: canManage || currentUser?.id === m.id ? m.email : 'Oculto',
                        competencias: (m.skills ?? []).join(', ') || 'Não informadas',
                        completude: canSeeCompleteness(m)
                          ? <CompletenessPill detail={detail} /> : 'Não visível',
                      };
                      return (
                        <tr key={m.id}
                          className="border-b border-neutral-100 last:border-0 hover:bg-neutral-50 dark:border-carbon-800 dark:hover:bg-carbon-800/60">
                          <td className="px-4 py-2.5">
                            <input type="checkbox" aria-label={`Selecionar ${displayName(m)}`}
                              checked={selected.has(m.id)}
                              onChange={() => {
                                const next = new Set(selected);
                                if (next.has(m.id)) next.delete(m.id);
                                else next.add(m.id);
                                setSelected(next);
                              }} />
                          </td>
                          {TABLE_COLUMNS.filter((c) => columns.has(c.key)).map((col) => (
                            <td key={col.key} className="px-3 py-2.5">{cells[col.key]}</td>
                          ))}
                          <td className="px-3 py-2.5">
                            <span className="flex items-center gap-1.5">
                              {canEmergency && (
                                <button type="button"
                                  aria-label={`Modo emergência de ${displayName(m)}`}
                                  title="Modo emergência (finalidade + log antes de revelar)"
                                  className="rounded-lg border border-red-500/60 p-1.5 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950"
                                  onClick={() => setEmergencyMember(m)}>
                                  <Siren size={16} />
                                </button>
                              )}
                              {memberMenu(m)}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center gap-3 border-t border-neutral-200 px-4 py-3 text-sm dark:border-carbon-700">
                <label className="flex items-center gap-2">
                  Por página
                  <select className="rounded-lg border border-neutral-300 px-2 py-1 dark:border-carbon-700 dark:bg-carbon-850"
                    value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}>
                    {[10, 20, 50].map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
                <span className="text-neutral-600 dark:text-neutral-400">
                  Página {page} de {pageCount} · {sorted.length} pessoa(s)
                </span>
                <div className="ml-auto flex gap-2">
                  <button type="button" className={btnGhost} disabled={page <= 1}
                    onClick={() => setPage(page - 1)}>Anterior</button>
                  <button type="button" className={btnGhost} disabled={page >= pageCount}
                    onClick={() => setPage(page + 1)}>Próxima</button>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Filtros no mobile: drawer */}
      {showFilters && (
        <div className="fixed inset-0 z-[70] bg-black/60 lg:hidden"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setShowFilters(false); }}>
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] overflow-y-auto bg-white p-4 dark:bg-carbon-850"
            role="dialog" aria-label="Filtros do diretório">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-2xl font-bold uppercase">Filtros</h2>
              <button type="button" aria-label="Fechar filtros"
                className="rounded-lg border border-neutral-300 p-1.5 dark:border-carbon-700"
                onClick={() => setShowFilters(false)}>
                <X size={16} />
              </button>
            </div>
            {filterControls}
            <button type="button" className={`${btnPrimary} mt-4 w-full justify-center`}
              onClick={() => setShowFilters(false)}>
              Ver {filtered.length} pessoa(s)
            </button>
          </div>
        </div>
      )}

      {/* LGPD: fila de solicitações (gestão), auditoria de exportações
          (permissão de logs) e política declarada (toda a equipe). */}
      <div className="mt-6 grid gap-4">
        {canManage && <DataRequestsPanel />}
        <ExportAuditPanel />
        <PrivacyPolicyPanel />
      </div>

      {formMember !== null && (
        <MemberFormModal
          member={formMember === 'new' ? null : formMember}
          onClose={() => setFormMember(null)}
        />
      )}
      {importOpen && <ImportMembersModal onClose={() => setImportOpen(false)} />}
      {exportState && (
        <ExportMembersModal
          scope={exportState.scope}
          memberId={exportState.memberId}
          selectedIds={selected}
          onClose={() => setExportState(null)}
        />
      )}
      {cardMember && (
        <CarteirinhaModal member={cardMember} onClose={() => setCardMember(null)} />
      )}
      {emergencyMember !== null && (
        <EmergencyModal
          member={emergencyMember === 'choose' ? null : emergencyMember}
          onClose={() => setEmergencyMember(null)}
        />
      )}
    </div>
  );
}

function OrgTree({ node, profileHref, depth = 0 }: {
  node: OrgNode;
  profileHref: (m: Member) => string;
  depth?: number;
}) {
  const [isOpen, setIsOpen] = useState(depth <= 1);
  const toggle = () => setIsOpen(!isOpen);
  // Estado por nó: cada filho é um OrgTree próprio (expandir/recolher local).
  return (
    <div className={depth > 0 ? 'ml-4 border-l border-neutral-200 pl-3 dark:border-carbon-700 sm:ml-6 sm:pl-4' : ''}>
      <div className="flex items-center gap-2 py-1">
        {node.children.length > 0 && depth > 0 ? (
          <button type="button" onClick={toggle}
            aria-expanded={isOpen} aria-label={`${isOpen ? 'Recolher' : 'Expandir'} ${node.label}`}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-neutral-300 dark:border-carbon-700">
            {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
        ) : <span className="w-10 shrink-0" aria-hidden />}
        {node.kind === 'membro' && node.memberId ? (
          <Link href={profileHref({ id: node.memberId } as Member)}
            className="font-semibold hover:text-yellow-800 dark:hover:text-calango">
            {node.label}
            {node.roleLabel && (
              <span className="ml-2 text-xs font-normal text-neutral-600 dark:text-neutral-400">{node.roleLabel}</span>
            )}
          </Link>
        ) : (
          <span className={`font-display font-bold uppercase tracking-wide ${depth === 0 ? 'text-2xl' : 'text-lg'}`}>
            {node.color && (
              <span aria-hidden className="mr-2 inline-block h-3 w-3 rounded-full"
                style={{ backgroundColor: node.color }} />
            )}
            {node.label}
            {typeof node.count === 'number' && (
              <span className="ml-2 text-sm font-normal normal-case text-neutral-600 dark:text-neutral-400">
                {node.count} pessoa(s)
              </span>
            )}
          </span>
        )}
      </div>
      {isOpen && node.children.map((child) => (
        <OrgTree key={child.id} node={child} profileHref={profileHref} depth={depth + 1} />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Cadastro ampliado em 6 etapas. Sensível é OPCIONAL; etapa de categoria sem
// permissão de edição (e não sendo a própria pessoa) fica bloqueada e não é
// gravada — nunca sobrescreve com vazio. Equipe (cargo/subsistema/situação)
// só com members.manage: autocadastro não eleva privilégio.
// ---------------------------------------------------------------------------

const FORM_STEPS = [
  'Identificação', 'Contato', 'Saúde', 'Emergência', 'Equipe', 'Revisão',
] as const;

interface MemberFormValues {
  full_name: string; display_name: string; photo_url: string;
  auth_email: string; rg: string; rg_issuer: string; rg_uf: string; cpf: string;
  phone: string; contact_email: string; birth_date: string;
  blood_type: string; allergy_status: string; allergy_description: string;
  emergency_name: string; emergency_phone: string; emergency_relationship: string;
  roles: RoleSlug[]; subsystem_ids: string[]; primary_subsystem_id: string;
  entry_date: string; entry_season_id: string; situation: string;
  course: string; skills: string;
}

const EMPTY_FORM: MemberFormValues = {
  full_name: '', display_name: '', photo_url: '', auth_email: '',
  rg: '', rg_issuer: '', rg_uf: '', cpf: '', phone: '', contact_email: '',
  birth_date: '',
  blood_type: '', allergy_status: '', allergy_description: '',
  emergency_name: '', emergency_phone: '', emergency_relationship: '',
  roles: [], subsystem_ids: [], primary_subsystem_id: '',
  entry_date: '', entry_season_id: '', situation: 'ativo', course: '', skills: '',
};

export function MemberFormModal({ member, onClose }: {
  member: Member | null;
  onClose: () => void;
}) {
  const {
    data, mode, currentUser, addRecord, updateRecord, assignRoles, toast,
  } = useHub();
  const derived = useMemberDerived();
  const isSelf = member !== null && currentUser?.id === member.id;
  const canManage = can(currentUser, 'members.manage');
  const perms = memberPermissions(currentUser);
  const canEditCategory = (category: 'dados_pessoais' | 'saude' | 'emergencia') =>
    canAccessCategory(perms, category, isSelf, 'edit')
    // Novo cadastro por quem gerencia: contato/documentos acompanham o
    // cadastro institucional; saúde/emergência continuam exigindo a
    // permissão da categoria (a pessoa completa depois no autocadastro).
    || (member === null && category === 'dados_pessoais' && canManage
      && perms.has('members.edit_personal_data'));

  const [step, setStep] = useState(0);
  const [values, setValues] = useState<MemberFormValues>(() => {
    if (!member) return EMPTY_FORM;
    const personal = derived.personalOf(member);
    const health = derived.healthOf(member);
    const emergency = [...derived.emergencyOf(member)]
      .sort((a, b) => Number(b.is_primary) - Number(a.is_primary))[0];
    return {
      full_name: member.full_name,
      display_name: member.display_name ?? '',
      photo_url: member.photo_url ?? '',
      auth_email: member.email,
      rg: personal?.rg ?? '', rg_issuer: personal?.rg_issuer ?? '',
      rg_uf: personal?.rg_uf ?? '',
      cpf: personal?.cpf ? cpfInputMask(personal.cpf) : '',
      phone: personal?.phone ? phoneInputMask(personal.phone) : '',
      contact_email: personal?.contact_email ?? '',
      birth_date: personal?.birth_date ?? '',
      blood_type: health?.blood_type ?? '',
      allergy_status: health?.allergy_status ?? '',
      allergy_description: health?.allergy_description ?? '',
      emergency_name: emergency?.name ?? '',
      emergency_phone: emergency?.phone ? phoneInputMask(emergency.phone) : '',
      emergency_relationship: emergency?.relationship ?? '',
      roles: member.roles,
      subsystem_ids: member.subsystem_ids,
      primary_subsystem_id: member.primary_subsystem_id ?? member.subsystem_ids[0] ?? '',
      entry_date: member.entry_date ?? '',
      entry_season_id: member.entry_season_id ?? '',
      situation: member.status,
      course: member.course ?? '',
      skills: (member.skills ?? []).join(', '),
    };
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof MemberFormValues>(key: K, value: MemberFormValues[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    setDirty(true);
  };

  const validateStep = (index: number): Record<string, string> => {
    const e: Record<string, string> = {};
    if (index === 0) {
      if (!values.full_name.trim()) e.full_name = 'Nome completo é obrigatório.';
      if (!member && !isValidEmail(values.auth_email)) {
        e.auth_email = 'E-mail de autenticação válido é obrigatório (login).';
      }
      if (values.cpf && !isValidCpf(values.cpf)) {
        e.cpf = 'CPF inválido: confira os dígitos verificadores.';
      }
      if (values.rg_uf && !/^[A-Za-z]{2}$/.test(values.rg_uf)) {
        e.rg_uf = 'UF com 2 letras (ex.: BA).';
      }
      const birthError = validateBirthDate(values.birth_date);
      if (birthError) e.birth_date = birthError;
    }
    if (index === 1) {
      if (values.phone && !isValidPhoneBR(values.phone)) {
        e.phone = 'Telefone inválido: DDD + número (celular com 9).';
      }
      if (values.contact_email && !isValidEmail(values.contact_email)) {
        e.contact_email = 'E-mail de contato inválido.';
      }
    }
    if (index === 2) {
      if (values.allergy_status === 'possui' && !values.allergy_description.trim()) {
        e.allergy_description = 'Descreva a(s) alergia(s).';
      }
    }
    if (index === 3) {
      const parts = [values.emergency_name, values.emergency_phone,
        values.emergency_relationship].filter((x) => x.trim());
      if (parts.length > 0 && parts.length < 3) {
        e.emergency_name = 'Preencha nome, telefone e vínculo (ou deixe tudo vazio).';
      }
      if (values.emergency_phone && !isValidPhoneBR(values.emergency_phone)) {
        e.emergency_phone = 'Telefone de emergência inválido.';
      }
    }
    if (index === 4 && canManage && values.primary_subsystem_id
      && !values.subsystem_ids.includes(values.primary_subsystem_id)) {
      e.primary_subsystem_id = 'O subsistema principal precisa estar entre os selecionados.';
    }
    return e;
  };

  const next = () => {
    const e = validateStep(step);
    setErrors(e);
    if (Object.keys(e).length === 0) setStep(Math.min(step + 1, FORM_STEPS.length - 1));
  };

  const requestClose = () => {
    if (dirty && !confirmDiscard) { setConfirmDiscard(true); return; }
    onClose();
  };

  const saveCategories = async (memberId: string): Promise<boolean> => {
    if (canEditCategory('dados_pessoais')) {
      const existing = data.member_personal_data.find((x) => x.member_id === memberId);
      const payload = {
        member_id: memberId,
        rg: values.rg.trim() || undefined,
        rg_issuer: values.rg_issuer.trim() || undefined,
        rg_uf: values.rg_uf.trim().toUpperCase() || undefined,
        cpf: values.cpf ? normalizeCpf(values.cpf) : undefined,
        phone: values.phone ? normalizePhoneBR(values.phone) ?? undefined : undefined,
        contact_email: values.contact_email.trim() || undefined,
        birth_date: values.birth_date || undefined,
      };
      const hasAny = Object.values(payload).some((v) => v && v !== memberId);
      if (existing) {
        // null explícito limpa campo apagado de propósito.
        const patch = Object.fromEntries(Object.entries(payload)
          .map(([k, v]) => [k, v ?? null]));
        if (!await updateRecord('member_personal_data', existing.id, patch)) return false;
      } else if (hasAny) {
        if (!await addRecord('member_personal_data', payload)) return false;
      }
    }
    if (canEditCategory('saude')) {
      const existing = data.member_health_data.find((x) => x.member_id === memberId);
      const payload = {
        member_id: memberId,
        blood_type: (values.blood_type || undefined) as BloodType | undefined,
        allergy_status: (values.allergy_status || undefined) as AllergyStatus | undefined,
        allergy_description: values.allergy_status === 'possui'
          ? values.allergy_description.trim() : undefined,
      };
      if (existing) {
        const patch = Object.fromEntries(Object.entries(payload)
          .map(([k, v]) => [k, v ?? null]));
        if (!await updateRecord('member_health_data', existing.id, patch)) return false;
      } else if (payload.blood_type || payload.allergy_status) {
        if (!await addRecord('member_health_data', payload)) return false;
      }
    }
    if (canEditCategory('emergencia') && values.emergency_name.trim()) {
      const existing = [...data.member_emergency_contacts
        .filter((x) => x.member_id === memberId)]
        .sort((a, b) => Number(b.is_primary) - Number(a.is_primary))[0];
      const payload = {
        member_id: memberId,
        name: values.emergency_name.trim(),
        phone: normalizePhoneBR(values.emergency_phone) ?? values.emergency_phone,
        relationship: values.emergency_relationship.trim(),
        is_primary: true, sort_order: 0,
      };
      const ok = existing
        ? await updateRecord('member_emergency_contacts', existing.id, payload)
        : await addRecord('member_emergency_contacts', payload);
      if (!ok) return false;
    }
    return true;
  };

  const save = async () => {
    for (let i = 0; i < FORM_STEPS.length - 1; i++) {
      const e = validateStep(i);
      if (Object.keys(e).length) { setErrors(e); setStep(i); return; }
    }
    setSaving(true);
    try {
      const institutional = {
        full_name: values.full_name.trim(),
        display_name: values.display_name.trim() || undefined,
        photo_url: values.photo_url || undefined,
        course: values.course.trim() || undefined,
        skills: values.skills.split(',').map((s) => s.trim()).filter(Boolean),
        ...(canManage ? {
          entry_date: values.entry_date || undefined,
          entry_season_id: values.entry_season_id || undefined,
          status: values.situation as Member['status'],
        } : {}),
      };
      let memberId = member?.id;
      if (!member) {
        if (mode === 'supabase') {
          const invited = await inviteMember(values.auth_email.trim(), values.full_name.trim());
          if (!invited.ok) {
            toast(invited.message ?? 'Falha no convite.', 'erro');
            return;
          }
          if (!invited.userId) {
            toast('Convite sem id de usuário retornado.', 'erro');
            return;
          }
          memberId = invited.userId;
          if (!await updateRecord('members', invited.userId, institutional)) return;
          if (!await assignRoles(invited.userId, values.roles, values.subsystem_ids,
            values.primary_subsystem_id || null)) return;
        } else {
          memberId = `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
          const ok = await addRecord('members', {
            id: memberId,
            ...institutional,
            email: values.auth_email.trim().toLowerCase(),
            roles: values.roles,
            subsystem_ids: values.subsystem_ids,
            primary_subsystem_id: values.primary_subsystem_id || undefined,
          });
          if (!ok) return;
        }
      } else {
        if (!await updateRecord('members', member.id, institutional)) return;
        if (canManage && !await assignRoles(member.id, values.roles,
          values.subsystem_ids, values.primary_subsystem_id || null)) return;
      }
      if (!memberId || !await saveCategories(memberId)) return;
      // Só a solicitação de ATUALIZAÇÃO da própria pessoa é concluída ao
      // salvar o cadastro. Correção/exclusão NUNCA fecham por salvar o
      // formulário: exigem decisão registrada da gestão/Capitania (0023).
      if (isSelf && member) {
        const open = (data.member_data_requests as MemberDataRequestDetail[])
          .filter((r) => r.member_id === member.id
            && r.kind === 'atualizacao' && isDataRequestOpen(r.status));
        for (const req of open) {
          await updateRecord('member_data_requests', req.id, dataRequestPatch({
            status: 'atendida',
            decision_note: 'Cadastro atualizado pelo próprio titular.',
            decided_by: member.id,
            decided_at: new Date().toISOString(),
          }));
        }
      }
      toast(member ? 'Cadastro atualizado.' : 'Membro cadastrado.');
      setDirty(false);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const fieldError = (key: string) => errors[key]
    ? <span role="alert" className="mt-1 block text-xs font-semibold text-red-600 dark:text-red-400">{errors[key]}</span>
    : null;

  const lockedNote = (categoryLabel: string) => (
    <p className="rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-600 dark:border-carbon-700 dark:text-neutral-300">
      <ShieldCheck size={15} className="mr-1.5 inline text-yellow-800 dark:text-calango" />
      {categoryLabel}: você não tem permissão para editar esta categoria de
      outra pessoa. Os dados não são exibidos nem alterados aqui. A própria
      pessoa pode preencher no autocadastro.
    </p>
  );

  const toggleList = <T,>(list: T[], value: T): T[] =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  return (
    <Modal open onClose={requestClose} wide
      title={member
        ? (isSelf && !canManage ? 'Meu cadastro' : `Editar: ${displayName(member)}`)
        : 'Novo membro'}>
      <ol className="mb-5 flex flex-wrap gap-1.5" aria-label="Etapas do cadastro">
        {FORM_STEPS.map((label, i) => (
          <li key={label}>
            <button type="button" onClick={() => { if (i < step) setStep(i); }}
              aria-current={i === step ? 'step' : undefined}
              className={`rounded-full border px-3 py-1.5 text-xs font-bold ${i === step
                ? 'border-calango bg-calango text-black'
                : i < step
                  ? 'border-calango/60 text-yellow-800 dark:text-calango'
                  : 'border-neutral-300 text-neutral-600 dark:text-neutral-400 dark:border-carbon-700'}`}>
              {i + 1}. {label}
            </button>
          </li>
        ))}
      </ol>
      <div className="mb-5 h-1.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-carbon-700"
        role="progressbar" aria-valuenow={step + 1} aria-valuemin={1} aria-valuemax={6}
        aria-label={`Etapa ${step + 1} de 6: ${FORM_STEPS[step]}`}>
        <div className="h-full bg-calango transition-all"
          style={{ width: `${((step + 1) / FORM_STEPS.length) * 100}%` }} />
      </div>

      {confirmDiscard && (
        <div role="alertdialog" aria-label="Descartar alterações"
          className="mb-4 rounded-xl border border-red-500/50 bg-red-50 px-4 py-3 text-sm dark:bg-red-950">
          <p className="font-bold">Descartar as alterações não salvas?</p>
          <div className="mt-2 flex gap-2">
            <button type="button" className={btnGhost}
              onClick={() => setConfirmDiscard(false)}>Continuar editando</button>
            <button type="button"
              className="rounded-lg bg-red-600 px-3 py-2 text-sm font-bold text-white"
              onClick={onClose}>Descartar</button>
          </div>
        </div>
      )}

      {step === 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nome completo *">
            <input className={inputCls} value={values.full_name} autoComplete="name"
              onChange={(e) => set('full_name', e.target.value)} />
            {fieldError('full_name')}
          </Field>
          <Field label="Nome de exibição">
            <input className={inputCls} value={values.display_name}
              placeholder="Como aparece no diretório e na carteirinha"
              onChange={(e) => set('display_name', e.target.value)} />
          </Field>
          <Field label="Foto (URL ou arquivo)">
            <div className="flex items-center gap-2">
              {values.photo_url
                ? <MemberAvatar member={{ photo_url: values.photo_url, full_name: values.full_name || '?' } as Member} size={40} />
                : null}
              <input className={inputCls} value={values.photo_url.startsWith('data:') ? '' : values.photo_url}
                placeholder="https://… (ou escolha um arquivo)"
                onChange={(e) => set('photo_url', e.target.value)} />
              <label className={`${btnGhost} cursor-pointer whitespace-nowrap`}>
                Arquivo
                <input type="file" accept="image/*" className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    if (file.size > 600 * 1024) {
                      toast('Foto acima de 600 KB: reduza a imagem antes de enviar.', 'erro');
                      return;
                    }
                    const reader = new FileReader();
                    reader.onload = () => set('photo_url', String(reader.result));
                    reader.readAsDataURL(file);
                  }} />
              </label>
            </div>
          </Field>
          <Field label={member ? 'E-mail de autenticação (login)' : 'E-mail de autenticação (login) *'}>
            <input className={inputCls} type="email" value={values.auth_email}
              disabled={Boolean(member)} autoComplete="email"
              placeholder="login@exemplo.com"
              onChange={(e) => set('auth_email', e.target.value)} />
            {fieldError('auth_email')}
            {member && (
              <span className="mt-1 block text-xs text-neutral-600 dark:text-neutral-400">
                E-mail de login não muda por aqui (é a credencial de acesso).
              </span>
            )}
          </Field>
          {canEditCategory('dados_pessoais') ? (
            <>
              <Field label="CPF (opcional, sensível)">
                <input className={inputCls} inputMode="numeric" value={values.cpf}
                  placeholder="000.000.000-00"
                  onChange={(e) => set('cpf', cpfInputMask(e.target.value))} />
                {fieldError('cpf')}
                <span className="mt-1 block text-xs text-neutral-600 dark:text-neutral-400">
                  Guardado só com dígitos; exibido mascarado ({maskCpf(values.cpf)}).
                </span>
              </Field>
              <div className="grid grid-cols-[1fr_auto_auto] gap-2">
                <Field label="RG (opcional, sensível)">
                  <input className={inputCls} value={values.rg}
                    onChange={(e) => set('rg', e.target.value)} />
                </Field>
                <Field label="Órgão">
                  <input className={inputCls} value={values.rg_issuer} placeholder="SSP"
                    onChange={(e) => set('rg_issuer', e.target.value)} />
                </Field>
                <Field label="UF">
                  <input className={`${inputCls} w-16 uppercase`} maxLength={2}
                    value={values.rg_uf} placeholder="BA"
                    onChange={(e) => set('rg_uf', e.target.value.toUpperCase())} />
                  {fieldError('rg_uf')}
                </Field>
              </div>
              <Field label="Data de nascimento (opcional)">
                <div className="flex items-center gap-2">
                  <input type="date" className={inputCls} value={values.birth_date}
                    max={new Date().toISOString().slice(0, 10)}
                    onChange={(e) => set('birth_date', e.target.value)} />
                  {ageLabel(values.birth_date) && (
                    <span className="whitespace-nowrap text-sm font-bold text-yellow-800 dark:text-calango">
                      {ageLabel(values.birth_date)}
                    </span>
                  )}
                </div>
                {fieldError('birth_date')}
                <span className="mt-1 block text-xs text-neutral-600 dark:text-neutral-400">
                  A equipe vê só o dia e o mês do aniversário, no calendário
                  e no dashboard. O ano e a idade ficam nos dados pessoais.
                </span>
              </Field>
            </>
          ) : lockedNote('Documentos (CPF/RG)')}
        </div>
      )}

      {step === 1 && (
        canEditCategory('dados_pessoais') ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Telefone de contato (opcional)">
              <input className={inputCls} type="tel" inputMode="tel"
                value={values.phone} placeholder="(71) 90000-0000" autoComplete="tel"
                onChange={(e) => set('phone', phoneInputMask(e.target.value))} />
              {fieldError('phone')}
              <span className="mt-1 block text-xs text-neutral-600 dark:text-neutral-400">
                Normalizado com +55 ao salvar. Não aparece no diretório.
              </span>
            </Field>
            <Field label="E-mail de contato (opcional)">
              <input className={inputCls} type="email" value={values.contact_email}
                placeholder="Pode ser diferente do e-mail de login"
                onChange={(e) => set('contact_email', e.target.value)} />
              {fieldError('contact_email')}
            </Field>
            <Field label="Curso">
              <input className={inputCls} value={values.course}
                onChange={(e) => set('course', e.target.value)} />
            </Field>
            <Field label="Competências (separadas por vírgula)">
              <input className={inputCls} value={values.skills}
                placeholder="Soldagem, CAD, telemetria"
                onChange={(e) => set('skills', e.target.value)} />
            </Field>
          </div>
        ) : lockedNote('Contato')
      )}

      {step === 2 && (
        canEditCategory('saude') ? (
          <div className="space-y-4">
            <p className="rounded-lg border border-calango/50 bg-calango/10 px-3 py-2 text-sm">
              Saúde é <strong>opcional</strong> e autodeclarada (não validada
              clinicamente). Só a Capitania, o Orientador (consulta) e a
              própria pessoa acessam, nem o administrador geral. “Prefiro não
              informar” é resposta válida e não penaliza a completude.
            </p>
            <Field label="Tipo sanguíneo (autodeclarado)">
              <div className="flex flex-wrap gap-2">
                {BLOOD_TYPES.map((b) => (
                  <label key={b.value}
                    className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm ${values.blood_type === b.value ? 'border-calango bg-calango/15 font-bold' : 'border-neutral-300 dark:border-carbon-700'}`}>
                    <input type="radio" name="blood" className="sr-only"
                      checked={values.blood_type === b.value}
                      onChange={() => set('blood_type', b.value)} />
                    {b.label}
                  </label>
                ))}
              </div>
            </Field>
            <Field label="Alergias">
              <div className="grid gap-2">
                {ALLERGY_STATUSES.map((a) => (
                  <label key={a.value}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${values.allergy_status === a.value ? 'border-calango bg-calango/10 font-bold' : 'border-neutral-300 dark:border-carbon-700'}`}>
                    <input type="radio" name="allergy"
                      checked={values.allergy_status === a.value}
                      onChange={() => set('allergy_status', a.value)} />
                    {a.label}
                  </label>
                ))}
              </div>
              <span className="mt-1 block text-xs text-neutral-600 dark:text-neutral-400">
                “Não sabe” nunca é tratado como “não possui”.
              </span>
            </Field>
            {values.allergy_status === 'possui' && (
              <Field label="Quais alergias? *">
                <textarea rows={3} className={inputCls}
                  value={values.allergy_description}
                  placeholder="Ex.: poeira, látex, medicamento…"
                  onChange={(e) => set('allergy_description', e.target.value)} />
                {fieldError('allergy_description')}
              </Field>
            )}
          </div>
        ) : lockedNote('Saúde')
      )}

      {step === 3 && (
        canEditCategory('emergencia') ? (
          <div className="space-y-3">
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Contato principal para emergências em oficina, viagem e
              competição. Contatos adicionais podem ser cadastrados depois no
              perfil. Só Capitania, Orientador (consulta) e a própria pessoa
              acessam; o modo emergência registra finalidade e acesso.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Nome do contato">
                <input className={inputCls} value={values.emergency_name}
                  onChange={(e) => set('emergency_name', e.target.value)} />
                {fieldError('emergency_name')}
              </Field>
              <Field label="Telefone do contato">
                <input className={inputCls} type="tel" inputMode="tel"
                  value={values.emergency_phone} placeholder="(71) 90000-0000"
                  onChange={(e) => set('emergency_phone', phoneInputMask(e.target.value))} />
                {fieldError('emergency_phone')}
              </Field>
              <Field label="Vínculo">
                <input className={inputCls} value={values.emergency_relationship}
                  placeholder="Mãe, pai, responsável, cônjuge…"
                  onChange={(e) => set('emergency_relationship', e.target.value)} />
              </Field>
            </div>
          </div>
        ) : lockedNote('Contato de emergência')
      )}

      {step === 4 && (
        canManage ? (
          <div className="space-y-4">
            <fieldset>
              <legend className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                Cargos (pode ter vários)
              </legend>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(ROLE_LABELS) as RoleSlug[]).map((role) => {
                  const checked = values.roles.includes(role);
                  return (
                    <label key={role}
                      className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm ${checked ? 'border-calango bg-calango/15 font-bold' : 'border-neutral-300 dark:border-carbon-700'}`}>
                      <input type="checkbox" className="sr-only" checked={checked}
                        onChange={() => set('roles', toggleList(values.roles, role))} />
                      {ROLE_LABELS[role]}
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                Subsistemas (principal + adicionais)
              </legend>
              <div className="flex flex-wrap gap-2">
                {data.subsystems.map((s) => {
                  const checked = values.subsystem_ids.includes(s.id);
                  return (
                    <label key={s.id}
                      className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm ${checked ? 'border-calango bg-calango/15 font-bold' : 'border-neutral-300 dark:border-carbon-700'}`}>
                      <input type="checkbox" className="sr-only" checked={checked}
                        onChange={() => {
                          const next = toggleList(values.subsystem_ids, s.id);
                          set('subsystem_ids', next);
                          if (!next.includes(values.primary_subsystem_id)) {
                            set('primary_subsystem_id', next[0] ?? '');
                          }
                        }} />
                      {s.name}
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Subsistema principal">
                <select className={inputCls} value={values.primary_subsystem_id}
                  onChange={(e) => set('primary_subsystem_id', e.target.value)}>
                  <option value="">Nenhum</option>
                  {data.subsystems.filter((s) => values.subsystem_ids.includes(s.id))
                    .map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                {fieldError('primary_subsystem_id')}
              </Field>
              <Field label="Situação">
                <select className={inputCls} value={values.situation}
                  onChange={(e) => set('situation', e.target.value)}>
                  <option value="ativo">Ativo</option>
                  <option value="pendente">Pendente (aguardando aprovação)</option>
                  <option value="arquivado">Inativo (arquivado)</option>
                </select>
              </Field>
              <Field label="Data de ingresso">
                <input type="date" className={inputCls} value={values.entry_date}
                  onChange={(e) => set('entry_date', e.target.value)} />
              </Field>
              <Field label="Temporada de ingresso">
                <select className={inputCls} value={values.entry_season_id}
                  onChange={(e) => set('entry_season_id', e.target.value)}>
                  <option value="">Não informada</option>
                  {data.seasons.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </Field>
            </div>
            {!member && mode === 'supabase' && (
              <p className="rounded-lg border border-calango/50 bg-calango/10 px-3 py-2 text-sm">
                No Supabase, salvar envia o convite para o e-mail de
                autenticação e cria o perfil pendente; cargos/subsistemas e
                categorias são gravados em seguida (RLS decide cada escrita).
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-2 text-sm">
            <p className="rounded-lg border border-neutral-300 px-3 py-2 dark:border-carbon-700">
              Cargo, subsistema, situação e ingresso são dados institucionais:
              só quem gerencia membros altera (autocadastro não eleva
              privilégio). Para corrigir, solicite à Capitania/Gerência.
            </p>
            {member && (
              <p>
                Atual: {member.roles.map((r) => ROLE_LABELS[r]).join(', ') || 'sem cargo'}
                {' · '}
                {member.subsystem_ids.map((id) =>
                  data.subsystems.find((s) => s.id === id)?.name).filter(Boolean).join(', ')
                  || 'sem subsistema'}
                {' · '}{SITUATION_LABELS[member.status]}
              </p>
            )}
          </div>
        )
      )}

      {step === 5 && (
        <div className="space-y-3 text-sm">
          <div className="flex items-center gap-3">
            <MemberAvatar size={52} member={{
              full_name: values.full_name || '?',
              display_name: values.display_name,
              photo_url: values.photo_url,
            } as Member} />
            <div>
              <p className="font-display text-2xl font-bold uppercase leading-none">
                {values.display_name || values.full_name || 'Sem nome'}
              </p>
              <p className="text-neutral-600 dark:text-neutral-400">
                {values.roles.map((r) => ROLE_LABELS[r]).join(', ') || 'Sem cargo'}
                {' · '}
                {data.subsystems.find((s) => s.id === values.primary_subsystem_id)?.name
                  ?? 'Sem subsistema principal'}
              </p>
            </div>
          </div>
          <dl className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
            <div><dt className="font-bold">Nome completo</dt><dd>{values.full_name || 'Não informado'}</dd></div>
            <div><dt className="font-bold">E-mail de autenticação</dt><dd>{values.auth_email || 'Não informado'}</dd></div>
            <div><dt className="font-bold">CPF</dt><dd>{values.cpf ? maskCpf(values.cpf) : 'Não informado'}</dd></div>
            <div><dt className="font-bold">RG</dt><dd>{values.rg ? 'Informado (mascarado)' : 'Não informado'}</dd></div>
            <div>
              <dt className="font-bold">Data de nascimento</dt>
              <dd>{values.birth_date
                ? `${fmtDate(values.birth_date)} (${ageLabel(values.birth_date) ?? 'idade não calculada'})`
                : 'Não informada'}</dd>
            </div>
            <div><dt className="font-bold">Telefone</dt><dd>{values.phone ? formatPhoneBR(values.phone) : 'Não informado'}</dd></div>
            <div><dt className="font-bold">E-mail de contato</dt><dd>{values.contact_email || 'Não informado'}</dd></div>
            <div>
              <dt className="font-bold">Saúde</dt>
              <dd>{values.blood_type || values.allergy_status
                ? 'Informada (autodeclarada, acesso restrito)'
                : 'Não informada (opcional)'}</dd>
            </div>
            <div>
              <dt className="font-bold">Emergência</dt>
              <dd>{values.emergency_name ? 'Contato informado (acesso restrito)' : 'Não informado'}</dd>
            </div>
            <div><dt className="font-bold">Situação</dt>
              <dd>{SITUATION_LABELS[values.situation as Member['status']] ?? values.situation}</dd></div>
            <div><dt className="font-bold">Ingresso</dt>
              <dd>{values.entry_date || data.seasons.find((s) => s.id === values.entry_season_id)?.name || 'Não informado'}</dd></div>
          </dl>
          <p className="rounded-lg border border-neutral-300 px-3 py-2 text-xs text-neutral-600 dark:border-carbon-700 dark:text-neutral-300">
            <ShieldCheck size={14} className="mr-1 inline text-yellow-800 dark:text-calango" />
            Finalidade: gestão interna da equipe e segurança em oficina,
            viagem e competição. Dado sensível não vai para diretório, busca,
            notificações ou carteirinha, e todo acesso é auditado sem gravar o
            valor. A política vigente (finalidade, retenção e base legal
            declaradas) está em Nossa equipe › Privacidade e retenção.
            {mode === 'demo'
              && ' Modo demonstração: nunca registre dado real sensível aqui.'}
          </p>
        </div>
      )}

      <div className="mt-6 flex flex-wrap justify-between gap-2">
        <button type="button" className={btnGhost} onClick={requestClose}>
          Cancelar
        </button>
        <div className="flex gap-2">
          {step > 0 && (
            <button type="button" className={btnGhost}
              onClick={() => setStep(step - 1)}>Voltar</button>
          )}
          {step < FORM_STEPS.length - 1 ? (
            <button type="button" className={btnPrimary} onClick={next}>
              Continuar
            </button>
          ) : (
            <button type="button" className={btnPrimary} disabled={saving}
              onClick={() => void save()}>
              {saving ? 'Salvando…' : member ? 'Salvar cadastro' : 'Cadastrar membro'}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Importação CSV completa (modelo, mapeamento, prévia, validação,
// duplicidade, confirmação, resultado). XLSX: pendente declarado — a
// biblioteca usual (xlsx/SheetJS) soma centenas de KB ao bundle; exporte a
// planilha como CSV. O arquivo NÃO é retido: é lido em memória e descartado.
// ---------------------------------------------------------------------------

export function ImportMembersModal({ onClose }: { onClose: () => void }) {
  const {
    data, mode, currentUser, addRecord, updateRecord, assignRoles, toast,
  } = useHub();
  const perms = memberPermissions(currentUser);
  const canEditCategory = (c: 'dados_pessoais' | 'saude' | 'emergencia') =>
    perms.has({
      dados_pessoais: 'members.edit_personal_data',
      saude: 'members.edit_health_data',
      emergencia: 'members.edit_emergency_contacts',
    }[c] as never);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<Record<string, number>>({});
  const [fileName, setFileName] = useState('');
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  const mappedRows = useMemo(() => rows.map((row) => {
    const out: Record<string, string> = {};
    for (const field of IMPORT_FIELDS) {
      const idx = mapping[field.key];
      out[field.key] = idx === undefined ? '' : (row[idx] ?? '');
    }
    return out;
  }), [rows, mapping]);

  const validation = useMemo(() => validateImportRows(mappedRows, {
    existingEmails: new Set(data.members.map((m) => m.email.toLowerCase())),
    existingCpfs: new Set(data.member_personal_data
      .map((x) => x.cpf).filter(Boolean) as string[]),
    subsystems: data.subsystems,
    seasons: data.seasons,
    canEditCategory,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [mappedRows, data]);

  const importable = validation.filter((r) => !r.errors.length && !r.duplicate);

  const onFile = async (file: File) => {
    setResult(null);
    if (/\.xlsx?$/i.test(file.name)) {
      toast('XLSX ainda não é aceito (biblioteca pesada; pendente declarado). Salve a planilha como CSV e importe o CSV.', 'erro');
      return;
    }
    const text = await file.text();
    const parsed = parseCsv(text);
    if (parsed.length < 2) {
      toast('Arquivo sem linhas de dados (cabeçalho + ao menos 1 linha).', 'erro');
      return;
    }
    const [head, ...body] = parsed;
    setHeaders(head);
    setRows(body);
    setFileName(file.name);
    const auto: Record<string, number> = {};
    for (const field of IMPORT_FIELDS) {
      const idx = head.findIndex((h) =>
        h.trim().toLowerCase() === field.key
        || h.trim().toLowerCase() === field.label.toLowerCase());
      if (idx >= 0) auto[field.key] = idx;
    }
    setMapping(auto);
  };

  const runImport = async () => {
    setImporting(true);
    let created = 0;
    const failures: string[] = [];
    try {
      for (const row of importable) {
        const v = row.values;
        const roles = v.cargos.split('|').map((r) => r.trim())
          .filter(Boolean) as RoleSlug[];
        const subByKey = new Map<string, string>();
        for (const s of data.subsystems) {
          subByKey.set(s.slug.toLowerCase(), s.id);
          subByKey.set(s.name.toLowerCase(), s.id);
        }
        const primaryId = v.subsistema_principal
          ? subByKey.get(v.subsistema_principal.toLowerCase()) : undefined;
        const subsystemIds = [...new Set([
          ...(primaryId ? [primaryId] : []),
          ...v.subsistemas_adicionais.split('|').map((x) => x.trim())
            .filter(Boolean)
            .map((x) => subByKey.get(x.toLowerCase()))
            .filter(Boolean) as string[],
        ])];
        const status = (v.situacao.toLowerCase() === 'inativo'
          ? 'arquivado'
          : v.situacao.toLowerCase() || (roles.length ? 'ativo' : 'pendente')) as Member['status'];
        const season = data.seasons.find(
          (s) => s.name.toLowerCase() === v.temporada_ingresso.toLowerCase());
        let memberId: string | undefined;
        if (mode === 'supabase') {
          const invited = await inviteMember(
            v.email_autenticacao.trim(), v.nome_completo.trim());
          if (!invited.ok || !invited.userId) {
            failures.push(`Linha ${row.line}: ${invited.message}`);
            continue;
          }
          memberId = invited.userId;
          await updateRecord('members', memberId, {
            full_name: v.nome_completo.trim(),
            display_name: v.nome_exibicao.trim() || undefined,
            course: v.curso.trim() || undefined,
            skills: v.competencias.split('|').map((x) => x.trim()).filter(Boolean),
            entry_date: v.data_ingresso || undefined,
            entry_season_id: season?.id,
            status,
          });
          await assignRoles(memberId, roles, subsystemIds, primaryId ?? null);
        } else {
          memberId = `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
          const ok = await addRecord('members', {
            id: memberId,
            full_name: v.nome_completo.trim(),
            display_name: v.nome_exibicao.trim() || undefined,
            email: v.email_autenticacao.trim().toLowerCase(),
            roles, subsystem_ids: subsystemIds,
            primary_subsystem_id: primaryId,
            status,
            course: v.curso.trim() || undefined,
            skills: v.competencias.split('|').map((x) => x.trim()).filter(Boolean),
            entry_date: v.data_ingresso || undefined,
            entry_season_id: season?.id,
          });
          if (!ok) { failures.push(`Linha ${row.line}: falha ao criar.`); continue; }
        }
        // Categorias sensíveis (validação já exigiu a permissão da categoria).
        if (v.cpf || v.rg || v.telefone || v.email_contato || v.data_nascimento) {
          await addRecord('member_personal_data', {
            member_id: memberId,
            cpf: v.cpf ? normalizeCpf(v.cpf) : undefined,
            rg: v.rg || undefined, rg_issuer: v.rg_orgao || undefined,
            rg_uf: v.rg_uf.toUpperCase() || undefined,
            phone: v.telefone ? normalizePhoneBR(v.telefone) ?? undefined : undefined,
            contact_email: v.email_contato || undefined,
            birth_date: v.data_nascimento || undefined,
          });
        }
        if (v.tipo_sanguineo || v.alergias_status) {
          await addRecord('member_health_data', {
            member_id: memberId,
            blood_type: (v.tipo_sanguineo || undefined) as BloodType | undefined,
            allergy_status: (v.alergias_status || undefined) as AllergyStatus | undefined,
            allergy_description: v.alergias_status === 'possui'
              ? v.alergias_descricao : undefined,
          });
        }
        if (v.emergencia_nome) {
          await addRecord('member_emergency_contacts', {
            member_id: memberId, name: v.emergencia_nome,
            phone: normalizePhoneBR(v.emergencia_telefone) ?? v.emergencia_telefone,
            relationship: v.emergencia_vinculo, is_primary: true, sort_order: 0,
          });
        }
        created += 1;
      }
    } finally {
      setImporting(false);
    }
    const skippedDup = validation.filter((r) => r.duplicate).length;
    const skippedErr = validation.filter((r) => r.errors.length).length;
    setResult(
      `Importação concluída: ${created} criado(s), ${skippedDup} duplicado(s) `
      + `pulado(s) sem sobrescrever, ${skippedErr} linha(s) com erro pulada(s).`
      + (failures.length ? ` Falhas: ${failures.join(' ')}` : ''),
    );
    // Arquivo não é retido: limpa o estado da importação.
    setHeaders([]); setRows([]); setMapping({}); setFileName('');
  };

  return (
    <Modal open onClose={onClose} wide title="Importar membros (CSV)">
      <div className="space-y-4 text-sm">
        <p className="text-neutral-600 dark:text-neutral-400">
          Modelo com os campos do cadastro (sensível só entra se você tiver a
          permissão da categoria). Duplicidade por e-mail/CPF é pulada e
          reportada. Nada é sobrescrito em silêncio. O arquivo é lido em
          memória e <strong>não é retido</strong>. XLSX é pendente declarado
          (biblioteca pesada): salve a planilha como CSV.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnGhost}
            onClick={() => downloadText(
              'modelo-importacao-membros.csv',
              importTemplateCsv(
                canEditCategory('dados_pessoais') || canEditCategory('saude')
                || canEditCategory('emergencia'),
              ),
            )}>
            <Download size={15} /> Baixar modelo CSV
          </button>
          <label className={`${btnPrimary} cursor-pointer`}>
            <Upload size={15} /> Escolher arquivo CSV
            <input type="file" accept=".csv,.xlsx,.xls,text/csv" className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void onFile(file);
                e.target.value = '';
              }} />
          </label>
          {fileName && <span className="self-center text-neutral-600 dark:text-neutral-400">{fileName}</span>}
        </div>

        {result && (
          <p role="status" className="rounded-xl border border-calango/60 bg-calango/10 px-4 py-3">
            {result}
          </p>
        )}

        {headers.length > 0 && (
          <>
            <fieldset>
              <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                Mapeamento de colunas
              </legend>
              <div className="grid max-h-52 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
                {IMPORT_FIELDS.map((field) => (
                  <label key={field.key} className="flex items-center gap-2">
                    <span className="w-44 shrink-0">
                      {field.label}{field.required ? ' *' : ''}
                      {field.sensitive && (
                        <span className="ml-1 text-[10px] font-bold uppercase text-red-600 dark:text-red-400">
                          sensível
                        </span>
                      )}
                    </span>
                    <select className={inputCls} value={mapping[field.key] ?? ''}
                      aria-label={`Coluna para ${field.label}`}
                      onChange={(e) => setMapping({
                        ...mapping,
                        [field.key]: e.target.value === '' ? undefined as never : Number(e.target.value),
                      })}>
                      <option value="">Não importar</option>
                      {headers.map((h, i) => <option key={i} value={i}>{h}</option>)}
                    </select>
                  </label>
                ))}
              </div>
            </fieldset>

            <div>
              <p className="mb-2 font-bold">
                Prévia e validação: {validation.length} linha(s) ·{' '}
                {importable.length} pronta(s) ·{' '}
                {validation.filter((r) => r.duplicate).length} duplicada(s) ·{' '}
                {validation.filter((r) => r.errors.length).length} com erro
              </p>
              <div className="max-h-64 overflow-auto rounded-xl border border-neutral-200 dark:border-carbon-700">
                <table className="w-full min-w-[560px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-neutral-200 dark:border-carbon-700">
                      <th className="px-3 py-2">Linha</th>
                      <th className="px-3 py-2">Nome</th>
                      <th className="px-3 py-2">E-mail</th>
                      <th className="px-3 py-2">Situação da linha</th>
                    </tr>
                  </thead>
                  <tbody>
                    {validation.slice(0, 50).map((r) => (
                      <tr key={r.line} className="border-b border-neutral-100 last:border-0 dark:border-carbon-800">
                        <td className="px-3 py-2">{r.line}</td>
                        <td className="px-3 py-2">{r.values.nome_completo || 'Não informado'}</td>
                        <td className="px-3 py-2">{r.values.email_autenticacao || 'Não informado'}</td>
                        <td className="px-3 py-2">
                          {r.duplicate
                            ? <span className="font-bold text-yellow-700 dark:text-calango">Duplicada: {r.duplicate} (será pulada)</span>
                            : r.errors.length
                              ? <span className="font-semibold text-red-600 dark:text-red-400">{r.errors.join(' ')}</span>
                              : <span className="font-semibold text-emerald-700 dark:text-emerald-300">Pronta</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {validation.length > 50 && (
                <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                  Mostrando 50 de {validation.length} linhas na prévia; a
                  validação cobre todas.
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" className={btnGhost} onClick={onClose}>Cancelar</button>
              <button type="button" className={btnPrimary}
                disabled={importing || importable.length === 0}
                onClick={() => void runImport()}>
                {importing ? 'Importando…' : `Confirmar importação (${importable.length})`}
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Exportação: escopo + seleção de campos. Sensível fora por padrão; com
// campo sensível exige members.export_sensitive_data + finalidade, e o log
// de auditoria é gravado ANTES do download. CSV completo; PDF pela
// impressão do navegador (declarado); XLSX pendente (biblioteca pesada).
// ---------------------------------------------------------------------------

export type ExportScope =
  | 'geral' | 'subsistema' | 'ativos' | 'competicao' | 'selecionados' | 'ficha';

export function ExportMembersModal({ scope: initialScope, memberId, selectedIds, onClose }: {
  scope: ExportScope;
  memberId?: string;
  selectedIds?: Set<string>;
  onClose: () => void;
}) {
  const { data, currentUser, logSensitiveAccess, loadSensitiveCollections, toast } = useHub();
  const derived = useMemberDerived();
  const canExportSensitive = can(currentUser, 'members.export_sensitive_data')
    || (initialScope === 'ficha' && currentUser?.id === memberId);
  const [scope, setScope] = useState<ExportScope>(initialScope);
  const [subsystemId, setSubsystemId] = useState(data.subsystems[0]?.id ?? '');
  const [competitionId, setCompetitionId] = useState(data.competitions[0]?.id ?? '');
  const [fields, setFields] = useState<Set<string>>(new Set(DEFAULT_EXPORT_KEYS));
  const [purpose, setPurpose] = useState('');
  const [exporting, setExporting] = useState(false);

  const members = useMemo(() => {
    switch (scope) {
      case 'ficha': return data.members.filter((m) => m.id === memberId);
      case 'selecionados':
        return data.members.filter((m) => selectedIds?.has(m.id));
      case 'subsistema':
        return data.members.filter((m) => m.subsystem_ids.includes(subsystemId));
      case 'ativos':
      case 'competicao':
        return data.members.filter((m) => m.status === 'ativo');
      default: return data.members;
    }
  }, [scope, data.members, memberId, selectedIds, subsystemId]);

  const sensitiveSelected = EXPORT_FIELDS
    .filter((f) => f.sensitive && fields.has(f.key));

  const build = (fresh?: typeof data) => buildExport(members, [...fields], {
    subsystems: data.subsystems,
    seasons: data.seasons,
    // Com dados recém-carregados (0018), monta deles — não da closure
    // anterior à carga preguiçosa.
    personalOf: fresh
      ? (m) => fresh.member_personal_data.find((x) => x.member_id === m.id)
      : derived.personalOf,
    healthOf: fresh
      ? (m) => fresh.member_health_data.find((x) => x.member_id === m.id)
      : derived.healthOf,
    emergencyOf: fresh
      ? (m) => fresh.member_emergency_contacts.filter((x) => x.member_id === m.id)
      : derived.emergencyOf,
    completenessOf: (m) => derived.detailOf(m).status,
    canExportSensitive,
  });

  const auditAndRun = async (run: (csv: string) => void) => {
    if (!purpose.trim()) {
      toast('Informe a finalidade da exportação.', 'erro');
      return;
    }
    if (sensitiveSelected.length && !canExportSensitive) {
      toast('Campos sensíveis exigem a permissão de exportação sensível.', 'erro');
      return;
    }
    setExporting(true);
    try {
      const logged = await logSensitiveAccess({
        targetMemberId: scope === 'ficha' ? memberId : undefined,
        category: 'exportacao',
        action: 'exportacao',
        purpose: `${purpose.trim()}${sensitiveSelected.length
          ? ` [com campos sensíveis: ${sensitiveSelected.map((f) => f.key).join(', ')}]`
          : ' [sem campos sensíveis]'} · escopo ${scope} · ${members.length} registro(s)`,
      });
      if (!logged) return;
      // Sensíveis sob demanda (0018): carrega depois de auditar a
      // exportação e antes de montar o arquivo (skipAuditLog: a
      // auditoria desta revelação é a de exportação, acima).
      const fresh = scope === 'ficha' && memberId
        ? await loadSensitiveCollections({ targetMemberId: memberId, skipAuditLog: true })
        : await loadSensitiveCollections({ skipAuditLog: true });
      if (!fresh) return;
      const { csv, omitted } = build(fresh);
      if (omitted.length) {
        toast(`Campos omitidos por falta de permissão: ${omitted.map((f) => f.label).join(', ')}.`, 'erro');
      }
      run(csv);
      toast(`Exportação registrada e gerada com ${members.length} registro(s).`);
      onClose();
    } finally {
      setExporting(false);
    }
  };

  const printPdf = () => {
    void auditAndRun((csv) => {
      const rows = parseCsv(csv);
      const win = window.open('', '_blank');
      if (!win) { toast('Permita pop-ups para imprimir/PDF.', 'erro'); return; }
      const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;');
      win.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
        <title>Membros CalangoTec</title>
        <style>body{font-family:Arial,sans-serif}h1{font-size:18px}
        table{border-collapse:collapse;width:100%;font-size:11px}
        th,td{border:1px solid #999;padding:4px 6px;text-align:left}
        th{background:#0a0a0a;color:#ffcc00}</style></head><body>
        <h1>CalangoTec Baja: membros (exportação interna)</h1>
        <p>Finalidade: ${esc(purpose)} · ${members.length} registro(s)</p>
        <table>${rows.map((r, i) => `<tr>${r.map((c) => i === 0
          ? `<th>${esc(c)}</th>` : `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}
        </table></body></html>`);
      win.document.close();
      win.focus();
      win.print();
    });
  };

  return (
    <Modal open onClose={onClose} wide title="Exportar membros">
      <div className="space-y-4 text-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Escopo">
            <select className={inputCls} value={scope}
              onChange={(e) => setScope(e.target.value as ExportScope)}>
              <option value="geral">Geral (todos)</option>
              <option value="subsistema">Por subsistema</option>
              <option value="ativos">Só ativos</option>
              <option value="competicao">Para competição (membros ativos)</option>
              <option value="selecionados" disabled={!selectedIds?.size}>
                Selecionados na tabela ({selectedIds?.size ?? 0})
              </option>
              <option value="ficha" disabled={!memberId}>Ficha individual</option>
            </select>
          </Field>
          {scope === 'subsistema' && (
            <Field label="Subsistema">
              <select className={inputCls} value={subsystemId}
                onChange={(e) => setSubsystemId(e.target.value)}>
                {data.subsystems.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </Field>
          )}
          {scope === 'competicao' && (
            <Field label="Competição">
              <select className={inputCls} value={competitionId}
                onChange={(e) => setCompetitionId(e.target.value)}>
                {data.competitions.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <span className="mt-1 block text-xs text-neutral-600 dark:text-neutral-400">
                Ainda não há lista de participantes por competição: o escopo
                exporta os membros ativos (elegíveis).
              </span>
            </Field>
          )}
        </div>
        <fieldset>
          <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
            Campos ({members.length} registro(s) no escopo)
          </legend>
          <div className="grid max-h-56 gap-1 overflow-y-auto pr-1 sm:grid-cols-2">
            {EXPORT_FIELDS.map((field) => {
              const locked = Boolean(field.sensitive) && !canExportSensitive;
              return (
                <label key={field.key}
                  className={`flex items-center gap-2 rounded-lg px-2 py-1.5 ${locked ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:bg-neutral-100 dark:hover:bg-carbon-800'}`}>
                  <input type="checkbox" checked={fields.has(field.key)}
                    disabled={locked}
                    onChange={() => {
                      const next = new Set(fields);
                      if (next.has(field.key)) next.delete(field.key);
                      else next.add(field.key);
                      setFields(next);
                    }} />
                  {field.label}
                  {field.sensitive && (
                    <span className="text-[10px] font-bold uppercase text-red-600 dark:text-red-400">
                      sensível{locked ? ' · sem permissão' : ''}
                    </span>
                  )}
                </label>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
            Por padrão nenhum campo sensível é exportado. XLSX é pendente
            declarado (biblioteca pesada): CSV abre em qualquer planilha;
            PDF sai pela impressão do navegador.
          </p>
        </fieldset>
        <Field label="Finalidade da exportação *">
          <input className={inputCls} value={purpose}
            placeholder="Ex.: lista para inscrição na competição"
            onChange={(e) => setPurpose(e.target.value)} />
          <span className="mt-1 block text-xs text-neutral-600 dark:text-neutral-400">
            A finalidade entra no log de auditoria (sem nenhum valor exportado).
          </span>
        </Field>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={btnGhost} onClick={onClose}>Cancelar</button>
          <button type="button" className={btnGhost} disabled={exporting}
            onClick={printPdf}>
            <Printer size={15} /> Imprimir / PDF
          </button>
          <button type="button" className={btnPrimary} disabled={exporting}
            onClick={() => void auditAndRun((csv) =>
              downloadText(`calangoverso-membros-${scope}.csv`, csv))}>
            <Download size={15} /> Exportar CSV
          </button>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Carteirinha digital preto/amarelo. Sem QR: não há biblioteca leve de QR no
// projeto e um QR desenhado à mão seria falso — vai o código de verificação
// (deriva só do id interno + temporada, sem dado sensível) e a declaração de
// documento interno não oficial. Baixar PNG (canvas) ou imprimir.
// ---------------------------------------------------------------------------

export function CarteirinhaModal({ member, onClose }: {
  member: Member;
  onClose: () => void;
}) {
  const { data, toast } = useHub();
  const season = data.seasons.find((s) => s.is_current);
  const primary = member.primary_subsystem_id ?? member.subsystem_ids[0];
  const subsystemName = data.subsystems.find((s) => s.id === primary)?.name
    ?? 'CalangoTec Baja';
  const code = verificationCode(member.id, season?.name ?? '');
  const role = primaryRole(member) ? ROLE_LABELS[primaryRole(member)!] : 'Membro';

  const downloadPng = async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1012;
    canvas.height = 638;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#0A0A0A';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#FFCC00';
    ctx.fillRect(0, 0, canvas.width, 26);
    ctx.fillRect(0, canvas.height - 26, canvas.width, 26);
    const loadImage = (src: string) => new Promise<HTMLImageElement | null>((resolve) => {
      const img = new window.Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
    const logo = await loadImage('/logo-calangotec-baja.png');
    if (logo) ctx.drawImage(logo, 48, 56, 120, 110);
    const photo = member.photo_url ? await loadImage(member.photo_url) : null;
    ctx.save();
    ctx.beginPath();
    ctx.arc(150, 330, 92, 0, Math.PI * 2);
    ctx.clip();
    if (photo) {
      ctx.drawImage(photo, 58, 238, 184, 184);
    } else {
      ctx.fillStyle = '#FFCC00';
      ctx.fillRect(58, 238, 184, 184);
      ctx.fillStyle = '#0A0A0A';
      ctx.font = 'bold 84px Arial';
      ctx.textAlign = 'center';
      ctx.fillText(initials(member), 150, 362);
    }
    ctx.restore();
    ctx.strokeStyle = '#FFCC00';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(150, 330, 92, 0, Math.PI * 2);
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#FFCC00';
    ctx.font = 'bold 34px Arial';
    ctx.fillText('CALANGOTEC BAJA', 200, 110);
    ctx.fillStyle = '#F5F5F5';
    ctx.font = 'bold 52px Arial';
    ctx.fillText(displayName(member).toUpperCase().slice(0, 26), 290, 320);
    ctx.font = '30px Arial';
    ctx.fillStyle = '#FFCC00';
    ctx.fillText(role, 292, 368);
    ctx.fillStyle = '#D4D4D4';
    ctx.fillText(subsystemName, 292, 414);
    ctx.font = '26px Arial';
    ctx.fillText(`ID interno: ${internalId(member.id)}`, 292, 472);
    ctx.fillText(`Temporada: ${(season?.name ?? 'não informada').replace(/\s*\[DEMO\]/g, '')}`, 292, 512);
    ctx.fillText(`Verificação: ${code}`, 292, 552);
    ctx.font = 'italic 22px Arial';
    ctx.fillStyle = '#A3A3A3';
    ctx.fillText('Documento interno da equipe, não oficial.', 48, 592);
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `carteirinha-${internalId(member.id).toLowerCase()}.png`;
    a.click();
    toast('Carteirinha baixada (sem dado sensível).');
  };

  const printCard = () => {
    const win = window.open('', '_blank');
    if (!win) { toast('Permita pop-ups para imprimir a carteirinha.', 'erro'); return; }
    const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    win.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
      <title>Carteirinha ${esc(displayName(member))}</title>
      <style>body{font-family:Arial,sans-serif}.card{width:540px;background:#0a0a0a;
      color:#f5f5f5;border-top:10px solid #ffcc00;border-bottom:10px solid #ffcc00;
      border-radius:16px;padding:24px}.y{color:#ffcc00}h1{margin:0;font-size:26px}
      </style></head><body><div class="card">
      <p class="y"><strong>CALANGOTEC BAJA</strong></p>
      <h1>${esc(displayName(member))}</h1>
      <p class="y">${esc(role)} · ${esc(subsystemName)}</p>
      <p>ID interno: ${internalId(member.id)}<br>
      Temporada: ${esc((season?.name ?? 'não informada').replace(/\s*\[DEMO\]/g, ''))}<br>
      Verificação: ${code}</p>
      <p><em>Documento interno da equipe, não oficial.</em></p>
      </div></body></html>`);
    win.document.close();
    win.focus();
    win.print();
  };

  return (
    <Modal open onClose={onClose} title="Carteirinha digital">
      <div className="dark overflow-hidden rounded-2xl bg-neutral-950 text-neutral-50 shadow-xl">
        <div className="hazard-stripe h-2.5" aria-hidden />
        <div className="flex items-center gap-4 p-5">
          <Image src="/logo-calangotec-baja.png" alt="Logo CalangoTec Baja"
            width={64} height={59} className="h-14 w-auto" />
          <div>
            <p className="font-display text-2xl font-bold uppercase leading-none tracking-wide">
              Calango<span className="text-calango">Tec</span> Baja
            </p>
            <p className="text-xs text-neutral-400">Sete times. Um carro. Uma plataforma.</p>
          </div>
        </div>
        <div className="flex items-center gap-4 px-5 pb-5">
          <MemberAvatar member={member} size={84} />
          <div className="min-w-0">
            <p className="truncate font-display text-3xl font-bold uppercase leading-none">
              {displayName(member)}
            </p>
            <p className="mt-1 font-bold text-calango">{role}</p>
            <p className="text-sm text-neutral-300">{subsystemName}</p>
            <p className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
              ID interno {internalId(member.id)} ·{' '}
              {(season?.name ?? 'Temporada atual').replace(/\s*\[DEMO\]/g, '')} ·{' '}
              Verificação <span className="font-mono font-bold text-neutral-100">{code}</span>
            </p>
          </div>
        </div>
        <div className="hazard-stripe h-2.5" aria-hidden />
      </div>
      <p className="mt-3 text-xs text-neutral-600 dark:text-neutral-400">
        Documento interno da equipe, <strong>não oficial</strong>. Sem QR por
        enquanto (não há biblioteca leve de QR no projeto; código de
        verificação no lugar) e sem nenhum dado sensível.
      </p>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" className={btnGhost} onClick={printCard}>
          <Printer size={15} /> Imprimir
        </button>
        <button type="button" className={btnPrimary} onClick={() => void downloadPng()}>
          <CreditCard size={15} /> Baixar PNG
        </button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Modo emergência: só nome/foto/sangue autodeclarado/alergias/contato de
// emergência/última atualização. Finalidade obrigatória + log de acesso
// antes de revelar. Sem diagnóstico, sem documento, sem telefone pessoal.
// ---------------------------------------------------------------------------

export function EmergencyModal({ member: initial, onClose }: {
  member: Member | null;
  onClose: () => void;
}) {
  const { data, currentUser, logSensitiveAccess, loadSensitiveCollections } = useHub();
  const derived = useMemberDerived();
  const [memberId, setMemberId] = useState(initial?.id ?? '');
  const [query, setQuery] = useState('');
  const [purpose, setPurpose] = useState('');
  const [revealed, setRevealed] = useState(false);
  const member = data.members.find((m) => m.id === memberId) ?? null;
  const authorized = can(currentUser, 'members.view_health_data')
    && can(currentUser, 'members.view_emergency_contacts');

  const reveal = async () => {
    if (!member) return;
    const logged = await logSensitiveAccess({
      targetMemberId: member.id, category: 'saude',
      action: 'modo_emergencia', purpose: purpose.trim(),
    });
    if (!logged) return;
    // Sensíveis sob demanda (0018): busca só depois de auditar o modo
    // emergência; se a carga falhar, não revela cartão vazio.
    const loaded = await loadSensitiveCollections({
      targetMemberId: member.id,
      categories: ['saude', 'emergencia'],
      skipAuditLog: true,
    });
    if (loaded) setRevealed(true);
  };

  const card = member && revealed
    ? emergencyCardData(member, derived.healthOf(member), derived.emergencyOf(member))
    : null;

  return (
    <Modal open onClose={onClose} title="Modo emergência">
      {!authorized ? (
        <RestrictedNotice what="usar o modo emergência (saúde + emergência)" />
      ) : (
        <div className="space-y-4 text-sm">
          <p className="rounded-lg border border-red-500/50 bg-red-50 px-3 py-2 dark:bg-red-950">
            <Siren size={15} className="mr-1.5 inline text-red-600 dark:text-red-400" />
            Acesso restrito e auditado: informe a finalidade (ex.: atendimento
            em competição) para revelar só o necessário ao socorro.
          </p>
          {!initial && !member && (
            <div>
              <Field label="Quem precisa de atendimento?">
                <input className={inputCls} value={query} autoFocus
                  placeholder="Buscar nome, cargo ou subsistema…"
                  aria-label="Buscar pessoa para o modo emergência"
                  onChange={(e) => setQuery(e.target.value)} />
              </Field>
              <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto">
                {emergencyQuickList(data.members, query, data.subsystems)
                  .slice(0, 20).map((m) => (
                    <li key={m.id}>
                      <button type="button"
                        className="flex w-full items-center gap-3 rounded-xl border border-neutral-200 px-3 py-2 text-left hover:border-red-500/60 hover:bg-red-50 dark:border-carbon-700 dark:hover:bg-red-950"
                        onClick={() => { setMemberId(m.id); setRevealed(false); }}>
                        <MemberAvatar member={m} size={36} />
                        <span className="min-w-0">
                          <span className="block truncate font-bold">{displayName(m)}</span>
                          <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                            {primaryRole(m) ? ROLE_LABELS[primaryRole(m)!] : 'Sem cargo'}
                            {' · '}
                            {data.subsystems.find((s) => s.id
                              === (m.primary_subsystem_id ?? m.subsystem_ids[0]))?.name
                              ?? 'Sem subsistema'}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
              </ul>
              {emergencyQuickList(data.members, query, data.subsystems).length === 0 && (
                <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
                  Nenhuma pessoa ativa encontrada para “{query}”.
                </p>
              )}
            </div>
          )}
          {member && !revealed && (
            <>
              <div className="flex items-center gap-3">
                <MemberAvatar member={member} size={48} />
                <p className="font-display text-2xl font-bold uppercase">
                  {displayName(member)}
                </p>
              </div>
              <Field label="Finalidade do acesso *">
                <input className={inputCls} value={purpose}
                  placeholder="Ex.: mal-estar durante teste de freios"
                  onChange={(e) => setPurpose(e.target.value)} />
              </Field>
              <div className="flex flex-wrap gap-1.5" aria-label="Finalidades rápidas">
                {EMERGENCY_PURPOSE_SUGGESTIONS.map((suggestion) => (
                  <button key={suggestion} type="button"
                    aria-pressed={purpose === suggestion}
                    className={`rounded-full border px-3 py-1.5 text-xs font-bold ${purpose === suggestion
                      ? 'border-red-500 bg-red-600 text-white'
                      : 'border-neutral-300 dark:border-carbon-700'}`}
                    onClick={() => setPurpose(suggestion)}>
                    {suggestion}
                  </button>
                ))}
              </div>
              {!initial && (
                <button type="button" className="text-sm font-bold text-yellow-800 hover:underline dark:text-calango"
                  onClick={() => { setMemberId(''); setPurpose(''); setRevealed(false); }}>
                  ← Escolher outra pessoa
                </button>
              )}
              <button type="button" className="w-full rounded-lg bg-red-600 px-4 py-2.5 font-bold text-white disabled:opacity-50"
                disabled={!purpose.trim()} onClick={() => void reveal()}>
                Registrar finalidade e revelar
              </button>
            </>
          )}
          {card && member && (
            <div className="space-y-3 rounded-2xl border-2 border-red-500/60 p-4">
              <div className="flex items-center gap-3">
                <MemberAvatar member={member} size={64} />
                <div>
                  <p className="font-display text-3xl font-bold uppercase leading-none">
                    {card.name}
                  </p>
                  <p className="text-xs text-neutral-600 dark:text-neutral-400">
                    Última atualização: {fmtDate(card.last_updated_at)}
                  </p>
                </div>
              </div>
              <dl className="grid gap-2 sm:grid-cols-2">
                <div className="rounded-xl bg-neutral-100 p-3 dark:bg-carbon-800">
                  <dt className="text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                    Tipo sanguíneo
                  </dt>
                  <dd className="font-display text-4xl font-bold">{card.blood_type}</dd>
                  <dd className="text-xs text-neutral-600 dark:text-neutral-400">{card.blood_note}</dd>
                </div>
                <div className="rounded-xl bg-neutral-100 p-3 dark:bg-carbon-800">
                  <dt className="text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                    Alergias
                  </dt>
                  <dd className="font-semibold">{card.allergies}</dd>
                  <dd className="text-xs text-neutral-600 dark:text-neutral-400">
                    “Não sabe” não significa ausência de alergia.
                  </dd>
                </div>
              </dl>
              {card.emergency_contact ? (
                <div className="rounded-xl bg-red-50 p-3 dark:bg-red-950">
                  <p className="text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                    Contato de emergência
                  </p>
                  <p className="font-bold">
                    {card.emergency_contact.name} ({card.emergency_contact.relationship})
                  </p>
                  <a href={`tel:${card.emergency_contact.phone}`}
                    className="font-display text-3xl font-bold text-red-700 underline dark:text-red-300">
                    {formatPhoneBR(card.emergency_contact.phone)}
                  </a>
                </div>
              ) : (
                <p className="rounded-xl bg-neutral-100 p-3 font-semibold dark:bg-carbon-800">
                  Nenhum contato de emergência cadastrado.
                </p>
              )}
              <p className="text-xs text-neutral-600 dark:text-neutral-400">
                Acesso registrado no log de auditoria com a finalidade
                informada (sem gravar os valores exibidos).
              </p>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
