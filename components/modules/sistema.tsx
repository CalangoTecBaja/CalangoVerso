'use client';

import { Download, Mail } from 'lucide-react';
import { useEffect, useState } from 'react';
import packageJson from '@/package.json';
import { inviteMember } from '@/app/actions';
import { useTheme } from '@/components/shell';
import { fmtMoney } from '@/lib/format';
import { HUBS, tabHref, type ModuleStatus } from '@/lib/nav';
import { can, ROLE_PERMISSIONS } from '@/lib/permissions';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { useHub } from '@/lib/store';
import { ROLE_LABELS, type RoleSlug } from '@/lib/types';
import {
  btnGhost, btnPrimary, cardCls, Field, inputCls, PageHeader,
  RestrictedNotice, StatusBadge,
} from '../ui';
import { Pill, StatCard } from './shared';

function downloadCsv(filename: string, header: string, lines: string[]) {
  const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function RelatoriosModule() {
  const { data, currentUser, mode, toast } = useHub();
  if (!can(currentUser, 'reports.view')) {
    return (
      <div>
        <PageHeader title="Relatórios" />
        <RestrictedNotice what="ver os relatórios da equipe" />
      </div>
    );
  }
  const realized = data.financial_transactions.filter((t) => t.status === 'realizado');
  const canSeeFinance = can(currentUser, 'finance.view');
  const exports: { label: string; run: () => void }[] = [
    {
      label: 'Tarefas (CSV)',
      run: () => downloadCsv('calangoverso-tarefas.csv', 'titulo;status;prioridade;prazo',
        data.tasks.map((t) => `"${t.title.replaceAll('"', '""')}";${t.status};${t.priority};${t.due_at ?? ''}`)),
    },
    {
      // Sem e-mail/documento: exportação de membros com campos e auditoria
      // vive em Equipe › Membros › Exportar (0012).
      label: 'Membros — institucional (CSV)',
      run: () => downloadCsv('calangoverso-membros.csv', 'nome;status;cargos',
        data.members.map((m) => `"${(m.display_name ?? m.full_name).replaceAll('"', '""')}";${m.status};"${m.roles.join(', ')}"`)),
    },
    {
      label: 'Movimentações de estoque (CSV)',
      run: () => downloadCsv('calangoverso-movimentacoes.csv', 'item;tipo;quantidade;saldo_apos;data',
        data.inventory_transactions.map((tx) => {
          const item = data.inventory_items.find((i) => i.id === tx.item_id)?.name ?? tx.item_id;
          return `"${item.replaceAll('"', '""')}";${tx.type};${tx.quantity};${tx.balance_after};${tx.created_at}`;
        })),
    },
  ];
  if (canSeeFinance) {
    exports.push({
      label: 'Financeiro (CSV)',
      run: () => downloadCsv('calangoverso-financeiro.csv', 'descricao;categoria;tipo;valor;status',
        data.financial_transactions.map((t) => `"${t.description.replaceAll('"', '""')}";${t.category};${t.type};${t.amount};${t.status}`)),
    });
  }

  return (
    <div>
      <PageHeader title="Relatórios"
        description={`Resumos derivados dos registros${mode === 'demo' ? ' de demonstração [DEMO]' : ''} e exportações CSV. Relatórios por período com gráficos são evolução planejada.`} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Membros ativos" value={data.members.filter((m) => m.status === 'ativo').length} />
        <StatCard label="Tarefas concluídas / total"
          value={`${data.tasks.filter((t) => t.status === 'concluido').length}/${data.tasks.length}`} />
        <StatCard label="Projetos" value={data.projects.length} />
        <StatCard label="Itens abaixo do mínimo"
          value={data.inventory_items.filter((i) => i.is_active && i.quantity <= i.min_quantity).length} />
      </div>
      <section className={`${cardCls} mt-5 p-4`}>
        <h2 className="mb-3 font-display text-xl font-bold uppercase tracking-wide">Por subsistema</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] text-left text-sm">
            <thead>
              <tr className="border-b border-neutral-200 text-[11px] uppercase tracking-widest text-neutral-500 dark:border-carbon-700">
                <th className="py-2 pr-4">Subsistema</th><th className="py-2 pr-4">Membros</th>
                <th className="py-2 pr-4">Projetos</th><th className="py-2 pr-4">Tarefas abertas</th>
                <th className="py-2">Concluídas</th>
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
        {canSeeFinance && (
          <p className="mt-3 text-sm text-neutral-500 dark:text-neutral-400">
            Saldo financeiro realizado: <strong>{fmtMoney(
              realized.filter((t) => t.type === 'receita').reduce((s, t) => s + t.amount, 0)
              - realized.filter((t) => t.type === 'despesa').reduce((s, t) => s + t.amount, 0),
            )}</strong>
          </p>
        )}
      </section>
      <section className={`${cardCls} mt-5 p-4`}>
        <h2 className="mb-3 font-display text-xl font-bold uppercase tracking-wide">Exportar</h2>
        <div className="flex flex-wrap gap-2">
          {exports.map((e) => (
            <button key={e.label} type="button" className={btnGhost}
              onClick={() => { e.run(); toast('Exportação gerada.'); }}>
              <Download size={15} /> {e.label}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

export function ConfiguracoesModule() {
  const { data, currentUser, mode, updateRecord, resetDemo, signOut, toast } = useHub();
  const { dark, toggle } = useTheme();
  const [name, setName] = useState(currentUser?.full_name ?? '');
  const [course, setCourse] = useState(currentUser?.course ?? '');
  const [password, setPassword] = useState('');
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  if (!currentUser) return null;

  const saveProfile = async () => {
    if (await updateRecord('members', currentUser.id, { full_name: name, course: course || undefined })) {
      toast('Perfil atualizado.');
    }
  };

  const changePassword = async () => {
    if (mode === 'demo') { toast('Demo não tem senha: a entrada é por perfil fictício.', 'erro'); return; }
    if (password.length < 8) { toast('Use ao menos 8 caracteres.', 'erro'); return; }
    const { error } = await getSupabaseBrowserClient()!.auth.updateUser({ password });
    if (error) toast(error.message, 'erro');
    else { toast('Senha atualizada.'); setPassword(''); }
  };

  const deactivate = async () => {
    const ok = await updateRecord('members', currentUser.id, { status: 'arquivado' });
    if (ok) {
      toast('Conta desativada (arquivada). Histórico preservado.');
      await signOut();
      window.location.href = '/login';
    }
  };

  return (
    <div>
      <PageHeader title="Configurações"
        description="Seu perfil, senha, tema e preferências. Configurações da equipe (temporadas, subsistemas) ficam em Administração." />
      <div className="grid gap-5 lg:grid-cols-2">
        <section className={`${cardCls} p-5`}>
          <h2 className="mb-4 font-display text-2xl font-bold uppercase tracking-wide">Perfil</h2>
          <div className="space-y-3">
            <Field label="Nome completo">
              <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="E-mail">
              <input className={inputCls} value={currentUser.email} disabled />
            </Field>
            <Field label="Curso">
              <input className={inputCls} value={course} onChange={(e) => setCourse(e.target.value)} />
            </Field>
            <div className="flex flex-wrap gap-1.5">
              {currentUser.roles.map((r) => <Pill key={r} tone="yellow">{ROLE_LABELS[r]}</Pill>)}
              {currentUser.subsystem_ids.map((sid) => (
                <Pill key={sid}>{data.subsystems.find((s) => s.id === sid)?.name ?? sid}</Pill>
              ))}
            </div>
            <p className="text-xs text-neutral-400">Cargos e subsistemas são alterados pela capitania/administrador em Membros.</p>
            <button type="button" className={btnPrimary} onClick={saveProfile}>Salvar perfil</button>
          </div>
        </section>
        <div className="space-y-5">
          <section className={`${cardCls} p-5`}>
            <h2 className="mb-4 font-display text-2xl font-bold uppercase tracking-wide">Aparência</h2>
            <button type="button" className={btnGhost} onClick={toggle}>
              Tema atual: {dark ? 'escuro (padrão)' : 'claro'} — trocar
            </button>
          </section>
          <section className={`${cardCls} p-5`}>
            <h2 className="mb-4 font-display text-2xl font-bold uppercase tracking-wide">Senha</h2>
            {mode === 'demo' ? (
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                Modo demonstração: não há senha. Com Supabase, a troca de senha funciona aqui e a
                recuperação por e-mail fica na tela de entrada.
              </p>
            ) : (
              <div className="space-y-3">
                <Field label="Nova senha">
                  <input type="password" autoComplete="new-password" className={inputCls}
                    value={password} onChange={(e) => setPassword(e.target.value)} />
                </Field>
                <button type="button" className={btnPrimary} onClick={changePassword}>Trocar senha</button>
              </div>
            )}
          </section>
          <section className={`${cardCls} border-red-500/40 p-5`}>
            <h2 className="mb-2 font-display text-2xl font-bold uppercase tracking-wide">Desativar conta</h2>
            <p className="mb-3 text-sm text-neutral-500 dark:text-neutral-400">
              Arquiva seu perfil e encerra o acesso, preservando o histórico (tarefas, movimentações).
              Um administrador pode reativar.
            </p>
            {!confirmDeactivate ? (
              <button type="button" className="rounded-lg border border-red-500 px-4 py-2 text-sm font-bold text-red-600 dark:text-red-400"
                onClick={() => setConfirmDeactivate(true)}>
                Desativar minha conta
              </button>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button type="button" className="rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white" onClick={deactivate}>
                  Confirmar desativação
                </button>
                <button type="button" className={btnGhost} onClick={() => setConfirmDeactivate(false)}>Cancelar</button>
              </div>
            )}
          </section>
          {mode === 'demo' && (
            <section className={`${cardCls} p-5`}>
              <h2 className="mb-2 font-display text-2xl font-bold uppercase tracking-wide">Demonstração</h2>
              <p className="mb-3 text-sm text-neutral-500 dark:text-neutral-400">
                Restaura os dados fictícios [DEMO] originais neste navegador.
              </p>
              <button type="button" className={btnGhost} onClick={resetDemo}>Restaurar dados demo</button>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

export function AdministracaoModule() {
  const { data, currentUser, mode, addRecord, updateRecord, toast,
    pendingRegistrations, approveRegistration, rejectRegistration } = useHub();
  const [invite, setInvite] = useState({ email: '', name: '' });
  const [approval, setApproval] = useState<Record<string, { role: RoleSlug; subsystemId: string }>>({});
  const [deciding, setDeciding] = useState<string | null>(null);
  const [seasonName, setSeasonName] = useState('');
  const [inviting, setInviting] = useState(false);
  if (!can(currentUser, 'admin.access')) {
    return (
      <div>
        <PageHeader title="Administração" />
        <RestrictedNotice what="acessar a administração do sistema" />
      </div>
    );
  }
  // Modo real: fila de cadastros sem perfil (pending_registrations).
  // Demo: mantém a contagem antiga de membros pendentes do seed.
  const pending = mode === 'supabase'
    ? pendingRegistrations
    : data.members.filter((m) => m.status === 'pendente')
        .map((m) => ({ id: m.id, full_name: m.full_name, email: m.email, created_at: '' }));

  const sendInvite = async () => {
    if (mode === 'demo') {
      toast('Demo: convite real exige Supabase + SUPABASE_SERVICE_ROLE_KEY no servidor. Fluxo documentado no README.', 'erro');
      return;
    }
    setInviting(true);
    const result = await inviteMember(invite.email, invite.name);
    setInviting(false);
    toast(result.message ?? 'Convite processado.', result.ok ? 'ok' : 'erro');
    if (result.ok) setInvite({ email: '', name: '' });
  };

  return (
    <div>
      <PageHeader title="Administração"
        description="Aprovações, convites, temporadas e matriz de permissões. Auditoria detalhada (audit_logs) é registrada no banco; a tela de consulta é evolução planejada." />
      <div className="grid gap-5 lg:grid-cols-2">
        <section className={`${cardCls} p-5`}>
          <h2 className="mb-3 font-display text-2xl font-bold uppercase tracking-wide">
            Cadastros pendentes ({pending.length})
          </h2>
          {pending.length === 0 ? (
            <p className="text-sm text-neutral-500 dark:text-neutral-400">Ninguém aguardando aprovação.</p>
          ) : (
            <ul className="space-y-3 text-sm">
              {pending.map((m) => {
                const choice = approval[m.id] ?? { role: 'trainee' as RoleSlug, subsystemId: '' };
                return (
                  <li key={m.id} className="rounded-xl border border-neutral-200 p-3 dark:border-carbon-700">
                    <p><strong>{m.full_name || 'Sem nome'}</strong>{' '}
                      <span className="text-neutral-400">{m.email}</span></p>
                    <p className="mt-1 text-xs text-neutral-400">
                      Sem perfil ainda: o perfil de membro é criado na aprovação, já com cargo.
                    </p>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      <Field label="Cargo">
                        <select className={inputCls} value={choice.role}
                          onChange={(e) => setApproval({ ...approval, [m.id]: { ...choice, role: e.target.value as RoleSlug } })}>
                          {(Object.keys(ROLE_LABELS) as RoleSlug[]).map((slug) => (
                            <option key={slug} value={slug}>{ROLE_LABELS[slug]}</option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Subsistema (opcional)">
                        <select className={inputCls} value={choice.subsystemId}
                          onChange={(e) => setApproval({ ...approval, [m.id]: { ...choice, subsystemId: e.target.value } })}>
                          <option value="">Sem subsistema</option>
                          {data.subsystems.map((sub) => (
                            <option key={sub.id} value={sub.id}>{sub.name}</option>
                          ))}
                        </select>
                      </Field>
                    </div>
                    <div className="mt-2 flex gap-2">
                      <button type="button" className={btnPrimary} disabled={deciding === m.id}
                        onClick={async () => {
                          setDeciding(m.id);
                          await approveRegistration(m.id, choice.role, choice.subsystemId || null);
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
          <h2 className="mb-3 mt-6 font-display text-2xl font-bold uppercase tracking-wide">Convidar membro</h2>
          <div className="space-y-3">
            <Field label="Nome">
              <input className={inputCls} value={invite.name} onChange={(e) => setInvite({ ...invite, name: e.target.value })} />
            </Field>
            <Field label="E-mail">
              <input type="email" className={inputCls} value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} />
            </Field>
            <button type="button" className={btnPrimary} disabled={inviting || !invite.email} onClick={sendInvite}>
              <Mail size={16} /> {inviting ? 'Enviando…' : 'Enviar convite'}
            </button>
            <p className="text-xs text-neutral-400">
              O convite usa o Supabase Auth (server action com permissão conferida no servidor).
              Quem aceita entra na fila de cadastros pendentes acima; o perfil
              de membro só é criado após a aprovação, já com cargo.
            </p>
          </div>
        </section>
        <section className={`${cardCls} p-5`}>
          <h2 className="mb-3 font-display text-2xl font-bold uppercase tracking-wide">Temporadas</h2>
          <ul className="space-y-2 text-sm">
            {data.seasons.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2">
                <span className="font-medium">{s.name} <span className="text-neutral-400">({s.year})</span></span>
                {s.is_current
                  ? <Pill tone="green">atual</Pill>
                  : (
                    <button type="button" className="font-bold text-yellow-800 hover:underline dark:text-calango"
                      onClick={async () => {
                        for (const other of data.seasons.filter((x) => x.is_current)) {
                          await updateRecord('seasons', other.id, { is_current: false });
                        }
                        if (await updateRecord('seasons', s.id, { is_current: true })) toast('Temporada atual atualizada.');
                      }}>
                      Tornar atual
                    </button>
                  )}
              </li>
            ))}
          </ul>
          <div className="mt-4 flex gap-2">
            <input className={inputCls} placeholder="Nova temporada (ex.: 2027)" value={seasonName}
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
          <h2 className="mb-3 mt-6 font-display text-2xl font-bold uppercase tracking-wide">Ambiente</h2>
          <p className="text-sm text-neutral-500 dark:text-neutral-400">
            Modo atual: <strong>{mode === 'demo' ? 'demonstração (sem Supabase)' : 'Supabase conectado'}</strong>.
            {mode === 'demo'
              ? ' Configure NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY para login real e dados compartilhados (passo a passo no README).'
              : ' Permissões são aplicadas por RLS e server actions, não só pela interface.'}
          </p>
        </section>
      </div>
      <section className={`${cardCls} mt-5 p-5`}>
        <h2 className="mb-3 font-display text-2xl font-bold uppercase tracking-wide">Matriz de cargos × permissões</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-sm">
            <thead>
              <tr className="border-b border-neutral-200 text-[11px] uppercase tracking-widest text-neutral-500 dark:border-carbon-700">
                <th className="py-2 pr-4">Cargo</th><th className="py-2 pr-4">Permissões</th><th className="py-2">Destaques</th>
              </tr>
            </thead>
            <tbody>
              {(Object.keys(ROLE_LABELS) as RoleSlug[]).map((role) => {
                const perms = ROLE_PERMISSIONS[role];
                const highlights = [
                  perms.includes('finance.view') ? 'financeiro' : null,
                  perms.includes('drivers.view') ? 'pilotos' : null,
                  perms.includes('members.manage') ? 'gerencia membros' : null,
                  perms.includes('inventory.adjust') ? 'ajuste de estoque' : null,
                  perms.includes('admin.access') ? 'administração' : null,
                ].filter(Boolean).join(', ') || 'consulta e tarefas';
                return (
                  <tr key={role} className="border-b border-neutral-100 last:border-0 dark:border-carbon-800">
                    <td className="min-w-32 break-words py-2.5 pr-4 font-semibold leading-snug">{ROLE_LABELS[role]}</td>
                    <td className="py-2.5 pr-4">{perms.length}</td>
                    <td className="min-w-40 break-words py-2.5 leading-snug text-neutral-600 dark:text-neutral-400">{highlights}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-neutral-400">
          A mesma matriz é semeada no banco (roles/permissions/role_permissions) e aplicada por RLS.
        </p>
      </section>
    </div>
  );
}


// ---------------------------------------------------------------------------
// Status da Plataforma (P1, seções 9–11): o estado de cada funcionalidade
// saiu das abas/títulos cotidianos e vive aqui, só para admin.access.
// Nada é inventado: "disponível/experimental" deriva de `status` em
// lib/nav.ts (completo = disponível; parcial = em evolução/experimental,
// com a descrição da própria aba), o ambiente deriva de mode/loadError do
// store e o CalangoGPT do endpoint /api/cali/status (nome/modelo, nunca
// chave). O que o navegador não consegue verificar é dito como tal.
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

const PLATFORM_HISTORY: { date: string; text: string }[] = [
  {
    date: '2026-12-23',
    text: 'R1 — navegação reorganizada em 12 hubs por frequência de uso (Dia a dia, Carro, Gestão), com permissão por aba e rotas antigas redirecionando.',
  },
  {
    date: '2026-12-23',
    text: 'Membros (“Nossa equipe”), Mapa de Dependências, Modelo CAD, RIC e CalangoGPT incorporados ao pacote (migrations 0010–0013).',
  },
  {
    date: '2026-12-24',
    text: 'Otimização automática de GLB/GLTF no navegador e preparação da homologação R2 (baseline, auditoria de permissões e remoção de [DEMO] testada).',
  },
  {
    date: 'Atual',
    text: 'Layout P1: abas compactas com “Mais”, sidebar com favoritos/recentes, busca global Ctrl+K, temporada consistente e esta página de status (selos fora do uso cotidiano).',
  },
];

function StatusSection({
  title, hint, children,
}: {
  title: string; hint?: string; children: React.ReactNode;
}) {
  return (
    <section className={`${cardCls} p-4 sm:p-5`}>
      <h2 className="break-words font-display text-2xl font-bold uppercase leading-tight tracking-wide">
        {title}
      </h2>
      {hint && (
        <p className="mt-1 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
          {hint}
        </p>
      )}
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function StatusPlataformaModule() {
  const { data, currentUser, mode, loadError } = useHub();
  const [cali, setCali] = useState<CaliStatusState>({ state: 'carregando' });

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

  if (!can(currentUser, 'admin.access')) {
    return (
      <div>
        <PageHeader title="Status da Plataforma" />
        <RestrictedNotice what="ver o status da plataforma" />
      </div>
    );
  }

  const tabs = HUBS.flatMap((hub) => hub.tabs.map((tab) => ({ hub, tab })));
  const byStatus = (status: ModuleStatus) => tabs.filter(({ tab }) => tab.status === status);
  const available = byStatus('completo');
  const evolving = byStatus('parcial');
  const planned = byStatus('planejado');
  const aiSettings = data.ai_settings[0];

  const caliLabel = cali.state === 'carregando'
    ? 'Verificando…'
    : cali.state === 'erro'
      ? `Não verificado (${cali.message})`
      : cali.mode === 'provedor'
        ? `Provedor configurado: ${cali.provider ?? 'provedor'} · ${cali.model ?? 'modelo não informado'}`
        : 'Modo local (sem provedor): ferramentas internas, custo zero';

  const dependencies: { name: string; state: string; detail: string }[] = [
    {
      name: 'Supabase (login, banco, RLS)',
      state: mode === 'supabase' ? 'Conectado' : 'Não configurado neste ambiente',
      detail: mode === 'supabase'
        ? (loadError
          ? `Conectado, mas a última carga relatou: ${loadError}`
          : 'Sessão e dados vêm do Supabase; permissões decididas por RLS e server actions.')
        : 'Sem NEXT_PUBLIC_SUPABASE_URL/ANON_KEY o app roda em demonstração isolada [DEMO], sem login real nem dado compartilhado.',
    },
    {
      name: 'CalangoGPT — provedor de IA',
      state: caliLabel,
      detail: cali.state === 'ok' && cali.mode === 'provedor'
        ? 'Chave e modelo vivem só no servidor; esta página nunca mostra a chave.'
        : 'Para provedor real, a administração configura provedor, modelo e chave nas variáveis do servidor. Sem isso, o modo local identificado continua funcionando.',
    },
    {
      name: 'CalangoGPT — embeddings / base indexada',
      state: cali.state === 'ok'
        ? (cali.embeddingsConfigured ? 'Configurado' : 'Não configurado')
        : caliLabel,
      detail: 'Sem embeddings, a base indexada não faz busca semântica; o restante do CalangoGPT não depende disso.',
    },
    {
      name: 'CalangoGPT — pesquisa externa',
      state: cali.state === 'ok'
        ? (cali.externalSearchConfigured
          ? (aiSettings?.external_search_enabled
            ? 'Configurada e ligada no Control Center'
            : 'Configurada no servidor, desligada no Control Center')
          : 'Não configurada no servidor')
        : caliLabel,
      detail: 'Exige configuração do servidor, o interruptor do Control Center e a permissão ai.use_external_search de quem pergunta.',
    },
    {
      name: 'Convites por e-mail',
      state: mode === 'demo'
        ? 'Indisponível na demonstração'
        : 'Depende da chave de serviço no servidor',
      detail: mode === 'demo'
        ? 'Convite real exige Supabase; na demo a fila de aprovação usa os perfis fictícios.'
        : 'O navegador não consegue verificar a chave de serviço (e não deve): a server action confirma ao enviar o convite.',
    },
    {
      name: 'Modelo CAD real',
      state: 'Depende de upload da equipe',
      detail: 'Nasce com modelo [DEMO]; o modelo real entra por upload para o bucket privado de documentos, ligado ao protótipo.',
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

  const tabList = (rows: typeof tabs) => (
    <ul className="divide-y divide-neutral-100 dark:divide-carbon-800">
      {rows.map(({ hub, tab }) => (
        <li key={`${hub.slug}:${tab.slug}`} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2.5">
          <div className="min-w-0 flex-1 basis-56">
            <a
              href={tabHref(hub, tab)}
              title={`${hub.label} › ${tab.label}`}
              className="break-words text-sm font-bold leading-snug text-yellow-800 hover:underline dark:text-calango"
            >
              {hub.tabs.length > 1 ? `${hub.label} › ${tab.label}` : tab.label}
            </a>
            <p className="break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
              {tab.description}
            </p>
          </div>
          <StatusBadge status={tab.status} />
        </li>
      ))}
    </ul>
  );

  return (
    <div>
      <PageHeader
        title="Status da Plataforma"
        description="Estado real das funcionalidades, dependências de configuração e serviços — derivado da navegação, do ambiente e do servidor, sem selo repetido no uso cotidiano."
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Versão da aplicação" value={packageJson.version}
          hint="Versão do pacote (package.json)" />
        <StatCard label="Ambiente" value={mode === 'demo' ? 'Demo [DEMO]' : 'Supabase'}
          hint={mode === 'demo' ? 'Dados fictícios neste navegador' : 'Login e dados reais'} />
        <StatCard label="Funcionalidades disponíveis" value={available.length}
          hint={`de ${tabs.length} abas em ${HUBS.length} hubs`} />
        <StatCard label="Em evolução / experimentais" value={evolving.length + planned.length}
          hint="Parciais e planejadas, listadas abaixo" />
      </div>

      <div className="mt-5 grid items-start gap-5 xl:grid-cols-2">
        <StatusSection
          title="Disponíveis"
          hint="Abas marcadas como completas na fonte de navegação: fluxo fechado de ponta a ponta no pacote atual."
        >
          {tabList(available)}
        </StatusSection>

        <div className="space-y-5">
          <StatusSection
            title="Experimentais / em evolução"
            hint="Abas parciais: funcionam, mas com limite declarado na descrição (ex.: modo local sem provedor, modelo CAD demo até o upload real). Avisos DEMO/erro/experimental continuam aparecendo na própria tela quando importam."
          >
            {tabList(evolving)}
            {planned.length > 0 && (
              <>
                <h3 className="mt-4 font-display text-lg font-bold uppercase tracking-wide">
                  Planejadas
                </h3>
                {tabList(planned)}
              </>
            )}
          </StatusSection>

          <StatusSection
            title="Dependências de configuração"
            hint="O que depende de ambiente/servidor para funcionar por completo. Nenhum segredo é exibido aqui."
          >
            <ul className="divide-y divide-neutral-100 dark:divide-carbon-800">
              {dependencies.map((dep) => (
                <li key={dep.name} className="py-2.5">
                  <p className="flex flex-wrap items-baseline gap-x-2">
                    <strong className="break-words text-sm leading-snug">{dep.name}</strong>
                    <span className="break-words text-xs font-bold leading-snug text-yellow-800 dark:text-calango">
                      {dep.state}
                    </span>
                  </p>
                  <p className="mt-0.5 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                    {dep.detail}
                  </p>
                </li>
              ))}
            </ul>
          </StatusSection>

          <StatusSection title="Serviços indisponíveis agora">
            {unavailable.length === 0 ? (
              <p className="break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
                Nenhuma indisponibilidade detectada neste ambiente: Supabase conectado,
                provedor do CalangoGPT respondendo ao status e sem erro de carga relatado.
              </p>
            ) : (
              <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
                {unavailable.map((item) => (
                  <li key={item} className="break-words">{item}</li>
                ))}
              </ul>
            )}
          </StatusSection>

          <StatusSection
            title="Histórico de atualizações"
            hint="Resumo dos marcos registrados no pacote (README e fonte de navegação), do mais antigo ao atual."
          >
            <ol className="space-y-3">
              {PLATFORM_HISTORY.map((entry) => (
                <li key={`${entry.date}-${entry.text}`} className="flex gap-3">
                  <span className="w-24 shrink-0 break-words text-xs font-bold leading-snug text-yellow-800 dark:text-calango">
                    {entry.date}
                  </span>
                  <span className="min-w-0 break-words text-sm leading-relaxed text-neutral-700 dark:text-neutral-300">
                    {entry.text}
                  </span>
                </li>
              ))}
            </ol>
          </StatusSection>
        </div>
      </div>
    </div>
  );
}
