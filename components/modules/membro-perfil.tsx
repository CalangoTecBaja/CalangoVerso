'use client';

// Perfil individual do membro (/equipe/membros/[id]).
// Abas por categoria com permissão granular: Dados pessoais, Saúde e
// Emergência só para a própria pessoa ou quem tem a permissão da categoria
// (administrador geral não acessa saúde). CPF/RG mascarados por padrão;
// revelar exige finalidade e grava log de auditoria (sem o valor).

import {
  ArrowLeft, CreditCard, Download, Eye, Pencil, RefreshCw, ShieldCheck,
  Siren,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { fmtDate, fmtDateTime } from '@/lib/format';
import {
  COMPLETENESS_LABELS, SITUATION_LABELS, allergyLabel, bloodTypeLabel,
  canAccessCategory, displayName, entryLabel, formatCpf, formatPhoneBR,
  isLeadership, maskCpf, maskRg, primaryRole,
} from '@/lib/members';
import { can, memberPermissions } from '@/lib/permissions';
import { useHub } from '@/lib/store';
import { ROLE_LABELS, type Member } from '@/lib/types';
import {
  btnGhost, btnPrimary, cardCls, Field, inputCls, Modal,
  RestrictedNotice,
} from '../ui';
import {
  CarteirinhaModal, EmergencyModal, ExportMembersModal, MemberAvatar,
  MemberFormModal, useMemberDerived,
} from './membros';
import { CompactEmpty, IndicatorStrip, Pill, SectionBlock, SubsystemChip, useNames } from './shared';

type ProfileTab =
  | 'visao-geral' | 'dados-pessoais' | 'saude' | 'emergencia' | 'historico'
  | 'configuracoes';

const TABS: { slug: ProfileTab; label: string }[] = [
  { slug: 'visao-geral', label: 'Visão geral' },
  { slug: 'dados-pessoais', label: 'Dados pessoais' },
  { slug: 'saude', label: 'Saúde' },
  { slug: 'emergencia', label: 'Emergência' },
  { slug: 'historico', label: 'Histórico' },
  { slug: 'configuracoes', label: 'Configurações' },
];

export function MembroPerfilModule({ id, voltar }: {
  id: string;
  voltar: string | null;
}) {
  const {
    data, currentUser, addRecord, updateRecord, logSensitiveAccess,
    loadSensitiveCollections, toast,
  } = useHub();
  const derived = useMemberDerived();
  const names = useNames();
  const [tab, setTab] = useState<ProfileTab>('visao-geral');
  const [editing, setEditing] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);
  const [emergencyOpen, setEmergencyOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [reveal, setReveal] = useState<{ field: 'cpf' | 'rg'; purpose: string } | null>(null);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [requestKind, setRequestKind] = useState<'correcao' | 'exclusao' | null>(null);
  const [requestMessage, setRequestMessage] = useState('');
  const loggedTabs = useRef<Set<string>>(new Set());

  const member = data.members.find((m) => m.id === id) ?? null;
  const isSelf = currentUser?.id === id;
  const canManage = can(currentUser, 'members.manage');
  const perms = memberPermissions(currentUser);
  const canView = (category: 'dados_pessoais' | 'saude' | 'emergencia') =>
    canAccessCategory(perms, category, isSelf, 'view');
  const canEmergency = can(currentUser, 'members.view_health_data')
    && can(currentUser, 'members.view_emergency_contacts');

  const personal = member ? derived.personalOf(member) : undefined;
  const health = member ? derived.healthOf(member) : undefined;
  const emergencyContacts = member ? derived.emergencyOf(member) : [];
  const detail = member ? derived.detailOf(member) : null;

  // Sensível sob demanda (0018): abrir a aba busca só aquela categoria
  // daquele membro; para terceiro, a store grava o log de consulta
  // ANTES de revelar (uma vez por aba nesta visita). A carga inicial
  // traz só a própria linha — perfil de terceiro não vem no login.
  useEffect(() => {
    if (!member) return;
    const category = tab === 'dados-pessoais' ? 'dados_pessoais'
      : tab === 'saude' ? 'saude'
        : tab === 'emergencia' ? 'emergencia' : null;
    if (!category || !canView(category) || loggedTabs.current.has(tab)) return;
    loggedTabs.current.add(tab);
    void loadSensitiveCollections({
      targetMemberId: member.id, categories: [category],
    }).then((ok) => {
      if (!ok) loggedTabs.current.delete(tab); // permite tentar de novo
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, member?.id]);

  // Logs de acesso também são preguiçosos: só na aba Histórico, para a
  // própria pessoa ou quem tem members.view_access_logs.
  useEffect(() => {
    if (!member || tab !== 'historico') return;
    if (!isSelf && !can(currentUser, 'members.view_access_logs')) return;
    void loadSensitiveCollections({
      targetMemberId: member.id, categories: [], includeAccessLogs: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, member?.id]);

  // Formulário de edição lê os valores atuais das coleções: carrega o
  // alvo (com log de consulta por categoria) antes de abrir, senão o
  // formulário abriria vazio e salvaria por cima do cadastro real.
  const openEditing = async () => {
    if (!member) return;
    if (await loadSensitiveCollections({ targetMemberId: member.id })) {
      setEditing(true);
    }
  };

  const projects = useMemo(() => {
    if (!member) return [];
    const taskProjectIds = new Set(data.tasks
      .filter((t) => t.assignee_ids.includes(member.id) && t.project_id)
      .map((t) => t.project_id));
    return data.projects.filter(
      (p) => p.owner_id === member.id || taskProjectIds.has(p.id));
  }, [data, member]);
  const memberTasks = useMemo(
    () => (member ? data.tasks.filter((t) => t.assignee_ids.includes(member.id)) : []),
    [data, member]);
  const history = useMemo(
    () => data.member_history.filter((h) => h.member_id === id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [data, id]);
  const accessLogs = useMemo(
    () => data.sensitive_access_logs
      .filter((l) => l.target_member_id === id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [data, id]);
  const driverRecord = data.driver_records.find((d) => d.member_id === id);

  if (!can(currentUser, 'members.view_directory')) {
    return <RestrictedNotice what="ver perfis de membros" />;
  }
  if (!member) {
    return (
      <CompactEmpty title="Membro não encontrado"
        hint="O mascote não achou esse cadastro. Volte ao diretório e tente pela busca."
        action={(
          <Link href="/equipe?aba=membros" className={btnPrimary}>
            Voltar para Nossa equipe
          </Link>
        )} />
    );
  }

  const primary = member.primary_subsystem_id ?? member.subsystem_ids[0];
  const backHref = voltar ? `/equipe?${voltar}` : '/equipe?aba=membros';

  const requestUpdate = async () => {
    const ok = await addRecord('member_data_requests', {
      member_id: member.id, requested_by: currentUser?.id,
      kind: 'atualizacao', status: 'aberta',
      message: 'Solicitação de atualização de cadastro.',
    });
    if (ok) {
      await addRecord('notifications', {
        title: 'Atualização de cadastro solicitada',
        body: 'Abra seu perfil em Equipe › Membros para revisar seus dados.',
        href: `/equipe/membros/${member.id}`, user_id: member.id, is_read: false,
      });
      toast(`Atualização solicitada para ${displayName(member)}.`);
    }
  };

  const submitRequest = async () => {
    if (!requestKind) return;
    const ok = await addRecord('member_data_requests', {
      member_id: member.id, requested_by: currentUser?.id, kind: requestKind,
      status: 'aberta', message: requestMessage.trim() || undefined,
    });
    if (ok) {
      toast(requestKind === 'exclusao'
        ? 'Solicitação de exclusão registrada. A Capitania avalia retenção e obrigações antes de excluir.'
        : 'Solicitação de correção registrada.');
      setRequestKind(null);
      setRequestMessage('');
    }
  };

  const confirmReveal = async () => {
    if (!reveal) return;
    const logged = await logSensitiveAccess({
      targetMemberId: member.id, category: 'dados_pessoais',
      action: 'revelacao', purpose: reveal.purpose.trim(),
    });
    if (logged) {
      setRevealed(new Set([...revealed, reveal.field]));
      setReveal(null);
    }
  };

  const infoRow = (label: string, value: React.ReactNode) => (
    <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 border-b border-neutral-100 py-2.5 last:border-0 dark:border-carbon-800">
      <dt className="text-sm font-bold text-neutral-500 dark:text-neutral-400">{label}</dt>
      <dd className="min-w-0 break-words text-right text-sm font-medium">{value}</dd>
    </div>
  );

  return (
    <div>
      <Link href={backHref}
        className="mb-3 inline-flex min-h-10 items-center gap-1.5 text-sm font-bold text-yellow-800 hover:underline dark:text-calango">
        <ArrowLeft size={15} /> Voltar para Nossa equipe
      </Link>

      {/* Banner do perfil */}
      <div className="relative mb-4 overflow-hidden rounded-2xl bg-neutral-950 text-neutral-50">
        <div className="hazard-stripe h-2" aria-hidden />
        <div className="flex flex-wrap items-center gap-4 p-4 sm:p-5">
          <MemberAvatar member={member} size={88} />
          <div className="min-w-0 flex-1">
            <h1 className="break-words font-display text-4xl font-bold uppercase leading-none tracking-wide sm:text-5xl">
              {displayName(member)}
            </h1>
            {displayName(member) !== member.full_name && (
              <p className="mt-1 break-words text-sm text-neutral-400">{member.full_name}</p>
            )}
            <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm">
              <span className="font-bold text-calango">
                {primaryRole(member) ? ROLE_LABELS[primaryRole(member)!] : 'Sem cargo'}
              </span>
              {isLeadership(member) && <Pill tone="yellow">liderança</Pill>}
              <Pill tone={member.status === 'ativo' ? 'green' : member.status === 'pendente' ? 'yellow' : 'neutral'}>
                {SITUATION_LABELS[member.status]}
              </Pill>
              <span className="text-neutral-300">
                Ingresso: {entryLabel(member, data.seasons)}
              </span>
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {member.subsystem_ids.map((sid) => (
                <SubsystemChip key={sid} subsystemId={sid} />
              ))}
              {member.subsystem_ids.length === 0 && <Pill>Sem subsistema</Pill>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {(canManage || isSelf) && (
              <button type="button" className={btnPrimary}
                onClick={() => void openEditing()}>
                <Pencil size={15} /> {isSelf && !canManage ? 'Meu cadastro' : 'Editar'}
              </button>
            )}
            <button type="button" className={btnGhost} onClick={() => setCardOpen(true)}>
              <CreditCard size={15} /> Carteirinha
            </button>
            {(canManage || isSelf) && (
              <button type="button" className={btnGhost} onClick={() => setExportOpen(true)}>
                <Download size={15} /> Ficha
              </button>
            )}
            {canManage && !isSelf && (
              <button type="button" className={btnGhost}
                onClick={() => void requestUpdate()}>
                <RefreshCw size={15} /> Solicitar atualização
              </button>
            )}
            {canEmergency && (
              <button type="button"
                className="inline-flex items-center gap-2 rounded-lg border border-red-500/60 px-3 py-2 text-sm font-bold text-red-600 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950"
                onClick={() => setEmergencyOpen(true)}>
                <Siren size={15} /> Emergência
              </button>
            )}
          </div>
        </div>
      </div>

      {isSelf && detail && detail.status !== 'completo' && (
        <div className="mb-4 rounded-xl border border-calango/60 bg-calango/10 px-4 py-3 text-sm">
          <p className="font-bold">
            Seu cadastro está {COMPLETENESS_LABELS[detail.status].toLowerCase()} ({detail.percent}%)
          </p>
          <p className="text-neutral-600 dark:text-neutral-300">
            Pendente: {detail.pending_fields.join(', ') || 'revisar dados'}.
            {detail.last_updated_at
              && ` Última atualização em ${fmtDate(detail.last_updated_at)}.`}
          </p>
        </div>
      )}

      {/* Abas */}
      <div className="mb-4 flex gap-1 overflow-x-auto border-b border-neutral-200 dark:border-carbon-700"
        role="tablist" aria-label="Seções do perfil">
        {TABS.map((t) => (
          <button key={t.slug} type="button" role="tab" aria-selected={tab === t.slug}
            onClick={() => setTab(t.slug)}
            className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-bold ${tab === t.slug
              ? 'border-calango text-neutral-900 dark:text-neutral-50'
              : 'border-transparent text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200'}`}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'visao-geral' && (
        <div>
          <IndicatorStrip label="Resumo na equipe" items={[
            {
              label: 'Projetos ligados', value: projects.length,
              hint: 'Como responsável ou com tarefa atribuída',
            },
            {
              label: 'Tarefas concluídas',
              value: memberTasks.filter((t) => t.status === 'concluido').length,
              hint: `De ${memberTasks.length} atribuída(s) · toque para ver o histórico`,
              onClick: () => setTab('historico'),
            },
            {
              label: 'Subsistemas', value: member.subsystem_ids.length,
              hint: primary ? `Principal: ${names.subsystem(primary)}` : 'Sem subsistema principal',
            },
            ...((canManage || isSelf) && detail ? [{
              label: 'Completude do cadastro', value: `${detail.percent}%`,
              hint: COMPLETENESS_LABELS[detail.status],
              tone: detail.status === 'completo' ? 'green' as const : 'yellow' as const,
            }] : []),
          ]} />
          <div className="grid gap-4 lg:grid-cols-2">
            <SectionBlock title="Na equipe" subtitle="Dados institucionais do cadastro.">
              <dl>
                {infoRow('Cargos', member.roles.map((r) => ROLE_LABELS[r]).join(', ') || 'Sem cargo')}
                {infoRow('Subsistema principal',
                  primary ? names.subsystem(primary) : '—')}
                {infoRow('Subsistemas',
                  member.subsystem_ids.map((sid) => names.subsystem(sid)).join(', ') || '—')}
                {infoRow('Situação', SITUATION_LABELS[member.status])}
                {infoRow('Ingresso', entryLabel(member, data.seasons))}
                {infoRow('Temporada de ingresso',
                  data.seasons.find((season) => season.id === member.entry_season_id)?.name ?? '—')}
                {infoRow('Curso', member.course ?? '—')}
                {infoRow('Competências', (member.skills ?? []).join(', ') || '—')}
                {(canManage || isSelf) && detail && infoRow('Completude do cadastro',
                  `${COMPLETENESS_LABELS[detail.status]} · ${detail.percent}%`)}
              </dl>
            </SectionBlock>
            <SectionBlock title="Projetos e tarefas" subtitle="Vínculos derivados de projetos e tarefas atribuídas.">
              {projects.length === 0 && memberTasks.length === 0 ? (
                <CompactEmpty title="Nenhum projeto ou tarefa ligado"
                  hint="Projetos e tarefas atribuídos a esta pessoa aparecem aqui automaticamente." />
              ) : (
                <>
                  {projects.map((project) => (
                    <p key={project.id} className="flex flex-wrap items-center gap-2 border-b border-neutral-100 py-2 text-sm last:border-0 dark:border-carbon-800">
                      <Link href={`/projetos/${project.id}`}
                        className="min-w-0 break-words font-semibold hover:text-yellow-800 dark:hover:text-calango">
                        {project.name}
                      </Link>
                      {project.owner_id === member.id && <Pill tone="yellow">responsável</Pill>}
                    </p>
                  ))}
                  <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">
                    {memberTasks.filter((t) => t.status === 'concluido').length} tarefa(s)
                    concluída(s) de {memberTasks.length} atribuída(s).
                  </p>
                </>
              )}
            </SectionBlock>
          </div>
        </div>
      )}

      {tab === 'dados-pessoais' && (
        canView('dados_pessoais') ? (
          <section className={`${cardCls} max-w-2xl p-4`} aria-label="Dados pessoais">
            <h2 className="mb-1 break-words font-display text-lg font-bold uppercase leading-tight tracking-wide">
              Dados pessoais
            </h2>
            <p className="mb-3 flex items-start gap-1.5 text-xs text-neutral-500">
              <ShieldCheck size={14} className="mt-0.5 shrink-0 text-yellow-800 dark:text-calango" />
              Documentos mascarados por padrão. Revelar exige finalidade e
              fica no log de auditoria (sem gravar o valor).
            </p>
            <dl>
              {infoRow('CPF', personal?.cpf ? (
                <span className="inline-flex items-center gap-2">
                  <span className="font-mono">
                    {revealed.has('cpf') || isSelf ? formatCpf(personal.cpf) : maskCpf(personal.cpf)}
                  </span>
                  {!isSelf && !revealed.has('cpf') && (
                    <button type="button" className="inline-flex min-h-10 items-center gap-1 text-xs font-bold text-yellow-800 hover:underline dark:text-calango"
                      onClick={() => setReveal({ field: 'cpf', purpose: '' })}>
                      <Eye size={13} /> Revelar
                    </button>
                  )}
                </span>
              ) : 'Não informado')}
              {infoRow('RG', personal?.rg ? (
                <span className="inline-flex items-center gap-2">
                  <span className="font-mono">
                    {revealed.has('rg') || isSelf
                      ? [personal.rg, personal.rg_issuer, personal.rg_uf].filter(Boolean).join(' ')
                      : maskRg(personal.rg)}
                  </span>
                  {!isSelf && !revealed.has('rg') && (
                    <button type="button" className="inline-flex min-h-10 items-center gap-1 text-xs font-bold text-yellow-800 hover:underline dark:text-calango"
                      onClick={() => setReveal({ field: 'rg', purpose: '' })}>
                      <Eye size={13} /> Revelar
                    </button>
                  )}
                </span>
              ) : 'Não informado')}
              {infoRow('Telefone de contato',
                personal?.phone ? formatPhoneBR(personal.phone) : 'Não informado')}
              {infoRow('E-mail de contato', personal?.contact_email ?? 'Não informado')}
              {infoRow('E-mail de autenticação (login)', member.email)}
              {infoRow('Última atualização', fmtDate(personal?.updated_at))}
            </dl>
          </section>
        ) : (
          <RestrictedNotice what="ver dados pessoais (documentos/contato) desta pessoa" />
        )
      )}

      {tab === 'saude' && (
        canView('saude') ? (
          <section className={`${cardCls} max-w-2xl p-4`} aria-label="Saúde">
            <h2 className="mb-1 break-words font-display text-lg font-bold uppercase leading-tight tracking-wide">
              Saúde (autodeclarada)
            </h2>
            <p className="mb-3 text-xs text-neutral-500">
              Informação autodeclarada, não validada clinicamente e sem
              diagnóstico. Acesso restrito à Capitania, ao Orientador
              (consulta) e à própria pessoa — auditado.
            </p>
            <dl>
              {infoRow('Tipo sanguíneo', bloodTypeLabel(health?.blood_type))}
              {infoRow('Alergias', allergyLabel(health))}
              {infoRow('Última atualização', fmtDate(health?.updated_at))}
            </dl>
            {!health?.blood_type && !health?.allergy_status && (
              <p className="mt-3 text-sm text-neutral-500">
                Nada informado ainda — saúde é opcional e “prefiro não
                informar” é resposta válida.
              </p>
            )}
          </section>
        ) : (
          <RestrictedNotice what="ver dados de saúde desta pessoa" />
        )
      )}

      {tab === 'emergencia' && (
        canView('emergencia') ? (
          <section className={`${cardCls} max-w-2xl p-4`} aria-label="Contatos de emergência">
            <h2 className="mb-3 break-words font-display text-lg font-bold uppercase leading-tight tracking-wide">
              Contatos de emergência
            </h2>
            {emergencyContacts.length === 0 ? (
              <CompactEmpty title="Nenhum contato de emergência cadastrado" />
            ) : (
              [...emergencyContacts]
                .sort((a, b) => Number(b.is_primary) - Number(a.is_primary)
                  || a.sort_order - b.sort_order)
                .map((contact) => (
                  <div key={contact.id}
                    className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 py-3 last:border-0 dark:border-carbon-800">
                    <div>
                      <p className="font-bold">
                        {contact.name}
                        {contact.is_primary && <Pill tone="yellow">principal</Pill>}
                      </p>
                      <p className="text-sm text-neutral-500">{contact.relationship}</p>
                    </div>
                    <a href={`tel:${contact.phone}`}
                      className="font-display text-2xl font-bold text-yellow-800 underline dark:text-calango">
                      {formatPhoneBR(contact.phone)}
                    </a>
                  </div>
                ))
            )}
          </section>
        ) : (
          <RestrictedNotice what="ver contatos de emergência desta pessoa" />
        )
      )}

      {tab === 'historico' && (
        <section className={`${cardCls} max-w-3xl p-4`} aria-label="Histórico">
          <h2 className="mb-3 break-words font-display text-lg font-bold uppercase leading-tight tracking-wide">
            Histórico na equipe
          </h2>
          <ol className="space-y-0">
            {history.map((event) => (
              <li key={event.id}
                className="flex gap-3 border-b border-neutral-100 py-2.5 last:border-0 dark:border-carbon-800">
                <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-calango" aria-hidden />
                <div className="text-sm">
                  <p>{event.detail}</p>
                  <p className="text-xs text-neutral-500">
                    {fmtDateTime(event.created_at)}
                    {event.actor_id && event.actor_id !== member.id
                      ? ` · por ${names.member(event.actor_id)}` : ''}
                  </p>
                </div>
              </li>
            ))}
            <li className="flex gap-3 py-2.5">
              <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-neutral-400" aria-hidden />
              <div className="text-sm">
                <p>Cadastro criado{member.entry_date
                  ? ` · ingresso em ${fmtDate(member.entry_date)}` : ''}.</p>
                <p className="text-xs text-neutral-500">{fmtDateTime(member.created_at)}</p>
              </div>
            </li>
          </ol>
          <div className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
            <p><strong>{projects.length}</strong> projeto(s) ligado(s)</p>
            <p>
              <strong>{memberTasks.filter((t) => t.status === 'concluido').length}</strong>
              {' '}tarefa(s) concluída(s)
            </p>
            <p>
              {driverRecord && (can(currentUser, 'drivers.view') || isSelf)
                ? <><strong>{driverRecord.training_hours}h</strong> de treino de pilotagem</>
                : 'Competições/treinamentos aparecem aqui quando registrados.'}
            </p>
          </div>
          <p className="mt-3 text-xs text-neutral-500">
            Mudanças de cargo/subsistema/situação são registradas
            automaticamente a partir desta versão; passado anterior não é
            inventado.
          </p>
        </section>
      )}

      {tab === 'configuracoes' && (
        <div className="grid max-w-3xl gap-4">
          <section className={`${cardCls} p-4`} aria-label="Configurações do cadastro">
            <h2 className="mb-3 break-words font-display text-lg font-bold uppercase leading-tight tracking-wide">
              Configurações
            </h2>
            <dl>
              {infoRow('Última atualização do cadastro',
                fmtDate(detail?.last_updated_at ?? member.updated_at))}
              {detail && (canManage || isSelf) && infoRow('Completude',
                `${COMPLETENESS_LABELS[detail.status]} · ${detail.percent}%`)}
            </dl>
            <div className="mt-4 flex flex-wrap gap-2">
              {(canManage || isSelf) && (
                <button type="button" className={btnPrimary}
                  onClick={() => void openEditing()}>
                  <Pencil size={15} /> Editar cadastro
                </button>
              )}
              {canManage && !isSelf && (
                <button type="button" className={btnGhost}
                  onClick={() => void requestUpdate()}>
                  <RefreshCw size={15} /> Solicitar atualização
                </button>
              )}
              {isSelf && (
                <>
                  <button type="button" className={btnGhost}
                    onClick={() => setRequestKind('correcao')}>
                    Solicitar correção
                  </button>
                  <button type="button"
                    className="inline-flex items-center gap-2 rounded-lg border border-red-500/60 px-3 py-2 text-sm font-bold text-red-600 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950"
                    onClick={() => setRequestKind('exclusao')}>
                    Solicitar exclusão dos meus dados
                  </button>
                </>
              )}
            </div>
            <p className="mt-4 flex items-start gap-1.5 text-xs text-neutral-500">
              <ShieldCheck size={14} className="mt-0.5 shrink-0 text-yellow-800 dark:text-calango" />
              Privacidade: dado sensível fica em categoria separada, com
              permissão própria, mascaramento e auditoria de acesso sem gravar
              o valor. Finalidade: gestão interna e segurança em oficina,
              viagem e competição. Retenção/base legal a definir pela equipe
              antes de dado real (README).
            </p>
          </section>

          {(isSelf || can(currentUser, 'members.view_access_logs')) && (
            <section className={`${cardCls} p-4`} aria-label="Acessos aos dados sensíveis">
              <h2 className="mb-3 break-words font-display text-lg font-bold uppercase leading-tight tracking-wide">
                Acessos aos dados sensíveis
              </h2>
              {accessLogs.length === 0 ? (
                <CompactEmpty title="Nenhum acesso registrado"
                  hint="Acessos a dados sensíveis desta pessoa aparecem aqui, sem o valor acessado." />
              ) : (
                <ul className="space-y-2 text-sm">
                  {accessLogs.slice(0, 20).map((log) => (
                    <li key={log.id}
                      className="border-b border-neutral-100 pb-2 last:border-0 dark:border-carbon-800">
                      <strong>{log.action}</strong> · {log.category}
                      {' · '}{names.member(log.actor_id)}
                      {' · '}{fmtDateTime(log.created_at)}
                      {log.purpose && (
                        <span className="block text-xs text-neutral-500">
                          Finalidade: {log.purpose}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-xs text-neutral-500">
                O log guarda categoria, ação e finalidade — nunca o valor acessado.
              </p>
            </section>
          )}

          {canManage && data.member_data_requests
            .filter((r) => r.member_id === member.id && r.status === 'aberta').length > 0 && (
            <section className={`${cardCls} p-4`} aria-label="Solicitações abertas">
              <h2 className="mb-3 break-words font-display text-lg font-bold uppercase leading-tight tracking-wide">
                Solicitações abertas
              </h2>
              {data.member_data_requests
                .filter((r) => r.member_id === member.id && r.status === 'aberta')
                .map((req) => (
                  <div key={req.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                    <Pill tone="yellow">{req.kind}</Pill>
                    <span className="flex-1">{req.message ?? 'Sem mensagem'} · {fmtDate(req.created_at)}</span>
                    <button type="button" className={btnGhost}
                      onClick={async () => {
                        if (await updateRecord('member_data_requests', req.id,
                          { status: 'atendida' })) toast('Solicitação marcada como atendida.');
                      }}>
                      Marcar atendida
                    </button>
                  </div>
                ))}
            </section>
          )}
        </div>
      )}

      {editing && (
        <MemberFormModal member={member} onClose={() => setEditing(false)} />
      )}
      {cardOpen && (
        <CarteirinhaModal member={member} onClose={() => setCardOpen(false)} />
      )}
      {emergencyOpen && (
        <EmergencyModal member={member} onClose={() => setEmergencyOpen(false)} />
      )}
      {exportOpen && (
        <ExportMembersModal scope="ficha" memberId={member.id}
          onClose={() => setExportOpen(false)} />
      )}
      {reveal && (
        <Modal open onClose={() => setReveal(null)}
          title={`Revelar ${reveal.field.toUpperCase()}`}>
          <div className="space-y-3 text-sm">
            <p>
              Revelar documento é acesso sensível auditado. Informe a
              finalidade; o valor não entra no log.
            </p>
            <Field label="Finalidade *">
              <input className={inputCls} value={reveal.purpose}
                placeholder="Ex.: conferência para inscrição em competição"
                onChange={(e) => setReveal({ ...reveal, purpose: e.target.value })} />
            </Field>
            <div className="flex justify-end gap-2">
              <button type="button" className={btnGhost}
                onClick={() => setReveal(null)}>Cancelar</button>
              <button type="button" className={btnPrimary}
                disabled={!reveal.purpose.trim()}
                onClick={() => void confirmReveal()}>
                <Eye size={15} /> Registrar e revelar
              </button>
            </div>
          </div>
        </Modal>
      )}
      {requestKind && (
        <Modal open onClose={() => setRequestKind(null)}
          title={requestKind === 'exclusao'
            ? 'Solicitar exclusão dos meus dados'
            : 'Solicitar correção'}>
          <div className="space-y-3 text-sm">
            <p>
              {requestKind === 'exclusao'
                ? 'A solicitação vai para a Capitania, que avalia retenção, obrigações da competição e o que pode ser excluído. Nada é apagado automaticamente.'
                : 'Descreva o que precisa ser corrigido. Você também pode editar direto em "Meu cadastro".'}
            </p>
            <Field label="Mensagem">
              <textarea rows={3} className={inputCls} value={requestMessage}
                onChange={(e) => setRequestMessage(e.target.value)} />
            </Field>
            <div className="flex justify-end gap-2">
              <button type="button" className={btnGhost}
                onClick={() => setRequestKind(null)}>Cancelar</button>
              <button type="button" className={btnPrimary}
                onClick={() => void submitRequest()}>
                Enviar solicitação
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
