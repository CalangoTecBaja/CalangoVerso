'use client';

// Painéis e derivados de Membros (OR7: separado de membros.tsx):
// derivados compartilhados com o perfil, avatar, privacidade/LGPD,
// solicitações do titular e auditoria de exportação.

import { Download, Pencil, RefreshCw, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { exactlyOneAffected } from '@/lib/escritas-seguras';
import { COMPLETENESS_LABELS, DATA_REQUEST_KIND_LABELS, DATA_REQUEST_STATUS_LABELS, DEFAULT_PRIVACY_POLICY, canTransitionDataRequest, computeCompleteness, dataRequestPatch, displayName, exportAuditEntries, initials, isDataRequestOpen, privacyPolicyPending, sortDataRequests, validateDataRequestDecision, validatePrivacyPolicy, type CompletenessDetail, type DataRequestStatus, type MemberDataRequestDetail, type MemberPrivacyPolicy } from '@/lib/members';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { canHierarquia as can, gestaoNucleoPendency, hasAccumulatedRoles, singleRoleOf } from '@/lib/hierarquia';
import { useHub } from '@/lib/store';
import { type Member, type SensitiveAccessLog } from '@/lib/types';
import { btnGhost, btnPrimary, cardCls, Field, inputCls, Modal } from '../ui';
import { CompactEmpty, Pill } from './shared';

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

export function CompletenessPill({ detail }: { detail: CompletenessDetail }) {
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
        <p className="mb-3 rounded-lg border border-amber-500/70 bg-amber-50 dark:bg-amber-950 px-3 py-2 text-sm">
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
