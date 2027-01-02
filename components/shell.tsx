'use client';

/**
 * Casca da aplicação (P1, seções 9–11): sidebar com grupos recolhíveis,
 * modo compacto com tooltip e indicadores discretos
 * de pendência; cabeçalho com busca global Ctrl+K, temporada/protótipo
 * só onde filtram (Projetos), tema, notificações e perfil; drawer mobile.
 * Preferências (recolhido e grupos fechados) ficam
 * em localStorage POR USUÁRIO (lib/preferences.ts) — nenhum dado
 * sensível, nenhuma alteração da organização institucional (grupos/ordem
 * continuam os de lib/nav.ts). A chave global pré-P3 é adotada uma vez
 * pelo primeiro usuário e removida.
 */

import dynamic from 'next/dynamic';
import Image from 'next/image';
import Link, { useLinkStatus } from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Bell, ChevronDown, LayoutGrid, LoaderCircle, LogOut, Menu, Moon,
  Package, PanelLeftClose, PanelLeftOpen, Settings, Sun, X,
} from 'lucide-react';
import {
  Suspense, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react';
import {
  findHubByPathname, hubEntryHref, mobilePrimaryHubs,
  prototypesForSeason, prototypeSelectionForSeason, resolveLegacyHref,
  visibleHubs, type Hub, type NavGroup,
} from '@/lib/nav';
import { NAV_ICONS } from './nav-icons';
import { prototypeSeasonLabel } from '@/lib/seasons';
import type { Prototype, Season } from '@/lib/types';
import { SeasonYearSelect } from './season-year-select';
import { notificationsForUser } from '@/lib/notifications';
import { canHierarquia as can } from '@/lib/hierarquia';
import { blockedTaskIds, isTaskOverdue } from '@/lib/schedule';
import { useHub } from '@/lib/store';
import { memberRoleSummary } from '@/lib/hierarquia';
import {
  legacyShellStorageKey, readPref, removePref, shellStorageKey, writePref,
} from '@/lib/preferences';
import { BrandLoadingScreen } from './brand-loading';
import { GlobalSearch } from './global-search';
import { useTheme } from './preferences';
import { EmptyState, useFocusTrap } from './ui';
import { safeInternalNext } from '@/lib/safe-next';
import {
  profileGate, summarizeCollectionLoad,
} from '@/lib/collection-load';

// Onda C: launcher único do assistente (Dicas + Perguntar num painel
// só, components/assistente-launcher.tsx), chunk próprio fora do First
// Load. Sem fallback visual: botão provisório piscando a cada tela
// seria ruído. Em /cali o próprio launcher some para não cobrir o
// compositor; modo ocultado nas preferências não ressuscita.
const AssistenteLauncher = dynamic(
  () => import('./assistente-launcher').then((m) => m.AssistenteLauncher),
  { ssr: false },
);

export { useTheme } from './preferences';

interface ShellPrefs {
  collapsed: boolean;
  closedGroups: NavGroup[];
}

const EMPTY_PREFS: ShellPrefs = {
  collapsed: false, closedGroups: [],
};

function parseShellPrefs(saved: string | null): ShellPrefs {
  const raw = JSON.parse(saved ?? '{}') as Partial<ShellPrefs>;
  return {
    collapsed: raw.collapsed === true,
    closedGroups: Array.isArray(raw.closedGroups)
      ? raw.closedGroups.filter((g): g is NavGroup =>
        g === 'Dia a dia' || g === 'Carro' || g === 'Gestão') : [],
  };
}

function loadPrefs(userId: string): ShellPrefs {
  try {
    let saved = readPref(shellStorageKey(userId));
    if (saved === null) {
      // Migração P3: a preferência global antiga vira a deste usuário
      // (primeiro a entrar) e a chave global some: ninguém herda a
      // sidebar de outra pessoa ao trocar de perfil no mesmo navegador.
      // O formato gravado é o atual, sem campos de versões anteriores.
      const legacy = readPref(legacyShellStorageKey());
      if (legacy !== null) {
        const migrated = parseShellPrefs(legacy);
        writePref(shellStorageKey(userId), JSON.stringify(migrated));
        removePref(legacyShellStorageKey());
        return migrated;
      }
    }
    return parseShellPrefs(saved);
  } catch {
    return EMPTY_PREFS;
  }
}

interface HubBadge {
  count: number; label: string;
  /** OR6: o selo promete um recorte e leva a ele (link próprio ao
   *  lado do hub), nunca à entrada genérica do hub. */
  href?: string;
  /** Sem href, ação local (abrir notificações no cabeçalho). */
  action?: 'notificacoes';
}


/**
 * Seletor temporada/protótipo do cabeçalho. Visível na aba Projetos
 * (pathname === '/projetos' sem a aba Mapa), onde a seleção filtra de
 * verdade, e nas demais telas só com seleção ativa, para limpar sem
 * voltar. No Início nunca: o dashboard ignora a seleção.
 */
function SeasonPrototypeSelector({
  pathname, seasons, prototypes, selectedSeasonId, selectedPrototypeId,
  onSeasonChange, setSelectedSeasonId, setSelectedPrototypeId,
}: {
  pathname: string;
  seasons: Season[];
  prototypes: Prototype[];
  selectedSeasonId: string | null;
  selectedPrototypeId: string | null;
  onSeasonChange: (seasonId: string | null) => void;
  setSelectedSeasonId: (seasonId: string | null) => void;
  setSelectedPrototypeId: (prototypeId: string | null) => void;
}) {
  const aba = useSearchParams().get('aba');
  const seasonPrototypes = prototypesForSeason(prototypes, selectedSeasonId);
  const selectedSeason = seasons.find((s) => s.id === selectedSeasonId);
  const selectedPrototype = prototypes.find((p) => p.id === selectedPrototypeId);
  const selectCls = 'density-target min-h-10 w-full min-w-0 rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-sm dark:border-carbon-700 dark:bg-carbon-850';
  const filtersHere = pathname === '/projetos' && aba !== 'mapa-dependencias';
  if (pathname === '/inicio'
    || !(filtersHere || selectedSeasonId || selectedPrototypeId)) {
    return null;
  }
  return (
    <div className="order-4 flex w-full min-w-0 items-center gap-2 xl:order-none xl:w-auto">
      <label className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-400 xl:flex-none">
        <span className="hidden shrink-0 xl:inline">Vendo</span>
        <SeasonYearSelect
          seasons={seasons}
          value={selectedSeasonId}
          onChange={(seasonId) => onSeasonChange(seasonId || null)}
          emptyLabel="Todos os anos"
          ariaLabel="Selecionar ano do recorte"
          title={selectedSeason
            ? `Recorte de visualização: ${selectedSeason.year}. Restringe os protótipos e o que filtra por eles.`
            : 'Recorte de visualização: todos os anos'}
          className={`${selectCls} xl:w-36`}
          includeArchived
        />
      </label>
      <label className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-400 xl:flex-none">
        <span className="hidden shrink-0 xl:inline">Protótipo</span>
        <select
          aria-label="Selecionar protótipo"
          title={selectedPrototype
            ? `Protótipo: ${selectedPrototype.name}`
            : selectedSeason
              ? `Protótipos de ${selectedSeason.year}`
              : 'Protótipo: todos'}
          value={selectedPrototypeId ?? ''}
          onChange={(e) => setSelectedPrototypeId(e.target.value || null)}
          className={`${selectCls} xl:w-44`}
        >
          <option value="">
            {selectedSeason ? 'Todos do ano' : 'Todos os protótipos'}
          </option>
          {seasonPrototypes.map((p) => (
            <option key={p.id} value={p.id}>{prototypeSeasonLabel(p, seasons)}</option>
          ))}
        </select>
      </label>
      {(selectedSeasonId || selectedPrototypeId) && (
        <button
          type="button"
          aria-label="Limpar temporada e protótipo selecionados"
          onClick={() => { setSelectedSeasonId(null); setSelectedPrototypeId(null); }}
          className="density-target grid min-h-10 min-w-10 shrink-0 place-items-center rounded-lg border border-neutral-300 text-neutral-600 dark:border-carbon-700 dark:text-neutral-300"
        >
          <X size={16} aria-hidden />
        </button>
      )}
    </div>
  );
}

/** Retorno visual imediato do clique de navegação (auditoria de
 *  2026-12-28): enquanto a rota nova não entra, o item clicado
 *  mostra giro e anuncia o carregamento, em vez de parecer morto. */
function NavPending() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <span role="status" className="inline-flex shrink-0 items-center">
      <LoaderCircle size={15} aria-hidden className="animate-spin" />
      <span className="sr-only">Carregando</span>
    </span>
  );
}

export default function Shell({ children }: { children: ReactNode }) {
  const {
    mode, data, loading, loadError, currentUser, authUserId, signOut,
    updateRecord, pendingRegistrations, collectionLoadState,
    collectionLoadInfo, refresh,
    selectedSeasonId, selectedPrototypeId, setSelectedSeasonId,
    setSelectedPrototypeId,
  } = useHub();
  const pathname = usePathname();
  const router = useRouter();
  const { dark, toggle } = useTheme();
  const [prefs, setPrefs] = useState<ShellPrefs>(EMPTY_PREFS);
  const [prefsLoadedFor, setPrefsLoadedFor] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [tooltip, setTooltip] = useState<{ text: string; top: number } | null>(null);
  const notificationsRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const drawerCloseRef = useRef<HTMLButtonElement>(null);
  const drawerPanelRef = useRef<HTMLElement>(null);

  const { collapsed, closedGroups } = prefs;
  const patchPrefs = (patch: Partial<ShellPrefs>) =>
    setPrefs((prev) => ({ ...prev, ...patch }));

  const currentUserId = currentUser?.id ?? null;
  useEffect(() => {
    if (!currentUserId) return;
    setPrefs(loadPrefs(currentUserId));
    setPrefsLoadedFor(currentUserId);
  }, [currentUserId]);

  useEffect(() => {
    // Só grava na chave de quem carregou: trocar de perfil nunca despeja
    // a sidebar de um usuário na chave de outro.
    if (!currentUserId || prefsLoadedFor !== currentUserId) return;
    writePref(shellStorageKey(currentUserId), JSON.stringify(prefs));
  }, [prefs, prefsLoadedFor, currentUserId]);

  useEffect(() => {
    setMobileOpen(false);
    setShowNotifications(false);
    setShowProfile(false);
    setTooltip(null);
  }, [pathname]);

  useEffect(() => {
    // Sem sessão: login. Com sessão mas sem perfil: cadastro aguardando
    // aprovação (perfil só surge após aprovação na Administração).
    if (!loading && !currentUser && !authUserId) {
      const destino = safeInternalNext(
        `${pathname}${window.location.search}`,
      );
      router.replace(`/login?next=${encodeURIComponent(destino)}`);
    }
  }, [loading, currentUser, authUserId, router, pathname]);

  // Menus do cabeçalho: clique fora e Esc fecham.
  useEffect(() => {
    if (!showNotifications && !showProfile) return;
    const onClick = (e: MouseEvent) => {
      if (notificationsRef.current && !notificationsRef.current.contains(e.target as Node)) {
        setShowNotifications(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setShowProfile(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setShowNotifications(false); setShowProfile(false); }
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [showNotifications, showProfile]);

  // Drawer mobile: trap de foco no padrão do Modal (Tab circula
  // dentro, Esc fecha, foco devolvido a quem abriu, fundo não rola).
  useFocusTrap(mobileOpen, drawerPanelRef, () => setMobileOpen(false),
    drawerCloseRef);

  const has = (permission: Parameters<typeof can>[1]) => can(currentUser, permission);
  const currentHub = findHubByPathname(pathname);
  const hubs = visibleHubs(has);
  const mobilePrimary = mobilePrimaryHubs(has);
  // Só as minhas (aviso geral conta para todos): no demo a coleção vem
  // inteira, e notificação de outra pessoa não entra no sino nem no selo.
  const myNotifications = notificationsForUser(data.notifications, currentUser?.id);
  const unread = myNotifications.filter((n) => !n.is_read).length;

  // Temporada × protótipo: seleção guardada de outra temporada é limpa
  // (o filtro que Projetos consome nunca fica incoerente).
  useEffect(() => {
    if (!data.prototypes.length) return;
    const valid = prototypeSelectionForSeason(
      data.prototypes, selectedSeasonId, selectedPrototypeId,
    );
    if (valid !== selectedPrototypeId) setSelectedPrototypeId(valid);
  }, [data.prototypes, selectedSeasonId, selectedPrototypeId, setSelectedPrototypeId]);

  // Indicadores discretos de pendência, derivados e sem vazar restrito:
  // cadastros só para o comando (members.approve), tarefas só as minhas, notificações
  // só as minhas (lib/notifications.ts; no demo a coleção vem inteira).
  const badges = useMemo(() => {
    const map = new Map<string, HubBadge>();
    if (!currentUser) return map;
    if (unread > 0) {
      map.set('inicio', {
        count: unread,
        label: `${unread} ${unread === 1 ? 'notificação não lida' : 'notificações não lidas'}`,
        action: 'notificacoes',
      });
    }
    const blockedIds = blockedTaskIds(data.tasks);
    const myPending = data.tasks.filter((t) =>
      t.assignee_ids.includes(currentUser.id)
      && t.status !== 'concluido'
      && (isTaskOverdue(t) || blockedIds.has(t.id))).length;
    if (myPending > 0) {
      map.set('projetos', {
        count: myPending,
        label: `${myPending} ${myPending === 1 ? 'atividade sua atrasada ou bloqueada' : 'atividades suas atrasadas ou bloqueadas'}`,
        href: '/inicio?aba=minhas-atividades',
      });
    }
    if (has('members.approve' as Parameters<typeof can>[1])) {
      const pending = mode === 'supabase'
        ? pendingRegistrations.length
        : data.members.filter((m) => m.status === 'pendente').length;
      if (pending > 0) {
        map.set('administracao', {
          count: pending,
          label: `${pending} ${pending === 1 ? 'cadastro aguardando' : 'cadastros aguardando'} aprovação`,
          href: '/administracao?aba=administracao',
        });
      }
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser, data.tasks, data.members, unread, mode, pendingRegistrations]);

  // Porta do perfil (OR3): sem perfil só é fila de aprovação quando
  // o diretório foi lido íntegro. Falha ou leitura parcial vira erro
  // declarado com nova tentativa, nunca aguardando aprovação falso.
  const gate = profileGate({
    loading,
    authUserId,
    hasProfile: Boolean(currentUser),
    profileStatus: currentUser?.status,
    roleCount: currentUser?.roles.length,
    membersState: collectionLoadState.members,
    demo: mode === 'demo',
  });
  if (loading) {
    return <BrandLoadingScreen />;
  }
  if (!currentUser) {
    if (!authUserId) return null;
    const profileFailed = gate === 'erro-perfil';
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-neutral-100 px-4 dark:bg-carbon-950">
        <EmptyState
          title={profileFailed
            ? 'Não foi possível ler seu perfil'
            : 'Acesso aguardando aprovação'}
          hint={profileFailed
            ? 'A leitura do diretório falhou ou veio parcial, então não dá para confirmar sua situação. Isso não significa cadastro na fila. Tente de novo; se persistir, avise a Capitania.'
            : 'Cadastro na fila da Administração. Sem acesso até a aprovação, com cargo e subsistema. Peça a aprovação à Capitania ou à Vice-capitania.'}
        />
        <div className="flex flex-wrap justify-center gap-2">
          {profileFailed && (
            <button type="button"
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-calango px-4 py-2 font-bold text-black hover:brightness-110"
              onClick={() => void refresh()}>
              Tentar de novo
            </button>
          )}
          <button type="button"
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-calango px-4 py-2 font-bold text-black hover:brightness-110"
            onClick={async () => { await signOut(); router.replace('/login'); }}>
            <LogOut size={16} aria-hidden /> Sair
          </button>
        </div>
      </div>
    );
  }

  const toggleGroup = (group: NavGroup) => patchPrefs({
    closedGroups: closedGroups.includes(group)
      ? closedGroups.filter((g) => g !== group)
      : [...closedGroups, group],
  });

  const showTooltip = (text: string) => (e: { currentTarget: HTMLElement }) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setTooltip({ text, top: rect.top + rect.height / 2 });
  };

  const hubItem = (hub: Hub, compact: boolean) => {
    const Icon = NAV_ICONS[hub.icon] ?? Package;
    const active = currentHub?.slug === hub.slug;
    const badge = badges.get(hub.slug);
    const ariaLabel = badge ? `${hub.label}: ${badge.label}` : hub.label;
    return (
      <div className="group relative flex items-center gap-0.5">
        <Link
          href={hubEntryHref(hub, has) ?? hub.href}
          // Drawer só fecha quando a rota muda (efeito do pathname):
          // fechar no clique desmontava o link antes da navegação e
          // o primeiro toque só fechava a folha. Mesmo hub fecha já.
          onClick={() => { if (active) setMobileOpen(false); }}
          aria-current={active ? 'page' : undefined}
          aria-label={ariaLabel}
          onMouseEnter={compact ? showTooltip(ariaLabel) : undefined}
          onMouseLeave={compact ? () => setTooltip(null) : undefined}
          onFocus={compact ? showTooltip(ariaLabel) : undefined}
          onBlur={compact ? () => setTooltip(null) : undefined}
          className={`density-target relative flex min-h-10 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition lg:py-1.5 ${
            compact ? 'justify-center px-0' : ''
          } ${
            active
              ? 'bg-carbon-800 font-bold text-white shadow-[inset_3px_0_0_#FFCC00]'
              : 'font-medium text-neutral-300 hover:bg-carbon-800 hover:text-white'
          }`}
        >
          <Icon size={18} aria-hidden className="shrink-0" />
          {!compact && (
            <span className="min-w-0 flex-1 break-words leading-tight">{hub.label}</span>
          )}
          <NavPending />
        </Link>
        {badge && !compact && (badge.href ? (
          <Link
            href={badge.href}
            aria-label={`${badge.label}. Abrir o recorte`}
            title={badge.label}
            className={`grid min-h-10 min-w-10 shrink-0 place-items-center rounded-full px-1.5 text-[11px] font-bold leading-none ${
              active ? 'bg-white text-black' : 'bg-red-600 text-white'
            }`}
          >
            {badge.count > 99 ? '99+' : badge.count}
          </Link>
        ) : (
          <button
            type="button"
            onClick={() => { setMobileOpen(false); setShowNotifications(true); }}
            aria-label={`${badge.label}. Abrir notificações`}
            title={badge.label}
            className="grid min-h-10 min-w-10 shrink-0 place-items-center rounded-full bg-red-600 px-1.5 text-[11px] font-bold leading-none text-white"
          >
            {badge.count > 99 ? '99+' : badge.count}
          </button>
        ))}
        {/* C4: selo compacto continua pequeno no desenho, mas a área
            de toque é 40x40 (o alvo clicável, não o desenho). */}
        {badge && compact && (badge.href ? (
          <Link
            href={badge.href}
            aria-label={`${badge.label}. Abrir o recorte`}
            title={badge.label}
            className="absolute -right-1 -top-1 grid h-10 w-10 place-items-center"
          >
            <span aria-hidden className="flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-0.5 text-[10px] font-bold leading-none text-white ring-2 ring-carbon-900">
              {badge.count > 9 ? '9+' : badge.count}
            </span>
          </Link>
        ) : (
          <button
            type="button"
            onClick={() => setShowNotifications(true)}
            aria-label={`${badge.label}. Abrir notificações`}
            title={badge.label}
            className="absolute -right-1 -top-1 grid h-10 w-10 place-items-center"
          >
            <span aria-hidden className="flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-0.5 text-[10px] font-bold leading-none text-white ring-2 ring-carbon-900">
              {badge.count > 9 ? '9+' : badge.count}
            </span>
          </button>
        ))}
      </div>
    );
  };

  const sidebarContent = (compact: boolean, inDrawer: boolean) => (
    <div className="flex h-full min-h-0 flex-col">
      <Link
        href="/inicio?aba=dashboard"
        aria-label="Calangoverso: Toda equipe tem uma história. A nossa tem um verso."
        className={`flex min-h-10 items-center gap-3 px-4 py-4 lg:py-3 ${compact ? 'justify-center px-2' : ''}`}
      >
        <Image
          src="/logo-calangotec-baja.png"
          alt="Logo CalangoTec Baja"
          width={44}
          height={40}
          className="h-10 w-auto shrink-0"
        />
        {!compact && (
          <span className="min-w-0">
            <span className="block whitespace-nowrap font-title text-[23px] leading-none text-neutral-50">
              Calango<span className="text-calango">verso</span>
            </span>
            <span className="mt-0.5 block break-words text-[11px] leading-tight text-neutral-400">
              Toda equipe tem uma história. A nossa tem um verso.
            </span>
          </span>
        )}
      </Link>

      <nav
        aria-label="Navegação principal"
        className="min-h-0 flex-1 overflow-y-auto px-2 pb-4 lg:pb-2"
        onScroll={() => { if (tooltip) setTooltip(null); }}
      >
        {(['Dia a dia', 'Carro', 'Gestão'] as NavGroup[]).map((group) => {
          const groupHubs = hubs.filter((hub) => hub.group === group);
          if (!groupHubs.length) return null;
          const containsActive = groupHubs.some((hub) => hub.slug === currentHub?.slug);
          // Grupo fechado que contém a página ativa mostra ao menos ela:
          // a página atual nunca some da navegação.
          const open = compact || !closedGroups.includes(group) || containsActive;
          const groupBadge = groupHubs.reduce(
            (sum, hub) => sum + (badges.get(hub.slug)?.count ?? 0), 0,
          );
          return (
            <div key={group} className="mt-2 lg:mt-1">
              {compact ? (
                <div aria-hidden className="mx-2 my-2 border-t border-carbon-700 lg:my-1" />
              ) : (
                <button
                  type="button"
                  onClick={() => toggleGroup(group)}
                  aria-expanded={open}
                  aria-label={`${open ? 'Recolher' : 'Expandir'} grupo ${group}`}
                  className="density-target flex min-h-10 w-full items-center gap-1.5 rounded-lg px-2.5 pb-1 pt-2 text-left text-[10px] font-bold uppercase tracking-widest text-neutral-300 transition hover:text-white"
                >
                  <span className="min-w-0 flex-1 break-words">{group}</span>
                  {!open && groupBadge > 0 && (
                    <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-calango" />
                  )}
                  <ChevronDown
                    size={13}
                    aria-hidden
                    className={`shrink-0 transition-transform ${open ? '' : '-rotate-90'}`}
                  />
                </button>
              )}
              {open && (
                <ul className="space-y-0.5 lg:space-y-0">
                  {groupHubs.map((hub) => <li key={hub.slug}>{hubItem(hub, compact)}</li>)}
                </ul>
              )}
            </div>
          );
        })}
      </nav>

      {!inDrawer && (
        <button
          type="button"
          onClick={() => patchPrefs({ collapsed: !collapsed })}
          className={`density-target hidden min-h-10 items-center gap-2 border-t border-carbon-700 px-4 py-2 text-sm text-neutral-400 transition hover:text-white lg:flex ${
            compact ? 'justify-center px-2' : ''
          }`}
          aria-label={compact ? 'Expandir menu' : 'Recolher menu'}
          aria-expanded={!compact}
          onMouseEnter={compact ? showTooltip('Expandir menu') : undefined}
          onMouseLeave={compact ? () => setTooltip(null) : undefined}
          onFocus={compact ? showTooltip('Expandir menu') : undefined}
          onBlur={compact ? () => setTooltip(null) : undefined}
        >
          {compact
            ? <PanelLeftOpen size={18} aria-hidden />
            : <PanelLeftClose size={18} aria-hidden />}
          {!compact && 'Recolher'}
        </button>
      )}
    </div>
  );

  const onSeasonChange = (seasonId: string | null) => {
    setSelectedSeasonId(seasonId);
    // Protótipo de outra temporada sai da seleção na hora (efeito
    // consistente em Projetos/Dashboard, que filtram por protótipo).
    const valid = prototypeSelectionForSeason(data.prototypes, seasonId, selectedPrototypeId);
    if (valid !== selectedPrototypeId) setSelectedPrototypeId(valid);
  };

  return (
    <div className="min-h-dvh bg-neutral-100 text-neutral-900 dark:bg-carbon-950 dark:text-neutral-100">
      {/* C4: skip link é o primeiro elemento focável, antes de sidebar
          e header, apontando para o main (id + tabIndex -1 abaixo).
          O shell não emite heading nenhum: marca, drawer, notificações
          e perfil usam texto ou aria-label, então o primeiro heading
          da tela é sempre o h1 da página, sem h2 órfão antes dele. */}
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[80] focus:inline-flex focus:min-h-10 focus:items-center focus:rounded-lg focus:bg-calango focus:px-3 focus:py-2 focus:font-bold focus:text-black">Pular para o conteúdo</a>
      {/* Sidebar desktop */}
      <aside className={`fixed inset-y-0 left-0 z-40 hidden border-r border-carbon-700 bg-carbon-900 transition-[width] lg:block ${collapsed ? 'w-[68px]' : 'w-64'}`}>
        {sidebarContent(collapsed, false)}
      </aside>

      {/* Tooltip do modo compacto (fora do fluxo p/ não ser cortado). */}
      {tooltip && collapsed && (
        <div
          role="tooltip"
          className="pointer-events-none fixed left-[76px] z-[60] hidden max-w-64 -translate-y-1/2 break-words rounded-lg border border-carbon-600 bg-carbon-800 px-2.5 py-1.5 text-xs font-semibold leading-snug text-neutral-100 shadow-xl lg:block"
          style={{ top: tooltip.top }}
        >
          {tooltip.text}
        </div>
      )}

      {/* Drawer mobile */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Fechar menu"
            className="absolute inset-0 bg-black/70"
            onClick={() => setMobileOpen(false)}
          />
          <aside
            ref={drawerPanelRef}
            role="dialog"
            aria-modal="true"
            aria-label="Menu de navegação"
            className="absolute inset-y-0 left-0 w-80 max-w-[88vw] border-r border-carbon-700 bg-carbon-900 pb-[env(safe-area-inset-bottom)]"
          >
            <button
              ref={drawerCloseRef}
              type="button"
              aria-label="Fechar menu"
              onClick={() => setMobileOpen(false)}
              className="density-target absolute right-3 top-3 z-10 grid min-h-10 min-w-10 place-items-center rounded-lg border border-carbon-700 text-neutral-300"
            >
              <X size={18} aria-hidden />
            </button>
            {sidebarContent(false, true)}
          </aside>
        </div>
      )}

      <div className={`min-w-0 transition-[padding] ${collapsed ? 'lg:pl-[68px]' : 'lg:pl-64'}`}>
        {mode === 'demo' && (
          <div className="break-words border-b border-amber-500/60 bg-amber-100 px-4 py-1.5 text-center text-xs font-bold leading-snug text-amber-900 dark:bg-amber-950 dark:text-amber-100" role="status">
            MODO DEMONSTRAÇÃO: dados fictícios [DEMO] neste navegador; a entrada por perfil não é login real.
          </div>
        )}
        <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white dark:border-carbon-700 dark:bg-carbon-900">
          <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-5">
            <button
              type="button"
              className="density-target grid min-h-10 min-w-10 shrink-0 place-items-center rounded-lg border border-neutral-300 dark:border-carbon-700 lg:hidden"
              aria-label="Abrir menu"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen(true)}
            >
              <Menu size={18} aria-hidden />
            </button>

            <GlobalSearch />

            {/* Temporada/protótipo só onde filtram de verdade: a aba
                Projetos consome a seleção; a aba Mapa, no mesmo hub,
                tem filtro próprio de protótipo e não consome esta.
                Com seleção ativa, o recorte aparece nas outras telas
                para limpar sem voltar, menos no Início: o dashboard
                não tem esses filtros e ignora a seleção, mostrando
                sempre o recorte padrão. Filho em Suspense porque lê
                ?aba= com useSearchParams sem suspender a casca. */}
            <Suspense fallback={null}>
              <SeasonPrototypeSelector
                pathname={pathname}
                seasons={data.seasons}
                prototypes={data.prototypes}
                selectedSeasonId={selectedSeasonId}
                selectedPrototypeId={selectedPrototypeId}
                onSeasonChange={onSeasonChange}
                setSelectedSeasonId={setSelectedSeasonId}
                setSelectedPrototypeId={setSelectedPrototypeId}
              />
            </Suspense>

            <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={toggle}
                aria-label={dark ? 'Tema claro' : 'Tema escuro'}
                className="density-target grid min-h-10 min-w-10 place-items-center rounded-lg border border-neutral-300 dark:border-carbon-700"
              >
                {dark ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}
              </button>

              <div ref={notificationsRef} className="sm:relative">
                <button
                  type="button"
                  aria-label={`Notificações${unread ? ` (${unread} não lidas)` : ''}`}
                  aria-haspopup="true"
                  aria-expanded={showNotifications}
                  onClick={() => { setShowNotifications((s) => !s); setShowProfile(false); }}
                  className="density-target relative grid min-h-10 min-w-10 place-items-center rounded-lg border border-neutral-300 dark:border-carbon-700"
                >
                  <Bell size={18} aria-hidden />
                  {unread > 0 && (
                    <span aria-hidden className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white">
                      {unread > 99 ? '99+' : unread}
                    </span>
                  )}
                </button>
                {showNotifications && (
                  <div className="absolute right-3 top-full z-40 mt-1 w-80 max-w-[calc(100vw-1.5rem)] sm:right-0 sm:max-w-[90vw] overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl dark:border-carbon-700 dark:bg-carbon-850">
                    <div className="flex items-center justify-between gap-2 border-b border-neutral-200 px-3 py-2 dark:border-carbon-700">
                      <p className="text-sm font-bold">Notificações</p>
                      {unread > 0 && (
                        <button
                          type="button"
                          className="inline-flex min-h-10 items-center rounded-lg px-2.5 text-xs font-bold text-yellow-800 hover:underline dark:text-calango"
                          onClick={() => {
                            for (const n of myNotifications.filter((x) => !x.is_read)) {
                              void updateRecord('notifications', n.id, { is_read: true });
                            }
                          }}
                        >
                          Marcar lidas
                        </button>
                      )}
                    </div>
                    {myNotifications.length === 0 && (
                      <p className="px-3 py-4 text-sm text-neutral-600 dark:text-neutral-400">Nenhuma notificação.</p>
                    )}
                    <ul className="max-h-80 overflow-y-auto">
                      {myNotifications.slice(0, 10).map((n) => (
                        <li key={n.id}>
                          <button
                            type="button"
                            className="block min-h-10 w-full px-3 py-2.5 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
                            onClick={() => {
                              void updateRecord('notifications', n.id, { is_read: true });
                              setShowNotifications(false);
                              if (n.href) router.push(resolveLegacyHref(n.href));
                            }}
                          >
                            <span className={`block break-words leading-snug ${n.is_read ? '' : 'font-bold'}`}>
                              {n.title}
                            </span>
                            {n.body && (
                              <span className="block break-words text-xs leading-snug text-neutral-600 dark:text-neutral-400">
                                {n.body}
                              </span>
                            )}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <div ref={profileRef} className="sm:relative">
                <button
                  type="button"
                  onClick={() => { setShowProfile((s) => !s); setShowNotifications(false); }}
                  aria-label={`Menu de perfil de ${currentUser.full_name}`}
                  aria-haspopup="true"
                  aria-expanded={showProfile}
                  className="density-target flex min-h-10 items-center gap-2 rounded-lg border border-neutral-300 px-2 py-1.5 dark:border-carbon-700"
                >
                  <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-calango font-display text-sm font-bold text-black">
                    {currentUser.full_name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="hidden max-w-32 truncate text-sm font-medium sm:block">
                    {currentUser.full_name}
                  </span>
                </button>
                {showProfile && (
                  <div className="absolute right-3 top-full z-40 mt-1 w-72 max-w-[calc(100vw-1.5rem)] sm:right-0 sm:max-w-[90vw] overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl dark:border-carbon-700 dark:bg-carbon-850">
                    <div className="border-b border-neutral-200 px-3 py-2.5 dark:border-carbon-700">
                      <p className="break-words text-sm font-bold leading-snug">
                        {currentUser.full_name}
                      </p>
                      <p className="break-all text-xs leading-snug text-neutral-600 dark:text-neutral-400">
                        {currentUser.email}
                      </p>
                      <p className="mt-1 break-words text-xs leading-snug text-neutral-600 dark:text-neutral-400">
                        {memberRoleSummary(currentUser) || 'Sem cargo atribuído'}
                      </p>
                    </div>
                    <Link
                      href="/administracao?aba=configuracoes"
                      onClick={() => setShowProfile(false)}
                      className="flex min-h-10 items-center gap-2 px-3 py-2.5 text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
                    >
                      <Settings size={16} aria-hidden className="shrink-0" /> Configurações
                    </Link>
                    <button
                      type="button"
                      className="flex min-h-10 w-full items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
                      onClick={async () => { await signOut(); router.replace('/login'); }}
                    >
                      <LogOut size={16} aria-hidden className="shrink-0" />
                      {mode === 'demo' ? 'Trocar perfil [DEMO]' : 'Sair'}
                    </button>
                  </div>
                )}
              </div>
              {/* Assistente no cabeçalho: não encobre ações, tabelas ou cartões. */}
              <Suspense fallback={null}>
                <AssistenteLauncher />
              </Suspense>
            </div>
          </div>
        </header>

        <main id="conteudo" tabIndex={-1} className="mx-auto w-full min-w-0 max-w-7xl px-3 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-5 sm:px-5 lg:pb-5">
          {loadError && (
            <div className="mb-4 break-words rounded-xl border border-red-500/50 bg-red-50 px-4 py-3 text-sm leading-relaxed text-red-800 dark:bg-red-950 dark:text-red-100" role="alert">
              Falha ao carregar dados: {loadError}
            </div>
          )}
          {mode === 'supabase' && (() => {
            // Estado por coleção propagado (OR3): parcial e erro são
            // avisos distintos. Vazio conferido não gera aviso.
            const summary = summarizeCollectionLoad(collectionLoadInfo);
            const failed = summary.failed.filter((label) =>
              !label.startsWith('seus dados')
              && !label.startsWith('seus contatos'));
            return (
              <>
                {failed.length > 0 && (
                  <div className="mb-4 break-words rounded-xl border border-red-500/50 bg-red-50 px-4 py-3 text-sm leading-relaxed text-red-800 dark:bg-red-950 dark:text-red-100" role="alert">
                    <p>
                      Não foi possível ler: {failed.join(', ')}. Essas
                      áreas podem aparecer vazias por falha de leitura,
                      não porque não há registro.
                    </p>
                    <button type="button"
                      className="mt-2 inline-flex min-h-10 items-center rounded-lg bg-red-600 px-3 py-1.5 text-sm font-bold text-white hover:bg-red-700"
                      onClick={() => void refresh()}>
                      Tentar de novo
                    </button>
                  </div>
                )}
                {summary.partial.length > 0 && (
                  <div className="mb-4 break-words rounded-xl border border-amber-500/60 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-900 dark:bg-amber-950 dark:text-amber-100" role="status">
                    Leitura parcial: {summary.partial.join('; ')}.
                    Contagens dessas áreas são do recorte mostrado,
                    não o total da equipe.
                  </div>
                )}
              </>
            );
          })()}
          {gate === 'erro-perfil' ? (
            <div className="space-y-4">
              <EmptyState
                title="Não foi possível confirmar seu cargo"
                hint="A leitura de cargos falhou, então seu acesso não pôde ser confirmado. Isso não significa cadastro aguardando aprovação."
              />
              <div className="flex justify-center">
                <button type="button"
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-calango px-4 py-2 font-bold text-black hover:brightness-110"
                  onClick={() => void refresh()}>
                  Tentar de novo
                </button>
              </div>
            </div>
          ) : gate === 'aguardando-aprovacao' ? (
            <EmptyState
              title="Acesso aguardando aprovação"
              hint="Perfil sem cargo: sem acesso. Peça cargo e subsistema à Capitania ou à Vice-capitania, em Administração."
            />
          ) : currentUser.status === 'arquivado' ? (
            <EmptyState
              title="Conta arquivada"
              hint="Perfil arquivado, sem acesso. Histórico preservado. Fale com a capitania se for engano."
            />
          ) : (
            children
          )}
          <footer className="mt-10 break-words border-t border-neutral-200 pt-4 text-xs leading-relaxed text-neutral-600 dark:border-carbon-700 dark:text-neutral-400">
            Calangoverso · CalangoTec Baja (SENAI CIMATEC), desde 2017.
            {mode === 'demo' && ' Demonstração: nenhum dado aqui é oficial.'}
          </footer>
        </main>
      </div>

      {/* Barra mobile: hubs principais + acesso aos demais (drawer) */}
      <nav
        aria-label="Navegação móvel"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-carbon-700 bg-carbon-900 pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <ul className="grid grid-cols-5">
          {mobilePrimary.map((hub) => {
            const Icon = NAV_ICONS[hub.icon] ?? Package;
            const active = currentHub?.slug === hub.slug;
            const badge = badges.get(hub.slug);
            return (
              <li key={hub.slug} className="min-w-0">
                <Link
                  href={hubEntryHref(hub, has) ?? hub.href}
                  aria-current={active ? 'page' : undefined}
                  aria-label={badge ? `${hub.label}: ${badge.label}` : hub.label}
                  className={`relative flex min-h-12 flex-col items-center justify-center gap-0.5 px-1 py-2 text-[10px] font-medium leading-tight ${
                    active ? 'font-bold text-calango' : 'text-neutral-400'
                  }`}
                >
                  <span className="relative">
                    <Icon size={20} aria-hidden />
                    {badge && (
                      <span aria-hidden className="absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-0.5 text-[10px] font-bold leading-none text-white">
                        {badge.count > 9 ? '9+' : badge.count}
                      </span>
                    )}
                  </span>
                  <span className="line-clamp-2 w-full break-words text-center">
                    {hub.shortLabel ?? hub.label}
                  </span>
                  <NavPending />
                </Link>
              </li>
            );
          })}
          <li className="min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Mais hubs"
              aria-expanded={mobileOpen}
              className="flex min-h-12 w-full flex-col items-center justify-center gap-0.5 px-1 py-2 text-[10px] font-medium leading-tight text-neutral-400"
            >
              <LayoutGrid size={20} aria-hidden />
              <span className="w-full break-words text-center">Mais</span>
            </button>
          </li>
        </ul>
      </nav>
    </div>
  );
}
