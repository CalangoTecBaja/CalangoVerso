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
import { exactlyOneAffected } from '@/lib/escritas-seguras';
import {
  BLOOD_TYPES, COMPLETENESS_LABELS,
  DATA_REQUEST_KIND_LABELS, DATA_REQUEST_STATUS_LABELS, DEFAULT_EXPORT_KEYS,
  DEFAULT_PRIVACY_POLICY, EMERGENCY_FORM_FIELDS, EMERGENCY_PURPOSE_SUGGESTIONS,
  EMPTY_FILTERS, EXPORT_FIELDS, HEALTH_FORM_FIELDS, IMPORT_FIELDS,
  INSTITUTIONAL_FORM_FIELDS, MEMBER_COURSES, MEMBER_FORM_STEPS,
  NEW_IDENTITY_ISSUER, PERSONAL_FORM_FIELDS, REQUIRED_BLOOD_TYPES,
  SITUATION_LABELS, TEAM_FORM_FIELDS,
  buildExport, buildInstitutionalMemberPatch, buildOrgChart,
  buildTeamMemberPatch, canAccessCategory, canExportSensitiveForScope,
  exportAuditPurpose, membersForCompetitionExport,
  canGrantRole,
  canTransitionDataRequest, categoryPatchFields, changedFormFields,
  computeCompleteness, cpfInputMask,
  dataRequestPatch, diffAssignment, displayName,
  emergencyCardData, emergencyQuickList, emergencySaveAction, entryLabel,
  exportAuditEntries,
  filterMembers, formatPhoneBR, friendlyMemberSaveError, importTemplateCsv,
  inferIdentityModel, initials, internalId,
  isDataRequestOpen, isLeadership, isValidCpf, isValidEmail, isValidPhoneBR,
  maskCpf, memberStats, normalizeCpf, normalizePhoneBR, parseCsv,
  phoneInputMask, primaryRole, privacyPolicyPending, shouldSaveCategory,
  sensitiveCategoriesForExportKeys, sortDataRequests,
  grantableRoles, sortMembers, toCsv, validateDataRequestDecision,
  validateImportRows, validateMemberFormField, validatePrivacyPolicy,
  validateRoleGovernance,
  verificationCode,
  type CompletenessDetail, type DataRequestStatus, type DirectoryFilters,
  type MemberDataRequestDetail, type MemberFormField, type MemberFormValues,
  type MemberPrivacyPolicy, type MemberSortKey,
  type OrgNode,
} from '@/lib/members';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import {
  canHierarquia as can, canManageNucleos, gestaoNucleoPendency,
  effectiveMemberPermissions as memberPermissions, grantRefusalMessage,
  hasAccumulatedRoles, isPilot, isSystemAdmin, memberRoleSummary,
  needsGestaoNucleo, nucleosOfMember, singleRoleOf,
  validateGestaoNucleoSelection,
} from '@/lib/hierarquia';
import {
  canRequestRoleChange, hasDirectRoleAuthority, isActiveSystemAdmin,
  roleChangeRequestStatusLabel, roleChangeSummary,
} from '@/lib/cargo-solicitacoes';
import { ROLE_PERMISSIONS } from '@/lib/permissions';
import {
  PROFILE_PHOTO_ACCEPT, PROFILE_PHOTO_MAX_INPUT_LABEL,
  formatPhotoBytes, optimizeProfilePhoto,
} from '@/lib/profile-photo';
import { downloadCsvText } from '@/lib/csv';
import { useHub, type MemberSensitiveData } from '@/lib/store';
import {
  ROLE_LABELS,
  type AllergyStatus, type BloodType, type IdentityModel, type Member,
  type RoleSlug,
  type SensitiveAccessLog, type SensitiveCategory,
} from '@/lib/types';
import {
  btnGhost, btnPrimary, cardCls, Field, inputCls, labelCls, Modal,
  RestrictedNotice, useFocusTrap,
} from '../ui';
import {
  HierarchyNoticeBanner, MemberIdentityPills, NucleosGestaoPanel,
  PilotFunctionControl,
} from './hierarquia-panels';
import { CompactEmpty, FilterBar, IndicatorStrip, Pill, SeasonSelect, SubsystemChip } from './shared';
import { ScopeNotice } from './escopo';
import { seasonLabel, sortSeasons } from '@/lib/seasons';

// ---------------------------------------------------------------------------
// Derivados compartilhados com o perfil individual (membro-perfil.tsx).
// ---------------------------------------------------------------------------

export function useMemberDerived() {
  const { data, mode, currentUser, nucleoMembers } = useHub();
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
        // A view do banco ainda não conhece cargo único nem núcleo
        // principal: as duas pendências institucionais entram aqui,
        // sem dado sensível, e completo vira parcial enquanto existirem.
        const pendingFields = [
          ...(hasAccumulatedRoles(m.roles)
            ? ['Cargo único (há cargos acumulados)'] : []),
          ...(gestaoNucleoPendency(m, data.subsystems, nucleoMembers)
            ? ['Núcleo principal de Gestão'] : []),
        ];
        return {
          ...row,
          status: pendingFields.length && row.status === 'completo'
            ? 'parcial' as const : row.status,
          missing_categories: pendingFields.length
            ? [...new Set([...row.missing_categories, 'dados da equipe'])]
            : row.missing_categories,
          pending_fields: pendingFields,
        };
      }
      return computeCompleteness(
        m, personalBy.get(m.id), healthBy.get(m.id),
        emergencyBy.get(m.id)?.length ?? 0,
        Date.now(),
        { subsystems: data.subsystems, nucleoMembers },
      );
    };
    return {
      personalOf: (m: Member) => personalBy.get(m.id),
      healthOf: (m: Member) => healthBy.get(m.id),
      emergencyOf: (m: Member) => emergencyBy.get(m.id) ?? [],
      detailOf,
    };
  }, [data, mode, currentUser, nucleoMembers]);
}

export function MemberAvatar({ member, size = 44, variant = 'circle' }: {
  member: Member;
  size?: number;
  /** hero: foto grande sem moldura circular, para fundo transparente
   *  aparecer sobre o cartão. circle: avatar redondo do diretório. */
  variant?: 'circle' | 'hero';
}) {
  if (member.photo_url) {
    return (
      // Foto pode ser data URL (demo) ou URL do Storage: <img> simples.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={member.photo_url} alt={`Foto de ${displayName(member)}`}
        width={size} height={size}
        className={variant === 'hero'
          ? 'relative shrink-0 object-contain object-bottom drop-shadow-[0_10px_24px_rgba(0,0,0,0.55)]'
          : 'shrink-0 rounded-full border-2 border-calango bg-neutral-900 object-cover'}
        style={{ width: size, height: size }} />
    );
  }
  return (
    <span aria-hidden
      className="flex shrink-0 items-center justify-center rounded-full bg-calango font-display font-bold text-black"
      style={{
        width: variant === 'hero' ? size * 0.82 : size,
        height: variant === 'hero' ? size * 0.82 : size,
        fontSize: size * 0.36,
      }}>
      {initials(member)}
    </span>
  );
}

// Download CSV único (lib/csv.ts): BOM UTF-8 e antifórmula na geração.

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
    const { data: rows, error } = await supabase
      .from('member_privacy_policy').upsert({
        id: true,
        purpose_text: next.purpose_text.trim(),
        retention_text: next.retention_text.trim(),
        legal_basis_text: next.legal_basis_text.trim(),
        updated_by: currentUser?.id ?? null,
        updated_at: new Date().toISOString(),
      })
      .select('id');
    if (!error) {
      const zeroError = exactlyOneAffected(rows, 'salvar');
      if (zeroError) { toast(zeroError, 'erro'); return false; }
    }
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
  const isCapitania = singleRoleOf(currentUser) === 'capitania';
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
        <h2 className="flex items-center gap-2 font-title text-xl leading-tight ">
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
            mascaramento e auditoria sem gravar o valor. O selo técnico de
            Administrador não acessa saúde: sensível é do cargo designado.
            Para corrigir ou excluir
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
    isCapitania: singleRoleOf(currentUser) === 'capitania',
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
        <h2 className="font-title text-xl leading-tight ">
          {memberId ? 'Minhas solicitações de dados' : 'Solicitações de dados da equipe'}
        </h2>
        <Pill tone={openCount ? 'yellow' : 'neutral'}>
          {openCount} {openCount === 1 ? 'aberta' : 'abertas'}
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
        Decisão registrada com justificativa, autor e data. Exclusão só
        pela Capitania, nunca automática.
      </p>
      {requests.length === 0 ? (
        <CompactEmpty title="Nenhuma solicitação" />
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
  const { data, currentUser, loadSensitiveAccessLogs } = useHub();
  const [logs, setLogs] = useState<SensitiveAccessLog[] | null>(null);
  const [loading, setLoading] = useState(false);
  if (!can(currentUser, 'members.view_access_logs')) return null;
  const loaded = logs !== null;
  const entries = exportAuditEntries(logs ?? []);
  const nameOf = (id?: string) => {
    const m = data.members.find((x) => x.id === id);
    return m ? displayName(m) : 'Sem registro';
  };
  return (
    <section className={`${cardCls} p-4`} aria-label="Auditoria de exportações">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="font-title text-xl leading-tight ">
          Auditoria de exportações
        </h2>
        <button type="button" className={`${btnGhost} ml-auto`} disabled={loading}
          onClick={async () => {
            setLoading(true);
            const rows = await loadSensitiveAccessLogs();
            if (rows) setLogs(rows);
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
      {!loaded ? null : entries.length === 0 ? (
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
    toast, pendingRegistrations,
    gestaoNucleos, nucleoMembers,
  } = useHub();
  // Sem carga coletiva de sensíveis ao abrir Equipe (OR2): o
  // diretório trabalha só com dado institucional. Documento, saúde e
  // emergência são por alvo e categoria, ao abrir ficha, formulário,
  // emergência ou exportação, fora do estado global.
  const derived = useMemberDerived();
  const searchParams = useSearchParams();
  const canManage = can(currentUser, 'members.manage');
  const canApprove = can(currentUser, 'members.approve');
  // Gerente edita a ficha institucional do subsistema dele, sem
  // aprovar cadastro nem conceder cargo além de Líder.
  const canEditFicha = (m: Member) => canManage || currentUser?.id === m.id
    || Boolean(singleRoleOf(currentUser) === 'gerente'
      && currentUser
      && m.subsystem_ids.some((id) => currentUser.subsystem_ids.includes(id)));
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
  const filtersPanelRef = useRef<HTMLDivElement | null>(null);
  const filtersCloseRef = useRef<HTMLButtonElement | null>(null);
  useFocusTrap(showFilters, filtersPanelRef,
    () => setShowFilters(false), filtersCloseRef);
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
  const pendentesCount = !canApprove
    ? 0
    : mode === 'supabase' ? pendingRegistrations.length : stats.pendentes;
  const canSeeCompleteness = (m: Member) => canManage || currentUser?.id === m.id;
  const filtered = useMemo(() => filterMembers(data.members, filters, {
    subsystems: data.subsystems,
    // Diretório sem e-mail de login de terceiro (0048): busca só
    // encontra o próprio e-mail, que vem da sessão.
    canSeeEmail: (m) => currentUser?.id === m.id,
    completenessOf: (m) => derived.detailOf(m).status,
  }), [data, filters, currentUser, derived]);
  const sorted = useMemo(() => sortMembers(filtered, sortKey, sortDir, {
    subsystems: data.subsystems,
    completenessOf: (m) => derived.detailOf(m).percent,
  }), [filtered, sortKey, sortDir, data.subsystems, derived]);
  const pageRows = sorted.slice((page - 1) * pageSize, page * pageSize);
  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const org = useMemo(
    () => buildOrgChart(data.members, data.subsystems, gestaoNucleos, nucleoMembers),
    [data, gestaoNucleos, nucleoMembers]);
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
    if (m.status !== 'arquivado' && currentUser?.id === m.id) {
      toast('Arquivar a própria conta é em Configurações, com confirmação. A trava de último gestor vale lá também.', 'erro');
      setOpenMenu(null);
      return;
    }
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
        <h1 className="font-title text-[clamp(2rem,9vw,3rem)] leading-[1.02]">Nossa equipe</h1>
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
          {sortSeasons(data.seasons).map((s) => <option key={s.id} value={s.id}>{seasonLabel(s)}</option>)}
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
          {canEditFicha(m) && (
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
          <Image src="/mascote-calangotec.png" alt="" width={72} height={108} sizes="52px"
            className="hidden h-24 w-auto rounded-lg object-cover sm:block" />
          <div className="min-w-0 flex-1">
            <h1 className="font-title text-[clamp(2rem,9vw,3rem)] leading-[1.02]">
              Nossa <span className="text-calango">equipe</span>
            </h1>
            {mode === 'demo' && (
              <p className="mt-1.5 text-sm text-neutral-300">
                Dados de demonstração [DEMO], fictícios.
              </p>
            )}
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

      <HierarchyNoticeBanner />

      {/* Indicadores derivados dos registros; clique aplica o filtro
          correspondente do diretório (pendentes não filtra: no modo real
          são cadastros sem perfil, na fila da Administração). */}
      <IndicatorStrip label="Equipe em números" items={[
        {
          label: 'Total', value: stats.total,
          hint: `${stats.subsistemas} ${stats.subsistemas === 1 ? 'subsistema' : 'subsistemas'}`,
          onClick: () => setFilters({ ...filters, situation: '', leadership: '', trainee: '' }),
        },
        {
          label: 'Ativos', value: stats.ativos, tone: 'green',
          onClick: () => setFilters({ ...filters, situation: filters.situation === 'ativo' ? '' : 'ativo' }),
        },
        {
          label: 'Inativos', value: stats.inativos,
          hint: 'Arquivados, histórico preservado',
          onClick: () => setFilters({ ...filters, situation: filters.situation === 'arquivado' ? '' : 'arquivado' }),
        },
        {
          label: 'Trainees', value: stats.trainees, tone: 'yellow',
          onClick: () => setFilters({ ...filters, trainee: filters.trainee === 'trainees' ? '' : 'trainees' }),
        },
        {
          label: 'Lideranças', value: stats.liderancas,
          onClick: () => setFilters({ ...filters, leadership: filters.leadership === 'liderancas' ? '' : 'liderancas' }),
        },
        ...(canApprove ? [{
          label: 'Cadastros pendentes', value: pendentesCount,
          hint: pendentesCount ? 'Aguardando aprovação na Administração' : undefined,
          tone: pendentesCount ? 'yellow' as const : 'neutral' as const,
        }] : []),
      ]} />

      {/* Autocadastro: campos pendentes da própria pessoa */}
      {currentUser && ownDetail && ownDetail.status !== 'completo' && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-calango/60 bg-calango/10 px-4 py-3">
          <Image src="/mascote-calangotec.png" alt="" width={36} height={54} sizes="26px"
            className="h-12 w-auto rounded object-cover" />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-bold">
              Seu cadastro está {COMPLETENESS_LABELS[ownDetail.status].toLowerCase()} ({ownDetail.percent}%)
            </p>
            <p className="text-neutral-600 dark:text-neutral-300">
              Pendente: {ownDetail.pending_fields.join(', ') || 'revisar dados'}.
              {ownDetail.last_updated_at
                && ` Última atualização em ${fmtDate(ownDetail.last_updated_at)}.`}
              {' '}Dados de saúde são obrigatórios na ficha, para emergência, e só pessoas autorizadas acessam.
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
        count={`${filtered.length} ${filtered.length === 1 ? 'pessoa' : 'pessoas'}`}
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
              <OrgTree node={org} profileHref={profileHref} />
            </div>
          ) : filtered.length === 0 ? (
            <CompactEmpty title="Ninguém por aqui ainda"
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
                      <MemberAvatar member={m} size={64} />
                      <div className="min-w-0 flex-1">
                        <Link href={profileHref(m)}
                          className="block font-title text-2xl leading-[1.05] hover:text-yellow-800 dark:hover:text-calango">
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
                        <Pill>+{m.subsystem_ids.length - 1} {m.subsystem_ids.length - 1 === 1 ? 'subsistema' : 'subsistemas'}</Pill>
                      )}
                      <MemberIdentityPills member={m} hideRole />
                      {nucleosOfMember(m.id, gestaoNucleos, nucleoMembers).map((row) => (
                        <Pill key={row.nucleo.id}>
                          {row.nucleo.name}
                          {row.isPrimary ? ' · principal' : ''}
                          {row.isLeader ? ' · liderança' : ''}
                        </Pill>
                      ))}
                    </div>
                    {gestaoNucleoPendency(m, data.subsystems, nucleoMembers) && (
                      <p className="mt-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
                        Pendência: núcleo principal de Gestão não selecionado.
                      </p>
                    )}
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
                  {selected.size} {selected.size === 1 ? 'selecionado' : 'selecionados'}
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
                        cargo: (
                          <span className="block min-w-36">
                            <MemberIdentityPills member={m} />
                            {nucleosOfMember(m.id, gestaoNucleos, nucleoMembers).length > 0 && (
                              <span className="mt-1 block break-words text-xs leading-snug text-neutral-600 dark:text-neutral-400">
                                {nucleosOfMember(m.id, gestaoNucleos, nucleoMembers)
                                  .map((row) => `${row.nucleo.name}${row.isPrimary ? ' (principal)' : ''}${row.isLeader ? ' (liderança)' : ''}`)
                                  .join(', ')}
                              </span>
                            )}
                            {gestaoNucleoPendency(
                              m, data.subsystems, nucleoMembers) && (
                              <span className="mt-1 block text-xs font-semibold text-amber-700 dark:text-amber-300">
                                Pendência: núcleo principal de Gestão não selecionado.
                              </span>
                            )}
                          </span>
                        ),
                        subsistema: primary
                          ? <SubsystemChip subsystemId={primary} /> : 'Sem subsistema',
                        situacao: (
                          <Pill tone={m.status === 'ativo' ? 'green' : m.status === 'pendente' ? 'yellow' : 'neutral'}>
                            {SITUATION_LABELS[m.status]}
                          </Pill>
                        ),
                        ingresso: entryLabel(m, data.seasons),
                        temporada: data.seasons.find((s) => s.id === m.entry_season_id)?.name ?? 'Não informada',
                        email: currentUser?.id === m.id && m.email ? m.email : 'Oculto',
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
                  Página {page} de {pageCount} · {sorted.length} {sorted.length === 1 ? 'pessoa' : 'pessoas'}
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
          <div ref={filtersPanelRef}
            className="absolute inset-y-0 left-0 w-72 max-w-[85vw] overflow-y-auto bg-white p-4 dark:bg-carbon-850"
            role="dialog" aria-modal="true" aria-label="Filtros do diretório">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-title text-3xl ">Filtros</h2>
              <button ref={filtersCloseRef} type="button" aria-label="Fechar filtros"
                className="rounded-lg border border-neutral-300 p-1.5 dark:border-carbon-700"
                onClick={() => setShowFilters(false)}>
                <X size={16} />
              </button>
            </div>
            {filterControls}
            <button type="button" className={`${btnPrimary} mt-4 w-full justify-center`}
              onClick={() => setShowFilters(false)}>
              Ver {filtered.length} {filtered.length === 1 ? 'pessoa' : 'pessoas'}
            </button>
          </div>
        </div>
      )}

      {/* LGPD: fila de solicitações (gestão), auditoria de exportações
          (permissão de logs) e política declarada (toda a equipe). */}
      {canManageNucleos(currentUser, data.subsystems) && (
        <div className="mt-6">
          <NucleosGestaoPanel />
        </div>
      )}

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
          <span className={`font-title ${depth === 0 ? 'text-3xl leading-tight' : 'text-xl leading-tight'}`}>
            {node.color && (
              <span aria-hidden className="mr-2 inline-block h-3 w-3 rounded-full"
                style={{ backgroundColor: node.color }} />
            )}
            {node.label}
            {typeof node.count === 'number' && (
              <span className="ml-2 text-sm font-normal normal-case text-neutral-600 dark:text-neutral-400">
                {node.count} {node.count === 1 ? 'pessoa' : 'pessoas'}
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
// Ficha de perfil em 6 etapas (F1+F2, 2026-12-25). Ordem pelo momento de
// quem preenche: Você, Documentos, Saúde, Emergência, Equipe, Revisão.
// Curso, documentos e saúde são obrigatórios (frente B); emergência e
// competências seguem opcionais. Obrigatoriedade só cobra etapa e
// categoria que a pessoa pode editar.
// Navegação livre por chips entre as etapas; edição de membro
// existente salva por etapa no servidor ao sair da etapa editada
// (nunca rascunho local com sensível); cadastro novo no demo só grava
// ao concluir e, depois de criado, passa a salvar por etapa também.
// Categoria sensível só é gravada se campo dela mudou nesta sessão:
// abrir edição de terceiro sem carregar a categoria (campos vazios) e
// salvar sem tocar nela não apaga nada. Equipe (cargo/subsistema/
// situação) só com members.manage: autocadastro não eleva privilégio.
// ---------------------------------------------------------------------------

export const FORM_STEPS = MEMBER_FORM_STEPS;

/** Campos de cada etapa editável (a Revisão, índice 5, não tem
 *  campo). Serve para saber se a etapa atual foi editada nesta
 *  sessão: alteração pendente em relação ao que já está gravado
 *  (persistedRef). Editar e voltar exatamente ao valor gravado
 *  conta como sem edição pendente. */
const FORM_STEP_FIELDS: Record<number, MemberFormField[]> = {
  0: [...INSTITUTIONAL_FORM_FIELDS, 'phone', 'auth_email'],
  1: PERSONAL_FORM_FIELDS.filter((f) => f !== 'phone'),
  2: HEALTH_FORM_FIELDS,
  3: EMERGENCY_FORM_FIELDS,
  4: TEAM_FORM_FIELDS,
};

// Frente B (2026-12-25): layout e textos do formulário. Regras puras
// (cursos, modelo de identidade, obrigatoriedade) vivem em
// lib/members.ts (frente A); aqui ficam só os rótulos curtos de
// alergias, a temporada sugerida e o curso exato da lista.

/** Alergias com rótulo curto para caber em 3 colunas; valores são os
 *  de REQUIRED_ALLERGY_STATUSES (sem "prefere não informar"). */
const ALLERGY_OPTIONS: { value: string; label: string }[] = [
  { value: 'possui', label: 'Possui' },
  { value: 'nao_possui_conhecidas', label: 'Não possui conhecidas' },
  { value: 'nao_sabe', label: 'Não sabe' },
];

/** Temporada sugerida pela data de ingresso: a do mesmo ano; se
 *  houver mais de uma no ano, a atual quando for desse ano, senão a
 *  primeira na ordem das temporadas. Editável depois. */
function suggestedSeasonId(
  entryDate: string,
  seasons: { id: string; year: number; is_current: boolean }[],
): string {
  const year = Number(entryDate.slice(0, 4));
  if (!year) return '';
  const sameYear = seasons.filter((x) => x.year === year);
  return (sameYear.find((x) => x.is_current) ?? sameYear[0])?.id ?? '';
}

/** Validação ao sair do campo e ao avançar. Só é chamada para etapa
 *  e categoria que a pessoa pode editar, por isso cobra tudo: quem
 *  edita terceiro sem permissão da categoria nunca passa por aqui
 *  naquela categoria e salva o resto sem bloqueio. Curso exige o
 *  nome exato da lista: texto livre antigo fica preservado na tela
 *  pedindo seleção, mesmo se for variação de acento ou caixa. */
function validateFormFieldLocal(
  field: MemberFormField,
  values: MemberFormValues,
  opts: { authEmailRequired?: boolean } = {},
): string | null {
  if (field === 'course') {
    if (!values.course.trim()) return 'Selecione o curso.';
    return (MEMBER_COURSES as readonly string[]).includes(values.course)
      ? null
      : 'Selecione um curso da lista. O valor atual foi mantido até você escolher.';
  }
  return validateMemberFormField(field, values, {
    authEmailRequired: opts.authEmailRequired,
    requireCourse: true,
    requireDocuments: true,
    requireHealth: true,
  });
}

const EMPTY_FORM: MemberFormValues = {
  full_name: '', display_name: '', photo_url: '', auth_email: '',
  rg: '', rg_issuer: '', rg_uf: '', cpf: '', identity_model: 'antigo',
  phone: '', contact_email: '',
  birth_date: '',
  blood_type: '', allergy_status: '', allergy_description: '',
  emergency_name: '', emergency_phone: '', emergency_relationship: '',
  roles: [], subsystem_ids: [], primary_subsystem_id: '', primary_nucleo_id: '',
  entry_date: '', entry_season_id: '', situation: 'ativo', course: '', skills: '',
};

export function MemberFormModal({ member, onClose, initialStep }: {
  member: Member | null;
  onClose: () => void;
  /** Etapa de abertura (contrato com o perfil): 0 Você, 1 Documentos,
   *  2 Saúde, 3 Emergência, 4 Equipe, 5 Revisão. */
  initialStep?: number;
}) {
  const { mode, currentUser, loadMemberSensitive } = useHub();
  // Sensível por alvo e categoria (OR2): abrir a ficha busca só as
  // categorias que quem edita pode ver, pela RPC auditada, para
  // estado local deste modal. Fechar limpa. Nada vem da carga
  // coletiva que a Equipe fazia ao abrir.
  const [sensitiveData, setSensitiveData] =
    useState<MemberSensitiveData | null>(null);
  const [sensitiveState, setSensitiveState] =
    useState<'carregando' | 'pronto' | 'erro'>(
      member && mode === 'supabase' ? 'carregando' : 'pronto');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!member || mode !== 'supabase') return;
    let cancelled = false;
    setSensitiveState('carregando');
    const perms = memberPermissions(currentUser);
    const isSelf = currentUser?.id === member.id;
    const categories = (['dados_pessoais', 'saude', 'emergencia'] as const)
      .filter((category) => canAccessCategory(perms, category, isSelf, 'view'));
    void loadMemberSensitive(member.id, categories, {
      purpose: 'Edição de ficha (Equipe/perfil do membro)',
    }).then((loaded) => {
      if (cancelled) return;
      if (!loaded) { setSensitiveState('erro'); return; }
      setSensitiveData(loaded);
      setSensitiveState('pronto');
    });
    return () => { cancelled = true; setSensitiveData(null); };
    // currentUser muda de identidade a cada carga; o alvo é o membro.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [member?.id, mode, attempt]);
  // Convite no Supabase: ainda não existe perfil, então é só nome e
  // e-mail, sem etapas. Cargo e subsistema nascem na aprovação;
  // categorias, depois que a pessoa entrar e completar a ficha.
  if (member === null && mode === 'supabase') {
    return <InviteMemberModal onClose={onClose} />;
  }
  if (member && mode === 'supabase' && sensitiveState !== 'pronto') {
    return (
      <Modal open onClose={onClose} title="Editar ficha">
        {sensitiveState === 'carregando' ? (
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            Carregando a ficha de {displayName(member)} com auditoria
            de acesso...
          </p>
        ) : (
          <div className="space-y-3 text-sm">
            <p role="alert" className="rounded-xl border border-red-500/50 bg-red-50 px-4 py-3 text-red-800 dark:bg-red-950 dark:text-red-200">
              Não foi possível carregar as categorias sensíveis desta
              ficha. Nada foi revelado nem gravado.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className={btnGhost} onClick={onClose}>
                Fechar
              </button>
              <button type="button" className={btnPrimary}
                onClick={() => setAttempt((n) => n + 1)}>
                Tentar de novo
              </button>
            </div>
          </div>
        )}
      </Modal>
    );
  }
  return (
    <MemberFormModalInner member={member} onClose={onClose}
      initialStep={initialStep} sensitiveData={sensitiveData} />
  );
}

function InviteMemberModal({ onClose }: { onClose: () => void }) {
  const { toast } = useHub();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);

  const blur = (field: 'full_name' | 'auth_email') => {
    const values = { ...EMPTY_FORM, full_name: fullName, auth_email: email };
    const error = validateMemberFormField(field, values, { authEmailRequired: true });
    setErrors((e) => ({ ...e, [field]: error ?? '' }));
  };

  const send = async () => {
    const values = { ...EMPTY_FORM, full_name: fullName, auth_email: email };
    const nextErrors: Record<string, string> = {};
    for (const field of ['full_name', 'auth_email'] as const) {
      const error = validateMemberFormField(field, values, { authEmailRequired: true });
      if (error) nextErrors[field] = error;
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setSending(true);
    try {
      const invited = await inviteMember(email.trim(), fullName.trim());
      if (!invited.ok) {
        toast(friendlyMemberSaveError(invited.message ?? 'Falha no convite.'), 'erro');
        return;
      }
      toast('Convite enviado. Cargo e subsistema são definidos na aprovação, em Administração; a pessoa completa a ficha depois que entrar.');
      onClose();
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Convidar membro">
      <div className="grid gap-3">
        <Field label="Nome completo *">
          <input className={inputCls} value={fullName} autoComplete="off"
            onChange={(e) => setFullName(e.target.value)}
            onBlur={() => blur('full_name')} />
          {errors.full_name && (
            <span role="alert" className="mt-1 block text-xs font-semibold text-red-600 dark:text-red-400">
              {errors.full_name}
            </span>
          )}
        </Field>
        <Field label="E-mail de login *">
          <input className={inputCls} type="email" value={email} autoComplete="off"
            placeholder="login@exemplo.com"
            onChange={(e) => setEmail(e.target.value)}
            onBlur={() => blur('auth_email')} />
          {errors.auth_email && (
            <span role="alert" className="mt-1 block text-xs font-semibold text-red-600 dark:text-red-400">
              {errors.auth_email}
            </span>
          )}
          <span className="mt-1 block text-xs text-neutral-600 dark:text-neutral-400">
            A pessoa recebe o convite e entra na fila de aprovação.
          </span>
        </Field>
      </div>
      <div className="mt-6 flex flex-wrap justify-between gap-2">
        <button type="button" className={btnGhost} onClick={onClose}>
          Cancelar
        </button>
        <button type="button" className={btnPrimary} disabled={sending}
          onClick={() => void send()}>
          {sending ? 'Enviando…' : 'Enviar convite'}
        </button>
      </div>
    </Modal>
  );
}

function MemberFormModalInner({ member, onClose, initialStep, sensitiveData }: {
  member: Member | null;
  onClose: () => void;
  initialStep?: number;
  /** Categorias do alvo carregadas por alvo (OR2), só neste modal. */
  sensitiveData?: MemberSensitiveData | null;
}) {
  const {
    data, mode, currentUser, addRecord, updateRecord, removeRecord,
    assignRoles, loadMemberSensitive, toast,
    gestaoNucleos, nucleoMembers, systemAdminIds,
    roleChangeRequests, roleChangeRequestsAvailable,
    roleChangeRequestsNotice, requestRoleChange,
    cancelRoleChangeRequest,
  } = useHub();
  const derived = useMemberDerived();
  const isSelf = member !== null && currentUser?.id === member.id;
  const canManage = can(currentUser, 'members.manage');
  // Gerente do subsistema da pessoa abre a etapa Equipe só para
  // conceder ou remover Líder; subsistema, situação e ingresso seguem
  // travados para ele.
  const gerenteDoSubsistema = Boolean(member && !isSelf
    && singleRoleOf(currentUser) === 'gerente' && currentUser
    && member.subsystem_ids.some((id) => currentUser.subsystem_ids.includes(id)));
  // Administrador ativo (selo, 0037) edita o próprio cargo e outros
  // diretamente. Quem não é administrador e não tem autoridade direta
  // H2 solicita na etapa Equipe e aguarda um administrador autorizar.
  const actorIsAdmin = isActiveSystemAdmin(currentUser);
  const canRequestCargo = Boolean(member && currentUser
    && canRequestRoleChange(currentUser, member));
  const canTeamStep = canManage || gerenteDoSubsistema || actorIsAdmin
    || canRequestCargo;
  // Situação e ingresso não fazem parte da solicitação: só comando ou
  // administrador mexem neles nesta etapa.
  const canEditTeamPatch = canManage || actorIsAdmin;
  const canEditInstitutional = isSelf || canManage || gerenteDoSubsistema
    || member === null;
  const managerRoles = (Object.keys(ROLE_PERMISSIONS) as RoleSlug[])
    .filter((slug) => ROLE_PERMISSIONS[slug].includes('members.manage'));
  const grantable = actorIsAdmin || canRequestCargo
    ? Object.keys(ROLE_LABELS) as RoleSlug[]
    : grantableRoles(
      currentUser?.roles ?? [], Object.keys(ROLE_LABELS) as RoleSlug[]);
  const perms = memberPermissions(currentUser);
  const canEditCategory = (category: 'dados_pessoais' | 'saude' | 'emergencia') =>
    canAccessCategory(perms, category, isSelf, 'edit');
  // Autocomplete só com dado da própria pessoa; editando terceiro, o
  // navegador não pode sugerir dado de quem está no teclado.
  const ownData = isSelf || member === null;
  const sensitiveAutoComplete = (token: string) => (ownData ? token : 'off');

  // Retrato de abertura: valores iniciais, quais categorias vieram
  // carregadas e o que já está gravado no servidor. Categoria não
  // carregada abre vazia e só grava campo editado nesta sessão.
  const initial = useMemo(() => {
    if (!member) {
      return {
        values: { ...EMPTY_FORM },
        loaded: { personal: false, health: false, emergency: false },
        emergencyId: undefined as string | undefined,
        identityNote: '',
      };
    }
    const personal = sensitiveData
      ? sensitiveData.personal ?? undefined
      : derived.personalOf(member);
    const health = sensitiveData
      ? sensitiveData.health ?? undefined
      : derived.healthOf(member);
    const emergency = [...(sensitiveData
      ? sensitiveData.emergency ?? []
      : derived.emergencyOf(member))]
      .sort((a, b) => Number(b.is_primary) - Number(a.is_primary)
        || a.sort_order - b.sort_order)[0];
    return {
      values: {
        full_name: member.full_name,
        display_name: member.display_name ?? '',
        photo_url: member.photo_url ?? '',
        auth_email: sensitiveData?.loginEmail ?? member.email,
        rg: personal?.rg ?? '', rg_issuer: personal?.rg_issuer ?? '',
        rg_uf: personal?.rg_uf ?? '',
        // Declarado manda; sem declaração, inferido só com RG igual
        // ao CPF; nos demais casos desmarcada (antigo), com a nota
        // acima declarando a inferência na tela.
        identity_model: inferIdentityModel(personal) ?? 'antigo',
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
        // Retrato gravado: cargos como estão no banco, inclusive
        // acumulados legados. A tela abre com o maior cargo só e a
        // diferença conta como edição da etapa Equipe para corrigir
        // ao salvar, sem somar cargos na exibição.
        roles: member.roles,
        subsystem_ids: member.subsystem_ids,
        primary_subsystem_id: member.primary_subsystem_id ?? member.subsystem_ids[0] ?? '',
        primary_nucleo_id: member.primary_nucleo_id
          ?? nucleoMembers.find(
            (link) => link.user_id === member.id && link.is_primary,
          )?.nucleo_id
          ?? '',
        entry_date: member.entry_date ?? '',
        entry_season_id: member.entry_season_id ?? '',
        situation: member.status,
        course: member.course ?? '',
        skills: (member.skills ?? []).join(', '),
      } satisfies MemberFormValues,
      loaded: {
        personal: Boolean(personal),
        health: Boolean(health),
        emergency: Boolean(emergency),
      },
      emergencyId: emergency?.id,
      identityNote: !personal || personal.identity_model
        ? ''
        : inferIdentityModel(personal) === 'novo'
          ? ' Marcação inferida do cadastro: RG gravado igual ao CPF.'
          : (personal.rg || personal.cpf)
            ? ' Sem declaração gravada: desmarcada porque o RG gravado não é igual ao CPF. Confira.'
            : '',
    };
    // Só a abertura conta; derived muda a cada carga e não pode
    // reescrever o retrato no meio da edição.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const initialRef = useRef(initial.values);
  const persistedRef = useRef<MemberFormValues>({
    ...initial.values,
    roles: [...initial.values.roles],
    subsystem_ids: [...initial.values.subsystem_ids],
  });
  const loadedRef = useRef({ ...initial.loaded });
  const emergencyIdRef = useRef(initial.emergencyId);
  // Id do cadastro novo gerado uma vez por abertura: repetir o
  // salvamento depois de falha parcial atualiza, não duplica.
  const newMemberIdRef = useRef(
    `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`);
  const createdIdRef = useRef<string | null>(null);

  const startStep = Math.min(Math.max(initialStep ?? 0, 0), FORM_STEPS.length - 1);
  const [step, setStep] = useState(startStep);
  const [visited, setVisited] = useState<Set<number>>(() => new Set([startStep]));
  const [values, setValues] = useState<MemberFormValues>(() => {
    const single = singleRoleOf(initial.values.roles);
    return { ...initial.values, roles: single ? [single] : [] };
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saving, setSaving] = useState(false);
  const [optimizingPhoto, setOptimizingPhoto] = useState(false);
  const [photoStage, setPhotoStage] = useState('');
  const [removePhotoBackground, setRemovePhotoBackground] = useState(true);
  // Variantes do último upload, para alternar transparente/original
  // na prévia sem enviar o arquivo de novo.
  const [photoVariants, setPhotoVariants] = useState<{
    transparent: string | null; original: string;
    sourceTransparent: boolean;
  } | null>(null);
  // Último arquivo enviado e falha de remoção declarada: tentar de
  // novo sem escolher o arquivo outra vez, ou manter o original por
  // escolha explícita. Nunca fundo branco silencioso.
  const lastPhotoFileRef = useRef<File | null>(null);
  const [photoBackgroundFailed, setPhotoBackgroundFailed] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const [roleJustification, setRoleJustification] = useState('');
  const identityModel: IdentityModel = values.identity_model === 'novo'
    ? 'novo' : 'antigo';
  // RG do modelo antigo guardado ao marcar o novo, para desmarcar na
  // mesma sessão restaurar em vez de deixar o CPF no lugar.
  const previousRgRef = useRef('');

  const memberId = member?.id ?? createdIdRef.current;

  const set = <K extends keyof MemberFormValues>(key: K, value: MemberFormValues[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => (e[key] ? { ...e, [key]: '' } : e));
  };

  const runPhoto = (file: File) => {
    lastPhotoFileRef.current = file;
    setOptimizingPhoto(true);
    setPhotoStage('Otimizando…');
    setPhotoBackgroundFailed(false);
    void optimizeProfilePhoto(file, {
      removeBackground: removePhotoBackground,
      onStage: (stage) => setPhotoStage(
        stage === 'baixando-modelo'
          ? 'Baixando modelo…'
          : stage === 'removendo-fundo'
            ? 'Removendo fundo…'
            : 'Otimizando…'),
    })
      .then((photo) => {
        set('photo_url', photo.dataUrl);
        setPhotoVariants({
          transparent: photo.transparentDataUrl,
          original: photo.originalDataUrl,
          sourceTransparent: photo.sourceTransparent,
        });
        setPhotoBackgroundFailed(photo.backgroundFailed);
        toast(photo.sourceTransparent
          ? `Fundo transparente original mantido: ${formatPhotoBytes(photo.inputBytes)} viraram ${formatPhotoBytes(photo.storedBytes)}. Salve a etapa para gravar.`
          : photo.transparent
          ? `Fundo removido no seu aparelho${photo.backgroundMethod === 'classico' ? ' (algoritmo clássico, confira a prévia)' : ''}: ${formatPhotoBytes(photo.inputBytes)} viraram ${formatPhotoBytes(photo.storedBytes)}. Salve a etapa para gravar.`
          : photo.backgroundFailed
            ? 'Não deu para remover o fundo dessa foto. Tente de novo ou mantenha a original pelos botões abaixo da prévia.'
            : `Foto otimizada: ${formatPhotoBytes(photo.inputBytes)} viraram ${formatPhotoBytes(photo.storedBytes)}. Salve a etapa para gravar.`,
        photo.backgroundFailed ? 'erro' : 'ok');
      })
      .catch((error: unknown) => {
        toast(error instanceof Error
          ? error.message
          : 'Não foi possível ler essa imagem. Tente JPG ou PNG.', 'erro');
      })
      .finally(() => { setOptimizingPhoto(false); setPhotoStage(''); });
  };

  // Foto já gravada com fundo: reprocessa a atual sem reenviar.
  const reprocessCurrentPhoto = () => {
    const current = values.photo_url;
    if (!current) return;
    setOptimizingPhoto(true);
    setPhotoStage('Baixando foto atual…');
    void fetch(current)
      .then(async (res) => {
        if (!res.ok) throw new Error('download');
        const blob = await res.blob();
        return new File([blob], 'foto-atual',
          { type: blob.type || 'image/png' });
      })
      .then((file) => runPhoto(file))
      .catch(() => {
        setOptimizingPhoto(false);
        setPhotoStage('');
        toast('Não deu para baixar a foto atual para reprocessar. Envie o arquivo de novo.', 'erro');
      });
  };

  const setCpf = (raw: string) => {
    const masked = cpfInputMask(raw);
    setValues((v) => ({
      ...v,
      cpf: masked,
      // Modelo novo: RG espelha o CPF (só dígitos) a cada digitação.
      ...(v.identity_model === 'novo' ? { rg: normalizeCpf(masked) } : {}),
    }));
    setErrors((e) => (e.cpf ? { ...e, cpf: '' } : e));
  };

  const toggleIdentityModel = (isNew: boolean) => {
    if (isNew) {
      previousRgRef.current = values.rg;
      setValues((v) => ({
        ...v,
        identity_model: 'novo',
        rg: normalizeCpf(v.cpf),
        // Órgão vazio vira CIN (frente A); UF não deriva de nada e
        // continua obrigatória e editável, como impressa.
        rg_issuer: v.rg_issuer.trim() ? v.rg_issuer : NEW_IDENTITY_ISSUER,
      }));
    } else {
      setValues((v) => ({
        ...v,
        identity_model: 'antigo',
        rg: previousRgRef.current || v.rg,
      }));
      previousRgRef.current = '';
    }
    setErrors((e) => ({ ...e, rg: '', rg_issuer: '', rg_uf: '' }));
  };

  const goTo = (index: number) => {
    setStep(index);
    setVisited((v) => new Set(v).add(index));
  };

  const blurField = (field: MemberFormField) => {
    const error = validateFormFieldLocal(field, values, {
      authEmailRequired: member === null,
    });
    setErrors((e) => ({ ...e, [field]: error ?? '' }));
  };

  const validateStep = (index: number): Record<string, string> => {
    const e: Record<string, string> = {};
    const check = (field: MemberFormField) => {
      const error = validateFormFieldLocal(field, values, {
        authEmailRequired: member === null,
      });
      if (error) e[field] = error;
    };
    if (index === 0) {
      if (canEditInstitutional) { check('full_name'); check('course'); }
      if (member === null) check('auth_email');
      if (canEditCategory('dados_pessoais')) check('phone');
    }
    if (index === 1 && canEditCategory('dados_pessoais')) {
      check('cpf'); check('rg'); check('rg_issuer'); check('rg_uf');
      check('birth_date'); check('contact_email');
    }
    if (index === 2 && canEditCategory('saude')) {
      check('blood_type'); check('allergy_status');
      check('allergy_description');
    }
    if (index === 3 && canEditCategory('emergencia')) {
      const parts = [values.emergency_name, values.emergency_phone,
        values.emergency_relationship].filter((x) => x.trim());
      if (parts.length > 0 && parts.length < 3) {
        e.emergency_name = 'Preencha nome, telefone e vínculo (ou deixe tudo vazio).';
      }
      check('emergency_phone');
    }
    if (index === 4 && canTeamStep) {
      if (values.primary_subsystem_id
        && !values.subsystem_ids.includes(values.primary_subsystem_id)) {
        e.primary_subsystem_id = 'O subsistema principal precisa estar entre os selecionados.';
      }
      if (values.situation === 'ativo' && values.roles.length === 0) {
        e.roles = 'Membro ativo precisa de um cargo. Selecione o cargo.';
      }
      if (values.roles.length > 1) {
        e.roles = 'Cada pessoa tem apenas um cargo. Selecione um cargo só.';
      }
      const nucleoError = validateGestaoNucleoSelection({
        role: values.roles[0] ?? null,
        subsystemIds: values.subsystem_ids,
        subsystems: data.subsystems,
        nucleoId: values.primary_nucleo_id || null,
        nucleos: gestaoNucleos.length ? gestaoNucleos : undefined,
      });
      if (nucleoError) {
        e.primary_nucleo_id = gestaoNucleos.length
          ? nucleoError
          : 'Núcleo principal de Gestão obrigatório, mas os seis núcleos ainda não estão disponíveis neste ambiente. Falta aplicar as migrations da hierarquia e a 0038. Nada foi fingido.';
      }
      if (roleChangeMode() === 'solicitacao'
        && !roleJustification.trim()) {
        e.role_justification =
          'Justificativa obrigatória para solicitar a mudança de cargo.';
      }
    }
    return e;
  };

  const markPersisted = (fields: MemberFormField[]) => {
    const next = { ...persistedRef.current };
    for (const field of fields) {
      const value = values[field];
      (next as Record<string, unknown>)[field] = Array.isArray(value)
        ? [...value] : value;
    }
    persistedRef.current = next;
  };

  type BlockOutcome = { label: string; ok: boolean; saved: boolean };
  const skipped = (label: string): BlockOutcome => ({ label, ok: true, saved: false });
  const done = (label: string, ok: boolean): BlockOutcome => ({ label, ok, saved: ok });

  const saveInstitutional = async (id: string): Promise<BlockOutcome> => {
    const label = 'dados institucionais';
    const changed = changedFormFields(
      persistedRef.current, values, INSTITUTIONAL_FORM_FIELDS);
    if (!canEditInstitutional || changed.length === 0) return skipped(label);
    // Cast mínimo: types.ts declara display_name/photo_url/course como
    // string opcional, sem null; a coluna é anulável e a store só
    // remove undefined, então o null explícito limpa o campo.
    const ok = await updateRecord('members', id,
      buildInstitutionalMemberPatch(values) as Partial<Member>);
    if (ok) markPersisted(INSTITUTIONAL_FORM_FIELDS);
    return done(label, ok);
  };

  // Registro existente da categoria: o que já está em memória ou, só
  // quando a pessoa editou a categoria, uma busca daquela categoria
  // para achar o id (sem isso, gravar viraria duplicidade). Categoria
  // não editada nunca é buscada nem gravada.
  const findCategoryRecord = async <T extends { member_id: string }>(
    category: 'dados_pessoais' | 'saude' | 'emergencia',
    id: string,
    rows: T[],
  ): Promise<T[] | null> => {
    const found = rows.filter((x) => x.member_id === id);
    if (found.length || member === null) return found;
    // Categoria já carregada na abertura do modal: reusa, sem nova
    // consulta auditada só para achar o id.
    if (sensitiveData && sensitiveData.memberId === id) {
      const local = category === 'dados_pessoais'
        ? (sensitiveData.personal ? [sensitiveData.personal] : [])
        : category === 'saude'
          ? (sensitiveData.health ? [sensitiveData.health] : [])
          : sensitiveData.emergency;
      if (local) return local as unknown as T[];
    }
    const loaded = await loadMemberSensitive(id, [category], {
      purpose: 'Edição de ficha (Equipe/perfil do membro)',
    });
    if (!loaded) return null;
    const rowsLoaded = category === 'dados_pessoais'
      ? (loaded.personal ? [loaded.personal] : [])
      : category === 'saude'
        ? (loaded.health ? [loaded.health] : [])
        : loaded.emergency;
    // Categoria ausente é sem permissão de leitura: não grava por cima
    // do que não foi possível conferir.
    if (!rowsLoaded) return null;
    return rowsLoaded as unknown as T[];
  };

  const savePersonal = async (
    id: string, subset: MemberFormField[], label: string,
  ): Promise<BlockOutcome> => {
    const changed = changedFormFields(persistedRef.current, values, subset);
    if (!shouldSaveCategory({
      canEdit: canEditCategory('dados_pessoais'), changedFields: changed,
    })) return skipped(label);
    const patchFields = categoryPatchFields({
      loaded: loadedRef.current.personal, changedFields: changed, allFields: subset,
    });
    const dbValue: Partial<Record<MemberFormField, unknown>> = {
      phone: values.phone ? normalizePhoneBR(values.phone) : null,
      cpf: values.cpf ? normalizeCpf(values.cpf) : null,
      rg: values.rg.trim() || null,
      rg_issuer: values.rg_issuer.trim() || null,
      rg_uf: values.rg_uf.trim().toUpperCase() || null,
      identity_model: identityModel,
      birth_date: values.birth_date || null,
      contact_email: values.contact_email.trim() || null,
    };
    const patch: Record<string, unknown> = { member_id: id };
    for (const field of patchFields) patch[field] = dbValue[field] ?? null;
    // A declaração do modelo grava junto dos documentos mesmo sem
    // troca da caixa: ficha antiga sem declaração sai declarada.
    if (subset.includes('rg')) patch.identity_model = identityModel;
    const rows = await findCategoryRecord(
      'dados_pessoais', id, data.member_personal_data);
    if (rows === null) return done(label, false);
    const existing = rows[0];
    let ok: boolean;
    if (existing) {
      ok = await updateRecord('member_personal_data', existing.id, patch);
    } else {
      const payload = Object.fromEntries(
        Object.entries(patch).filter(([, v]) => v !== null));
      ok = Object.keys(payload).length === 0
        || await addRecord('member_personal_data', { member_id: id, ...payload });
    }
    if (ok) markPersisted(subset);
    // loadedRef.personal NÃO vira true aqui: salvar o telefone não
    // significa que CPF/RG foram exibidos; eles só gravam se editados.
    return done(label, ok);
  };

  const saveHealth = async (id: string): Promise<BlockOutcome> => {
    const label = 'saúde';
    const changed = changedFormFields(
      persistedRef.current, values, HEALTH_FORM_FIELDS);
    if (!shouldSaveCategory({
      canEdit: canEditCategory('saude'), changedFields: changed,
    })) return skipped(label);
    const patchFields = categoryPatchFields({
      loaded: loadedRef.current.health,
      changedFields: changed, allFields: HEALTH_FORM_FIELDS,
    });
    const dbValue: Partial<Record<MemberFormField, unknown>> = {
      blood_type: values.blood_type || null,
      allergy_status: values.allergy_status || null,
      allergy_description: values.allergy_status === 'possui'
        ? values.allergy_description.trim() || null : null,
    };
    const patch: Record<string, unknown> = { member_id: id };
    for (const field of patchFields) patch[field] = dbValue[field] ?? null;
    const rows = await findCategoryRecord('saude', id, data.member_health_data);
    if (rows === null) return done(label, false);
    const existing = rows[0];
    let ok: boolean;
    if (existing) {
      ok = await updateRecord('member_health_data', existing.id, patch);
    } else {
      const payload = Object.fromEntries(
        Object.entries(patch).filter(([, v]) => v !== null));
      ok = Object.keys(payload).length === 0
        || await addRecord('member_health_data', { member_id: id, ...payload });
    }
    if (ok) markPersisted(HEALTH_FORM_FIELDS);
    // Idem saúde: só campo editado grava enquanto não foi carregada.
    return done(label, ok);
  };

  const saveEmergency = async (id: string): Promise<BlockOutcome> => {
    const label = 'emergência';
    const changed = changedFormFields(
      persistedRef.current, values, EMERGENCY_FORM_FIELDS);
    const allEmpty = EMERGENCY_FORM_FIELDS
      .every((field) => !String(values[field]).trim());
    const action = emergencySaveAction({
      canEdit: canEditCategory('emergencia'),
      loadedExisting: loadedRef.current.emergency,
      changed: changed.length > 0,
      allEmpty,
    });
    if (action === 'skip') return skipped(label);
    if (action === 'remove') {
      // Apagar os campos apaga o contato principal de verdade.
      const contactId = emergencyIdRef.current
        ?? data.member_emergency_contacts
          .filter((x) => x.member_id === id)
          .sort((a, b) => Number(b.is_primary) - Number(a.is_primary)
            || a.sort_order - b.sort_order)[0]?.id;
      if (!contactId) return done(label, false);
      const ok = await removeRecord('member_emergency_contacts', contactId);
      if (ok) {
        markPersisted(EMERGENCY_FORM_FIELDS);
        loadedRef.current.emergency = false;
        emergencyIdRef.current = undefined;
      }
      return done(label, ok);
    }
    const rows = await findCategoryRecord(
      'emergencia', id, data.member_emergency_contacts);
    if (rows === null) return done(label, false);
    const existing = [...rows]
      .sort((a, b) => Number(b.is_primary) - Number(a.is_primary)
        || a.sort_order - b.sort_order)[0];
    const payload = {
      member_id: id,
      name: values.emergency_name.trim(),
      phone: normalizePhoneBR(values.emergency_phone) ?? values.emergency_phone,
      relationship: values.emergency_relationship.trim(),
      is_primary: true, sort_order: 0,
    };
    const ok = existing
      ? await updateRecord('member_emergency_contacts', existing.id, payload)
      : await addRecord('member_emergency_contacts', payload);
    if (ok) {
      markPersisted(EMERGENCY_FORM_FIELDS);
      loadedRef.current.emergency = true;
      if (existing) emergencyIdRef.current = existing.id;
    }
    return done(label, ok);
  };

  // Caminho da mudança de cargo (0037): administrador direto; quem
  // tem autoridade direta H2 sobre outra pessoa, direto; o resto,
  // inclusive o próprio cargo de quem não é administrador, vira
  // solicitação aguardando um administrador autorizar.
  const roleChangeMode = (): 'direto' | 'solicitacao' | null => {
    if (!member || !currentUser) return null;
    const effectivePrimary = values.subsystem_ids.length === 1
      ? values.subsystem_ids[0] : values.primary_subsystem_id;
    const changed = !diffAssignment(
      persistedRef.current.roles, values.roles).unchanged
      || !diffAssignment(
        persistedRef.current.subsystem_ids, values.subsystem_ids).unchanged
      || (effectivePrimary || null)
        !== (persistedRef.current.primary_subsystem_id || null)
      || (values.primary_nucleo_id || null)
        !== (persistedRef.current.primary_nucleo_id || null);
    if (!changed) return null;
    if (actorIsAdmin) return 'direto';
    if (!isSelf && hasDirectRoleAuthority(
      currentUser, member, persistedRef.current.roles, values.roles, {
        currentSubsystemIds: persistedRef.current.subsystem_ids,
        nextSubsystemIds: values.subsystem_ids,
        currentPrimarySubsystemId:
          persistedRef.current.primary_subsystem_id || null,
        nextPrimarySubsystemId: effectivePrimary || null,
      })) return 'direto';
    return canRequestCargo ? 'solicitacao' : null;
  };

  const pendingRoleRequest = member
    ? roleChangeRequests.find(
      (r) => r.member_id === member.id && r.status === 'pendente')
    : undefined;

  // Governança de cargos e situação antes de qualquer escrita da
  // etapa Equipe: hierarquia, autoelevação, ativo sem cargo e últimos
  // protegidos recusam sem gravar cargo nenhum.
  const governanceError = (id: string): string | null => {
    if (!canTeamStep) return null;
    if (member && isSelf && persistedRef.current.situation === 'ativo'
      && values.situation === 'arquivado') {
      return 'Arquivar a própria conta é em Configurações, com confirmação. A trava de último gestor vale lá também.';
    }
    if (member && values.situation === 'pendente'
      && persistedRef.current.situation !== 'pendente') {
      return 'Situação Pendente é só para cadastro aguardando aprovação, sem perfil. Para tirar o acesso, arquive.';
    }
    const modeCargo = roleChangeMode();
    if (modeCargo === 'solicitacao'
      && changedFormFields(persistedRef.current, values,
        ['entry_date', 'entry_season_id', 'situation']).length > 0
      && !canEditTeamPatch) {
      return 'Situação e ingresso não fazem parte da solicitação de cargo. Desfaça essa parte ou peça ao comando ou a um administrador.';
    }
    return validateRoleGovernance({
      actorId: currentUser?.id ?? null,
      actorRoles: currentUser?.roles ?? [],
      memberId: id,
      currentRoles: persistedRef.current.roles,
      nextRoles: values.roles,
      // Solicitação não muda situação: a viabilidade é conferida com
      // a situação atual e as proteções de últimos, como na aprovação.
      nextStatus: (modeCargo === 'solicitacao'
        ? persistedRef.current.situation
        : values.situation) as Member['status'],
      members: data.members.map((m) => ({
        ...m,
        is_system_admin: systemAdminIds.includes(m.id) || isSystemAdmin(m),
        nucleo_leader_ids: nucleoMembers
          .filter((link) => link.user_id === m.id && link.is_leader)
          .map((link) => link.nucleo_id),
      })),
      managerRoles,
      actorSubsystemIds: currentUser?.subsystem_ids ?? [],
      memberSubsystemIds: member?.subsystem_ids ?? values.subsystem_ids,
      nextSubsystemIds: values.subsystem_ids,
      actorIsSystemAdmin: actorIsAdmin || modeCargo === 'solicitacao',
    });
  };

  const saveTeam = async (id: string): Promise<BlockOutcome> => {
    const label = 'equipe (cargo, subsistema, núcleo e ingresso)';
    const changed = changedFormFields(
      persistedRef.current, values, TEAM_FORM_FIELDS);
    if (!canTeamStep || changed.length === 0) return skipped(label);
    const error = governanceError(id);
    if (error) {
      toast(error, 'erro');
      return done(label, false);
    }
    // Um subsistema só: principal derivado dele, sem seletor.
    const effectivePrimary = values.subsystem_ids.length === 1
      ? values.subsystem_ids[0] : values.primary_subsystem_id;
    const rolesChanged = !diffAssignment(
      persistedRef.current.roles, values.roles).unchanged
      || !diffAssignment(
        persistedRef.current.subsystem_ids, values.subsystem_ids).unchanged
      || (effectivePrimary || null)
        !== (persistedRef.current.primary_subsystem_id || null)
      || (values.primary_nucleo_id || null)
        !== (persistedRef.current.primary_nucleo_id || null);
    const teamPatchChanged = changed.some((field) =>
      ['entry_date', 'entry_season_id', 'situation'].includes(field));
    if (roleChangeMode() === 'solicitacao') {
      // Sem autoridade direta: nada de cargo é aplicado agora. A
      // solicitação aguarda um administrador autorizar; situação e
      // ingresso, quando quem edita pode, gravam direto e separados.
      if (teamPatchChanged && canEditTeamPatch) {
        const patchOk = await updateRecord('members', id,
          buildTeamMemberPatch(values) as Partial<Member>);
        if (!patchOk) return done(label, false);
        markPersisted(['entry_date', 'entry_season_id', 'situation']);
      }
      const requested = await requestRoleChange(
        id, values.roles, values.subsystem_ids,
        effectivePrimary || null, roleJustification,
        values.primary_nucleo_id || null);
      if (!requested) return done('solicitação de cargo', false);
      // A tela volta ao cargo atual: o pedido está pendente, não
      // aplicado. A pendência aparece no aviso da etapa Equipe.
      setValues((v) => {
        const single = singleRoleOf(persistedRef.current.roles);
        return {
          ...v,
          roles: single ? [single] : [],
          subsystem_ids: [...persistedRef.current.subsystem_ids],
          primary_subsystem_id: persistedRef.current.primary_subsystem_id,
          primary_nucleo_id: persistedRef.current.primary_nucleo_id ?? '',
        };
      });
      setRoleJustification('');
      return done('solicitação de cargo enviada', true);
    }
    const writeRoles = async () => !rolesChanged || assignRoles(
      id, values.roles, values.subsystem_ids,
      effectivePrimary || null, values.primary_nucleo_id || null);
    // Cast mínimo igual ao institucional: entry_date/entry_season_id
    // anuláveis no banco, string opcional em types.ts.
    const writeTeamPatch = async () => !teamPatchChanged
      || updateRecord('members', id,
        buildTeamMemberPatch(values) as Partial<Member>);
    // Ordem pela transição: arquivar primeiro só quando os cargos
    // serão zerados (ativo sem cargo é recusado); nos demais casos
    // cargos primeiro, para uma falha da RPC não deixar a situação
    // já gravada.
    const ok = values.situation !== 'ativo' && values.roles.length === 0
      ? await writeTeamPatch() && await writeRoles()
      : await writeRoles() && await writeTeamPatch();
    if (ok) markPersisted(TEAM_FORM_FIELDS);
    return done(label, ok);
  };

  const runBlocks = async (
    blocks: (() => Promise<BlockOutcome>)[],
  ): Promise<{ saved: string[]; failed: string | null }> => {
    const saved: string[] = [];
    for (const block of blocks) {
      const outcome = await block();
      if (!outcome.ok) return { saved, failed: outcome.label };
      if (outcome.saved) saved.push(outcome.label);
    }
    return { saved, failed: null };
  };

  const partialMessage = (saved: string[], failed: string) =>
    `Gravou: ${saved.length ? saved.join(', ') : 'nada ainda'}. `
    + `Falta: ${failed}. O formulário continua aberto com os valores `
    + 'para tentar de novo.';

  // Salvar por etapa no servidor ao sair dela (membro existente ou já
  // criado nesta sessão). Cadastro novo ainda não criado não grava
  // nada por etapa: criar pela metade deixaria membro incompleto se a
  // pessoa abandonasse o formulário.
  const saveStep = async (index: number): Promise<boolean> => {
    if (!memberId) return true;
    const blocks: Record<number, (() => Promise<BlockOutcome>)[]> = {
      0: [
        () => saveInstitutional(memberId),
        () => savePersonal(memberId, ['phone'], 'telefone'),
      ],
      1: [() => savePersonal(
        memberId,
        PERSONAL_FORM_FIELDS.filter((f) => f !== 'phone'),
        'documentos')],
      2: [() => saveHealth(memberId)],
      3: [() => saveEmergency(memberId)],
      4: [() => saveTeam(memberId)],
    };
    const { saved, failed } = await runBlocks(blocks[index] ?? []);
    if (failed) {
      setSaveError(partialMessage(saved, failed));
      return false;
    }
    setSaveError(null);
    if (saved.length) setSavedNote(`Salvo · ${FORM_STEPS[index]}`);
    return true;
  };

  // Navegação livre entre etapas (2026-12-25): qualquer chip é
  // clicável sempre, sem depender de etapa já visitada; visited é
  // só indicador visual no chip. Regra de saída da etapa atual:
  // - Etapa editada nesta sessão (alteração pendente em relação ao
  //   gravado) e inválida: bloqueia qualquer saída, declara o erro
  //   nos campos e mantém o digitado. Editada e válida: salva a
  //   etapa (saveStep) antes de navegar, em qualquer direção,
  //   inclusive Voltar. Se salvar falhar, também não navega.
  // - Etapa intocada e inválida por dado antigo faltante: só
  //   bloqueia ao avançar (Continuar ou chip para etapa editável
  //   posterior). Voltar, chip para etapa anterior e chip para a
  //   Revisão navegam direto, e a pendência aparece listada na
  //   Revisão, com botão para voltar à etapa. Assim dá para pular
  //   etapa obrigatória ainda não preenchida e ver tudo o que falta
  //   de uma vez, sem ficar preso numa etapa que nem foi tocada.
  // - Sair da Revisão nunca valida nem salva: ela não tem campos.
  //   O salvamento final continua validando todas as etapas.
  const stepEdited = (index: number) => changedFormFields(
    persistedRef.current, values, FORM_STEP_FIELDS[index] ?? [],
  ).length > 0;

  const navigateTo = async (target: number, via: 'continuar' | 'livre') => {
    if (target === step || saving) return;
    if (step === FORM_STEPS.length - 1) { goTo(target); return; }
    const stepErrors = validateStep(step);
    const hasErrors = Object.keys(stepErrors).length > 0;
    const advancing = via === 'continuar'
      || (target > step && target < FORM_STEPS.length - 1);
    if (hasErrors && (advancing || stepEdited(step))) {
      setErrors(stepErrors);
      return;
    }
    // Intocada inválida saindo para trás ou para a Revisão: o erro
    // fica declarado para quando a pessoa voltar à etapa, e a
    // pendência é listada na Revisão.
    setErrors(hasErrors ? stepErrors : {});
    setSaving(true);
    try {
      if (await saveStep(step)) goTo(target);
    } finally {
      setSaving(false);
    }
  };

  const next = () => void navigateTo(
    Math.min(step + 1, FORM_STEPS.length - 1), 'continuar');

  const back = () => void navigateTo(step - 1, 'livre');

  const chipClick = (index: number) => void navigateTo(index, 'livre');

  const requestClose = () => {
    const unsaved = changedFormFields(persistedRef.current, values).length > 0;
    if (unsaved && !confirmDiscard) { setConfirmDiscard(true); return; }
    onClose();
  };

  const save = async () => {
    for (let i = 0; i < FORM_STEPS.length - 1; i++) {
      const stepErrors = validateStep(i);
      if (Object.keys(stepErrors).length) {
        setErrors(stepErrors);
        goTo(i);
        return;
      }
    }
    // Governança conferida antes de gravar qualquer bloco na revisão,
    // para a recusa previsível não virar salvamento parcial.
    if (canTeamStep && (!memberId
      || changedFormFields(persistedRef.current, values, TEAM_FORM_FIELDS)
        .length > 0)) {
      const error = governanceError(memberId ?? newMemberIdRef.current);
      if (error) {
        toast(error, 'erro');
        goTo(4);
        return;
      }
    }
    setSaving(true);
    try {
      const saved: string[] = [];
      let id = memberId;
      if (!id) {
        // Cadastro novo (demo): id fixo desta abertura. Se uma
        // categoria falhar depois da criação, repetir atualiza este
        // mesmo membro em vez de criar outro.
        id = newMemberIdRef.current;
        const ok = await addRecord('members', {
          id,
          ...buildInstitutionalMemberPatch(values),
          ...(canManage ? buildTeamMemberPatch(values) : {}),
          email: values.auth_email.trim().toLowerCase(),
          roles: values.roles,
          subsystem_ids: values.subsystem_ids,
          primary_subsystem_id: values.primary_subsystem_id || undefined,
          primary_nucleo_id: values.primary_nucleo_id || undefined,
          nucleo_ids: values.primary_nucleo_id
            ? [values.primary_nucleo_id] : undefined,
        });
        if (!ok) {
          setSaveError('Nada foi gravado. Confira os dados e tente de novo; o formulário continua aberto.');
          return;
        }
        createdIdRef.current = id;
        if (values.primary_nucleo_id) {
          const linked = await assignRoles(
            id, values.roles, values.subsystem_ids,
            values.primary_subsystem_id || null,
            values.primary_nucleo_id);
          if (!linked) {
            setSaveError('Cadastro criado, mas o núcleo principal de Gestão não foi vinculado. Confira a etapa Equipe e tente salvar de novo.');
            return;
          }
        }
        saved.push('cadastro');
        markPersisted([
          ...INSTITUTIONAL_FORM_FIELDS, ...TEAM_FORM_FIELDS, 'auth_email',
        ]);
      }
      const memberIdNow = id;
      const { saved: blockSaved, failed } = await runBlocks([
        () => saveInstitutional(memberIdNow),
        () => savePersonal(memberIdNow, PERSONAL_FORM_FIELDS, 'dados pessoais'),
        () => saveHealth(memberIdNow),
        () => saveEmergency(memberIdNow),
        () => saveTeam(memberIdNow),
      ]);
      saved.push(...blockSaved);
      if (failed) {
        setSaveError(partialMessage(saved, failed));
        return;
      }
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
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const fieldError = (key: string) => errors[key]
    ? <span role="alert" className="mt-1 block text-xs font-semibold text-red-600 dark:text-red-400">{errors[key]}</span>
    : null;

  const hint = (text: string) => (
    <span className="mt-1 block text-xs text-neutral-600 dark:text-neutral-400">
      {text}
    </span>
  );

  const lockedNote = (categoryLabel: string) => (
    <p className="rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-600 dark:border-carbon-700 dark:text-neutral-300">
      <ShieldCheck size={15} className="mr-1.5 inline text-yellow-800 dark:text-calango" />
      {categoryLabel}: você não tem permissão para editar esta categoria de
      outra pessoa. Os dados não são exibidos nem alterados aqui. A própria
      pessoa pode preencher no autocadastro.
    </p>
  );

  const blockTitle = (text: string) => (
    <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
      {text}
    </h3>
  );

  const toggleList = <T,>(list: T[], value: T): T[] =>
    list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

  // Revisão: só o que mudou em relação ao cadastro da abertura, por
  // bloco, com link para voltar à etapa. Sensível aparece genérico.
  const initialValues = initialRef.current;
  const changedSinceOpen = new Set(
    changedFormFields(initialValues, values));
  const reviewValue = (field: MemberFormField, display: string) =>
    display || (String(initialValues[field] ?? '').trim()
      ? 'Apagado' : 'Não informado');
  const reviewBlocks: {
    step: number; title: string; rows: { label: string; value: string }[];
  }[] = [
    {
      step: 0, title: 'Você',
      rows: [
        ...(changedSinceOpen.has('full_name')
          ? [{ label: 'Nome completo', value: values.full_name }] : []),
        ...(changedSinceOpen.has('display_name')
          ? [{ label: 'Nome de exibição', value: reviewValue('display_name', values.display_name) }] : []),
        ...(changedSinceOpen.has('photo_url')
          ? [{ label: 'Foto', value: values.photo_url ? 'Atualizada' : 'Removida' }] : []),
        ...(changedSinceOpen.has('phone')
          ? [{ label: 'Telefone', value: reviewValue('phone', values.phone ? formatPhoneBR(values.phone) : '') }] : []),
        ...(changedSinceOpen.has('course')
          ? [{ label: 'Curso', value: reviewValue('course', values.course) }] : []),
        ...(changedSinceOpen.has('skills')
          ? [{ label: 'Competências', value: reviewValue('skills', values.skills) }] : []),
        ...(member === null && values.auth_email
          ? [{ label: 'E-mail de login', value: values.auth_email }] : []),
      ],
    },
    {
      step: 1, title: 'Documentos',
      rows: [
        ...(changedSinceOpen.has('cpf')
          ? [{ label: 'CPF', value: values.cpf ? maskCpf(values.cpf) : 'Apagado' }] : []),
        ...(changedSinceOpen.has('rg') || changedSinceOpen.has('rg_issuer')
          || changedSinceOpen.has('rg_uf')
          ? [{ label: 'RG', value: values.rg ? 'Informado (mascarado)' : 'Apagado' }] : []),
        ...(changedSinceOpen.has('birth_date')
          ? [{
            label: 'Data de nascimento',
            value: values.birth_date
              ? `${fmtDate(values.birth_date)} (${ageLabel(values.birth_date) ?? 'idade não calculada'})`
              : 'Apagada',
          }] : []),
        ...(changedSinceOpen.has('contact_email')
          ? [{ label: 'E-mail de contato', value: reviewValue('contact_email', values.contact_email) }] : []),
        ...(changedSinceOpen.has('identity_model')
          ? [{
            label: 'Modelo de identidade',
            value: identityModel === 'novo'
              ? 'Novo (RG igual ao CPF)' : 'Antigo (RG separado)',
          }] : []),
      ],
    },
    {
      step: 2, title: 'Saúde',
      rows: HEALTH_FORM_FIELDS.some((f) => changedSinceOpen.has(f))
        ? [{
          label: 'Saúde',
          value: values.blood_type || values.allergy_status
            ? 'Atualizada (autodeclarada, acesso restrito)'
            : 'Apagada',
        }]
        : [],
    },
    {
      step: 3, title: 'Emergência',
      rows: EMERGENCY_FORM_FIELDS.some((f) => changedSinceOpen.has(f))
        ? [{
          label: 'Contato principal',
          value: values.emergency_name
            ? 'Atualizado (acesso restrito)'
            : 'Apagado',
        }]
        : [],
    },
    {
      step: 4, title: 'Equipe',
      rows: [
        ...(changedSinceOpen.has('roles')
          ? [{ label: 'Cargo', value: values.roles[0] ? ROLE_LABELS[values.roles[0]] : 'Sem cargo' }] : []),
        ...(changedSinceOpen.has('primary_nucleo_id')
          ? [{
            label: 'Núcleo principal de Gestão',
            value: gestaoNucleos.find(
              (n) => n.id === values.primary_nucleo_id)?.name
              || 'Sem núcleo principal',
          }] : []),
        ...(changedSinceOpen.has('subsystem_ids')
          || changedSinceOpen.has('primary_subsystem_id')
          ? [{
            label: 'Subsistemas',
            value: values.subsystem_ids.map((id) =>
              data.subsystems.find((s) => s.id === id)?.name)
              .filter(Boolean).join(', ') || 'Sem subsistema',
          }] : []),
        ...(changedSinceOpen.has('entry_date')
          || changedSinceOpen.has('entry_season_id')
          ? [{
            label: 'Ingresso',
            value: values.entry_date
              || data.seasons.find((s) => s.id === values.entry_season_id)?.name
              || 'Apagado',
          }] : []),
        ...(changedSinceOpen.has('situation')
          ? [{
            label: 'Situação',
            value: SITUATION_LABELS[values.situation as Member['status']]
              ?? values.situation,
          }] : []),
      ],
    },
  ].filter((block) => block.rows.length > 0);

  // Pendências da Revisão: validação de cada etapa editável, para
  // quem pulou etapa obrigatória ver tudo o que falta de uma vez.
  // validateStep só cobra categoria que a pessoa pode editar, e as
  // mensagens são genéricas, sem valor de campo sensível.
  const reviewPendencies = FORM_STEPS.slice(0, -1)
    .map((title, i) => ({
      step: i, title, errors: Object.values(validateStep(i)),
    }))
    .filter((block) => block.errors.length > 0);

  return (
    <Modal open onClose={requestClose} wide
      title={member
        ? (isSelf && !canManage ? 'Meu cadastro' : `Editar: ${displayName(member)}`)
        : 'Novo membro'}>
      <ol className="mb-3 flex flex-wrap gap-1.5" aria-label="Etapas do cadastro">
        {FORM_STEPS.map((label, i) => (
          <li key={label} className="max-w-full">
            <button type="button" onClick={() => chipClick(i)}
              disabled={saving}
              aria-current={i === step ? 'step' : undefined}
              className={`inline-flex min-h-10 max-w-full items-center rounded-full border px-3 py-2 text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/60 dark:focus-visible:ring-calango disabled:opacity-60 ${i === step
                ? 'border-calango bg-calango text-black'
                : visited.has(i)
                  ? 'border-calango/60 text-yellow-800 dark:text-calango'
                  : 'border-neutral-300 text-neutral-600 dark:text-neutral-400 dark:border-carbon-700'}`}>
              {i + 1}. {label}
            </button>
          </li>
        ))}
      </ol>
      <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-carbon-700"
        role="progressbar" aria-valuenow={step + 1} aria-valuemin={1} aria-valuemax={6}
        aria-label={`Etapa ${step + 1} de 6: ${FORM_STEPS[step]}`}>
        <div className="h-full bg-calango transition-all"
          style={{ width: `${((step + 1) / FORM_STEPS.length) * 100}%` }} />
      </div>
      <div className="mb-4 flex min-h-5 flex-wrap items-center gap-x-3 text-xs">
        {memberId
          ? <span className="text-neutral-600 dark:text-neutral-400">
              Clique em qualquer etapa para navegar. Ao sair de uma etapa
              editada, ela valida e salva. Campos com * são obrigatórios.
            </span>
          : <span className="text-neutral-600 dark:text-neutral-400">
              Clique em qualquer etapa para navegar. Cadastro novo grava
              ao concluir. Campos com * são obrigatórios.
            </span>}
        {savedNote && (
          <span role="status" className="font-bold text-green-700 dark:text-green-400">
            {savedNote}
          </span>
        )}
      </div>

      {confirmDiscard && (
        <div role="alertdialog" aria-label="Descartar alterações"
          className="mb-4 rounded-xl border border-red-500/50 bg-red-50 px-4 py-3 text-sm dark:bg-red-950">
          <p className="font-bold">
            Descartar as alterações ainda não salvas?
            {memberId ? ' O que já foi salvo por etapa permanece.' : ''}
          </p>
          <div className="mt-2 flex gap-2">
            <button type="button" className={btnGhost}
              onClick={() => setConfirmDiscard(false)}>Continuar editando</button>
            <button type="button"
              className="rounded-lg bg-red-600 px-3 py-2 text-sm font-bold text-white"
              onClick={onClose}>Descartar</button>
          </div>
        </div>
      )}

      {saveError && (
        <p role="alert"
          className="mb-4 rounded-xl border border-red-500/50 bg-red-50 px-4 py-3 text-sm font-semibold dark:bg-red-950">
          {saveError}
        </p>
      )}

      <ScopeNotice
        className="mb-4"
        target={{
          area: 'membros',
          action: member ? 'editar' : 'criar',
          subsystemId: values.primary_subsystem_id
            || member?.primary_subsystem_id || null,
          targetSubsystemIds: values.subsystem_ids.length
            ? values.subsystem_ids
            : member?.subsystem_ids,
          ownerId: member?.id ?? null,
        }}
      />

      {step === 0 && (
        <div className="space-y-4">
          {canEditInstitutional ? (
            <div className="space-y-3">
              {blockTitle('Na equipe')}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Nome completo *">
                  <input className={inputCls} value={values.full_name}
                    autoComplete={sensitiveAutoComplete('name')}
                    onChange={(e) => set('full_name', e.target.value)}
                    onBlur={() => blurField('full_name')} />
                  {fieldError('full_name')}
                </Field>
                <Field label="Nome de exibição">
                  <input className={inputCls} value={values.display_name}
                    autoComplete="off"
                    placeholder="Ex.: apelido usado na equipe"
                    onChange={(e) => set('display_name', e.target.value)} />
                  {hint('Aparece no diretório no lugar do nome completo.')}
                </Field>
                <Field label="Foto (URL ou arquivo)">
                  <div className="flex flex-wrap items-start gap-3">
                    {values.photo_url ? (
                      <span className="checkerboard flex h-24 w-24 shrink-0 items-end justify-center overflow-hidden rounded-xl border border-neutral-300 dark:border-carbon-700"
                        title="Prévia da foto">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={values.photo_url} alt="Prévia da foto de perfil"
                          className="h-full w-full object-contain object-bottom" />
                      </span>
                    ) : null}
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <input className={`${inputCls} min-w-40 flex-1`} value={values.photo_url.startsWith('data:') ? '' : values.photo_url}
                          placeholder="https://…" autoComplete="off"
                          onChange={(e) => { setPhotoVariants(null); set('photo_url', e.target.value); }} />
                        <label className={`${btnGhost} whitespace-nowrap ${optimizingPhoto ? 'pointer-events-none opacity-60' : 'cursor-pointer'}`}>
                          {optimizingPhoto ? (photoStage || 'Otimizando…') : 'Arquivo'}
                          <input type="file" accept={PROFILE_PHOTO_ACCEPT} className="sr-only"
                            disabled={optimizingPhoto}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (file) runPhoto(file);
                            }} />
                        </label>
                        {values.photo_url && (
                          <button type="button" className={`${btnGhost} whitespace-nowrap`}
                            disabled={optimizingPhoto}
                            onClick={() => { setPhotoVariants(null); set('photo_url', ''); }}>
                            Remover
                          </button>
                        )}
                      </div>
                      <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium">
                        <input type="checkbox" className="h-5 w-5 shrink-0"
                          checked={removePhotoBackground}
                          disabled={optimizingPhoto}
                          onChange={(e) => setRemovePhotoBackground(e.target.checked)} />
                        Remover o fundo da foto ao enviar
                      </label>
                      {photoVariants?.transparent && !photoVariants.sourceTransparent && (
                        <div className="flex flex-wrap gap-1" role="group"
                          aria-label="Versão da foto">
                          <button type="button"
                            aria-pressed={values.photo_url === photoVariants.transparent}
                            className={values.photo_url === photoVariants.transparent ? btnPrimary : btnGhost}
                            onClick={() => set('photo_url', photoVariants.transparent!)}>
                            Fundo transparente
                          </button>
                          <button type="button"
                            aria-pressed={values.photo_url === photoVariants.original}
                            className={values.photo_url === photoVariants.original ? btnPrimary : btnGhost}
                            onClick={() => set('photo_url', photoVariants.original)}>
                            Fundo original
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                      {photoBackgroundFailed && (
                        <div className="flex flex-wrap items-center gap-2"
                          role="alert">
                          <span className="text-sm font-semibold text-red-700 dark:text-red-300">
                            O fundo não saiu dessa foto.
                          </span>
                          <button type="button" className={btnPrimary}
                            disabled={optimizingPhoto}
                            onClick={() => {
                              const file = lastPhotoFileRef.current;
                              if (file) runPhoto(file);
                            }}>
                            Tentar remover de novo
                          </button>
                          <button type="button" className={btnGhost}
                            disabled={optimizingPhoto}
                            onClick={() => setPhotoBackgroundFailed(false)}>
                            Manter fundo original
                          </button>
                        </div>
                      )}
                      {values.photo_url && !photoVariants?.transparent
                        && removePhotoBackground && !photoBackgroundFailed && (
                        <button type="button" className={`${btnGhost} self-start`}
                          disabled={optimizingPhoto}
                          onClick={reprocessCurrentPhoto}>
                          Remover fundo da foto atual
                        </button>
                      )}
                  {hint(`Arquivo até ${PROFILE_PHOTO_MAX_INPUT_LABEL}, otimizado automaticamente. Remover o fundo roda no seu aparelho e a foto não é enviada para ninguém; no primeiro uso o modelo de segmentação é baixado uma vez e fica em cache. A prévia quadriculada mostra a transparência.`)}
                </Field>
              </div>
            </div>
          ) : lockedNote('Dados institucionais')}
          <div className="space-y-3">
            {blockTitle('Contato (opcional)')}
            {canEditCategory('dados_pessoais') ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Telefone de contato">
                  <input className={inputCls} type="tel" inputMode="tel"
                    value={values.phone} placeholder="(71) 90000-0000"
                    autoComplete={sensitiveAutoComplete('tel')}
                    onChange={(e) => set('phone', phoneInputMask(e.target.value))}
                    onBlur={() => blurField('phone')} />
                  {fieldError('phone')}
                  {hint('Não aparece no diretório.')}
                </Field>
              </div>
            ) : lockedNote('Telefone')}
          </div>
          {canEditInstitutional && (
            <div className="space-y-3">
              {blockTitle('Curso e competências')}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Field label="Curso *">
                    <select className={inputCls}
                      value={(MEMBER_COURSES as readonly string[])
                        .includes(values.course) ? values.course : ''}
                      onChange={(e) => set('course', e.target.value)}
                      onBlur={() => blurField('course')}>
                      <option value="">Selecione o curso</option>
                      {MEMBER_COURSES.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </Field>
                  {values.course
                    && !(MEMBER_COURSES as readonly string[])
                      .includes(values.course) && (
                    <p className="mt-1 rounded-lg border border-calango/60 bg-calango/10 px-2.5 py-1.5 text-xs">
                      Curso atual fora da lista: “{values.course}”.
                      Selecione um dos cursos para continuar. Nada foi
                      apagado.
                    </p>
                  )}
                  {fieldError('course')}
                </div>
                <Field label="Competências (opcional)">
                  <input className={inputCls} value={values.skills} autoComplete="off"
                    placeholder="Soldagem, CAD, telemetria"
                    onChange={(e) => set('skills', e.target.value)} />
                  {hint('Separadas por vírgula.')}
                </Field>
                {member === null && (
                  <Field label="E-mail de login *">
                    <input className={inputCls} type="email" value={values.auth_email}
                      autoComplete="off" placeholder="login@exemplo.com"
                      onChange={(e) => set('auth_email', e.target.value)}
                      onBlur={() => blurField('auth_email')} />
                    {fieldError('auth_email')}
                    {hint('É o acesso ao Calangoverso.')}
                  </Field>
                )}
              </div>
              {member && values.auth_email && hint(
                `E-mail de login: ${values.auth_email} (não muda por aqui).`)}
            </div>
          )}
        </div>
      )}

      {step === 1 && (
        canEditCategory('dados_pessoais') ? (
          <div className="space-y-2.5">
            {blockTitle('Documentos')}
            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-neutral-300 px-3 py-2 text-sm dark:border-carbon-700">
              <input type="checkbox" className="mt-0.5"
                checked={identityModel === 'novo'}
                onChange={(e) => toggleIdentityModel(e.target.checked)} />
              <span>
                <span className="font-semibold">
                  Possuo o modelo novo de identidade digital (RG igual ao CPF)
                </span>
                <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                  {identityModel === 'novo'
                    ? 'RG espelha o CPF. Órgão vazio grava CIN; UF é a do estado emissor, como impressa.'
                    : 'Desmarcado: modelo antigo, RG e CPF separados.'}
                  {initial.identityNote}
                </span>
              </span>
            </label>
            <div className="grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-6">
              <div className="col-span-2 sm:col-span-3">
                <Field label="CPF *">
                  <input className={inputCls} inputMode="numeric" value={values.cpf}
                    placeholder="000.000.000-00" autoComplete="off"
                    onChange={(e) => setCpf(e.target.value)}
                    onBlur={() => blurField('cpf')} />
                </Field>
                {fieldError('cpf')}
              </div>
              <div className="col-span-2 sm:col-span-3">
                <Field label={identityModel === 'novo' ? 'RG * (igual ao CPF)' : 'RG *'}>
                  <input className={inputCls} autoComplete="off"
                    value={identityModel === 'novo'
                      ? cpfInputMask(values.rg) : values.rg}
                    readOnly={identityModel === 'novo'}
                    aria-readonly={identityModel === 'novo'}
                    placeholder={identityModel === 'novo'
                      ? 'Repete o CPF' : undefined}
                    onChange={(e) => set('rg', e.target.value)}
                    onBlur={() => blurField('rg')} />
                </Field>
                {fieldError('rg')}
              </div>
              <div className="sm:col-span-2">
                <Field label="Órgão emissor *">
                  <input className={inputCls} value={values.rg_issuer}
                    placeholder={identityModel === 'novo' ? 'CIN' : 'SSP'}
                    autoComplete="off"
                    onChange={(e) => set('rg_issuer', e.target.value)}
                    onBlur={() => blurField('rg_issuer')} />
                </Field>
                {fieldError('rg_issuer')}
              </div>
              <div>
                <Field label="UF *">
                  <input className={`${inputCls} uppercase`} maxLength={2}
                    value={values.rg_uf} placeholder="BA" autoComplete="off"
                    onChange={(e) => set('rg_uf', e.target.value.toUpperCase())}
                    onBlur={() => blurField('rg_uf')} />
                </Field>
                {fieldError('rg_uf')}
              </div>
              <div className="col-span-2 sm:col-span-3">
                <Field label="Data de nascimento *">
                  <div className="flex items-center gap-2">
                    <input type="date" className={inputCls} value={values.birth_date}
                      max={new Date().toISOString().slice(0, 10)}
                      autoComplete={sensitiveAutoComplete('bday')}
                      onChange={(e) => set('birth_date', e.target.value)}
                      onBlur={() => blurField('birth_date')} />
                    {ageLabel(values.birth_date) && (
                      <span className="whitespace-nowrap text-sm font-bold text-yellow-800 dark:text-calango">
                        {ageLabel(values.birth_date)}
                      </span>
                    )}
                  </div>
                </Field>
                {fieldError('birth_date')}
              </div>
              <div className="col-span-2 sm:col-span-3">
                <Field label="E-mail de contato *">
                  <input className={inputCls} type="email" value={values.contact_email}
                    placeholder="contato@exemplo.com"
                    autoComplete={sensitiveAutoComplete('email')}
                    onChange={(e) => set('contact_email', e.target.value)}
                    onBlur={() => blurField('contact_email')} />
                </Field>
                {fieldError('contact_email')}
              </div>
              <p className="col-span-2 self-end pb-1 text-xs text-neutral-600 sm:col-span-3 dark:text-neutral-400">
                CPF exibido mascarado ({maskCpf(values.cpf)}). Nascimento:
                a equipe vê só dia e mês. E-mail de contato é para avisos;
                o de login continua sendo o acesso.
              </p>
            </div>
          </div>
        ) : lockedNote('Documentos')
      )}

      {step === 2 && (
        canEditCategory('saude') ? (
          <div className="space-y-3">
            {blockTitle('Saúde')}
            <p className="rounded-lg border border-calango/50 bg-calango/10 px-3 py-2 text-sm">
              Uso emergencial em oficina, viagem e competição. Só você,
              Capitania e Orientador acessam. Autodeclarado.
            </p>
            {(values.blood_type === 'prefiro_nao_informar'
              || values.allergy_status === 'prefere_nao_informar') && (
              <p role="alert" className="rounded-lg border border-calango/60 bg-calango/10 px-3 py-2 text-sm">
                Resposta anterior: prefere não informar. Essa opção saiu;
                escolha uma das atuais para continuar. Nada foi apagado.
              </p>
            )}
            <fieldset>
              <legend className={labelCls}>Tipo sanguíneo *</legend>
              <div className="flex flex-wrap gap-1.5">
                {REQUIRED_BLOOD_TYPES.map((b) => (
                  <label key={b.value}
                    className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm ${values.blood_type === b.value ? 'border-calango bg-calango/15 font-bold' : 'border-neutral-300 dark:border-carbon-700'}`}>
                    <input type="radio" name="blood" className="sr-only"
                      checked={values.blood_type === b.value}
                      onChange={() => set('blood_type', b.value)}
                      onBlur={() => blurField('blood_type')} />
                    {b.label}
                  </label>
                ))}
              </div>
              {fieldError('blood_type')}
            </fieldset>
            <fieldset>
              <legend className={labelCls}>Alergias *</legend>
              <div className="grid gap-1.5 sm:grid-cols-3">
                {ALLERGY_OPTIONS.map((a) => (
                  <label key={a.value}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${values.allergy_status === a.value ? 'border-calango bg-calango/10 font-bold' : 'border-neutral-300 dark:border-carbon-700'}`}>
                    <input type="radio" name="allergy"
                      checked={values.allergy_status === a.value}
                      onChange={() => set('allergy_status', a.value)}
                      onBlur={() => blurField('allergy_status')} />
                    {a.label}
                  </label>
                ))}
              </div>
              {hint('Não sabe nunca é tratado como não possui.')}
              {fieldError('allergy_status')}
            </fieldset>
            {values.allergy_status === 'possui' && (
              <Field label="Quais alergias? *">
                <textarea rows={2} className={inputCls}
                  value={values.allergy_description} autoComplete="off"
                  placeholder="Ex.: poeira, látex, medicamento…"
                  onChange={(e) => set('allergy_description', e.target.value)}
                  onBlur={() => blurField('allergy_description')} />
                {fieldError('allergy_description')}
              </Field>
            )}
          </div>
        ) : lockedNote('Saúde')
      )}

      {step === 3 && (
        canEditCategory('emergencia') ? (
          <div className="space-y-3">
            {blockTitle('Emergência (opcional)')}
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Contato principal para oficina, viagem e competição. Contatos
              adicionais ficam na aba Emergência do perfil. Apagar os campos
              e salvar remove o contato principal.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Nome do contato">
                <input className={inputCls} value={values.emergency_name}
                  autoComplete="off"
                  onChange={(e) => set('emergency_name', e.target.value)} />
                {fieldError('emergency_name')}
              </Field>
              <Field label="Telefone do contato">
                <input className={inputCls} type="tel" inputMode="tel"
                  value={values.emergency_phone} placeholder="(71) 90000-0000"
                  autoComplete="off"
                  onChange={(e) => set('emergency_phone', phoneInputMask(e.target.value))}
                  onBlur={() => blurField('emergency_phone')} />
                {fieldError('emergency_phone')}
              </Field>
              <Field label="Vínculo">
                <input className={inputCls} value={values.emergency_relationship}
                  placeholder="Mãe, pai, responsável, cônjuge…" autoComplete="off"
                  onChange={(e) => set('emergency_relationship', e.target.value)}
                  onBlur={() => {
                    const parts = [values.emergency_name, values.emergency_phone,
                      values.emergency_relationship].filter((x) => x.trim());
                    setErrors((e) => ({
                      ...e,
                      emergency_name: parts.length > 0 && parts.length < 3
                        ? 'Preencha nome, telefone e vínculo (ou deixe tudo vazio).'
                        : '',
                    }));
                  }} />
              </Field>
            </div>
          </div>
        ) : lockedNote('Contato de emergência')
      )}

      {step === 4 && (
        canTeamStep ? (
          <div className="space-y-4">
            {member && !roleChangeRequestsAvailable
              && roleChangeRequestsNotice && (
              <p role="status" className="rounded-lg border border-amber-500/60 px-3 py-2 text-sm leading-relaxed">
                {roleChangeRequestsNotice}
              </p>
            )}
            {pendingRoleRequest && (
              <div className="rounded-lg border border-calango/60 px-3 py-2 text-sm leading-relaxed">
                <p>
                  <strong>Solicitação de cargo {roleChangeRequestStatusLabel(pendingRoleRequest.status).toLowerCase()}</strong>
                  {' · '}
                  {roleChangeSummary(
                    pendingRoleRequest.current_role_slugs,
                    pendingRoleRequest.requested_role_slugs).text}
                  {' '}Aguardando um administrador autorizar. O cargo
                  atual continua valendo até a decisão.
                </p>
                <p className="mt-1 text-neutral-600 dark:text-neutral-400">
                  Justificativa: {pendingRoleRequest.justification}
                </p>
                {pendingRoleRequest.requested_by === currentUser?.id && (
                  <button type="button"
                    className="mt-2 inline-flex min-h-10 items-center rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-bold dark:border-carbon-700"
                    onClick={() => void cancelRoleChangeRequest(
                      pendingRoleRequest.id)}>
                    Cancelar solicitação
                  </button>
                )}
              </div>
            )}
            {member && hasAccumulatedRoles(member.roles) && (
              <p role="status" className="rounded-lg border border-amber-500/60 px-3 py-2 text-sm leading-relaxed">
                Pendência: esta pessoa tem cargos acumulados no cadastro.
                Cada pessoa tem apenas um cargo. A tela mostra o maior
                cargo, {memberRoleSummary(member)}, e salvar esta etapa
                grava só esse cargo, salvo se outro for selecionado.
              </p>
            )}
            {member && gestaoNucleoPendency(
              member, data.subsystems, nucleoMembers) && (
              <p role="status" className="rounded-lg border border-amber-500/60 px-3 py-2 text-sm leading-relaxed">
                {gestaoNucleoPendency(member, data.subsystems, nucleoMembers)}
              </p>
            )}
            <fieldset>
              <legend className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                Cargo *
              </legend>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Cargo">
                {(Object.keys(ROLE_LABELS) as RoleSlug[])
                  .filter((role) => grantable.includes(role)
                    || values.roles.includes(role)
                    || (gerenteDoSubsistema
                      && ['lider_subsistema', 'membro', 'trainee'].includes(role)))
                  .map((role) => {
                    const checked = values.roles[0] === role;
                    const currentSingle = singleRoleOf(initialValues.roles);
                    const gerenteSwap = gerenteDoSubsistema
                      && ((role === 'lider_subsistema'
                        && (currentSingle === 'membro'
                          || currentSingle === 'trainee'))
                        || (currentSingle === 'lider_subsistema'
                          && (role === 'membro' || role === 'trainee')));
                    const locked = !actorIsAdmin && !canRequestCargo
                      && !gerenteSwap
                      && (!canGrantRole(currentUser?.roles ?? [], role)
                        || (isSelf && currentSingle !== role));
                    return (
                      <label key={role}
                        title={locked
                          ? (isSelf && currentSingle !== role
                            ? 'Você não pode trocar o próprio cargo. Peça a Capitania ou à Vice-capitania, ou solicite a mudança.'
                            : grantRefusalMessage(role))
                          : undefined}
                        className={`rounded-full border px-3 py-1.5 text-sm ${locked ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'} ${checked ? 'border-calango bg-calango/15 font-bold' : 'border-neutral-300 dark:border-carbon-700'}`}>
                        <input type="radio" name="cargo" className="sr-only"
                          checked={checked}
                          disabled={locked}
                          onChange={() => set('roles', [role])} />
                        {ROLE_LABELS[role]}{locked && checked ? ' (atual)' : ''}
                      </label>
                    );
                  })}
              </div>
              {fieldError('roles')}
              {hint(actorIsAdmin
                ? 'Um cargo só. Você é administrador: a mudança de cargo, inclusive a sua, é aplicada direto e fica registrada. As proteções de último Capitania, Vice, aprovador, gestor e selo continuam valendo.'
                : 'Um cargo só. Quem tem autoridade direta concede na hora: Capitania concede todos, Vice até Gerente, Gerente troca entre Líder e Membro ou Trainee no subsistema dele. Sem autoridade direta, inclusive no próprio cargo, a mudança vira solicitação e aguarda um administrador autorizar.')}
              {roleChangeMode() === 'solicitacao' && (
                <div className="mt-3">
                  <Field label="Justificativa da solicitação *">
                    <textarea className={inputCls} rows={3}
                      value={roleJustification}
                      placeholder="Explique o motivo da mudança de cargo."
                      onChange={(e) => {
                        setRoleJustification(e.target.value);
                        setErrors((err) => ({
                          ...err, role_justification: '',
                        }));
                      }} />
                  </Field>
                  {fieldError('role_justification')}
                  {hint('Ao salvar esta etapa, o pedido vai para a fila dos administradores. O cargo só muda depois da autorização.')}
                </div>
              )}
            </fieldset>
            {member && (
              <div className="space-y-2 rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700">
                <p className="text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                  Função, selo e núcleos
                </p>
                <MemberIdentityPills member={member} />
                <div>
                  <PilotFunctionControl member={member} />
                </div>
                {nucleosOfMember(member.id, gestaoNucleos, nucleoMembers).length > 0 ? (
                  <p className="break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                    Núcleos de Gestão:{' '}
                    {nucleosOfMember(member.id, gestaoNucleos, nucleoMembers)
                      .map((row) => `${row.nucleo.name}${row.isPrimary ? ' (principal)' : ''}${row.isLeader ? ' (liderança)' : ''}`)
                      .join(', ')}
                    . Vincular e nomear liderança fica em Administração ou
                    no painel de núcleos da Equipe.
                  </p>
                ) : (
                  <p className="break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                    Sem núcleo de Gestão vinculado. O vínculo fica em
                    Administração ou no painel de núcleos da Equipe.
                  </p>
                )}
                <p className="break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                  Selo de Administrador é concedido por outro administrador
                  em Administração, nunca nesta ficha e nunca para trainee.
                </p>
              </div>
            )}
            <fieldset disabled={!canEditTeamPatch && !canRequestCargo}>
              <legend className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                Subsistemas
              </legend>
              <div className="flex flex-wrap gap-2">
                {data.subsystems.map((s) => {
                  const checked = values.subsystem_ids.includes(s.id);
                  return (
                    <label key={s.id}
                      className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm ${checked ? 'border-calango bg-calango/15 font-bold' : 'border-neutral-300 dark:border-carbon-700'}`}>
                      <input type="checkbox" className="sr-only" checked={checked}
                        onChange={() => {
                          const nextIds = toggleList(values.subsystem_ids, s.id);
                          set('subsystem_ids', nextIds);
                          if (nextIds.length === 1) {
                            set('primary_subsystem_id', nextIds[0]);
                          } else if (!nextIds.includes(values.primary_subsystem_id)) {
                            set('primary_subsystem_id', nextIds[0] ?? '');
                          }
                        }} />
                      {s.name}
                    </label>
                  );
                })}
              </div>
              {values.subsystem_ids.length === 1 && hint(
                `Principal: ${data.subsystems.find(
                  (x) => x.id === values.subsystem_ids[0])?.name ?? ''} (único selecionado).`)}
              {values.subsystem_ids.length > 1 && (
                <div className="mt-2 sm:max-w-xs">
                  <Field label="Principal">
                    <select className={inputCls} value={values.primary_subsystem_id}
                      onChange={(e) => set('primary_subsystem_id', e.target.value)}>
                      {data.subsystems.filter((x) => values.subsystem_ids.includes(x.id))
                        .map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </select>
                  </Field>
                  {fieldError('primary_subsystem_id')}
                </div>
              )}
            </fieldset>
            {(() => {
              const inGestao = data.subsystems.some((sub) =>
                (sub.slug === 'gestao' || sub.name === 'Gestão')
                && values.subsystem_ids.includes(sub.id));
              if (!inGestao) return null;
              const needsNucleo = needsGestaoNucleo(
                values.roles, values.subsystem_ids, data.subsystems);
              return (
                <div className="sm:max-w-md">
                  <Field label={needsNucleo
                    ? 'Núcleo principal de Gestão *'
                    : 'Núcleo principal de Gestão'}>
                    <select className={inputCls}
                      value={values.primary_nucleo_id ?? ''}
                      disabled={!canEditTeamPatch && !canRequestCargo}
                      onChange={(e) => set(
                        'primary_nucleo_id', e.target.value)}>
                      <option value="">
                        {needsNucleo
                          ? 'Selecione um dos seis núcleos'
                          : 'Sem núcleo principal'}
                      </option>
                      {gestaoNucleos
                        .filter((nucleo) => nucleo.is_active !== false)
                        .map((nucleo) => (
                          <option key={nucleo.id} value={nucleo.id}>
                            {nucleo.name}
                          </option>
                        ))}
                    </select>
                  </Field>
                  {fieldError('primary_nucleo_id')}
                  {hint(needsNucleo
                    ? 'Obrigatório para quem é de Gestão e não é Gerente, Capitania ou Vice-capitania. Um núcleo principal entre os seis.'
                    : 'Gerente, Capitania e Vice-capitania são isentos do núcleo principal obrigatório. A seleção é opcional para este cargo.')}
                  {gestaoNucleos.length === 0 && (
                    <p role="status" className="mt-1 text-xs font-semibold text-amber-700 dark:text-amber-300">
                      Os seis núcleos ainda não estão disponíveis neste
                      ambiente. Falta aplicar as migrations da hierarquia
                      e a 0038. Nada foi fingido.
                    </p>
                  )}
                </div>
              );
            })()}
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <Field label="Situação">
                  <select className={inputCls} value={values.situation} disabled={!canEditTeamPatch}
                    onChange={(e) => set('situation', e.target.value)}>
                    <option value="ativo">Ativo</option>
                    {(!member || member.status === 'pendente') && (
                      <option value="pendente">Pendente</option>
                    )}
                    <option value="arquivado">Inativo</option>
                  </select>
                </Field>
                {hint({
                  ativo: 'Com acesso, cargo valendo.',
                  pendente: 'Aguardando aprovação, ainda sem perfil.',
                  arquivado: 'Sem acesso. Histórico preservado.',
                }[values.situation] ?? '')}
              </div>
              <div>
                <Field label="Data de ingresso">
                  <input type="date" className={inputCls} value={values.entry_date}
                    disabled={!canEditTeamPatch}
                    onChange={(e) => {
                      set('entry_date', e.target.value);
                      const suggested = suggestedSeasonId(
                        e.target.value, sortSeasons(data.seasons));
                      if (suggested) set('entry_season_id', suggested);
                    }} />
                </Field>
                {hint('Sugere a temporada ao lado.')}
              </div>
              <div>
                <span className={labelCls}>Temporada de ingresso</span>
                <SeasonSelect
                  value={values.entry_season_id}
                  onChange={(v) => set('entry_season_id', v)}
                  emptyLabel="Não informada"
                />
                {hint('Editável se foi em outra.')}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-2 text-sm">
            <p className="rounded-lg border border-neutral-300 px-3 py-2 dark:border-carbon-700">
              Cargo, subsistema, situação e ingresso são dados institucionais.
              Administrador edita cargo direto; quem tem autoridade direta
              concede na hora; sem autoridade direta, a mudança é
              solicitada e aguarda um administrador autorizar.
            </p>
            {member && (
              <p>
                Atual: {memberRoleSummary(member) || 'sem cargo'}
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
              <p className="font-title text-[clamp(1.75rem,8vw,2.25rem)] leading-[1.02]">
                {values.display_name || values.full_name || 'Sem nome'}
              </p>
              <p className="text-neutral-600 dark:text-neutral-400">
                {values.roles[0] ? ROLE_LABELS[values.roles[0]] : 'Sem cargo'}
                {' · '}
                {data.subsystems.find((x) => x.id === (values.subsystem_ids.length === 1
                  ? values.subsystem_ids[0] : values.primary_subsystem_id))?.name
                  ?? 'Sem subsistema principal'}
              </p>
            </div>
          </div>
          <p className="text-neutral-600 dark:text-neutral-400">
            {member
              ? 'Só o que mudou em relação ao cadastro atual.'
              : 'Confira o que será cadastrado.'}
          </p>
          {reviewPendencies.length > 0 ? (
            <section aria-label="Pendências para concluir"
              className="rounded-lg border border-red-500/50 bg-red-50 px-3 py-2 dark:bg-red-950">
              <h3 className="font-bold">Pendências para concluir</h3>
              <p className="mt-0.5 text-xs">
                Estas etapas ainda têm campos obrigatórios ou inválidos.
                O salvamento final só conclui quando tudo estiver válido.
              </p>
              <ul className="mt-2 space-y-2">
                {reviewPendencies.map((block) => (
                  <li key={block.step}
                    className="flex flex-wrap items-start gap-x-3 gap-y-1">
                    <div className="min-w-0 flex-1">
                      <p className="font-bold">
                        {block.step + 1}. {block.title}
                      </p>
                      <ul className="list-inside list-disc text-xs">
                        {block.errors.map((error, idx) => (
                          <li key={`${idx}-${error}`}>{error}</li>
                        ))}
                      </ul>
                    </div>
                    <button type="button" disabled={saving}
                      className="inline-flex min-h-10 items-center rounded-lg px-2 text-xs font-bold text-yellow-800 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/60 dark:text-calango dark:focus-visible:ring-calango disabled:opacity-60"
                      onClick={() => goTo(block.step)}>
                      Ir para {block.title}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : (
            <p className="rounded-lg border border-neutral-300 px-3 py-2 text-xs font-semibold text-green-700 dark:border-carbon-700 dark:text-green-400">
              Sem pendências: todas as etapas editáveis estão válidas.
            </p>
          )}
          {reviewBlocks.length === 0 ? (
            <p className="rounded-lg border border-neutral-300 px-3 py-2 dark:border-carbon-700">
              Nenhuma alteração nesta sessão.
            </p>
          ) : reviewBlocks.map((block) => (
            <div key={block.step}
              className="rounded-lg border border-neutral-300 px-3 py-2 dark:border-carbon-700">
              <div className="mb-1 flex items-center justify-between gap-2">
                <h3 className="font-bold">{block.title}</h3>
                <button type="button" disabled={saving}
                  className="inline-flex min-h-10 items-center rounded-lg px-2 text-xs font-bold text-yellow-800 underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-600/60 dark:text-calango dark:focus-visible:ring-calango disabled:opacity-60"
                  onClick={() => goTo(block.step)}>
                  Editar
                </button>
              </div>
              <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
                {block.rows.map((row) => (
                  <div key={row.label}>
                    <dt className="font-bold">{row.label}</dt>
                    <dd>{row.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
          <p className="rounded-lg border border-neutral-300 px-3 py-2 text-xs text-neutral-600 dark:border-carbon-700 dark:text-neutral-300">
            <ShieldCheck size={14} className="mr-1 inline text-yellow-800 dark:text-calango" />
            Finalidade: gestão interna e segurança da equipe. Detalhes em
            Nossa equipe, Privacidade e retenção.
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
            <button type="button" className={btnGhost} disabled={saving}
              onClick={back}>Voltar</button>
          )}
          {step < FORM_STEPS.length - 1 ? (
            <button type="button" className={btnPrimary} disabled={saving}
              onClick={next}>
              {saving ? 'Salvando…' : 'Continuar'}
            </button>
          ) : (
            <button type="button" className={btnPrimary} disabled={saving}
              onClick={() => void save()}>
              {saving
                ? 'Salvando…'
                : member ? 'Salvar cadastro' : 'Cadastrar membro'}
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
    data, mode, currentUser, addRecord, assignRoles, gestaoNucleos, toast,
    checkImportDuplicates,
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

  // Duplicidade sem baixar e-mail nem CPF de ninguém (0048): o
  // servidor devolve só, dos valores do arquivo, quais já existem.
  // Sem a conferência neste ambiente, vale só o que já está em
  // memória e a tela declara a limitação.
  const [serverDuplicates, setServerDuplicates] = useState<{
    emails: Set<string>; cpfs: Set<string>;
  } | null>(null);
  const [duplicatesUnavailable, setDuplicatesUnavailable] = useState(false);
  useEffect(() => {
    if (mode !== 'supabase' || mappedRows.length === 0) {
      setServerDuplicates(null);
      setDuplicatesUnavailable(false);
      return;
    }
    let cancelled = false;
    const emails = mappedRows.map((r) => r.email_autenticacao ?? '')
      .filter(Boolean);
    const cpfs = mappedRows.map((r) => normalizeCpf(r.cpf ?? ''))
      .filter(Boolean);
    void checkImportDuplicates(emails, cpfs).then((found) => {
      if (cancelled) return;
      setServerDuplicates(found);
      setDuplicatesUnavailable(!found);
    });
    return () => { cancelled = true; };
  }, [mode, mappedRows, checkImportDuplicates]);

  const validation = useMemo(() => validateImportRows(mappedRows, {
    existingEmails: new Set([
      ...data.members.map((m) => m.email.toLowerCase()).filter(Boolean),
      ...(serverDuplicates?.emails ?? []),
    ]),
    existingCpfs: new Set([
      ...(data.member_personal_data
        .map((x) => x.cpf).filter(Boolean) as string[]),
      ...(serverDuplicates?.cpfs ?? []),
    ]),
    subsystems: data.subsystems,
    seasons: data.seasons,
    canEditCategory: mode === 'supabase' ? () => true : canEditCategory,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [mappedRows, data, serverDuplicates]);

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
    // Relatório honesto por linha: sucesso só conta com todas as
    // escritas da linha confirmadas. No Supabase a importação só envia
    // convites (não existe perfil ainda): cargo e subsistema nascem na
    // aprovação e categorias depois que a pessoa entrar, então nada
    // disso é gravado nem contado como importado.
    let created = 0;
    let invitedCount = 0;
    const failures: string[] = [];
    const lineNotes: string[] = [];
    try {
      for (const row of importable) {
        const v = row.values;
        const roles = v.cargos.split('|').map((r) => r.trim())
          .filter(Boolean) as RoleSlug[];
        const subByKey = new Map<string, string>();
        for (const sub of data.subsystems) {
          subByKey.set(sub.slug.toLowerCase(), sub.id);
          subByKey.set(sub.name.toLowerCase(), sub.id);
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
          (x) => x.name.toLowerCase() === v.temporada_ingresso.toLowerCase());
        if (mode === 'supabase') {
          const invited = await inviteMember(
            v.email_autenticacao.trim(), v.nome_completo.trim());
          if (!invited.ok) {
            failures.push(`Linha ${row.line}: convite não enviado (${invited.message ?? 'falha no convite'}).`);
            continue;
          }
          invitedCount += 1;
          const notApplied = [
            roles.length ? 'cargo' : null,
            v.nucleo_principal ? 'núcleo principal' : null,
            subsystemIds.length ? 'subsistemas' : null,
            (v.cpf || v.rg || v.telefone || v.email_contato
              || v.data_nascimento || v.tipo_sanguineo || v.alergias_status
              || v.emergencia_nome) ? 'categorias' : null,
            (v.curso || v.competencias || v.data_ingresso
              || v.temporada_ingresso || v.situacao || v.nome_exibicao)
              ? 'dados institucionais' : null,
          ].filter(Boolean);
          lineNotes.push(
            `Linha ${row.line}: convite enviado para ${v.email_autenticacao.trim()}; `
            + 'cargo, subsistema e núcleo principal são definidos na aprovação e categorias '
            + 'depois que a pessoa entrar'
            + (notApplied.length
              ? ` (${notApplied.join(', ')} da planilha não foram gravados).`
              : '.'));
          continue;
        }
        // Demo: mesma hierarquia e trava de ativo sem cargo do
        // formulário, antes de criar qualquer coisa da linha.
        const governanceError = validateRoleGovernance({
          actorId: currentUser?.id ?? null,
          actorRoles: currentUser?.roles ?? [],
          memberId: `importacao-linha-${row.line}`,
          currentRoles: [],
          nextRoles: roles,
          nextStatus: status,
          members: data.members,
          managerRoles: (Object.keys(ROLE_PERMISSIONS) as RoleSlug[])
            .filter((slug) => ROLE_PERMISSIONS[slug].includes('members.manage')),
        });
        if (governanceError) {
          failures.push(`Linha ${row.line}: ${governanceError}`);
          continue;
        }
        const memberId = `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
        const nucleoId = v.nucleo_principal
          ? gestaoNucleos.find((n) => n.name === v.nucleo_principal)?.id
          : undefined;
        if (v.nucleo_principal && !nucleoId) {
          failures.push(`Linha ${row.line}: núcleo principal "${v.nucleo_principal}" não encontrado neste ambiente. Nada da linha foi criado.`);
          continue;
        }
        const ok = await addRecord('members', {
          id: memberId,
          full_name: v.nome_completo.trim(),
          display_name: v.nome_exibicao.trim() || undefined,
          email: v.email_autenticacao.trim().toLowerCase(),
          roles, subsystem_ids: subsystemIds,
          primary_subsystem_id: primaryId,
          primary_nucleo_id: nucleoId,
          nucleo_ids: nucleoId ? [nucleoId] : undefined,
          status,
          course: v.curso.trim() || undefined,
          skills: v.competencias.split('|').map((x) => x.trim()).filter(Boolean),
          entry_date: v.data_ingresso || undefined,
          entry_season_id: season?.id,
        });
        if (!ok) {
          failures.push(`Linha ${row.line}: falha ao criar o membro; nada da linha foi contado como importado.`);
          continue;
        }
        if (nucleoId) {
          const linked = await assignRoles(
            memberId, roles, subsystemIds, primaryId ?? null, nucleoId);
          if (!linked) {
            failures.push(`Linha ${row.line}: membro criado, mas o núcleo principal de Gestão não foi vinculado. Confira a ficha e complete manualmente; a linha não conta como importação completa.`);
            continue;
          }
        }
        // Categorias: cada escrita conferida. Falha aqui é linha
        // parcial declarada, nunca sucesso completo.
        const categoryWrites: { label: string; run: () => Promise<boolean> }[] = [];
        if (v.cpf || v.rg || v.telefone || v.email_contato || v.data_nascimento) {
          categoryWrites.push({
            label: 'dados pessoais',
            run: () => addRecord('member_personal_data', {
              member_id: memberId,
              cpf: v.cpf ? normalizeCpf(v.cpf) : undefined,
              rg: v.rg || undefined, rg_issuer: v.rg_orgao || undefined,
              rg_uf: v.rg_uf.toUpperCase() || undefined,
              phone: v.telefone ? normalizePhoneBR(v.telefone) ?? undefined : undefined,
              contact_email: v.email_contato || undefined,
              birth_date: v.data_nascimento || undefined,
            }),
          });
        }
        if (v.tipo_sanguineo || v.alergias_status) {
          categoryWrites.push({
            label: 'saúde',
            run: () => addRecord('member_health_data', {
              member_id: memberId,
              blood_type: (v.tipo_sanguineo || undefined) as BloodType | undefined,
              allergy_status: (v.alergias_status || undefined) as AllergyStatus | undefined,
              allergy_description: v.alergias_status === 'possui'
                ? v.alergias_descricao : undefined,
            }),
          });
        }
        if (v.emergencia_nome) {
          categoryWrites.push({
            label: 'emergência',
            run: () => addRecord('member_emergency_contacts', {
              member_id: memberId, name: v.emergencia_nome,
              phone: normalizePhoneBR(v.emergencia_telefone) ?? v.emergencia_telefone,
              relationship: v.emergencia_vinculo, is_primary: true, sort_order: 0,
            }),
          });
        }
        const failedCategories: string[] = [];
        for (const write of categoryWrites) {
          if (!await write.run()) failedCategories.push(write.label);
        }
        if (failedCategories.length) {
          failures.push(
            `Linha ${row.line}: membro criado, mas ${failedCategories.join(', ')} `
            + 'não gravou. Confira a ficha e complete manualmente; a linha '
            + 'não conta como importação completa.');
          continue;
        }
        created += 1;
      }
    } finally {
      setImporting(false);
    }
    const skippedDup = validation.filter((r) => r.duplicate).length;
    const skippedErr = validation.filter((r) => r.errors.length).length;
    const successPart = mode === 'supabase'
      ? `${invitedCount} ${invitedCount === 1 ? 'convite enviado' : 'convites enviados'} `
        + '(perfil, cargo, subsistema e núcleo principal só na aprovação)'
      : `${created} ${created === 1 ? 'criado' : 'criados'}`;
    setResult(
      `Importação concluída: ${successPart}, `
      + `${skippedDup} ${skippedDup === 1 ? 'duplicado pulado' : 'duplicados pulados'} `
      + `sem sobrescrever, ${skippedErr} ${skippedErr === 1 ? 'linha com erro pulada' : 'linhas com erro puladas'}.`
      + (lineNotes.length ? ` ${lineNotes.join(' ')}` : '')
      + (failures.length
        ? ` Falhas (${failures.length}): ${failures.join(' ')} `
          + 'O arquivo continua carregado para conferência; corrija e '
          + 'importe de novo só as linhas que faltam (duplicadas são puladas).'
        : ''),
    );
    // Arquivo só sai da tela sem falha: havendo falha, fica para
    // conferência e nova tentativa das linhas que faltam.
    if (!failures.length) {
      setHeaders([]); setRows([]); setMapping({}); setFileName('');
    }
  };

  return (
    <Modal open onClose={onClose} wide title="Importar membros (CSV)">
      <div className="space-y-4 text-sm">
        <p className="text-neutral-600 dark:text-neutral-400">
          {mode === 'supabase'
            ? 'No Supabase a importação só envia convites: ainda não existe '
              + 'perfil, então cargo, subsistema, núcleo principal e categorias da planilha '
              + 'não são gravados. Cargo e subsistema são definidos na '
              + 'aprovação, em Administração; categorias, depois que a '
              + 'pessoa entrar. '
            : 'Sensível só com permissão da categoria. '}
          Duplicidade por e-mail/CPF é pulada, sem sobrescrever. Arquivo{' '}
          <strong>não é retido</strong> no servidor; havendo falha, ele
          continua carregado nesta tela para conferência. XLSX pendente:
          importe CSV.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnGhost}
            onClick={() => downloadCsvText(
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

        {duplicatesUnavailable && (
          <p role="alert" className="rounded-xl border border-amber-500/60 bg-amber-50 px-4 py-3 text-amber-900 dark:bg-amber-950 dark:text-amber-100">
            Conferência de duplicidade no servidor indisponível neste
            ambiente (falta a migration 0048): a prévia só compara com
            o que já está em memória. Confira e-mails repetidos antes
            de importar.
          </p>
        )}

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
                Prévia e validação: {validation.length}{' '}
                {validation.length === 1 ? 'linha' : 'linhas'} ·{' '}
                {importable.length} {importable.length === 1 ? 'pronta' : 'prontas'} ·{' '}
                {validation.filter((r) => r.duplicate).length}{' '}
                {validation.filter((r) => r.duplicate).length === 1 ? 'duplicada' : 'duplicadas'} ·{' '}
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
// Exportação: escopo + seleção de campos. Sensível fora por padrão.
// Com campo sensível: só Capitania ou a própria ficha, leitura pela
// RPC auditada em lote. Sem campo sensível: exportação institucional
// de Capitania e Vice, com log distinguindo as duas no servidor
// (0048). CSV completo; PDF pela impressão do navegador (declarado);
// XLSX pendente (biblioteca pesada).
// ---------------------------------------------------------------------------

export type ExportScope =
  | 'geral' | 'subsistema' | 'ativos' | 'competicao' | 'selecionados' | 'ficha';

export function ExportMembersModal({ scope: initialScope, memberId, selectedIds, onClose }: {
  scope: ExportScope;
  memberId?: string;
  selectedIds?: Set<string>;
  onClose: () => void;
}) {
  const {
    data, currentUser, logSensitiveAccess,
    loadMembersSensitiveForExport, toast, collectionLoadInfo, mode,
  } = useHub();
  const derived = useMemberDerived();
  const [scope, setScope] = useState<ExportScope>(initialScope);
  // Recalculado pelo escopo ATUAL (OR1): abrir pela ficha própria e
  // trocar para geral não libera sensível de terceiros. Na abertura
  // pela ficha própria o seletor fica travado nesse escopo.
  const ownFichaOpening = initialScope === 'ficha'
    && Boolean(memberId) && currentUser?.id === memberId;
  const canExportSensitive = canExportSensitiveForScope({
    hasExportSensitivePermission:
      can(currentUser, 'members.export_sensitive_data'),
    scope, memberId, currentUserId: currentUser?.id,
  });
  const [subsystemId, setSubsystemId] = useState(data.subsystems[0]?.id ?? '');
  const [competitionId, setCompetitionId] = useState(data.competitions[0]?.id ?? '');
  const [fields, setFields] = useState<Set<string>>(new Set(DEFAULT_EXPORT_KEYS));
  const [purpose, setPurpose] = useState('');
  const [exporting, setExporting] = useState(false);

  // Escopo competição (OR3): só participantes da etapa em
  // competition_participants (0045). Quem não vai não entra, nem
  // com campo sensível. Sem participante, vazio declarado.
  const competitionExport = useMemo(
    () => membersForCompetitionExport({
      members: data.members,
      participants: data.competition_participants ?? [],
      competitionId,
    }),
    [data.members, data.competition_participants, competitionId],
  );
  const competition = data.competitions
    .find((c) => c.id === competitionId) ?? null;
  const participantsState =
    collectionLoadInfo.competition_participants?.state;
  const competitionBlocked = scope === 'competicao' && mode === 'supabase'
    && participantsState !== undefined
    && participantsState !== 'carregada';

  const members = useMemo(() => {
    switch (scope) {
      case 'ficha': return data.members.filter((m) => m.id === memberId);
      case 'selecionados':
        return data.members.filter((m) => selectedIds?.has(m.id));
      case 'subsistema':
        return data.members.filter((m) => m.subsystem_ids.includes(subsystemId));
      case 'ativos':
        return data.members.filter((m) => m.status === 'ativo');
      case 'competicao':
        return competitionExport.members;
      default: return data.members;
    }
  }, [scope, data.members, memberId, selectedIds, subsystemId,
    competitionExport]);

  const sensitiveSelected = EXPORT_FIELDS
    .filter((f) => f.sensitive && fields.has(f.key));

  const build = (fresh?: Map<string, MemberSensitiveData>) =>
    buildExport(members, [...fields], {
      subsystems: data.subsystems,
      seasons: data.seasons,
      // Sensível só do mapa recém-lido pela RPC auditada, guardado
      // local nesta exportação. Sem mapa, nenhum valor sensível de
      // terceiro existe em memória para montar arquivo.
      personalOf: (m) => fresh?.get(m.id)?.personal ?? undefined,
      healthOf: (m) => fresh?.get(m.id)?.health ?? undefined,
      emergencyOf: (m) => fresh?.get(m.id)?.emergency ?? [],
      loginEmailOf: (m) => fresh?.get(m.id)?.loginEmail,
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
    if (scope === 'competicao') {
      if (!competition) {
        toast('Escolha a competição da exportação.', 'erro');
        return;
      }
      if (competitionBlocked) {
        toast(participantsState === 'erro'
          ? 'Participantes da competição não puderam ser lidos. Exportação bloqueada para não exportar quem não vai.'
          : 'Participantes da competição em leitura parcial. Exportação bloqueada até a lista estar completa.', 'erro');
        return;
      }
      if (members.length === 0) {
        toast(`Nenhum participante cadastrado em ${competition.name}. Nada foi exportado.`, 'erro');
        return;
      }
    }
    if (members.length === 0) {
      toast('Nenhum registro neste escopo. Nada foi exportado.', 'erro');
      return;
    }
    setExporting(true);
    try {
      // Auditoria com competição e quantidade (OR3), sem valores.
      const purposeText = exportAuditPurpose({
        purpose,
        scope,
        count: members.length,
        sensitiveKeys: sensitiveSelected.map((f) => f.key),
        competition: scope === 'competicao' ? competition : null,
      });
      let fresh: Map<string, MemberSensitiveData> | undefined;
      if (sensitiveSelected.length) {
        // Leitura e log de exportação na mesma transação da RPC:
        // se ela recusa, nenhum arquivo nasce e nenhum log falso fica.
        const loaded = await loadMembersSensitiveForExport(
          members.map((m) => m.id),
          sensitiveCategoriesForExportKeys([...fields]),
          purposeText,
        );
        if (!loaded) return;
        fresh = loaded;
      } else {
        const logged = await logSensitiveAccess({
          targetMemberId: scope === 'ficha' ? memberId : undefined,
          category: 'exportacao',
          action: 'exportacao',
          purpose: purposeText,
          sensitiveExport: false,
        });
        if (!logged) return;
      }
      const { csv, omitted } = build(fresh);
      if (omitted.length) {
        toast(`Campos omitidos por falta de permissão: ${omitted.map((f) => f.label).join(', ')}.`, 'erro');
      }
      run(csv);
      toast(`Exportação registrada e gerada com ${members.length} ${members.length === 1 ? 'registro' : 'registros'}.`);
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
        <p>Finalidade: ${esc(purpose)} · ${members.length} ${members.length === 1 ? 'registro' : 'registros'}</p>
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
              disabled={ownFichaOpening}
              onChange={(e) => {
                const nextScope = e.target.value as ExportScope;
                setScope(nextScope);
                // Escopo novo sem direito a sensível: campo sensível
                // marcado sai da seleção, não fica esperando o erro.
                if (!canExportSensitiveForScope({
                  hasExportSensitivePermission:
                    can(currentUser, 'members.export_sensitive_data'),
                  scope: nextScope, memberId,
                  currentUserId: currentUser?.id,
                })) {
                  setFields((prev) => new Set([...prev].filter(
                    (key) => !EXPORT_FIELDS
                      .find((f) => f.key === key)?.sensitive)));
                }
              }}>
              <option value="geral">Geral (todos)</option>
              <option value="subsistema">Por subsistema</option>
              <option value="ativos">Só ativos</option>
              <option value="competicao">Para competição (participantes da etapa)</option>
              <option value="selecionados" disabled={!selectedIds?.size}>
                Selecionados na tabela ({selectedIds?.size ?? 0})
              </option>
              <option value="ficha" disabled={!memberId}>Ficha individual</option>
            </select>
            {ownFichaOpening && (
              <span className="mt-1 block text-xs text-neutral-600 dark:text-neutral-400">
                Exportação da sua ficha: o escopo fica travado aqui.
                Campo sensível de terceiros é só da Capitania.
              </span>
            )}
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
                Só participantes cadastrados nesta etapa entram.
                Quem não vai não é exportado, nem com campo sensível.
              </span>
              {competitionBlocked ? (
                <span role="alert" className="mt-1 block text-xs font-semibold text-red-700 dark:text-red-300">
                  {participantsState === 'erro'
                    ? 'Participantes não puderam ser lidos. Exportação bloqueada para não exportar quem não vai.'
                    : 'Participantes em leitura parcial. Exportação bloqueada até a lista estar completa.'}
                </span>
              ) : competitionExport.participantCount === 0 ? (
                <span role="status" className="mt-1 block text-xs font-semibold text-amber-800 dark:text-amber-200">
                  Nenhum participante cadastrado nesta competição.
                  Nada será exportado neste escopo.
                </span>
              ) : (
                <span className="mt-1 block text-xs text-neutral-600 dark:text-neutral-400">
                  {competitionExport.members.length} de{' '}
                  {competitionExport.participantCount} participantes
                  com perfil no diretório.
                  {competitionExport.missingProfiles > 0
                    ? ` ${competitionExport.missingProfiles} vínculo(s) sem perfil não entram.`
                    : ''}
                </span>
              )}
            </Field>
          )}
        </div>
        <fieldset>
          <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
            Campos ({members.length} {members.length === 1 ? 'registro' : 'registros'} no escopo)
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
            Nenhum campo sensível por padrão. CSV, ou PDF pela impressão do navegador.
          </p>
        </fieldset>
        <Field label="Finalidade da exportação *">
          <input className={inputCls} value={purpose}
            placeholder="Ex.: inscrição em competição"
            onChange={(e) => setPurpose(e.target.value)} />
          <span className="mt-1 block text-xs text-neutral-600 dark:text-neutral-400">
            Finalidade registrada em auditoria, sem valores.
          </span>
        </Field>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={btnGhost} onClick={onClose}>Cancelar</button>
          <button type="button" className={btnGhost}
            disabled={exporting || members.length === 0 || competitionBlocked}
            onClick={printPdf}>
            <Printer size={15} /> Imprimir / PDF
          </button>
          <button type="button" className={btnPrimary}
            disabled={exporting || members.length === 0 || competitionBlocked}
            onClick={() => void auditAndRun((csv) =>
              downloadCsvText(`calangoverso-membros-${scope}.csv`, csv))}>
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
  const { data, toast, gestaoNucleos, nucleoMembers } = useHub();
  const season = data.seasons.find((s) => s.is_current);
  const primary = member.primary_subsystem_id ?? member.subsystem_ids[0];
  const subsystemName = data.subsystems.find((s) => s.id === primary)?.name
    ?? 'CalangoTec Baja';
  const code = verificationCode(member.id, season?.name ?? '');
  const nucleoPrincipal = nucleosOfMember(member.id, gestaoNucleos, nucleoMembers)
    .find((row) => row.isPrimary);
  const role = [
    memberRoleSummary(member) || 'Membro',
    nucleoPrincipal ? nucleoPrincipal.nucleo.name : '',
  ].filter(Boolean).join(' · ');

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
            <p className="font-title text-[clamp(1.6rem,7.5vw,2.25rem)] leading-[1.02]">
              Calango<span className="text-calango">Tec</span> Baja
            </p>
            <p className="text-xs text-neutral-400">Toda equipe tem uma história. A nossa tem um verso.</p>
          </div>
        </div>
        <div className="flex items-center gap-4 px-5 pb-5">
          <MemberAvatar member={member} size={104} variant="hero" />
          <div className="min-w-0">
            <p className="font-title text-[clamp(1.9rem,8.5vw,2.75rem)] leading-[1.02]">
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
  const { data, currentUser, loadMemberSensitive } = useHub();
  const [memberId, setMemberId] = useState(initial?.id ?? '');
  const [query, setQuery] = useState('');
  const [purpose, setPurpose] = useState('');
  const [revealed, setRevealed] = useState(false);
  // Saúde e emergência do alvo, só neste modal: fechar limpa.
  const [sensitiveData, setSensitiveData] =
    useState<MemberSensitiveData | null>(null);
  const member = data.members.find((m) => m.id === memberId) ?? null;
  const authorized = can(currentUser, 'members.view_health_data')
    && can(currentUser, 'members.view_emergency_contacts');

  const reveal = async () => {
    if (!member) return;
    // Leitura por alvo e categoria pela RPC auditada, com ação de
    // modo emergência e finalidade: o log grava antes de revelar e
    // se a leitura falhar, nenhum cartão vazio aparece.
    const loaded = await loadMemberSensitive(
      member.id, ['saude', 'emergencia'], {
        purpose: purpose.trim(), action: 'modo_emergencia',
      });
    if (loaded) {
      setSensitiveData(loaded);
      setRevealed(true);
    }
  };

  const card = member && revealed && sensitiveData
    ? emergencyCardData(
      member,
      sensitiveData.health ?? undefined,
      sensitiveData.emergency ?? [])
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
                        onClick={() => { setMemberId(m.id); setRevealed(false); setSensitiveData(null); }}>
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
                  onClick={() => { setMemberId(''); setPurpose(''); setRevealed(false); setSensitiveData(null); }}>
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
