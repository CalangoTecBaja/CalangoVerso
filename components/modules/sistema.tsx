'use client';

import { Download } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { DensityControl, useTheme } from '@/components/preferences';
import { LoadingNotice } from '@/components/brand-loading';
import { TemporadasAdminPanel } from './temporadas-admin';
import { fmtDate, fmtDateTime, fmtMoney } from '@/lib/format';
import { HUBS, tabHref } from '@/lib/nav';
import {
  PENDING_DECISIONS, SCHEMA_MIGRATION, hubStatusSummary, partialTabs,
} from '@/lib/platform-status';
import {
  ASSISTENTE_PREFS_EVENT, DICAS_FREQUENCY_HINTS, DICAS_FREQUENCY_LABELS,
  assistenteStorageKey, launcherState, parseAssistentePrefs,
  readAssistentePrefs,
  writeAssistentePrefs, type AssistentePrefs,
  type AssistentePrefsEventDetail, type DicasFrequency,
} from '@/lib/preferences';
import { grantableRoles, validateMemberArchive } from '@/lib/members';
import {
  canHierarquia as can, canOpenAdministracao, isSystemAdmin,
  memberRoleSummary, needsGestaoNucleo,
} from '@/lib/hierarquia';
import {
  roleChangeRequestStatusLabel, roleChangeSummary,
} from '@/lib/cargo-solicitacoes';
import { ROLE_PERMISSIONS } from '@/lib/permissions';
import { recentActivity } from '@/lib/dashboard';
import {
  MISSING_MEMBER_LOGINS, filterMemberLogins, groupMemberLogins,
  isMissingMemberLoginsRpc, summarizeMemberLogins,
  type MemberLoginGroup, type MemberLoginRow,
} from '@/lib/acessos-equipe';
import {
  filterAccountsByName, hiddenAccounts, isHiddenAccount,
  visibleMembers,
} from '@/lib/conta-oculta';
import type { Permission } from '@/lib/types';
import { downloadCsv } from '@/lib/csv';
import {
  financialTransactionTypeLabel, isIncomeTransaction,
  resolveFinanceDashboard,
} from '@/lib/financeiro';
import type { Collection } from '@/lib/types';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { useHub } from '@/lib/store';
import { ROLE_LABELS, type RoleSlug } from '@/lib/types';
import { tabHeader } from '@/lib/nav';
import {
  btnGhost, btnPrimary, chipCls, ConfirmModal, Field, inputCls, labelCls,
  PageHeader, RestrictedNotice, StatusBadge,
} from '../ui';
import {
  HierarchyNoticeBanner, MemberIdentityPills, NucleosGestaoPanel,
  SystemAdminPanel,
} from './hierarquia-panels';
import { CompactEmpty, IndicatorStrip, Pill, SectionBlock } from './shared';
import { ScopeFencePanel } from './escopo';

export function RelatoriosModule() {
  const {
    data, currentUser, mode, toast, collectionLoadInfo,
  } = useHub();
  if (!can(currentUser, 'reports.view')) {
    return (
      <div>
        <PageHeader title={tabHeader('administracao', 'relatorios').title} />
        <RestrictedNotice what="ver os relatórios da equipe" />
      </div>
    );
  }
  const canSeeFinance = can(currentUser, 'finance.view');
  const exports: {
    label: string; count: number; collection: Collection;
    run: () => void;
  }[] = [
    {
      label: 'Tarefas',
      collection: 'tasks',
      count: data.tasks.length,
      run: () => downloadCsv('calangoverso-tarefas.csv',
        ['titulo', 'status', 'prioridade', 'prazo'],
        data.tasks.map((t) => [t.title, t.status, t.priority, t.due_at ?? ''])),
    },
    {
      // Sem e-mail/documento: exportação de membros com campos e auditoria
      // vive em Equipe › Membros › Exportar (0012).
      label: 'Membros: institucional',
      collection: 'members',
      count: visibleMembers(data.members, currentUser?.id).length,
      run: () => downloadCsv('calangoverso-membros.csv',
        ['nome', 'status', 'cargo'],
        visibleMembers(data.members, currentUser?.id).map((m) => [
          m.display_name ?? m.full_name, m.status, memberRoleSummary(m),
        ])),
    },
    {
      label: 'Movimentações de estoque',
      collection: 'inventory_transactions',
      count: data.inventory_transactions.length,
      run: () => downloadCsv('calangoverso-movimentacoes.csv',
        ['item', 'tipo', 'quantidade', 'saldo_apos', 'data'],
        data.inventory_transactions.map((tx) => [
          data.inventory_items.find((i) => i.id === tx.item_id)?.name
            ?? tx.item_id,
          tx.type, tx.quantity, tx.balance_after, tx.created_at,
        ])),
    },
  ];
  if (canSeeFinance) {
    exports.push({
      label: 'Financeiro',
      collection: 'financial_transactions',
      count: data.financial_transactions.length,
      run: () => downloadCsv('calangoverso-financeiro.csv',
        ['descricao', 'categoria', 'tipo', 'tipo_rotulo', 'sinal',
          'valor', 'status'],
        data.financial_transactions.map((t) => [
          t.description, t.category, t.type,
          financialTransactionTypeLabel(t.type),
          isIncomeTransaction(t.type) ? '+' : '-',
          t.amount, t.status,
        ])),
    });
  }

  // OR6: Relatórios é só exportação. Contadores e tabela por
  // subsistema repetiam Dashboard, Equipe, Projetos e Estoque; os
  // números vivem nas abas donas, aqui ficam os arquivos com a
  // contagem de linhas e o estado parcial ou erro de cada um.
  return (
    <div>
      {/* Linha dinâmica: marca [DEMO] no modo demo (exceção declarada). */}
      <PageHeader {...tabHeader('administracao', 'relatorios')}
        description={mode === 'demo'
          ? 'Exportação dos registros [DEMO] em CSV.'
          : 'Exportação dos registros em CSV. Os números de cada área vivem na aba dona.'} />
      <SectionBlock title="Exportar">
        <div className="flex flex-wrap gap-2">
          {exports.map((e) => {
            const info = collectionLoadInfo[e.collection];
            const partial = info?.state === 'parcial';
            const failed = info?.state === 'erro';
            return (
              <button key={e.label} type="button" className={btnGhost}
                disabled={failed}
                onClick={() => {
                  e.run();
                  toast(partial
                    ? `Exportação parcial gerada: ${e.count} de ${info?.total ?? 'mais'} linhas.`
                    : 'Exportação gerada.');
                }}>
                <Download size={15} aria-hidden /> {e.label} ·{' '}
                {failed
                  ? 'indisponível por falha de leitura'
                  : partial
                    ? `${e.count} de ${info?.total ?? 'mais'} linhas (parcial)`
                    : `${e.count} ${e.count === 1 ? 'linha' : 'linhas'}`}
              </button>
            );
          })}
        </div>
      </SectionBlock>
    </div>
  );
}

/**
 * Assistente num lugar só (onda C): launcher único com Dicas e
 * CalangoGPT, quais dicas mostrar, silêncio e movimento reduzido, por
 * usuário neste navegador. A fonte é lib/preferences.ts (chave
 * unificada com migração das antigas); launcher e mapa leem de lá.
 */
function AssistentePrefsControls({ userId }: { userId: string }) {
  const [prefs, setPrefs] = useState<AssistentePrefs | null>(null);

  useEffect(() => {
    setPrefs(readAssistentePrefs(userId));
    const onEvent = (event: Event) => {
      const detail = (event as CustomEvent<AssistentePrefsEventDetail>).detail;
      if (detail?.userId === userId) setPrefs(detail.prefs);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === assistenteStorageKey(userId)) {
        setPrefs(parseAssistentePrefs(event.newValue));
      }
    };
    window.addEventListener(ASSISTENTE_PREFS_EVENT, onEvent);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(ASSISTENTE_PREFS_EVENT, onEvent);
      window.removeEventListener('storage', onStorage);
    };
  }, [userId]);

  if (!prefs) {
    return (
      <LoadingNotice message="Carregando preferências" />
    );
  }

  const update = (patch: Partial<AssistentePrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    writeAssistentePrefs(userId, next);
  };

  const toggle = (
    key: 'silencio' | 'movimentoReduzido',
    label: string,
    hint?: string,
  ) => (
    <div key={key}>
      <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          className="h-5 w-5 shrink-0 accent-yellow-500"
          checked={prefs[key]}
          onChange={(e) => update({ [key]: e.target.checked })}
        />
        {label}
      </label>
      {hint && (
        <p className="ml-7 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          {hint}
        </p>
      )}
    </div>
  );

  return (
    <div className="space-y-3">
      <p className="break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
        Ocultar não desliga: a conversa completa continua no hub
        CalangoGPT.
      </p>
      <div>
        <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            className="h-5 w-5 shrink-0 accent-yellow-500"
            checked={launcherState(prefs).visible}
            onChange={(e) => update({
              mascoteVisivel: e.target.checked,
              calangoGptVisivel: e.target.checked,
            })}
          />
          Mostrar o assistente (Dicas e CalangoGPT)
        </label>
        {launcherState(prefs).visible
          && (!prefs.mascoteVisivel || !prefs.calangoGptVisivel) && (
          <p className="ml-7 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            {!prefs.mascoteVisivel
              ? 'O modo Dicas está oculto desde antes da integração.'
              : 'O modo Perguntar está oculto desde antes da integração.'}
            {' '}Desligar e religar traz os dois modos de volta.
          </p>
        )}
      </div>
      <div>
        <label htmlFor="assistente-quais-dicas" className={labelCls}>
          Quais dicas mostrar
        </label>
        <select
          id="assistente-quais-dicas"
          className={inputCls}
          value={prefs.quaisDicas}
          disabled={prefs.silencio}
          onChange={(e) => update({ quaisDicas: e.target.value as DicasFrequency })}
        >
          {(Object.keys(DICAS_FREQUENCY_LABELS) as DicasFrequency[]).map((value) => (
            <option key={value} value={value}>{DICAS_FREQUENCY_LABELS[value]}</option>
          ))}
        </select>
        <p className="mt-1 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          {prefs.silencio
            ? 'Em silêncio, nenhuma dica aparece. A escolha acima volta a valer ao sair do silêncio.'
            : DICAS_FREQUENCY_HINTS[prefs.quaisDicas]}
        </p>
      </div>
      {toggle(
        'silencio',
        'Silêncio para os dois',
        'Sem selo, sem dicas e sem sugestões do CalangoGPT. Os botões ficam onde estão e perguntar continua liberado.',
      )}
      {toggle(
        'movimentoReduzido',
        'Movimento reduzido',
        'Vale para o mascote e para o CalangoGPT. O ajuste do sistema operacional continua valendo por cima.',
      )}
      <p className="break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
        Preferência só deste navegador e da sua conta. Nada aqui é
        gravado no servidor nem muda o que outra pessoa vê.
      </p>
    </div>
  );
}

export function ConfiguracoesModule() {
  const { data, currentUser, mode, updateRecord, resetDemo, signOut, toast } = useHub();
  const { dark, toggle } = useTheme();
  const [name, setName] = useState(currentUser?.full_name ?? '');
  const [course, setCourse] = useState(currentUser?.course ?? '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  if (!currentUser) return null;

  const saveProfile = async () => {
    if (!course.trim()) {
      toast('Informe o curso: ele é obrigatório na ficha.', 'erro');
      return;
    }
    if (await updateRecord('members', currentUser.id, { full_name: name, course: course.trim() })) {
      toast('Perfil atualizado.');
    }
  };

  const changePassword = async () => {
    if (mode === 'demo') { toast('Demo não tem senha: a entrada é por perfil fictício.', 'erro'); return; }
    if (password.length < 8) { toast('Use ao menos 8 caracteres.', 'erro'); return; }
    if (password !== confirmPassword) { toast('As senhas não conferem.', 'erro'); return; }
    const { error } = await getSupabaseBrowserClient()!.auth.updateUser({ password });
    if (error) toast(error.message, 'erro');
    else { toast('Senha atualizada.'); setPassword(''); setConfirmPassword(''); }
  };

  const archiveError = validateMemberArchive({
    memberId: currentUser.id,
    members: data.members,
    managerRoles: (Object.keys(ROLE_PERMISSIONS) as RoleSlug[])
      .filter((slug) => ROLE_PERMISSIONS[slug].includes('members.manage')),
  });

  const deactivate = async () => {
    if (archiveError) {
      toast(archiveError, 'erro');
      setConfirmDeactivate(false);
      return;
    }
    const ok = await updateRecord('members', currentUser.id, { status: 'arquivado' });
    if (ok) {
      toast('Conta desativada (arquivada). Histórico preservado.');
      await signOut();
      window.location.href = '/login';
    }
  };

  return (
    <div>
      <PageHeader {...tabHeader('administracao', 'configuracoes')} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <SectionBlock
          title="Perfil"
          subtitle="Nome e curso da sua ficha. Cargo, selo e função aparecem abaixo."
        >
          <div className="space-y-3">
            <Field label="Nome completo">
              <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="E-mail">
              <input className={inputCls} value={currentUser.email} disabled />
            </Field>
            <Field label="Curso *">
              <input className={inputCls} value={course} required
                onChange={(e) => setCourse(e.target.value)} />
            </Field>
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              Para o valor da lista oficial, use Meu cadastro no perfil.
            </p>
            <div className="flex flex-wrap gap-1.5">
              <MemberIdentityPills member={currentUser} />
              {currentUser.subsystem_ids.map((sid) => (
                <Pill key={sid}>{data.subsystems.find((s) => s.id === sid)?.name ?? sid}</Pill>
              ))}
            </div>
            <button type="button" className={btnPrimary} onClick={saveProfile}>Salvar perfil</button>
          </div>
        </SectionBlock>
        <div className="space-y-4">
          <SectionBlock
            title="Tema e preferências"
            subtitle="Neste navegador. Visões do dashboard por usuário, sem servidor."
          >
            <button type="button" className={btnGhost} onClick={toggle}>
              Tema atual: {dark ? 'escuro (padrão)' : 'claro'} (trocar)
            </button>
            <div className="mt-4">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                Densidade
              </p>
              <DensityControl idPrefix="configuracoes-densidade" />
            </div>
          </SectionBlock>
          <SectionBlock
            title="Assistente: Dicas e CalangoGPT"
            subtitle="Presenças, dicas e silêncio, só para você neste navegador."
          >
            <AssistentePrefsControls userId={currentUser.id} />
          </SectionBlock>
          <SectionBlock title="Senha">
            {mode === 'demo' ? (
              <p className="break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                Demo sem senha. Com Supabase, troque aqui; recuperação fica na entrada.
              </p>
            ) : (
              <div className="space-y-3">
                <Field label="Nova senha">
                  <input type="password" autoComplete="new-password" className={inputCls}
                    value={password} onChange={(e) => setPassword(e.target.value)} />
                </Field>
                <Field label="Confirmar nova senha">
                  <input type="password" autoComplete="new-password" className={inputCls}
                    value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
                  {confirmPassword && password !== confirmPassword && (
                    <span className="mt-1 block text-xs font-semibold text-red-700 dark:text-red-300" role="alert">As senhas não conferem.</span>
                  )}
                </Field>
                <button type="button" className={btnPrimary} onClick={changePassword}>Trocar senha</button>
              </div>
            )}
          </SectionBlock>
          <SectionBlock title="Desativar conta" className="border-red-500/40">
            <p className="mb-3 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
              Arquiva o perfil, encerra o acesso e preserva o histórico. A Capitania ou a Vice-capitania pode reativar.
            </p>
            {archiveError && (
              <p role="alert" className="mb-3 break-words rounded-lg border border-red-500/50 bg-red-50 px-3 py-2 text-sm font-semibold leading-relaxed text-red-700 dark:bg-red-950 dark:text-red-300">
                {archiveError} Por isso a desativação está recusada agora.
              </p>
            )}
            {!confirmDeactivate ? (
              <button type="button" className="inline-flex min-h-10 max-w-full items-center justify-center rounded-lg border border-red-500 px-4 py-2 text-center text-sm font-bold leading-snug text-red-600 dark:text-red-400"
                onClick={() => setConfirmDeactivate(true)}>
                Desativar minha conta
              </button>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button type="button" className="inline-flex min-h-10 max-w-full items-center justify-center rounded-lg bg-red-600 px-4 py-2 text-center text-sm font-bold leading-snug text-white" onClick={deactivate}>
                  Confirmar desativação
                </button>
                <button type="button" className={btnGhost} onClick={() => setConfirmDeactivate(false)}>Cancelar</button>
              </div>
            )}
          </SectionBlock>
          {mode === 'demo' && (
            <SectionBlock title="Demonstração">
              <p className="mb-3 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                Restaura os dados fictícios [DEMO] originais neste navegador.
              </p>
              <button type="button" className={btnGhost} onClick={resetDemo}>Restaurar dados demo</button>
            </SectionBlock>
          )}
        </div>
      </div>
    </div>
  );
}

// Fila de solicitações de cargo (0037): só administrador autoriza ou
// recusa, nunca a própria solicitação nem solicitação sobre si mesmo.
// Quem tem autoridade direta H2 continua concedendo na ficha; esta
// fila é o caminho de quem não tem.
function RoleChangeRequestsPanel() {
  const {
    data, currentUser, roleChangeRequests, roleChangeRequestsAvailable,
    roleChangeRequestsNotice, decideRoleChangeRequest, gestaoNucleos,
  } = useHub();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [deciding, setDeciding] = useState<string | null>(null);
  const pending = roleChangeRequests.filter((r) => r.status === 'pendente');
  const decided = roleChangeRequests
    .filter((r) => r.status !== 'pendente').slice(0, 10);
  const nameOf = (id: string) => data.members.find((m) => m.id === id)
    ?.full_name ?? 'Pessoa não encontrada';
  const subsystemNames = (ids: string[] | null) => ids === null
    ? 'mantém os subsistemas atuais'
    : ids.map((id) => data.subsystems.find((s) => s.id === id)?.name ?? id)
      .join(', ') || 'sem subsistema';
  const decide = async (id: string, approve: boolean) => {
    setDeciding(id);
    try {
      await decideRoleChangeRequest(id, approve, notes[id] ?? '');
    } finally {
      setDeciding(null);
    }
  };
  return (
    <SectionBlock
      id="solicitacoes-cargo"
      title={`Solicitações de cargo (${pending.length})`}
      subtitle="Quem não tem autoridade direta solicita e aguarda um administrador autorizar. Recusa exige nota."
      className={pending.length ? 'border-calango/60' : ''}
    >
      {!roleChangeRequestsAvailable && roleChangeRequestsNotice ? (
        <p role="status" className="text-sm leading-relaxed">
          {roleChangeRequestsNotice}
        </p>
      ) : pending.length === 0 ? (
        <CompactEmpty title="Nenhuma solicitação de cargo pendente" />
      ) : (
        <ul className="grid items-start gap-3 text-sm xl:grid-cols-2">
          {pending.map((request) => {
            const own = request.requested_by === currentUser?.id
              || request.member_id === currentUser?.id;
            return (
              <li key={request.id}
                className="min-w-0 rounded-xl border border-neutral-200 p-3 dark:border-carbon-700">
                <p className="break-words leading-snug">
                  <strong>{nameOf(request.member_id)}</strong>
                  {' · '}
                  {roleChangeSummary(
                    request.current_role_slugs,
                    request.requested_role_slugs).text}
                </p>
                <p className="mt-1 break-words leading-relaxed text-neutral-600 dark:text-neutral-400">
                  Pedido de {nameOf(request.requested_by)} em{' '}
                  {fmtDateTime(request.created_at)}. Subsistemas:{' '}
                  {subsystemNames(request.requested_subsystem_ids)}.
                  {request.requested_nucleo_id
                    ? ` Núcleo de Gestão: ${gestaoNucleos.find(
                      (n) => n.id === request.requested_nucleo_id)?.name
                      ?? request.requested_nucleo_id}.`
                    : ''}
                </p>
                <p className="mt-1 break-words leading-relaxed">
                  Justificativa: {request.justification}
                </p>
                {own ? (
                  <p className="mt-2 break-words leading-relaxed text-neutral-600 dark:text-neutral-400">
                    Você não decide a própria solicitação nem solicitação
                    sobre você. Edite o cargo diretamente na ficha ou outro
                    administrador decide.
                  </p>
                ) : (
                  <>
                    <div className="mt-2">
                      <Field label="Nota da decisão">
                        <textarea className={inputCls} rows={2}
                          value={notes[request.id] ?? ''}
                          placeholder="Obrigatória na recusa, opcional na aprovação."
                          onChange={(e) => setNotes({
                            ...notes, [request.id]: e.target.value,
                          })} />
                      </Field>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" className={btnPrimary}
                        disabled={deciding === request.id}
                        onClick={() => void decide(request.id, true)}>
                        Autorizar e aplicar
                      </button>
                      <button type="button" className={btnGhost}
                        disabled={deciding === request.id
                          || !(notes[request.id] ?? '').trim()}
                        onClick={() => void decide(request.id, false)}>
                        Recusar com nota
                      </button>
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {decided.length > 0 && (
        <details className="mt-4">
          <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
            Decisões recentes ({decided.length})
          </summary>
          <ul className="mt-2 space-y-1.5 text-sm">
            {decided.map((request) => (
              <li key={request.id} className="break-words leading-relaxed">
                <strong>{nameOf(request.member_id)}</strong>
                {' · '}
                {roleChangeRequestStatusLabel(request.status)}
                {' · '}
                {roleChangeSummary(
                  request.current_role_slugs,
                  request.requested_role_slugs).text}
                {request.decided_by
                  ? ` Decisão de ${nameOf(request.decided_by)}.`
                  : ''}
                {request.decision_note
                  ? ` Nota: ${request.decision_note}`
                  : ''}
              </li>
            ))}
          </ul>
        </details>
      )}
    </SectionBlock>
  );
}


// Atividade recente (movida do Dashboard do Início a pedido de
// Marcelo, 2026-12-30): mesmo bloco, mesma derivação pura de
// lib/dashboard.ts, por permissão de quem abre e sem dado sensível.
// Só existe aqui, sem duplicar no Início.
function AtividadeRecentePanel() {
  const { data, currentUser } = useHub();
  if (!currentUser) return null;
  const items = recentActivity({
    data,
    user: currentUser,
    has: (permission: Permission) => can(currentUser, permission),
  });
  return (
    <SectionBlock
      id="atividade-recente"
      title="Atividade recente"
      subtitle="Só registros que você já pode abrir; sem dado sensível."
      className="mt-4"
    >
      {items.length === 0 ? (
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          Nenhuma atividade registrada ainda.
        </p>
      ) : (
        <ul className="density-list">
          {items.map((item) => (
            <li key={item.id}
              className="flex items-start justify-between gap-3 text-sm">
              <span className="min-w-0">
                <Pill>{item.kind}</Pill>{' '}
                <Link href={item.href}
                  className="font-medium hover:text-yellow-800 hover:underline dark:hover:text-calango">
                  {item.title}
                </Link>
                {item.detail && (
                  <span
                    className="block truncate text-xs text-neutral-600 dark:text-neutral-400"
                    title={item.detail}
                  >
                    {item.detail}
                  </span>
                )}
              </span>
              <span className="shrink-0 text-xs text-neutral-600 dark:text-neutral-400">
                {fmtDateTime(item.at)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </SectionBlock>
  );
}

// Acessos da equipe (0083, pedido de Marcelo ao enviar o link para
// a equipe): quem já fez login, quem entrou mas falta trocar a
// senha inicial e quem nunca entrou, com o último acesso de cada
// um. A fonte é a RPC admin_member_logins, restrita a quem abre a
// Administração; a resposta não traz e-mail nem dado sensível.
// Conta arquivada fica fora, cadastro aguardando aprovação entra
// marcado. No demo não há login real e nada é inventado.
function AcessosEquipePanel({ className = '' }: { className?: string }) {
  const { mode, currentUser } = useHub();
  const [rows, setRows] = useState<MemberLoginRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<MemberLoginGroup | 'todos'>('todos');
  const [showEntered, setShowEntered] = useState(false);

  const load = async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError('Cliente Supabase indisponível neste ambiente.');
      return;
    }
    setLoading(true);
    const { data, error: rpcError } = await supabase
      .rpc('admin_member_logins');
    setLoading(false);
    if (rpcError) {
      setRows(null);
      setError(isMissingMemberLoginsRpc(rpcError.message)
        ? MISSING_MEMBER_LOGINS
        : `Não foi possível ler os acessos: ${rpcError.message}`);
      return;
    }
    setError(null);
    setRows((data ?? []) as MemberLoginRow[]);
  };

  useEffect(() => {
    if (mode === 'supabase') void load();
    // Só na abertura da aba; atualizar é pelo botão do bloco.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  if (!currentUser) return null;
  const summary = rows ? summarizeMemberLogins(rows) : null;
  const visible = rows ? filterMemberLogins(rows, query) : [];
  const groups = groupMemberLogins(visible)
    .filter((g) => filter === 'todos' || g.group === filter);
  const searching = query.trim() !== '';
  const chips: { value: MemberLoginGroup | 'todos'; label: string }[] = [
    { value: 'todos', label: `Todos (${summary?.total ?? 0})` },
    { value: 'nunca_entrou', label: `Nunca entrou (${summary?.nuncaEntrou ?? 0})` },
    { value: 'falta_trocar_senha', label: `Falta trocar a senha (${summary?.faltaTrocarSenha ?? 0})` },
    { value: 'ja_entrou', label: `Já entrou (${summary?.jaEntrou ?? 0})` },
  ];

  return (
    <SectionBlock
      id="acessos-equipe"
      title="Acessos da equipe"
      subtitle={summary
        ? `${summary.jaEntrou} de ${summary.total} já entraram`
          + (summary.faltaTrocarSenha
            ? `, ${summary.faltaTrocarSenha} entraram e falta trocar a senha inicial`
            : '')
          + (summary.aguardandoAprovacao
            ? `, ${summary.aguardandoAprovacao} aguardando aprovação`
            : '')
          + '. Último login do provedor de autenticação, sem e-mail nem dado sensível.'
        : 'Quem já fez login, quem falta concluir o primeiro acesso e quem nunca entrou.'}
      className={className}
      action={mode === 'supabase' ? (
        <button type="button" className={btnGhost} disabled={loading}
          onClick={() => void load()}>
          {loading ? 'Atualizando…' : 'Atualizar'}
        </button>
      ) : undefined}
    >
      {mode === 'demo' ? (
        <p className="break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
          Demo sem login real: a entrada é por perfil fictício, então
          não há último acesso para mostrar aqui.
        </p>
      ) : error ? (
        <p role="alert" className="break-words text-sm leading-relaxed">
          {error}
        </p>
      ) : rows === null ? (
        <LoadingNotice message="Carregando acessos da equipe" />
      ) : rows.length === 0 ? (
        <CompactEmpty title="Nenhuma conta ativa ou aguardando aprovação" />
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="min-w-52 flex-1">
              <label htmlFor="acessos-busca" className="sr-only">
                Buscar pessoa pelo nome
              </label>
              <input id="acessos-busca" className={inputCls} value={query}
                aria-label="Buscar pessoa pelo nome"
                placeholder="Buscar pelo nome"
                onChange={(e) => setQuery(e.target.value)} />
            </div>
            {chips.map((chip) => (
              <button key={chip.value} type="button"
                aria-pressed={filter === chip.value}
                className={chipCls(filter === chip.value)}
                onClick={() => setFilter(chip.value)}>
                {chip.label}
              </button>
            ))}
          </div>
          {visible.length === 0 ? (
            <CompactEmpty title="Ninguém encontrado para a busca" />
          ) : (
            <div className="space-y-4">
              {groups.filter((g) => g.rows.length > 0).map((g) => {
                const collapsed = g.group === 'ja_entrou'
                  && filter === 'todos' && !searching && !showEntered;
                return (
                  <div key={g.group}>
                    <div className="mb-1.5 flex flex-wrap items-center gap-2">
                      <h3 className="text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                        {g.label} ({g.rows.length})
                      </h3>
                      {g.group === 'ja_entrou' && filter === 'todos'
                        && !searching && (
                        <button type="button" className={btnGhost}
                          aria-expanded={showEntered}
                          onClick={() => setShowEntered(!showEntered)}>
                          {showEntered ? 'Ocultar' : 'Mostrar'}
                        </button>
                      )}
                    </div>
                    {!collapsed && (
                      <ul className="density-list">
                        {g.rows.map((row) => (
                          <li key={row.member_id}
                            className="flex items-start justify-between gap-3 text-sm">
                            <span className="min-w-0">
                              {row.account_state === 'ativo' ? (
                                <Link href={`/equipe/membros/${row.member_id}`}
                                  className="font-medium hover:text-yellow-800 hover:underline dark:hover:text-calango">
                                  {row.name}
                                </Link>
                              ) : (
                                <span className="font-medium">{row.name}</span>
                              )}{' '}
                              {row.account_state === 'aguardando_aprovacao' && (
                                <Pill tone="yellow">aguardando aprovação</Pill>
                              )}
                              {row.is_hidden && (
                                <Pill tone="neutral">conta oculta</Pill>
                              )}
                              {row.must_change_password
                                && row.last_sign_in_at && (
                                <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                                  Falta trocar a senha inicial para usar o sistema.
                                </span>
                              )}
                              {row.must_change_password
                                && !row.last_sign_in_at && (
                                <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                                  Conta criada por administrador, senha inicial ainda não usada.
                                </span>
                              )}
                            </span>
                            <span className="shrink-0 text-xs text-neutral-600 dark:text-neutral-400">
                              {row.last_sign_in_at
                                ? `último login ${fmtDateTime(row.last_sign_in_at)}`
                                : 'nunca entrou'}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </SectionBlock>
  );
}

// Contas ocultas (0084, pedido de Marcelo em 2026-12-31): a
// Administração pode ocultar uma conta das listas da equipe. A
// pessoa continua acessando normalmente, com cargo e dados intactos;
// ela some de Equipe, cards, tabela, organograma, busca e demais
// listas para os outros. Este bloco é onde a Administração continua
// vendo a conta oculta, para mostrar de novo quando quiser. Registros
// já ligados à pessoa, como tarefas e histórico, continuam existindo.
function ContasOcultasPanel({ className = '' }: { className?: string }) {
  const { data, currentUser, setMemberHidden } = useHub();
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmHide, setConfirmHide] = useState<
    { id: string; label: string } | null>(null);

  if (!currentUser) return null;
  const active = data.members.filter((m) => m.status === 'ativo');
  const hidden = hiddenAccounts(active);
  const found = filterAccountsByName(active, query)
    .sort((a, b) => Number(isHiddenAccount(b)) - Number(isHiddenAccount(a))
      || (a.display_name?.trim() || a.full_name)
        .localeCompare(b.display_name?.trim() || b.full_name, 'pt-BR'));

  const toggle = async (memberId: string, hide: boolean) => {
    setBusyId(memberId);
    try {
      return await setMemberHidden(memberId, hide);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <SectionBlock
      id="contas-ocultas"
      title={`Contas ocultas (${hidden.length})`}
      subtitle="Conta oculta some de Equipe, cards, tabela, organograma, busca e demais listas para os outros, mas continua acessando normalmente, com cargo e dados intactos. Só este bloco, na Administração, continua vendo a conta oculta para mostrar de novo."
      className={className}
    >
      <ConfirmModal
        open={confirmHide !== null}
        title="Ocultar esta conta?"
        body={confirmHide
          ? `${confirmHide.label} some das listas da equipe para os outros, mas continua acessando normalmente, com cargo e dados intactos. A Administração continua vendo aqui, neste bloco, para mostrar de novo.`
          : ''}
        confirmLabel="Ocultar conta"
        danger={false}
        busyLabel="Ocultando…"
        onClose={() => setConfirmHide(null)}
        onConfirm={async () => {
          if (!confirmHide) return false;
          return toggle(confirmHide.id, true);
        }}
      />
      <div className="mb-3 min-w-52">
        <label htmlFor="contas-ocultas-busca" className="sr-only">
          Buscar conta pelo nome
        </label>
        <input id="contas-ocultas-busca" className={inputCls} value={query}
          aria-label="Buscar conta pelo nome"
          placeholder="Buscar pelo nome"
          onChange={(e) => setQuery(e.target.value)} />
      </div>
      {found.length === 0 ? (
        <CompactEmpty title="Nenhuma conta ativa encontrada" />
      ) : (
        <ul className="density-list">
          {found.map((member) => {
            const isHidden = isHiddenAccount(member);
            const label = member.display_name?.trim() || member.full_name;
            return (
              <li key={member.id}
                className="flex items-start justify-between gap-3 text-sm">
                <span className="min-w-0">
                  <Link href={`/equipe/membros/${member.id}`}
                    className="font-medium hover:text-yellow-800 hover:underline dark:hover:text-calango">
                    {label}
                  </Link>{' '}
                  {isHidden && <Pill tone="neutral">conta oculta</Pill>}
                  {member.id === currentUser.id && (
                    <span className="text-xs text-neutral-600 dark:text-neutral-400">
                      {' '}você
                    </span>
                  )}
                  <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                    {memberRoleSummary(member)}
                    {isHidden
                      ? '. Fora das listas da equipe para os outros.'
                      : '. Visível nas listas da equipe.'}
                  </span>
                </span>
                <button type="button" className={btnGhost}
                  disabled={busyId === member.id}
                  onClick={() => {
                    if (isHidden) void toggle(member.id, false);
                    else setConfirmHide({ id: member.id, label });
                  }}>
                  {busyId === member.id
                    ? 'Gravando…'
                    : isHidden ? 'Mostrar de novo' : 'Ocultar'}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </SectionBlock>
  );
}


export function AdministracaoModule() {
  const {
    data, currentUser, mode, addRecord, toast,
    pendingRegistrations, approveRegistration, rejectRegistration,
    gestaoNucleos, systemAdminIds, scopeFence, roleChangeRequests,
    refreshCollections,
  } = useHub();
  // A fila é relida ao abrir a Administração: contagem do Início e
  // daqui leem a mesma fonte (lib/cadastros-pendentes.ts), e abrir
  // esta aba nunca mostra fila velha de antes de uma aprovação.
  useEffect(() => {
    if (mode === 'supabase') {
      void refreshCollections(['pending_registrations']);
    }
    // Só na abertura da aba; refreshCollections é estável no store.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);
  const approvalRoles = grantableRoles(
    currentUser?.roles ?? [], Object.keys(ROLE_LABELS) as RoleSlug[]);
  const [approval, setApproval] = useState<Record<string, { role: RoleSlug; subsystemId: string; nucleoId: string }>>({});
  const [deciding, setDeciding] = useState<string | null>(null);
  const [confirmReject, setConfirmReject] = useState<
    { id: string; label: string } | null>(null);
  // Aba do comando ou do selo, com seções separadas: aprovação e
  // cargos são de Capitania e Vice-capitania (members.approve);
  // status, configuração e logs são do selo técnico (admin.access).
  const isCommandUser = can(currentUser, 'members.approve');
  const isSeloUser = can(currentUser, 'admin.access')
    || isSystemAdmin(currentUser);
  if (!canOpenAdministracao(currentUser)) {
    return (
      <div>
        <PageHeader title={tabHeader('administracao', 'administracao').title} />
        <RestrictedNotice what="acessar a administração" />
        <p className="mt-3 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
          Aprovação de cadastro é da Capitania e da Vice-capitania.
          Solicitação de cargo é autorizada por um administrador.
          Status, configuração e logs são do selo técnico.
        </p>
      </div>
    );
  }
  // Modo real: fila de cadastros sem perfil (pending_registrations).
  // Demo: mantém a contagem antiga de membros pendentes do seed.
  // A fila só existe para o comando: selo sozinho não vê cadastro.
  const pending = !isCommandUser
    ? []
    : mode === 'supabase'
      ? pendingRegistrations
      : data.members.filter((m) => m.status === 'pendente')
          .map((m) => ({ id: m.id, full_name: m.full_name, email: m.email, created_at: '' }));

  const scrollToBlock = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div>
      {/* Linha dinâmica de estado por poder (exceção declarada). */}
      <PageHeader
        {...tabHeader('administracao', 'administracao')}
        description={isCommandUser && isSeloUser
          ? 'Você tem comando e selo técnico: as seções de cada poder ficam separadas abaixo.'
          : isCommandUser
            ? 'Comando da equipe: aprovação, cargos, temporadas e núcleos.'
            : 'Selo técnico: autorizar solicitação de cargo, status, configuração e logs.'}
      />
      <HierarchyNoticeBanner />
      <ConfirmModal
        open={confirmReject !== null}
        title="Recusar cadastro?"
        body={confirmReject
          ? `Recusar o cadastro de ${confirmReject.label}? Nenhum perfil será criado.`
          : ''}
        confirmLabel="Recusar cadastro"
        busyLabel="Recusando…"
        onClose={() => setConfirmReject(null)}
        onConfirm={async () => {
          if (!confirmReject) return false;
          setDeciding(confirmReject.id);
          try {
            await rejectRegistration(confirmReject.id);
            return true;
          } finally {
            setDeciding(null);
          }
        }}
      />
      <IndicatorStrip
        label="Administração em números"
        items={[
          ...(isCommandUser ? [{
            label: 'Cadastros pendentes', value: pending.length,
            tone: pending.length ? 'yellow' as const : 'green' as const,
            onClick: () => scrollToBlock('cadastros-pendentes'),
          }] : []),
          ...(isSeloUser ? [{
            label: 'Solicitações de cargo',
            value: roleChangeRequests.filter(
              (r) => r.status === 'pendente').length,
            tone: roleChangeRequests.some((r) => r.status === 'pendente')
              ? 'yellow' as const : 'green' as const,
            onClick: () => scrollToBlock('solicitacoes-cargo'),
          }] : []),
          ...(isCommandUser ? [{
            label: 'Avisos de cerca',
            value: scopeFence.available ? scopeFence.warnings.length : 'sem cerca',
            hint: scopeFence.available
              ? scopeFence.mode === 'trava'
                ? 'Trava dura ativa'
                : 'Modo aviso com registro'
              : 'Cerca ainda não ativa neste ambiente',
            tone: scopeFence.available && scopeFence.warnings.length
              ? 'yellow' as const : 'neutral' as const,
            onClick: () => scrollToBlock('cerca-escopo'),
          }] : []),
        ]}
      />

      {isCommandUser && (
        <SectionBlock
          id="cadastros-pendentes"
          title={`Cadastros pendentes (${pending.length})`}
          subtitle={mode === 'supabase'
            ? 'Conta só cadastro sem perfil aguardando aprovação, a mesma contagem do Início. Perfil só após aprovação, com um cargo, subsistema e núcleo de Gestão quando exigido. Ao aprovar, a pessoa recebe notificação interna para completar a ficha no perfil.'
            : 'Perfil só após aprovação, com um cargo, subsistema e núcleo de Gestão quando exigido.'}
          className={pending.length ? 'border-calango/60' : ''}
        >
          <p className="mb-3 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            Convidar é em <a href="/equipe?aba=membros" className="font-semibold text-yellow-800 hover:underline dark:text-calango">Equipe, Membros</a>,
            só nome e e-mail. Quem aceita entra nesta fila.
            {approvalRoles.length < Object.keys(ROLE_LABELS).length
              ? ' Capitania, Vice-capitania e Orientador só a Capitania concede: cargos fora da sua hierarquia não aparecem.'
              : ''}
          </p>
          {pending.length === 0 ? (
            <CompactEmpty title="Ninguém aguardando aprovação" />
          ) : (
            <ul className="grid items-start gap-3 text-sm xl:grid-cols-2">
              {pending.map((m) => {
                const choice = approval[m.id]
                  ?? { role: 'trainee' as RoleSlug, subsystemId: '', nucleoId: '' };
                const needsNucleo = needsGestaoNucleo(
                  choice.role,
                  choice.subsystemId ? [choice.subsystemId] : [],
                  data.subsystems);
                return (
                  <li key={m.id} className="min-w-0 rounded-xl border border-neutral-200 p-3 dark:border-carbon-700">
                    <p className="break-words leading-snug"><strong>{m.full_name || 'Sem nome'}</strong>{' '}
                      <span className="break-all text-neutral-600 dark:text-neutral-400">{m.email}</span></p>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      <Field label="Cargo">
                        <select className={inputCls} value={choice.role}
                          onChange={(e) => setApproval({ ...approval, [m.id]: { ...choice, role: e.target.value as RoleSlug } })}>
                          {approvalRoles.map((slug) => (
                            <option key={slug} value={slug}>{ROLE_LABELS[slug]}</option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Subsistema">
                        <select className={inputCls} value={choice.subsystemId}
                          onChange={(e) => setApproval({ ...approval, [m.id]: { ...choice, subsystemId: e.target.value } })}>
                          <option value="">Sem subsistema</option>
                          {data.subsystems.map((sub) => (
                            <option key={sub.id} value={sub.id}>{sub.name}</option>
                          ))}
                        </select>
                      </Field>
                      {needsNucleo && (
                        <Field label="Núcleo de Gestão *">
                          <select className={inputCls} value={choice.nucleoId}
                            onChange={(e) => setApproval({ ...approval, [m.id]: { ...choice, nucleoId: e.target.value } })}>
                            <option value="">Selecione um dos seis núcleos</option>
                            {gestaoNucleos
                              .filter((nucleo) => nucleo.is_active !== false)
                              .map((nucleo) => (
                                <option key={nucleo.id} value={nucleo.id}>
                                  {nucleo.name}
                                </option>
                              ))}
                          </select>
                          <span className="mt-1 block text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                            Obrigatório para quem entra em Gestão sem ser
                            Gerente, Capitania ou Vice-capitania.
                            {gestaoNucleos.length === 0
                              ? ' Os seis núcleos ainda não estão disponíveis neste ambiente: falta aplicar as migrations da hierarquia e a 0038.'
                              : ''}
                          </span>
                        </Field>
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" className={btnPrimary}
                        disabled={deciding === m.id
                          || (needsNucleo && !choice.nucleoId)}
                        onClick={async () => {
                          setDeciding(m.id);
                          const approved = await approveRegistration(
                            m.id, choice.role, choice.subsystemId || null,
                            needsNucleo ? choice.nucleoId : null,
                          );
                          if (approved && can(currentUser, 'announcements.manage')) {
                            const notified = await addRecord('notifications', {
                              title: 'Cadastro aprovado. Complete sua ficha de membro',
                              body: 'Seu perfil foi criado. Abra seu perfil e complete curso, documentos, saúde, telefone e contato de emergência.',
                              href: `/equipe/membros/${m.id}`,
                              user_id: m.id,
                              is_read: false,
                            });
                            if (!notified) {
                              toast('Perfil criado, mas a notificação interna não foi gravada. Avise a pessoa para completar a ficha no perfil.', 'erro');
                            }
                          }
                          setDeciding(null);
                        }}>
                        Aprovar e criar perfil
                      </button>
                      <button type="button" className={btnGhost} disabled={deciding === m.id}
                        onClick={() => setConfirmReject({
                          id: m.id, label: m.full_name || m.email || m.id,
                        })}>
                        Recusar
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionBlock>
      )}

      <AcessosEquipePanel className={isCommandUser ? 'mt-4' : ''} />

      <ContasOcultasPanel className="mt-4" />

      {isSeloUser && (
        <div className="mt-4">
          <RoleChangeRequestsPanel />
        </div>
      )}

      {/* Estrutura: selo e núcleos lado a lado. Convite e status
          viraram linha de ligação: eram blocos inteiros apontando
          para outra aba. */}
      <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
        <SystemAdminPanel />
        <NucleosGestaoPanel />
      </div>

      {(isCommandUser || isSeloUser) && (
        <div className="mt-4">
          <TemporadasAdminPanel />
        </div>
      )}

      {isSeloUser && (
        <p className="mt-4 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          {mode === 'demo'
            ? 'Sem Supabase: demo [DEMO], sem login real. '
            : 'Supabase conectado, permissões por RLS e server actions. '}
          Ambiente, esquema e serviços na aba{' '}
          <a href="/administracao?aba=status" className="font-semibold text-yellow-800 hover:underline dark:text-calango">Status</a>.
          Logs de acesso a dado sensível em Equipe, Membros, com
          categoria e finalidade, nunca o valor.
        </p>
      )}

      {isCommandUser && (
        <div className="mt-4">
          <ScopeFencePanel />
        </div>
      )}

      <AtividadeRecentePanel />

      <SectionBlock
        id="matriz-cargos"
        title="Matriz de cargos e permissões"
        subtitle="Sete cargos. Administrador é selo técnico e Piloto é função, somados ao cargo."
        className="mt-4"
      >
        <details>
          <summary className="cursor-pointer text-sm font-semibold">
            Ver a matriz completa
          </summary>
          <p className="mb-3 mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            Mesma matriz semeada no banco, aplicada por RLS. O selo
            deriva admin.access de system_admins e a função Piloto
            libera a própria ficha, sem entrar na matriz de cargos.
          </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead>
              <tr className="border-b border-neutral-200 text-[11px] uppercase tracking-widest text-neutral-600 dark:border-carbon-700 dark:text-neutral-400">
                <th scope="col" className="min-w-32 break-words py-2 pr-4 leading-snug">Cargo</th>
                <th scope="col" className="break-words py-2 pr-4 leading-snug">Permissões</th>
                <th scope="col" className="min-w-40 break-words py-2 leading-snug">Destaques</th>
              </tr>
            </thead>
            <tbody>
              {(Object.keys(ROLE_LABELS) as RoleSlug[]).map((role) => {
                const perms = ROLE_PERMISSIONS[role];
                const highlights = [
                  perms.includes('members.approve') ? 'aprova cadastro e cargo' : null,
                  perms.includes('finance.view') ? 'financeiro' : null,
                  perms.includes('drivers.view') ? 'lista de pilotos' : null,
                  perms.includes('members.manage') ? 'gerencia membros' : null,
                  perms.includes('inventory.adjust') ? 'ajuste de estoque' : null,
                  perms.includes('announcements.manage') ? 'publica comunicado' : null,
                ].filter(Boolean).join(', ') || 'consulta e aprendizagem';
                return (
                  <tr key={role} className="border-b border-neutral-100 last:border-0 dark:border-carbon-800">
                    <td className="min-w-32 break-words py-2.5 pr-4 font-semibold leading-snug">{ROLE_LABELS[role]}</td>
                    <td className="py-2.5 pr-4">{perms.length}</td>
                    <td className="min-w-40 break-words py-2.5 leading-snug text-neutral-600 dark:text-neutral-400">{highlights}</td>
                  </tr>
                );
              })}
              <tr className="border-b border-neutral-100 last:border-0 dark:border-carbon-800">
                <td className="min-w-32 break-words py-2.5 pr-4 font-semibold leading-snug">Administrador · selo técnico</td>
                <td className="py-2.5 pr-4">selo</td>
                <td className="min-w-40 break-words py-2.5 leading-snug text-neutral-600 dark:text-neutral-400">
                  edita cargo direto, autoriza solicitação de cargo, status e logs; sem dado sensível
                </td>
              </tr>
              <tr className="border-b border-neutral-100 last:border-0 dark:border-carbon-800">
                <td className="min-w-32 break-words py-2.5 pr-4 font-semibold leading-snug">Piloto · função</td>
                <td className="py-2.5 pr-4">função</td>
                <td className="min-w-40 break-words py-2.5 leading-snug text-neutral-600 dark:text-neutral-400">
                  própria ficha de piloto, somada ao cargo da pessoa
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        </details>
      </SectionBlock>
    </div>
  );
}


// ---------------------------------------------------------------------------
// Status da Plataforma: estado real para admin.access, sem segredos.
// Revisado em 2026-12-25 contra a realidade: status das abas vem de
// lib/nav.ts (parcial só o hub CalangoGPT, sem provedor da equipe), o
// ambiente de mode/loadError, o CalangoGPT de /api/cali/status e o Modelo
// CAD da linha atual de cad_models. O que o navegador não verifica
// (SMTP, backup) entra como pendência conhecida declarada, nunca como
// estado inventado. Histórico vive no CHANGELOG, não duplicado aqui.
// ---------------------------------------------------------------------------

type CaliStatusState =
  | { state: 'carregando' }
  | { state: 'erro'; message: string }
  | {
      state: 'ok';
      mode: 'local' | 'provedor';
      provider?: string;
      model?: string;
      externalSearchConfigured: boolean;
      embeddingsConfigured: boolean;
    };

type CadStatusState =
  | { state: 'demo' }
  | { state: 'carregando' }
  | { state: 'erro'; message: string }
  | { state: 'sem-modelo' }
  | { state: 'atual'; name: string; createdAt: string | null };

function StatusSection({
  title, hint, children,
}: {
  title: string; hint?: string; children: React.ReactNode;
}) {
  return (
    <SectionBlock title={title} subtitle={hint}>
      {children}
    </SectionBlock>
  );
}

function StatusRows({ rows }: { rows: { name: string; state: string; detail: string }[] }) {
  return (
    <ul className="divide-y divide-neutral-100 dark:divide-carbon-800">
      {rows.map((row) => (
        <li key={row.name} className="py-2.5">
          <p className="flex flex-wrap items-baseline gap-x-2">
            <strong className="break-words text-sm leading-snug">{row.name}</strong>
            <span className="break-words text-xs font-bold leading-snug text-yellow-800 dark:text-calango">
              {row.state}
            </span>
          </p>
          <p className="mt-0.5 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            {row.detail}
          </p>
        </li>
      ))}
    </ul>
  );
}

export function StatusPlataformaModule() {
  const { data, currentUser, mode, loadError } = useHub();
  const [cali, setCali] = useState<CaliStatusState>({ state: 'carregando' });
  const [cad, setCad] = useState<CadStatusState>(
    mode === 'demo' ? { state: 'demo' } : { state: 'carregando' },
  );

  useEffect(() => {
    let alive = true;
    fetch('/api/cali/status')
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`resposta ${response.status} do servidor`);
        }
        return await response.json() as Omit<CaliStatusState & { state: 'ok' }, 'state'>;
      })
      .then((json) => { if (alive) setCali({ state: 'ok', ...json }); })
      .catch((error: unknown) => {
        if (alive) {
          setCali({
            state: 'erro',
            message: error instanceof Error ? error.message : 'falha de rede',
          });
        }
      });
    return () => { alive = false; };
  }, []);

  // Modelo CAD atual lido de cad_models (RLS engineering.view): nome e
  // data reais, ou a ausência declarada. Sem permissão ou com erro, diz
  // que não verificou, nunca que falta upload.
  useEffect(() => {
    if (mode === 'demo') {
      setCad({ state: 'demo' });
      return;
    }
    let alive = true;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setCad({ state: 'erro', message: 'cliente Supabase indisponível' });
      return;
    }
    supabase
      .from('cad_models')
      .select('name, original_filename, created_at, is_current')
      .eq('is_current', true)
      .maybeSingle()
      .then(({ data: row, error }) => {
        if (!alive) return;
        if (error) {
          setCad({ state: 'erro', message: error.message });
        } else if (!row) {
          setCad({ state: 'sem-modelo' });
        } else {
          const record = row as Record<string, unknown>;
          setCad({
            state: 'atual',
            name: (record.original_filename as string) || (record.name as string) || 'Modelo atual',
            createdAt: (record.created_at as string) ?? null,
          });
        }
      });
    return () => { alive = false; };
  }, [mode]);

  if (!can(currentUser, 'admin.access')) {
    return (
      <div>
        <PageHeader title={tabHeader('administracao', 'status').title} />
        <RestrictedNotice what="ver o status da plataforma" />
      </div>
    );
  }

  const summaries = hubStatusSummary();
  const partial = partialTabs();
  const totalTabs = summaries.reduce((sum, s) => sum + s.total, 0);
  const completeTabs = summaries.reduce((sum, s) => sum + s.completo, 0);
  const aiSettings = data.ai_settings[0];

  const caliLabel = cali.state === 'carregando'
    ? 'Verificando…'
    : cali.state === 'erro'
      ? `Não verificado (${cali.message})`
      : cali.mode === 'provedor'
        ? `Provedor configurado: ${cali.provider ?? 'provedor'} · ${cali.model ?? 'modelo não informado'}`
        : 'Modo local, sem provedor da equipe';

  const cadRow = cad.state === 'demo'
    ? {
        name: 'Modelo CAD',
        state: 'Modelo [DEMO] da demonstração',
        detail: 'Na demonstração o modelo é fictício e declarado na tela.',
      }
    : cad.state === 'carregando'
      ? { name: 'Modelo CAD', state: 'Verificando…', detail: 'Lendo o modelo atual cadastrado.' }
      : cad.state === 'erro'
        ? {
            name: 'Modelo CAD',
            state: `Não verificado (${cad.message})`,
            detail: 'A leitura exige engineering.view. Confira na aba Modelo CAD.',
          }
        : cad.state === 'sem-modelo'
          ? {
              name: 'Modelo CAD',
              state: 'Nenhum modelo atual cadastrado',
              detail: 'A prévia mostra o modelo [DEMO] até o upload da equipe.',
            }
          : {
              name: 'Modelo CAD',
              state: `Atual: ${cad.name}`,
              detail: cad.createdAt
                ? `Cadastrado em ${fmtDate(cad.createdAt)}.`
                : 'Modelo real cadastrado pela equipe.',
            };

  const dependencies: { name: string; state: string; detail: string }[] = [
    {
      name: 'Supabase: login, banco e RLS',
      state: mode === 'supabase' ? 'Conectado' : 'Não configurado neste ambiente',
      detail: mode === 'supabase'
        ? (loadError
          ? `Conectado, mas a última carga relatou: ${loadError}`
          : 'Permissões por RLS e server actions.')
        : 'Demonstração isolada [DEMO], sem login real nem dado compartilhado.',
    },
    {
      name: 'Esquema versionado',
      state: `Código até ${SCHEMA_MIGRATION}`,
      detail: 'Última migration no repositório. A aplicação no banco deste ambiente não é verificada por esta tela.',
    },
    {
      name: 'E-mail: SMTP próprio',
      state: 'Pendente de configuração',
      detail: 'Sem SMTP, recuperação de senha e convites usam o mailer embutido, limitado a 2 e-mails por hora no projeto. A confirmação de cadastro está desligada e a fila de aprovação é o controle.',
    },
    {
      name: 'CalangoGPT: provedor de IA',
      state: caliLabel,
      detail: cali.state === 'ok' && cali.mode === 'provedor'
        ? 'Chave só no servidor, nunca exibida aqui.'
        : 'Modo local é o oficial declarado. Provedor é decisão de conta e custo da equipe.',
    },
    {
      name: 'CalangoGPT: embeddings e pesquisa externa',
      state: cali.state === 'ok'
        ? `Embeddings ${cali.embeddingsConfigured ? 'prontos, com preço próprio' : 'desligados sem modelo ou preço'}; pesquisa externa ${cali.externalSearchConfigured
          ? (aiSettings?.external_search_enabled ? 'pronta e ligada' : 'pronta e desligada no Control Center')
          : 'desligada por padrão ou sem preço próprio'}`
        : caliLabel,
      detail: 'Sem embeddings prontos, a base indexada busca por termos. Sem preço próprio, embeddings e pesquisa externa ficam desligados de forma declarada.',
    },
    cadRow,
    {
      name: 'Backup e monitoramento',
      state: 'Pendência operacional',
      detail: 'Sem rotina de cópia fora do plano gratuito nem captura de erro em produção. Definir responsável e frequência.',
    },
  ];

  const unavailable: string[] = [];
  if (mode === 'demo') {
    unavailable.push('Login real, dados compartilhados e convites (ambiente de demonstração [DEMO]).');
  }
  if (cali.state === 'erro') {
    unavailable.push(`Status do CalangoGPT não verificado agora (${cali.message}); a conversa segue no modo que o servidor declarar.`);
  }
  if (cali.state === 'ok' && cali.mode === 'local') {
    unavailable.push('Respostas de provedor de IA do CalangoGPT (modo local ativo, declarado na conversa).');
  }
  if (cali.state === 'ok' && !cali.embeddingsConfigured) {
    unavailable.push('Busca semântica da base indexada (embeddings desligados sem modelo ou preço próprio).');
  }
  if (loadError) {
    unavailable.push(`Carga de dados com erro relatado: ${loadError}`);
  }

  return (
    <div>
      <PageHeader {...tabHeader('administracao', 'status')} />

      <IndicatorStrip
        label="Plataforma em números"
        items={[
          {
            label: 'Ambiente', value: mode === 'demo' ? 'Demo [DEMO]' : 'Supabase',
            hint: mode === 'demo' ? 'Dados fictícios neste navegador' : 'Login e dados reais',
            tone: mode === 'demo' ? 'yellow' : 'green',
          },
          {
            label: 'Esquema', value: `até ${SCHEMA_MIGRATION}`,
            hint: 'Versão do código; banco não verificado',
          },
          {
            label: 'Abas completas', value: `${completeTabs} de ${totalTabs}`,
            hint: `${HUBS.length} hubs; parciais só no CalangoGPT`,
            tone: 'green',
          },
          {
            label: 'CalangoGPT',
            value: cali.state === 'ok'
              ? (cali.mode === 'provedor' ? 'Provedor' : 'Modo local')
              : 'Verificando',
            hint: cali.state === 'ok' && cali.mode === 'local'
              ? 'Sem provedor da equipe'
              : undefined,
            tone: cali.state === 'ok' && cali.mode === 'provedor' ? 'green' : 'yellow',
          },
        ]}
      />

      <div className="grid items-start gap-4 xl:grid-cols-2">
        <div className="space-y-4">
          <StatusSection title="Funcionalidades por hub">
            <details>
              <summary className="cursor-pointer text-sm font-semibold">
                Ver hub a hub ({completeTabs} de {totalTabs} abas completas)
              </summary>
            <ul className="divide-y divide-neutral-100 dark:divide-carbon-800">
              {summaries.map(({ hub, total, completo, parcial }) => (
                <li key={hub.slug} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2.5">
                  <a
                    href={hub.href}
                    className="min-w-0 flex-1 basis-40 break-words text-sm font-bold leading-snug text-yellow-800 hover:underline dark:text-calango"
                  >
                    {hub.label}
                  </a>
                  <span className="text-xs leading-snug text-neutral-600 dark:text-neutral-400">
                    {completo} de {total} {total === 1 ? 'aba completa' : 'abas completas'}
                    {parcial > 0 ? `, ${parcial} ${parcial === 1 ? 'parcial' : 'parciais'}` : ''}
                  </span>
                </li>
              ))}
            </ul>
            </details>
          </StatusSection>

          <StatusSection
            title="Parciais, com o limite"
            hint="Só o CalangoGPT, sem provedor da equipe."
          >
            <ul className="divide-y divide-neutral-100 dark:divide-carbon-800">
              {partial.map(({ hub, tab }) => (
                <li key={`${hub.slug}:${tab.slug}`} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2.5">
                  <div className="min-w-0 flex-1 basis-56">
                    <a
                      href={tabHref(hub, tab)}
                      title={`${hub.label} › ${tab.label}`}
                      className="break-words text-sm font-bold leading-snug text-yellow-800 hover:underline dark:text-calango"
                    >
                      {hub.label} › {tab.label}
                    </a>
                    <p className="break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                      {tab.description}
                    </p>
                  </div>
                  <StatusBadge status={tab.status} />
                </li>
              ))}
            </ul>
          </StatusSection>
        </div>

        <div className="space-y-4">
          <StatusSection
            title="Dependências e configuração"
            hint="Nenhum segredo é exibido aqui."
          >
            <StatusRows rows={dependencies} />
          </StatusSection>

          <StatusSection
            title="Decisões pendentes da equipe"
            hint="Decisão registrada, não defeito."
          >
            <StatusRows rows={PENDING_DECISIONS.map((d) => ({
              name: d.title, state: 'A decidir', detail: d.detail,
            }))}
            />
          </StatusSection>

          <StatusSection title="Serviços indisponíveis agora">
            {unavailable.length === 0 ? (
              <CompactEmpty title="Nenhuma indisponibilidade detectada" />
            ) : (
              <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
                {unavailable.map((item) => (
                  <li key={item} className="break-words">{item}</li>
                ))}
              </ul>
            )}
          </StatusSection>
        </div>
      </div>
    </div>
  );
}
