'use client';

import { Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DensityControl, useTheme } from '@/components/preferences';
import { LoadingNotice } from '@/components/brand-loading';
import { sortSeasons } from '@/lib/seasons';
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
import { downloadCsv } from '@/lib/csv';
import { resolveFinanceDashboard } from '@/lib/financeiro';
import type { Collection } from '@/lib/types';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { useHub } from '@/lib/store';
import { ROLE_LABELS, type RoleSlug } from '@/lib/types';
import {
  btnGhost, btnPrimary, Field, inputCls, labelCls, PageHeader,
  RestrictedNotice, StatusBadge,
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
        <PageHeader title="Relatórios" />
        <RestrictedNotice what="ver os relatórios da equipe" />
      </div>
    );
  }
  const canSeeFinance = can(currentUser, 'finance.view');
  const activeMembers = data.members.filter((m) => m.status === 'ativo').length;
  const doneTasks = data.tasks.filter((t) => t.status === 'concluido').length;
  const lowStock = data.inventory_items
    .filter((i) => i.is_active && i.quantity <= i.min_quantity).length;
  // Saldo da fonte única (OR3): agregado da RPC, o mesmo do
  // Financeiro. Erro vira indisponível, nunca soma de subconjunto.
  const finance = resolveFinanceDashboard({
    dashboard: mode === 'supabase' ? data.finance_dashboard : null,
    dashboardError: mode === 'supabase'
      ? data.finance_dashboard_error : null,
    demoTransactions: mode === 'demo'
      ? data.financial_transactions : undefined,
    subsystems: data.subsystems,
    goals: data.finance_goals,
    fullAccess: canSeeFinance,
  });
  const realizedBalance = finance.dashboard?.balance ?? null;
  // Erro e parcial por coleção (OR3): indicador não apresenta
  // subconjunto como total nem falha como zero.
  const stateOf = (collection: Collection) =>
    collectionLoadInfo[collection]?.state;
  const countValue = (collection: Collection, value: number) =>
    stateOf(collection) === 'erro' ? 'indisponível' : value;
  const partialHint = (collection: Collection, hint: string) =>
    stateOf(collection) === 'parcial'
      ? `${hint}. Leitura parcial: contagem do recorte mostrado`
      : stateOf(collection) === 'erro'
        ? 'Falha de leitura nesta área'
        : hint;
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
      count: data.members.length,
      run: () => downloadCsv('calangoverso-membros.csv',
        ['nome', 'status', 'cargo'],
        data.members.map((m) => [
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
        ['descricao', 'categoria', 'tipo', 'valor', 'status'],
        data.financial_transactions.map((t) => [
          t.description, t.category, t.type, t.amount, t.status,
        ])),
    });
  }

  return (
    <div>
      <PageHeader title="Relatórios"
        description={mode === 'demo' ? 'Registros [DEMO].' : undefined} />
      <IndicatorStrip
        label="Totais por área"
        items={[
          {
            label: 'Membros ativos',
            value: countValue('members', activeMembers),
            hint: partialHint('members',
              `${collectionLoadInfo.members?.total ?? data.members.length} membros cadastrados no total`),
            href: can(currentUser, 'members.view_directory')
              ? '/equipe?aba=membros' : undefined,
          },
          {
            label: 'Tarefas concluídas / total',
            value: stateOf('tasks') === 'erro'
              ? 'indisponível'
              : `${doneTasks}/${collectionLoadInfo.tasks?.total ?? data.tasks.length}`,
            hint: partialHint('tasks',
              `${data.tasks.length - doneTasks} ${data.tasks.length - doneTasks === 1 ? 'tarefa ainda aberta' : 'tarefas ainda abertas'}`),
            href: can(currentUser, 'projects.view') ? '/projetos' : undefined,
          },
          {
            label: 'Projetos',
            value: countValue(
              'projects',
              collectionLoadInfo.projects?.total ?? data.projects.length),
            hint: partialHint('projects', 'Projetos cadastrados'),
            href: can(currentUser, 'projects.view') ? '/projetos' : undefined,
          },
          {
            label: 'Itens abaixo do mínimo',
            value: countValue('inventory_items', lowStock),
            hint: partialHint('inventory_items', 'Ativos, até o mínimo'),
            tone: lowStock > 0 ? 'red' : 'green',
            href: can(currentUser, 'inventory.view')
              ? '/oficina-e-estoque?aba=estoque' : undefined,
          },
          ...(canSeeFinance ? [{
            label: 'Saldo realizado',
            value: realizedBalance === null
              ? 'indisponível' : fmtMoney(realizedBalance),
            hint: realizedBalance === null
              ? 'Resumo financeiro indisponível agora'
              : 'Do agregado do Financeiro; previstos fora do saldo',
            href: '/financeiro?aba=financeiro',
          }] : []),
        ]}
      />
      <SectionBlock
        title="Por subsistema"
      >
        {data.subsystems.length === 0 ? (
          <CompactEmpty title="Nenhum subsistema cadastrado" />
        ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead>
              <tr className="border-b border-neutral-200 text-[11px] uppercase tracking-widest text-neutral-600 dark:border-carbon-700 dark:text-neutral-400">
                <th scope="col" className="min-w-36 break-words py-2 pr-4 leading-snug">Subsistema</th>
                <th scope="col" className="break-words py-2 pr-4 leading-snug">Membros</th>
                <th scope="col" className="break-words py-2 pr-4 leading-snug">Projetos</th>
                <th scope="col" className="break-words py-2 pr-4 leading-snug">Tarefas abertas</th>
                <th scope="col" className="break-words py-2 leading-snug">Concluídas</th>
              </tr>
            </thead>
            <tbody>
              {data.subsystems.map((s) => (
                <tr key={s.id} className="border-b border-neutral-100 last:border-0 dark:border-carbon-800">
                  <td title={s.name} className="min-w-36 break-words py-2.5 pr-4 font-semibold leading-snug">{s.name}</td>
                  <td className="py-2.5 pr-4">{data.members.filter((m) => m.status === 'ativo' && m.subsystem_ids.includes(s.id)).length}</td>
                  <td className="py-2.5 pr-4">{data.projects.filter((p) => p.subsystem_id === s.id).length}</td>
                  <td className="py-2.5 pr-4">{data.tasks.filter((t) => t.subsystem_id === s.id && t.status !== 'concluido').length}</td>
                  <td className="py-2.5">{data.tasks.filter((t) => t.subsystem_id === s.id && t.status === 'concluido').length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )}
      </SectionBlock>
      <SectionBlock
        title="Exportar"
        className="mt-4"
      >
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
      <p className="break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
        Um botão só com dois modos: Dicas dos registros que você pode
        abrir e Perguntar, com o CalangoGPT. Ocultar o assistente não
        desliga a função: a conversa completa continua no hub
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
      <PageHeader title="Configurações" />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <SectionBlock
          title="Perfil"
          subtitle="Cargo: administrador edita direto, autoridade direta concede na hora e o resto solicita na ficha aguardando um administrador. Selo e função separados do cargo."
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
              Curso é obrigatório na ficha. Para trocar pelo valor da
              lista oficial, use Meu cadastro no seu perfil.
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
                    ? ` Núcleo principal de Gestão: ${gestaoNucleos.find(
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
        <div className="mt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
            Decisões recentes
          </h3>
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
        </div>
      )}
    </SectionBlock>
  );
}

export function AdministracaoModule() {
  const {
    data, currentUser, mode, addRecord, setCurrentSeason, toast,
    pendingRegistrations, approveRegistration, rejectRegistration,
    gestaoNucleos, systemAdminIds, scopeFence, roleChangeRequests,
  } = useHub();
  const approvalRoles = grantableRoles(
    currentUser?.roles ?? [], Object.keys(ROLE_LABELS) as RoleSlug[]);
  const [approval, setApproval] = useState<Record<string, { role: RoleSlug; subsystemId: string; nucleoId: string }>>({});
  const [deciding, setDeciding] = useState<string | null>(null);
  const [seasonName, setSeasonName] = useState('');
  // Aba do comando ou do selo, com seções separadas: aprovação e
  // cargos são de Capitania e Vice-capitania (members.approve);
  // status, configuração e logs são do selo técnico (admin.access).
  const isCommandUser = can(currentUser, 'members.approve');
  const isSeloUser = can(currentUser, 'admin.access')
    || isSystemAdmin(currentUser);
  if (!canOpenAdministracao(currentUser)) {
    return (
      <div>
        <PageHeader title="Administração" />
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

  const activeMembers = data.members.filter((m) => m.status === 'ativo').length;
  const currentSeason = data.seasons.find((season) => season.is_current);
  const scrollToBlock = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div>
      <PageHeader
        title="Administração"
        description={isCommandUser && isSeloUser
          ? 'Você tem comando e selo técnico: as seções de cada poder ficam separadas abaixo.'
          : isCommandUser
            ? 'Comando da equipe: aprovação, cargos, temporadas e núcleos.'
            : 'Selo técnico: autorizar solicitação de cargo, status, configuração e logs.'}
      />
      <HierarchyNoticeBanner />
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
          {
            label: 'Membros ativos', value: activeMembers,
            hint: `${data.members.length} ${data.members.length === 1 ? 'membro cadastrado' : 'membros cadastrados'} no total`,
            href: can(currentUser, 'members.view_directory')
              ? '/equipe?aba=membros' : undefined,
          },
          {
            label: 'Cargos', value: Object.keys(ROLE_LABELS).length,
            hint: 'Administrador é selo e Piloto é função',
            onClick: () => scrollToBlock('matriz-cargos'),
          },
          {
            label: 'Selos de Administrador', value: systemAdminIds.length,
            hint: 'Poder técnico, sem comando',
            onClick: () => scrollToBlock('selo-administrador'),
          },
          {
            label: 'Núcleos de Gestão', value: gestaoNucleos.length,
            hint: gestaoNucleos.length ? 'Sob o Gerente de Gestão' : 'Aguardando a migration da hierarquia',
            onClick: () => scrollToBlock('nucleos-gestao'),
          },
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
          ...(isCommandUser ? [{
            label: 'Temporadas', value: data.seasons.length,
            hint: currentSeason
              ? `Atual: ${currentSeason.name} (${currentSeason.year})`
              : 'Nenhuma temporada marcada como atual',
            onClick: () => scrollToBlock('temporadas'),
          }] : []),
        ]}
      />

      {isCommandUser && (
        <SectionBlock
          id="cadastros-pendentes"
          title={`Cadastros pendentes (${pending.length})`}
          subtitle={mode === 'supabase'
            ? 'Perfil só após aprovação, com um cargo, subsistema e núcleo principal de Gestão quando exigido. Ao aprovar, a pessoa recebe notificação interna para completar a ficha no perfil.'
            : 'Perfil só após aprovação, com um cargo, subsistema e núcleo principal de Gestão quando exigido.'}
          className={pending.length ? 'border-calango/60' : ''}
        >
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
                        {approvalRoles.length < Object.keys(ROLE_LABELS).length && (
                          <span className="mt-1 block text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                            Capitania, Vice-capitania e Orientador só a
                            Capitania concede. Cargos fora da sua
                            hierarquia não aparecem.
                          </span>
                        )}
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
                        <Field label="Núcleo principal de Gestão *">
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
                        onClick={async () => {
                          if (!window.confirm(`Recusar o cadastro de ${m.full_name || m.email}? Nenhum perfil será criado.`)) return;
                          setDeciding(m.id);
                          await rejectRegistration(m.id);
                          setDeciding(null);
                        }}>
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

      {isSeloUser && (
        <div className="mt-4">
          <RoleChangeRequestsPanel />
        </div>
      )}

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          {isCommandUser && (
            <SectionBlock
              title="Convidar membro"
              subtitle="O convite fica num lugar só: Equipe › Membros."
            >
              <p className="break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                Lá, o convite pede só nome e e-mail. Quem aceita entra na fila
                de aprovação acima, e o perfil só nasce após a aprovação.
              </p>
              <a href="/equipe?aba=membros" className={`${btnPrimary} mt-3 inline-flex`}>
                Abrir Equipe › Membros
              </a>
            </SectionBlock>
          )}
          <SystemAdminPanel />
          {isSeloUser && (
            <SectionBlock title="Ambiente, status e logs">
              {mode === 'demo' ? (
                <>
                  <p className="break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                    Sem Supabase: demo [DEMO], sem login real.
                  </p>
                  <details className="mt-2 text-xs text-neutral-600 dark:text-neutral-400">
                    <summary className="cursor-pointer font-semibold">Detalhes técnicos</summary>
                    <p className="mt-1 break-words leading-relaxed">
                      Configure NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY
                      para login real e dados compartilhados (README).
                    </p>
                  </details>
                </>
              ) : (
                <p className="break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                  <strong>Supabase conectado.</strong> Permissões por RLS e server actions.
                </p>
              )}
              <p className="mt-3 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                Status da plataforma, esquema e serviços ficam na aba
                Status. Logs de acesso a dado sensível ficam em Equipe ›
                Membros, com categoria e finalidade, nunca o valor.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <a href="/administracao?aba=status" className={`${btnPrimary} inline-flex`}>
                  Abrir Status
                </a>
                <a href="/equipe?aba=membros" className={`${btnGhost} inline-flex`}>
                  Abrir Membros e logs
                </a>
              </div>
            </SectionBlock>
          )}
        </div>
        <div className="space-y-4">
          <NucleosGestaoPanel />
          {isCommandUser && (
            <SectionBlock id="temporadas" title="Temporadas">
              {data.seasons.length === 0 ? (
                <CompactEmpty title="Nenhuma temporada cadastrada" />
              ) : (
                <ul className="space-y-2 text-sm">
                  {sortSeasons(data.seasons).map((s) => (
                    <li key={s.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span className="min-w-0 break-words font-medium leading-snug">{s.name} <span className="text-neutral-600 dark:text-neutral-400">({s.year})</span></span>
                      {s.is_current
                        ? <Pill tone="green">atual</Pill>
                        : (
                          <button type="button" className="inline-flex min-h-10 items-center px-2 font-bold text-yellow-800 hover:underline dark:text-calango"
                            onClick={async () => {
                              if (await setCurrentSeason(s.id)) {
                                toast('Temporada atual atualizada.');
                              }
                            }}>
                            Tornar atual
                          </button>
                        )}
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                <input className={`${inputCls} min-w-52 flex-1`} placeholder="Nova temporada (ex.: 2027)" value={seasonName}
                  onChange={(e) => setSeasonName(e.target.value)} aria-label="Nome da nova temporada" />
                <button type="button" className={btnPrimary} disabled={!seasonName.trim()}
                  onClick={async () => {
                    const year = Number(seasonName.match(/\d{4}/)?.[0]) || new Date().getFullYear();
                    if (await addRecord('seasons', { name: seasonName, year, is_current: false })) {
                      toast('Temporada criada.');
                      setSeasonName('');
                    }
                  }}>
                  Criar
                </button>
              </div>
            </SectionBlock>
          )}
        </div>
      </div>

      {isCommandUser && (
        <div className="mt-4">
          <ScopeFencePanel />
        </div>
      )}

      <SectionBlock
        id="matriz-cargos"
        title="Matriz de cargos e permissões"
        subtitle="Sete cargos. Administrador é selo técnico e Piloto é função, somados ao cargo."
        className="mt-4"
      >
        <details className="mb-3 text-xs text-neutral-600 dark:text-neutral-400">
          <summary className="cursor-pointer font-semibold">Detalhes técnicos</summary>
          <p className="mt-1 break-words leading-relaxed">
            Mesma matriz semeada no banco (roles, permissions e
            role_permissions), aplicada por RLS. O selo deriva
            admin.access de system_admins e a função Piloto libera a
            própria ficha, sem entrar na matriz de cargos.
          </p>
        </details>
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
        <PageHeader title="Status" />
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
      name: 'Esquema do banco',
      state: `Migrations até ${SCHEMA_MIGRATION}`,
      detail: 'Código e banco andam juntos. Migration nova entra nesta constante ao ser aplicada.',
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
        ? `Embeddings ${cali.embeddingsConfigured ? 'configurados' : 'não configurados'}; pesquisa externa ${cali.externalSearchConfigured
          ? (aiSettings?.external_search_enabled ? 'configurada e ligada' : 'configurada e desligada no Control Center')
          : 'não configurada'}`
        : caliLabel,
      detail: 'Sem embeddings, a base indexada busca por termos, sem busca semântica.',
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
    unavailable.push('Busca semântica da base indexada (embeddings não configurados).');
  }
  if (loadError) {
    unavailable.push(`Carga de dados com erro relatado: ${loadError}`);
  }

  return (
    <div>
      <PageHeader
        title="Status"
        description="Ambiente, esquema, serviços e decisões pendentes, sem segredos."
      />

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
            hint: 'Última migration aplicada',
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
