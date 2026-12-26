'use client';

// Módulo de Membros, "Nossa equipe": diretório, cards, tabela,
// organograma e busca mostram SÓ dado institucional. Formulário,
// painéis de privacidade e importação/exportação vivem em
// membros-formulario.tsx, membros-paineis.tsx e
// membros-exportacao.tsx (OR7); este arquivo guarda o diretório e
// re-exporta o resto para não quebrar imports existentes.

import { Archive, ArchiveRestore, ChevronDown, ChevronRight, Download, LayoutGrid, List, MoreVertical, Network, Pencil, Plus, Siren, SlidersHorizontal, Upload, X } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { fmtDate } from '@/lib/format';
import { COMPLETENESS_LABELS, EMPTY_FILTERS, SITUATION_LABELS, buildOrgChart, displayName, entryLabel, filterMembers, isLeadership, memberStats, primaryRole, sortMembers, type DirectoryFilters, type MemberSortKey, type OrgNode } from '@/lib/members';
import { canHierarquia as can, canManageNucleos, gestaoNucleoPendency, nucleosOfMember, singleRoleOf } from '@/lib/hierarquia';
import { useHub } from '@/lib/store';
import { ROLE_LABELS, type Member, type RoleSlug } from '@/lib/types';
import { btnGhost, btnPrimary, cardCls, Field, inputCls, RestrictedNotice, useFocusTrap } from '../ui';
import { HierarchyNoticeBanner, MemberIdentityPills, NucleosGestaoPanel } from './hierarquia-panels';
import { CompactEmpty, FilterBar, IndicatorStrip, Pill, SubsystemChip } from './shared';
import { seasonLabel, sortSeasons } from '@/lib/seasons';
import {
  CompletenessPill, DataRequestsPanel, ExportAuditPanel, MemberAvatar,
  PrivacyPolicyPanel, useMemberDerived,
} from './membros-paineis';
import { MemberFormModal } from './membros-formulario';
import {
  CarteirinhaModal, EmergencyModal, ExportMembersModal,
  ImportMembersModal, type ExportScope,
} from './membros-exportacao';

// Compatibilidade (OR7): quem importava de membros.tsx continua
// importando daqui; a implementação vive nos arquivos por
// responsabilidade (paineis, formulario, exportacao).
export {
  DataRequestsPanel, ExportAuditPanel, MemberAvatar, PrivacyPolicyPanel,
  useMemberDerived, usePrivacyPolicy,
} from './membros-paineis';
export { FORM_STEPS, MemberFormModal } from './membros-formulario';
export {
  CarteirinhaModal, EmergencyModal, ExportMembersModal,
  ImportMembersModal, type ExportScope,
} from './membros-exportacao';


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
        {/* OR6: diretório leve, primeira pessoa mais cedo na tela. */}
        <div className="flex flex-wrap items-center gap-3 p-3 sm:p-4">
          <Image src="/mascote-calangotec.png" alt="" width={48} height={72} sizes="36px"
            className="hidden h-16 w-auto rounded-lg object-cover sm:block" />
          <div className="min-w-0 flex-1">
            <h1 className="font-title text-[clamp(1.75rem,7vw,2.25rem)] leading-[1.02]">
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
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/70 border-l-4 bg-amber-50 px-4 py-3 dark:bg-amber-950">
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
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold ${view === value ? 'bg-neutral-900 text-white dark:bg-neutral-100 dark:text-black' : 'text-neutral-600 dark:text-neutral-300'}`}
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
                          className="block break-words font-display text-xl font-bold leading-[1.05] hover:text-yellow-800 dark:hover:text-calango">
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
