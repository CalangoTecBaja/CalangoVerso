'use client';

// Módulo de Membros, "Nossa equipe": diretório, cards, tabela,
// organograma e busca mostram SÓ dado institucional. Formulário,
// painéis de privacidade e importação/exportação vivem em
// membros-formulario.tsx, membros-paineis.tsx e
// membros-exportacao.tsx (OR7); este arquivo guarda o diretório e
// re-exporta o resto para não quebrar imports existentes.

import { Archive, ArchiveRestore, Download, LayoutGrid, List, MoreVertical, Network, Pencil, Plus, Siren, SlidersHorizontal, Upload, X } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { fmtDate } from '@/lib/format';
import { COMPLETENESS_LABELS, EMPTY_FILTERS, SITUATION_LABELS, buildOrgChart, displayName, entryLabel, filterMembers, fullNameWorthShowing, memberStats, primaryRole, sortMembers, type DirectoryFilters, type MemberSortKey, type OrgChart, type OrgPerson, type OrgSubsystemCard } from '@/lib/members';
import { canHierarquia as can, isSubsystemGerente, isSystemAdmin, gestaoNucleoPendency, nucleosOfMember, primarySubsystemIdOf } from '@/lib/hierarquia';
import { useHub } from '@/lib/store';
import { pendingRegistrationsCount } from '@/lib/cadastros-pendentes';
import { visibleMembers } from '@/lib/conta-oculta';
import { subsystemColor } from '@/lib/schedule';
import { ROLE_LABELS, type Member, type RoleSlug } from '@/lib/types';
import { btnGhost, btnPrimary, cardCls, Field, inputCls, PageHeader, RestrictedNotice, TYPE_SCALE, useFocusTrap } from '../ui';
import { HierarchyNoticeBanner, MemberIdentityPills } from './hierarquia-panels';
import { CompactEmpty, FilterBar, IndicatorStrip, Pill, SubsystemChip } from './shared';
import { SeasonYearSelect } from '../season-year-select';
import { SubsystemIcon } from '../subsystem-icon';
import {
  CompletenessPill, MemberAvatar, useMemberDerived,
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
  DataRequestsPanel, MemberAvatar, PrivacyPolicyPanel,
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
  // Criar conta direto é do selo de administrador (0069), mesmo sem
  // members.manage: o botão aparece para o selo e o servidor confere.
  const canCreateAccount = mode === 'supabase' && isSystemAdmin(currentUser);
  // Gerente edita a ficha institucional do subsistema dele, sem
  // aprovar cadastro nem conceder cargo além de Líder.
  const canEditFicha = (m: Member) => canManage || currentUser?.id === m.id
    || Boolean(currentUser
      && isSubsystemGerente(currentUser, primarySubsystemIdOf(m)));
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

  // Conta oculta (0084) fora do hall para os outros, inclusive
  // comando e selo: ela só aparece no bloco Contas ocultas da
  // Administração. A própria pessoa continua vendo a si mesma.
  const hallMembers = useMemo(
    () => visibleMembers(data.members, currentUser?.id),
    [data.members, currentUser?.id]);
  const stats = useMemo(
    () => memberStats(hallMembers, data.subsystems),
    [hallMembers, data.subsystems]);
  // Modo real: pendentes são cadastros sem perfil (fila da Administração).
  const pendentesCount = pendingRegistrationsCount({
    mode, currentUser, pendingRegistrations, members: data.members,
  });
  const canSeeCompleteness = (m: Member) => canManage || currentUser?.id === m.id;
  const filtered = useMemo(() => filterMembers(hallMembers, filters, {
    subsystems: data.subsystems,
    // Diretório sem e-mail de login de terceiro (0048): busca só
    // encontra o próprio e-mail, que vem da sessão.
    canSeeEmail: (m) => currentUser?.id === m.id,
    completenessOf: (m) => derived.detailOf(m).status,
  }), [data, hallMembers, filters, currentUser, derived]);
  const sorted = useMemo(() => sortMembers(filtered, sortKey, sortDir, {
    subsystems: data.subsystems,
    completenessOf: (m) => derived.detailOf(m).percent,
  }), [filtered, sortKey, sortDir, data.subsystems, derived]);
  const pageRows = sorted.slice((page - 1) * pageSize, page * pageSize);
  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const org = useMemo(
    () => buildOrgChart(hallMembers, data.subsystems, gestaoNucleos, nucleoMembers),
    [data, hallMembers, gestaoNucleos, nucleoMembers]);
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
        <h1 className={TYPE_SCALE.pagina}>Nossa equipe</h1>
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
      <Field label="Ano de ingresso">
        <SeasonYearSelect
          seasons={data.seasons}
          value={filters.entrySeasonId}
          onChange={(seasonId) => setFilters({ ...filters, entrySeasonId: seasonId })}
          emptyLabel="Todos"
          ariaLabel="Ano de ingresso"
          includeArchived
        />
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

  const memberMenu = (m: Member, frameless = false) => (
    <div className="relative">
      <button type="button" aria-label={`Ações de ${displayName(m)}`}
        aria-expanded={openMenu === m.id}
        className={frameless
          ? 'grid h-10 w-10 place-items-center rounded-lg text-neutral-600 hover:bg-neutral-100 hover:text-neutral-800 dark:text-neutral-400 dark:hover:bg-carbon-800 dark:hover:text-neutral-100'
          : 'grid h-10 w-10 place-items-center rounded-lg border border-neutral-300 dark:border-carbon-700'}
        onClick={() => setOpenMenu(openMenu === m.id ? null : m.id)}>
        <MoreVertical size={16} />
      </button>
      {openMenu === m.id && (
        <div className="absolute right-0 z-30 mt-1 w-56 rounded-xl border border-neutral-200 bg-white p-1.5 shadow-xl dark:border-carbon-700 dark:bg-carbon-850"
          role="menu">
          <Link href={profileHref(m)} role="menuitem"
            className="flex min-h-10 items-center rounded-lg px-3 py-2 text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800">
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
      {/* Cabeçalho único, variante banner (C2). "Nossa equipe" é
          exceção declarada de título (aba Membros); OR6: diretório
          leve, primeira pessoa mais cedo na tela. */}
      <PageHeader
        variant="banner"
        title={<>Nossa <span className="text-calango">equipe</span></>}
        description={mode === 'demo'
          ? 'Dados de demonstração [DEMO], fictícios.' : undefined}
        media={(
          <Image src="/mascote-calangotec.png" alt="" width={48} height={72} sizes="36px"
            className="hidden h-16 w-auto rounded-lg object-cover sm:block" />
        )}
        actions={(
          <>
            {canEmergency && (
              <button type="button"
                className="inline-flex items-center gap-2 rounded-lg border border-red-500/60 px-3 py-2 text-sm font-bold text-red-300 hover:bg-red-950"
                onClick={() => setEmergencyMember('choose')}>
                <Siren size={16} /> Emergência
              </button>
            )}
            {canCreateAccount && !canManage && (
              <button type="button" className={btnPrimary} onClick={() => setFormMember('new')}>
                <Plus size={16} /> Novo membro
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
          </>
        )}
      />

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
          role="group" aria-label="Visão do diretório">
          {([
            ['cards', LayoutGrid, 'Cards'],
            ['tabela', List, 'Tabela'],
            ['organograma', Network, 'Organograma'],
          ] as const).map(([value, Icon, label]) => (
            <button key={value} type="button" aria-pressed={view === value}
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
            <OrgChartView
              org={org}
              profileHref={profileHref}
              subsystemFilter={filters.subsystemId}
              highlightedIds={new Set(
                (JSON.stringify(filters) === JSON.stringify(EMPTY_FILTERS)
                  ? [] : filtered.filter((m) => m.status === 'ativo'))
                  .map((m) => m.id))}
              filtering={JSON.stringify(filters) !== JSON.stringify(EMPTY_FILTERS)}
            />
          ) : filtered.length === 0 ? (
            <CompactEmpty title="Ninguém por aqui ainda"
              action={(
                <button type="button" className={btnGhost}
                  onClick={() => setFilters(EMPTY_FILTERS)}>
                  Limpar filtros
                </button>
              )} />
          ) : view === 'cards' ? (
            <div className="grid auto-rows-fr gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {filtered.map((m) => {
                const detail = derived.detailOf(m);
                const primary = m.primary_subsystem_id ?? m.subsystem_ids[0];
                const primarySub = data.subsystems.find((sub) => sub.id === primary);
                const accent = primarySub ? subsystemColor(primarySub) : '#737373';
                const nucleo = nucleosOfMember(m, gestaoNucleos, nucleoMembers, data.subsystems)[0];
                const pendency = gestaoNucleoPendency(m, data.subsystems, nucleoMembers);
                const barColor = detail.status === 'aguardando' ? '#737373' : '#F59E0B';
                // Ficha completa não avisa: só a incompleta mostra
                // porcentagem, e sem reservar faixa no rodapé.
                const showCompleteness = canSeeCompleteness(m) && detail.percent < 100;
                return (
                  <article key={m.id}
                    className={`${cardCls} member-card flex h-full flex-col gap-2 px-4 py-3.5 transition-colors`}
                    style={{
                      '--member-accent': accent,
                      borderTop: `4px solid ${accent}`,
                    } as CSSProperties}>
                    <div className="flex items-start gap-3">
                      <MemberAvatar member={m} size={48} accentColor={accent} />
                      <div className="min-w-0 flex-1">
                        <Link href={profileHref(m)} title={m.full_name}
                          className="line-clamp-2 min-h-[2.55rem] break-normal font-display text-[17px] font-bold leading-[1.2] [hyphens:none] hover:text-yellow-800 dark:hover:text-calango">
                          {displayName(m)}
                        </Link>
                        <p className="h-[0.875rem] truncate text-[11px] leading-[0.875rem] text-neutral-600 dark:text-neutral-400"
                          title={fullNameWorthShowing(m) ? m.full_name : undefined}>
                          {fullNameWorthShowing(m) ? m.full_name : '\u00a0'}
                        </p>
                        <p className="mt-0.5 flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="text-sm font-bold leading-5 text-yellow-800 dark:text-calango">
                            {primaryRole(m) ? ROLE_LABELS[primaryRole(m)!] : 'Sem cargo'}
                          </span>
                          <MemberIdentityPills member={m} hideRole />
                          {m.status !== 'ativo' && (
                            <Pill tone={m.status === 'pendente' ? 'yellow' : 'neutral'}>
                              {SITUATION_LABELS[m.status]}
                            </Pill>
                          )}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-start gap-1.5">
                        {canEmergency && (
                          <button type="button"
                            aria-label={`Modo emergência de ${displayName(m)}`}
                            title="Modo emergência (finalidade + log antes de revelar)"
                            className="grid h-10 w-10 place-items-center rounded-lg border border-red-500/60 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950"
                            onClick={() => setEmergencyMember(m)}>
                            <Siren size={16} />
                          </button>
                        )}
                        {memberMenu(m, true)}
                      </div>
                    </div>
                    <div className="min-h-[2.5rem]">
                      <p className="flex min-h-5 items-center gap-2">
                        {primarySub ? (
                          <>
                            <SubsystemIcon slug={primarySub.slug} size={20} color={accent} />
                            <span className="member-accent-text truncate text-sm font-bold"
                              style={{ '--member-accent': accent } as CSSProperties}>
                              {primarySub.name}
                            </span>
                          </>
                        ) : (
                          <span className="text-sm font-semibold text-neutral-600 dark:text-neutral-400">
                            Sem subsistema
                          </span>
                        )}
                        {m.subsystem_ids.length > 1 && (
                          <span className="shrink-0 text-xs text-neutral-600 dark:text-neutral-400">
                            +{m.subsystem_ids.length - 1} {m.subsystem_ids.length - 1 === 1 ? 'subsistema' : 'subsistemas'}
                          </span>
                        )}
                      </p>
                      <p className="h-5 truncate pl-7 text-sm leading-5 text-neutral-600 dark:text-neutral-400"
                        title={nucleo ? nucleo.nucleo.name : undefined}>
                        {nucleo
                          ? `${nucleo.nucleo.name}${nucleo.isLeader ? ' · liderança' : ''}`
                          : pendency
                            ? <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">Pendência: núcleo de Gestão não selecionado.</span>
                            : '\u00a0'}
                      </p>
                    </div>
                    <div className="relative mt-auto border-t border-neutral-200 pt-2.5 dark:border-carbon-700">
                      {showCompleteness && (
                        <div className="absolute right-0 top-2.5 flex items-center gap-2">
                          <div className="hidden h-1.5 w-14 overflow-hidden rounded-full bg-neutral-200 min-[420px]:block dark:bg-carbon-800"
                            role="img"
                            aria-label={`Ficha em ${detail.percent}%`}>
                            <div className="h-full rounded-full" style={{
                              backgroundColor: barColor,
                              width: `${detail.percent}%`,
                            }} />
                          </div>
                          <span className="shrink-0 text-xs font-semibold leading-4"
                            style={{ color: barColor }}>
                            {`Ficha em ${detail.percent}%`}
                          </span>
                        </div>
                      )}
                      <dl className="grid grid-cols-[5.25rem_1fr] gap-x-4">
                        <div className="min-w-0">
                          <dt className="text-[11px] font-bold uppercase leading-4 tracking-wide text-neutral-600 dark:text-neutral-400">Ingresso</dt>
                          <dd className="mt-0.5 min-h-[2.25rem] break-normal text-sm leading-[1.125rem] [hyphens:none]">
                            {entryLabel(m, data.seasons)}
                          </dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-[11px] font-bold uppercase leading-4 tracking-wide text-neutral-600 dark:text-neutral-400">Curso</dt>
                          <dd className={`mt-0.5 line-clamp-2 min-h-[2.25rem] break-normal text-sm leading-[1.125rem] [hyphens:none] ${m.course ? '' : 'text-neutral-600 dark:text-neutral-400'}`}
                            title={m.course ?? undefined}>
                            {m.course ?? 'Não informado'}
                          </dd>
                        </div>
                      </dl>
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
                            {nucleosOfMember(m, gestaoNucleos, nucleoMembers, data.subsystems).length > 0 && (
                              <span className="mt-1 block break-words text-xs leading-snug text-neutral-600 dark:text-neutral-400">
                                {nucleosOfMember(m, gestaoNucleos, nucleoMembers, data.subsystems)
                                  .map((row) => `${row.nucleo.name}${row.isLeader ? ' (liderança)' : ''}`)
                                  .join(', ')}
                              </span>
                            )}
                            {gestaoNucleoPendency(
                              m, data.subsystems, nucleoMembers) && (
                              <span className="mt-1 block text-xs font-semibold text-amber-700 dark:text-amber-300">
                                Pendência: núcleo de Gestão não selecionado.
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
              <h2 className="font-title text-xl ">Filtros</h2>
              <button ref={filtersCloseRef} type="button" aria-label="Fechar filtros"
                className="grid h-10 w-10 place-items-center rounded-lg border border-neutral-300 dark:border-carbon-700"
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

      {/* Núcleos de Gestão moram só na Administração, onde o comando
          aprova cadastro já escolhendo o núcleo. Aqui era porta
          duplicada com os mesmos botões. Solicitação de dados e
          política de privacidade moram no perfil, em Configurações,
          sem quadros no fim do diretório. */}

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

function OrgPersonRow({ person, profileHref, highlighted, roleLabel, muted = false }: {
  person: OrgPerson;
  profileHref: (m: Member) => string;
  highlighted: boolean;
  roleLabel?: string;
  muted?: boolean;
}) {
  const m = person.member;
  const also = person.alsoIn.length
    ? `também em ${person.alsoIn.join(', ')}` : '';
  return (
    <li className={`flex min-h-11 items-center gap-2.5 rounded-lg px-2 py-1.5 ${
      highlighted
        ? 'bg-calango/15 ring-1 ring-calango'
        : ''} ${muted ? 'opacity-60' : ''}`}>
      <MemberAvatar member={m} size={34} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <Link href={profileHref(m)}
            className="break-normal font-semibold leading-snug [hyphens:none] hover:text-yellow-800 dark:hover:text-calango">
            {displayName(m)}
          </Link>
          <MemberIdentityPills member={m} hideRole />
        </span>
        {(roleLabel || also) && (
          <span className="block break-normal text-xs leading-snug text-neutral-600 [hyphens:none] dark:text-neutral-400">
            {[roleLabel, also].filter(Boolean).join(' · ')}
          </span>
        )}
      </span>
    </li>
  );
}

function OrgLeadershipLine({ label, people, profileHref, highlightedIds }: {
  label: string;
  people: OrgPerson[];
  profileHref: (m: Member) => string;
  highlightedIds: Set<string>;
}) {
  return (
    <div className="flex flex-wrap items-start gap-x-2 gap-y-1">
      <span className="pt-2 text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
        {label}
      </span>
      {people.length ? (
        <ul className="min-w-0 flex-1">
          {people.map((person) => (
            <OrgPersonRow key={person.member.id} person={person}
              profileHref={profileHref}
              highlighted={highlightedIds.has(person.member.id)} />
          ))}
        </ul>
      ) : (
        <span className="pt-1.5 text-sm font-semibold text-amber-700 dark:text-amber-300">
          vaga aberta
        </span>
      )}
    </div>
  );
}

function OrgSubsystemCardView({ card, profileHref, highlightedIds, showSecondary }: {
  card: OrgSubsystemCard;
  profileHref: (m: Member) => string;
  highlightedIds: Set<string>;
  showSecondary: boolean;
}) {
  const sub = card.subsystem;
  const isGestao = sub.slug === 'gestao' || sub.name === 'Gestão';
  const roleOf = (person: OrgPerson) => {
    const role = primaryRole(person.member);
    return role ? ROLE_LABELS[role] : 'Sem cargo';
  };
  const row = (person: OrgPerson, withRole = true, muted = false) => (
    <OrgPersonRow key={`${muted ? 'sec-' : ''}${person.member.id}`}
      person={person} profileHref={profileHref} muted={muted}
      highlighted={highlightedIds.has(person.member.id)}
      roleLabel={withRole ? roleOf(person) : undefined} />
  );
  return (
    <article className={`${cardCls} p-4`}>
      <header className="flex items-center gap-2.5">
        <SubsystemIcon slug={sub.slug} size={34} color={sub.color} />
        <h3 className="min-w-0 flex-1 break-normal font-title text-xl leading-tight [hyphens:none]">
          {sub.name}
        </h3>
        <span className="shrink-0 text-sm text-neutral-600 dark:text-neutral-400">
          {card.count} {card.count === 1 ? 'pessoa' : 'pessoas'}
        </span>
      </header>
      <div className="mt-2 space-y-1 border-b border-neutral-200 pb-2 dark:border-carbon-700">
        <OrgLeadershipLine label="Gerente" people={card.gerentes}
          profileHref={profileHref} highlightedIds={highlightedIds} />
        {!isGestao && (
          <OrgLeadershipLine label="Líder" people={card.lideres}
            profileHref={profileHref} highlightedIds={highlightedIds} />
        )}
      </div>
      {card.nucleos.length > 0 ? (
        <div className="mt-3 space-y-4">
          {card.nucleos.map(({ nucleo, leader, people, count }) => (
            <section key={nucleo.id} aria-label={nucleo.name}>
              <h4 className="flex flex-wrap items-baseline gap-x-2 text-sm font-bold">
                {nucleo.name}
                <span className="text-xs font-normal text-neutral-600 dark:text-neutral-400">
                  {count} {count === 1 ? 'pessoa' : 'pessoas'}
                </span>
              </h4>
              <ul className="mt-1">
                {leader
                  ? row(leader, false)
                  : (
                    <li className="px-2 py-1 text-sm font-semibold text-amber-700 dark:text-amber-300">
                      Líder: vaga aberta
                    </li>
                  )}
                {people.map((person) => row(person))}
              </ul>
            </section>
          ))}
          {card.semNucleo.length > 0 && (
            <section aria-label="Sem núcleo">
              <h4 className="text-sm font-bold text-amber-700 dark:text-amber-300">
                Sem núcleo
              </h4>
              <p className="text-xs text-neutral-600 dark:text-neutral-400">
                Pendência: núcleo de Gestão a preencher.
              </p>
              <ul className="mt-1">
                {card.semNucleo.map((person) => row(person))}
              </ul>
            </section>
          )}
        </div>
      ) : card.people.length ? (
        <ul className="mt-2">{card.people.map((person) => row(person))}</ul>
      ) : (
        <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">
          Nenhum membro ou trainee neste subsistema.
        </p>
      )}
      {showSecondary && card.secondary.length > 0 && (
        <div className="mt-3 border-t border-dashed border-neutral-300 pt-2 dark:border-carbon-700">
          <h4 className="text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
            Participa também
          </h4>
          <ul className="mt-1">
            {card.secondary.map((person) => row(person, true, true))}
          </ul>
        </div>
      )}
    </article>
  );
}

function OrgChartView({ org, profileHref, subsystemFilter, highlightedIds, filtering }: {
  org: OrgChart;
  profileHref: (m: Member) => string;
  subsystemFilter: string;
  highlightedIds: Set<string>;
  filtering: boolean;
}) {
  const [showSecondary, setShowSecondary] = useState(false);
  const cards = subsystemFilter
    ? org.cards.filter((card) => card.subsystem.id === subsystemFilter)
    : org.cards;
  const command: [string, OrgPerson[]][] = [
    ['Capitania', org.capitania],
    ['Vice-capitania', org.viceCapitania],
    ['Orientador', org.orientadores],
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="min-w-0 flex-1 text-sm text-neutral-600 dark:text-neutral-300">
          <strong className="text-neutral-900 dark:text-neutral-50">
            {org.activeCount} {org.activeCount === 1 ? 'pessoa ativa' : 'pessoas ativas'}
          </strong>
          {' · '}{org.cards.length} {org.cards.length === 1 ? 'subsistema' : 'subsistemas'}
          {org.nucleosSemLider > 0 && (
            <> · {org.nucleosSemLider} {org.nucleosSemLider === 1 ? 'núcleo sem líder' : 'núcleos sem líder'}</>
          )}
          {org.semSubsistema.length > 0 && (
            <> · {org.semSubsistema.length} sem subsistema</>
          )}
          {filtering && (
            <> · {highlightedIds.size} {highlightedIds.size === 1 ? 'pessoa destacada' : 'pessoas destacadas'} pela busca e filtros</>
          )}
        </p>
        <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={showSecondary}
            onChange={(e) => setShowSecondary(e.target.checked)}
            className="h-5 w-5 accent-yellow-400" />
          Mostrar vínculos secundários
        </label>
      </div>

      {!subsystemFilter && (
        <section className={`${cardCls} p-4`} aria-label="Comando">
          <h3 className="font-title text-xl leading-tight">Comando</h3>
          <div className="mt-2 grid gap-4 sm:grid-cols-3">
            {command.map(([label, people]) => (
              <div key={label}>
                <h4 className="text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                  {label}
                </h4>
                {people.length ? (
                  <ul className="mt-1">
                    {people.map((person) => (
                      <OrgPersonRow key={person.member.id} person={person}
                        profileHref={profileHref}
                        highlighted={highlightedIds.has(person.member.id)} />
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 px-2 text-sm font-semibold text-amber-700 dark:text-amber-300">
                    vaga aberta
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="grid items-start gap-4 xl:grid-cols-2">
        {cards.map((card) => (
          <OrgSubsystemCardView key={card.subsystem.id} card={card}
            profileHref={profileHref} highlightedIds={highlightedIds}
            showSecondary={showSecondary} />
        ))}
      </div>
      {cards.length === 0 && (
        <CompactEmpty title="Nenhum subsistema neste filtro" />
      )}

      {!subsystemFilter && org.semSubsistema.length > 0 && (
        <section className={`${cardCls} p-4`} aria-label="Sem subsistema">
          <h3 className="flex flex-wrap items-baseline gap-x-2 font-title text-xl leading-tight">
            Sem subsistema
            <span className="text-sm font-normal text-neutral-600 dark:text-neutral-400">
              {org.semSubsistema.length} {org.semSubsistema.length === 1 ? 'pessoa' : 'pessoas'}
            </span>
          </h3>
          <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
            Pendência de vínculo, fora da hierarquia dos cartões.
          </p>
          <ul className="mt-2 grid gap-x-4 sm:grid-cols-2">
            {org.semSubsistema.map((person) => (
              <OrgPersonRow key={person.member.id} person={person}
                profileHref={profileHref}
                highlighted={highlightedIds.has(person.member.id)}
                roleLabel={primaryRole(person.member)
                  ? ROLE_LABELS[primaryRole(person.member)!] : 'Sem cargo'} />
            ))}
          </ul>
        </section>
      )}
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
