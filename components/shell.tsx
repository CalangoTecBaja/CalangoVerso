'use client';

/**
 * Casca da aplicação (P1, seções 9–11): sidebar com grupos recolhíveis,
 * modo compacto com tooltip, favoritos/recentes e indicadores discretos
 * de pendência; cabeçalho com busca global Ctrl+K, temporada/protótipo
 * com efeito consistente, tema, notificações e perfil; drawer mobile.
 * Preferências (recolhido, grupos fechados, favoritos, recentes) ficam
 * em localStorage POR USUÁRIO (lib/preferences.ts) — nenhum dado
 * sensível, nenhuma alteração da organização institucional (grupos/ordem
 * continuam os de lib/nav.ts). A chave global pré-P3 é adotada uma vez
 * pelo primeiro usuário e removida.
 */

import dynamic from 'next/dynamic';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Bell, ChevronDown, ChevronRight, Clock, LayoutGrid, LogOut, Menu, Moon,
  Package, PanelLeftClose, PanelLeftOpen, Settings, Star, Sun, X,
} from 'lucide-react';
import {
  Suspense, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react';
import {
  findHubByPathname, findHubTab, hubEntryHref, mobilePrimaryHubs,
  prototypesForSeason, prototypeSelectionForSeason, resolveLegacyHref,
  visibleHubs, type Hub, type NavGroup,
} from '@/lib/nav';
import { NAV_ICONS } from './nav-icons';
import { can } from '@/lib/permissions';
import { dependencyState, isTaskOverdue } from '@/lib/schedule';
import { useHub } from '@/lib/store';
import { ROLE_LABELS } from '@/lib/types';
import {
  legacyShellStorageKey, readPref, removePref, shellStorageKey, writePref,
} from '@/lib/preferences';
import { GlobalSearch } from './global-search';
import { useTheme } from './preferences';
import { EmptyState } from './ui';

// Fase 10: o painel flutuante do CalangoGPT (motor local lib/cali.ts +
// grafo + markdown) é chunk próprio, fora do First Load de toda tela
// autenticada. Só é montado para quem tem ai.use e fora do hub /cali
// (a mesma regra que o widget já aplicava por dentro) — quem não pode
// usar nem baixa o chunk. Fallback acessível enquanto baixa.
const CaliWidget = dynamic(
  () => import('./cali/cali-widget').then((m) => m.CaliWidget),
  {
    ssr: false,
    loading: () => (
      <button
        type="button"
        disabled
        aria-busy="true"
        aria-label="Carregando CalangoGPT"
        className="fixed bottom-20 right-3 z-40 rounded-full border border-calango/60 bg-carbon-900 px-3 py-1.5 text-xs font-bold text-calango opacity-70 shadow-lg lg:bottom-4"
      >
        CalangoGPT…
      </button>
    ),
  },
);

export { useTheme } from './preferences';

// P3 (Fase 9): mascote companheiro — dicas contextuais da tela atual
// (lib/mascote.ts) no canto inferior esquerdo, sem conflitar com o
// CalangoGPT flutuante (direito, z-40). Chunk próprio como o widget:
// quem ocultou o companheiro nas preferências nem vê o botão, e o
// código das dicas fica fora do First Load. Sem fallback visual: um
// botão provisório piscando a cada tela seria ruído, não ajuda.
const MascoteCompanheiro = dynamic(
  () => import('./mascote-companheiro').then((m) => m.MascoteCompanheiro),
  { ssr: false },
);

function BreadcrumbTrail({
  hubLabel, hubHref, tabLabel,
}: {
  hubLabel?: string;
  hubHref?: string;
  tabLabel?: string;
}) {
  return (
    <nav aria-label="Trilha de navegação" className="mb-3 flex flex-wrap items-center gap-1 text-xs text-neutral-600 dark:text-neutral-400">
      <Link href="/inicio?aba=dashboard" className="break-words hover:text-yellow-800 dark:hover:text-calango">Calangoverso</Link>
      {hubLabel && (
        <>
          <ChevronRight size={12} aria-hidden className="shrink-0" />
          {tabLabel && hubHref ? (
            <Link href={hubHref} title={hubLabel} className="break-words hover:text-yellow-800 dark:hover:text-calango">{hubLabel}</Link>
          ) : (
            <span aria-current="page" title={hubLabel} className="break-words font-semibold text-neutral-800 dark:text-neutral-200">{hubLabel}</span>
          )}
        </>
      )}
      {tabLabel && (
        <>
          <ChevronRight size={12} aria-hidden className="shrink-0" />
          <span aria-current="page" title={tabLabel} className="break-words font-semibold text-neutral-800 dark:text-neutral-200">{tabLabel}</span>
        </>
      )}
    </nav>
  );
}

function Breadcrumb({ currentUser }: { currentUser: Parameters<typeof can>[0] }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const has = (permission: Parameters<typeof can>[1]) => can(currentUser, permission);
  const found = findHubTab(pathname, searchParams.get('aba'), has);
  if (!found) return <BreadcrumbTrail />;
  return (
    <BreadcrumbTrail
      hubLabel={found.hub.label}
      hubHref={hubEntryHref(found.hub, has) ?? found.hub.href}
      tabLabel={found.tab?.label}
    />
  );
}

interface ShellPrefs {
  collapsed: boolean;
  favorites: string[];
  recents: { href: string; label: string }[];
  closedGroups: NavGroup[];
}

const EMPTY_PREFS: ShellPrefs = {
  collapsed: false, favorites: [], recents: [], closedGroups: [],
};

function loadPrefs(userId: string): ShellPrefs {
  try {
    let saved = readPref(shellStorageKey(userId));
    if (saved === null) {
      // Migração P3: a preferência global antiga vira a deste usuário
      // (primeiro a entrar) e a chave global some — ninguém herda a
      // sidebar de outra pessoa ao trocar de perfil no mesmo navegador.
      const legacy = readPref(legacyShellStorageKey());
      if (legacy !== null) {
        writePref(shellStorageKey(userId), legacy);
        removePref(legacyShellStorageKey());
        saved = legacy;
      }
    }
    const raw = JSON.parse(saved ?? '{}') as Partial<ShellPrefs>;
    return {
      collapsed: raw.collapsed === true,
      favorites: Array.isArray(raw.favorites)
        ? raw.favorites.filter((x): x is string => typeof x === 'string').slice(0, 12) : [],
      recents: Array.isArray(raw.recents)
        ? raw.recents.filter((r): r is { href: string; label: string } =>
          Boolean(r) && typeof r.href === 'string' && typeof r.label === 'string'
          && r.href.startsWith('/') && !r.href.startsWith('//')).slice(0, 5) : [],
      closedGroups: Array.isArray(raw.closedGroups)
        ? raw.closedGroups.filter((g): g is NavGroup =>
          g === 'Dia a dia' || g === 'Carro' || g === 'Gestão') : [],
    };
  } catch {
    return EMPTY_PREFS;
  }
}

interface HubBadge { count: number; label: string }

export default function Shell({ children }: { children: ReactNode }) {
  const {
    mode, data, loading, loadError, currentUser, authUserId, signOut,
    updateRecord, pendingRegistrations,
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

  const { collapsed, favorites, recents, closedGroups } = prefs;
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
    if (!loading && !currentUser && !authUserId) router.replace('/login');
  }, [loading, currentUser, authUserId, router]);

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

  // Drawer mobile: Esc fecha, foco vai para o fechar, fundo não rola.
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    drawerCloseRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileOpen]);

  const has = (permission: Parameters<typeof can>[1]) => can(currentUser, permission);
  const currentHub = findHubByPathname(pathname);
  const hubs = visibleHubs(has);
  const mobilePrimary = mobilePrimaryHubs(has);
  const unread = data.notifications.filter((n) => !n.is_read).length;

  // Recentes: registra hub+aba visitados (só o que a pessoa pode abrir).
  useEffect(() => {
    if (!currentUser || prefsLoadedFor !== currentUser.id) return;
    const search = window.location.search;
    const aba = new URLSearchParams(search).get('aba');
    const found = findHubTab(pathname, aba, has);
    if (!found) return;
    if (aba && found.hub.tabs.length > 1 && !found.tab) return; // restrita/inválida
    const href = `${pathname}${search}`;
    const label = found.tab ? `${found.hub.label} › ${found.tab.label}` : found.hub.label;
    setPrefs((prev) => {
      if (prev.recents[0]?.href === href) return prev;
      return {
        ...prev,
        recents: [{ href, label },
          ...prev.recents.filter((r) => r.href !== href)].slice(0, 5),
      };
    });
    // children muda a cada navegação (inclusive só ?aba=): é o gatilho.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, children, prefsLoadedFor, currentUser?.id]);

  // Temporada × protótipo: seleção guardada de outra temporada é limpa
  // (o filtro que Projetos/Dashboard consomem nunca fica incoerente).
  useEffect(() => {
    if (!data.prototypes.length) return;
    const valid = prototypeSelectionForSeason(
      data.prototypes, selectedSeasonId, selectedPrototypeId,
    );
    if (valid !== selectedPrototypeId) setSelectedPrototypeId(valid);
  }, [data.prototypes, selectedSeasonId, selectedPrototypeId, setSelectedPrototypeId]);

  // Indicadores discretos de pendência, derivados e sem vazar restrito:
  // cadastros só para admin.access, tarefas só as minhas, notificações
  // só as minhas (a coleção já vem filtrada pela RLS/demo).
  const badges = useMemo(() => {
    const map = new Map<string, HubBadge>();
    if (!currentUser) return map;
    if (unread > 0) {
      map.set('inicio', {
        count: unread,
        label: `${unread} notificação(ões) não lida(s)`,
      });
    }
    const myPending = data.tasks.filter((t) =>
      t.assignee_ids.includes(currentUser.id)
      && t.status !== 'concluido'
      && (isTaskOverdue(t) || t.status === 'bloqueado'
        || dependencyState(t, data.tasks).blocked)).length;
    if (myPending > 0) {
      map.set('projetos', {
        count: myPending,
        label: `${myPending} atividade(s) sua(s) atrasada(s) ou bloqueada(s)`,
      });
    }
    if (has('admin.access')) {
      const pending = mode === 'supabase'
        ? pendingRegistrations.length
        : data.members.filter((m) => m.status === 'pendente').length;
      if (pending > 0) {
        map.set('administracao', {
          count: pending,
          label: `${pending} cadastro(s) aguardando aprovação`,
        });
      }
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser, data.tasks, data.members, unread, mode, pendingRegistrations]);

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-neutral-100 dark:bg-carbon-950">
        <p className="font-display text-2xl font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
          Calangoverso…
        </p>
      </div>
    );
  }
  if (!currentUser) {
    if (!authUserId) return null;
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-neutral-100 px-4 dark:bg-carbon-950">
        <EmptyState
          title="Acesso aguardando aprovação"
          hint="Seu cadastro foi recebido e está na fila da Administração. O perfil de membro só é criado após a aprovação, já com cargo e subsistema — cadastro público não concede acesso. Peça a um administrador ou à capitania para aprovar em Administração."
        />
        <button type="button"
          className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-calango px-4 py-2 font-bold text-black hover:brightness-110"
          onClick={async () => { await signOut(); router.replace('/login'); }}>
          <LogOut size={16} aria-hidden /> Sair
        </button>
      </div>
    );
  }

  const favoriteHubs = hubs.filter((hub) => favorites.includes(hub.slug));
  const toggleFavorite = (slug: string) => patchPrefs({
    favorites: favorites.includes(slug)
      ? favorites.filter((s) => s !== slug)
      : [...favorites, slug],
  });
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
    const isFavorite = favorites.includes(hub.slug);
    const ariaLabel = badge ? `${hub.label} — ${badge.label}` : hub.label;
    return (
      <div className="group relative flex items-center gap-0.5">
        <Link
          href={hubEntryHref(hub, has) ?? hub.href}
          onClick={() => setMobileOpen(false)}
          aria-current={active ? 'page' : undefined}
          aria-label={ariaLabel}
          title={compact ? undefined : ariaLabel}
          onMouseEnter={compact ? showTooltip(ariaLabel) : undefined}
          onMouseLeave={compact ? () => setTooltip(null) : undefined}
          onFocus={compact ? showTooltip(ariaLabel) : undefined}
          onBlur={compact ? () => setTooltip(null) : undefined}
          className={`density-target relative flex min-h-10 min-w-0 flex-1 items-center gap-3 rounded-lg px-2.5 py-2 text-sm transition ${
            compact ? 'justify-center px-0' : ''
          } ${
            active
              ? 'bg-calango font-bold text-black'
              : 'font-medium text-neutral-300 hover:bg-carbon-800 hover:text-white'
          }`}
        >
          <Icon size={18} aria-hidden className="shrink-0" />
          {!compact && (
            <span className="min-w-0 flex-1 break-words leading-tight">{hub.label}</span>
          )}
          {badge && !compact && (
            <span
              aria-hidden
              className={`shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-bold leading-none ${
                active ? 'bg-black text-calango' : 'bg-calango text-black'
              }`}
            >
              {badge.count > 99 ? '99+' : badge.count}
            </span>
          )}
          {badge && compact && (
            <span
              aria-hidden
              className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-calango px-0.5 text-[10px] font-bold leading-none text-black ring-2 ring-carbon-900"
            >
              {badge.count > 9 ? '9+' : badge.count}
            </span>
          )}
        </Link>
        {!compact && (
          <button
            type="button"
            onClick={() => toggleFavorite(hub.slug)}
            aria-pressed={isFavorite}
            aria-label={isFavorite
              ? `Desfavoritar ${hub.label}` : `Favoritar ${hub.label}`}
            title={isFavorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}
            className={`density-target grid min-w-10 shrink-0 place-items-center rounded-lg transition ${
              isFavorite
                ? 'text-calango'
                : 'text-neutral-500 opacity-60 hover:text-calango hover:opacity-100 focus:opacity-100'
            }`}
          >
            <Star size={15} aria-hidden fill={isFavorite ? 'currentColor' : 'none'} />
          </button>
        )}
      </div>
    );
  };

  const sidebarContent = (compact: boolean, inDrawer: boolean) => (
    <div className="flex h-full min-h-0 flex-col">
      <Link
        href="/inicio?aba=dashboard"
        onClick={() => setMobileOpen(false)}
        aria-label="Calangoverso — Sete times. Um carro. Uma plataforma."
        title="Calangoverso — Sete times. Um carro. Uma plataforma."
        className={`flex items-center gap-3 px-4 py-4 ${compact ? 'justify-center px-2' : ''}`}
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
            <span className="block break-words font-display text-2xl font-bold uppercase leading-none tracking-wide text-neutral-50">
              Calango<span className="text-calango">verso</span>
            </span>
            <span className="mt-0.5 block break-words text-[11px] leading-tight text-neutral-400">
              Sete times. Um carro. Uma plataforma.
            </span>
          </span>
        )}
      </Link>

      <nav
        aria-label="Navegação principal"
        className="min-h-0 flex-1 overflow-y-auto px-2 pb-4"
        onScroll={() => setTooltip(null)}
      >
        {favoriteHubs.length > 0 && (
          <div className="mt-1">
            {!compact && (
              <p className="flex items-center gap-1.5 px-2.5 pb-1 pt-2 text-[10px] font-bold uppercase tracking-widest text-neutral-500">
                <Star size={11} aria-hidden /> Favoritos
              </p>
            )}
            <ul className="space-y-0.5">
              {favoriteHubs.map((hub) => <li key={`fav-${hub.slug}`}>{hubItem(hub, compact)}</li>)}
            </ul>
          </div>
        )}

        {!compact && recents.length > 0 && (
          <div className="mt-2">
            <p className="flex items-center gap-1.5 px-2.5 pb-1 pt-2 text-[10px] font-bold uppercase tracking-widest text-neutral-500">
              <Clock size={11} aria-hidden /> Recentes
              <button
                type="button"
                onClick={() => patchPrefs({ recents: [] })}
                className="ml-auto min-h-6 rounded px-1 normal-case tracking-normal text-neutral-400 hover:text-white"
              >
                Limpar
              </button>
            </p>
            <ul className="space-y-0.5">
              {recents.map((recent) => (
                <li key={recent.href}>
                  <Link
                    href={recent.href}
                    onClick={() => setMobileOpen(false)}
                    title={recent.label}
                    className="density-target flex min-h-10 items-center rounded-lg px-2.5 py-1.5 text-[13px] text-neutral-400 transition hover:bg-carbon-800 hover:text-white"
                  >
                    <span className="min-w-0 break-words leading-tight">{recent.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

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
            <div key={group} className="mt-2">
              {compact ? (
                <div aria-hidden className="mx-2 my-2 border-t border-carbon-700" />
              ) : (
                <button
                  type="button"
                  onClick={() => toggleGroup(group)}
                  aria-expanded={open}
                  aria-label={`${open ? 'Recolher' : 'Expandir'} grupo ${group}`}
                  className="density-target flex min-h-10 w-full items-center gap-1.5 rounded-lg px-2.5 pb-1 pt-2 text-left text-[10px] font-bold uppercase tracking-widest text-neutral-500 transition hover:text-neutral-200"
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
                <ul className="space-y-0.5">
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
          className={`density-target hidden min-h-10 items-center gap-2 border-t border-carbon-700 px-4 py-3 text-sm text-neutral-400 transition hover:text-white lg:flex ${
            compact ? 'justify-center px-2' : ''
          }`}
          aria-label={compact ? 'Expandir menu' : 'Recolher menu'}
          aria-expanded={!compact}
          title={compact ? 'Expandir menu' : 'Recolher menu'}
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

  const seasonPrototypes = prototypesForSeason(data.prototypes, selectedSeasonId);
  const selectedSeason = data.seasons.find((s) => s.id === selectedSeasonId);
  const selectedPrototype = data.prototypes.find((p) => p.id === selectedPrototypeId);

  const onSeasonChange = (seasonId: string | null) => {
    setSelectedSeasonId(seasonId);
    // Protótipo de outra temporada sai da seleção na hora (efeito
    // consistente em Projetos/Dashboard, que filtram por protótipo).
    const valid = prototypeSelectionForSeason(data.prototypes, seasonId, selectedPrototypeId);
    if (valid !== selectedPrototypeId) setSelectedPrototypeId(valid);
  };

  const selectCls = 'density-target min-h-10 w-full min-w-0 rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-sm dark:border-carbon-700 dark:bg-carbon-850';

  return (
    <div className="min-h-dvh bg-neutral-100 text-neutral-900 dark:bg-carbon-950 dark:text-neutral-100">
      {/* Sidebar desktop */}
      <aside className={`fixed inset-y-0 left-0 z-40 hidden border-r border-carbon-700 bg-carbon-900 transition-all lg:block ${collapsed ? 'w-[68px]' : 'w-64'}`}>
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
              className="density-target absolute right-3 top-3 z-10 grid min-w-10 place-items-center rounded-lg border border-carbon-700 text-neutral-300"
            >
              <X size={18} aria-hidden />
            </button>
            {sidebarContent(false, true)}
          </aside>
        </div>
      )}

      <div className={`min-w-0 transition-all ${collapsed ? 'lg:pl-[68px]' : 'lg:pl-64'}`}>
        {mode === 'demo' && (
          <div className="break-words bg-calango px-4 py-1.5 text-center text-xs font-bold leading-snug text-black" role="status">
            MODO DEMONSTRAÇÃO — dados fictícios [DEMO] neste navegador; a entrada por perfil não é login real.
          </div>
        )}
        <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white/90 backdrop-blur dark:border-carbon-700 dark:bg-carbon-900/90">
          <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-5">
            <button
              type="button"
              className="density-target grid min-w-10 shrink-0 place-items-center rounded-lg border border-neutral-300 dark:border-carbon-700 lg:hidden"
              aria-label="Abrir menu"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen(true)}
            >
              <Menu size={18} aria-hidden />
            </button>

            <GlobalSearch />

            {/* Temporada/protótipo: linha própria no celular (sem perda),
                inline a partir de md. */}
            <div className="order-4 flex w-full items-center gap-2 md:order-none md:w-auto">
              <label className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-400 md:flex-none">
                <span className="hidden shrink-0 xl:inline">Temporada</span>
                <select
                  aria-label="Selecionar temporada"
                  title={selectedSeason
                    ? `Temporada: ${selectedSeason.name} — restringe os protótipos e o que filtra por eles`
                    : 'Temporada: todas'}
                  value={selectedSeasonId ?? ''}
                  onChange={(e) => onSeasonChange(e.target.value || null)}
                  className={`${selectCls} md:w-36`}
                >
                  <option value="">Todas as temporadas</option>
                  {data.seasons.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}{s.is_current ? ' (atual)' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-400 md:flex-none">
                <span className="hidden shrink-0 xl:inline">Protótipo</span>
                <select
                  aria-label="Selecionar protótipo"
                  title={selectedPrototype
                    ? `Protótipo: ${selectedPrototype.name}`
                    : selectedSeason
                      ? `Protótipos da temporada ${selectedSeason.name}`
                      : 'Protótipo: todos'}
                  value={selectedPrototypeId ?? ''}
                  onChange={(e) => setSelectedPrototypeId(e.target.value || null)}
                  className={`${selectCls} md:w-40`}
                >
                  <option value="">
                    {selectedSeason ? 'Todos da temporada' : 'Todos os protótipos'}
                  </option>
                  {seasonPrototypes.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </label>
              {(selectedSeasonId || selectedPrototypeId) && (
                <button
                  type="button"
                  aria-label="Limpar temporada e protótipo selecionados"
                  title="Limpar temporada e protótipo"
                  onClick={() => { setSelectedSeasonId(null); setSelectedPrototypeId(null); }}
                  className="density-target grid min-w-10 shrink-0 place-items-center rounded-lg border border-neutral-300 text-neutral-600 dark:border-carbon-700 dark:text-neutral-300"
                >
                  <X size={16} aria-hidden />
                </button>
              )}
            </div>

            <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={toggle}
                aria-label={dark ? 'Tema claro' : 'Tema escuro'}
                title={dark ? 'Tema claro' : 'Tema escuro'}
                className="density-target grid min-w-10 place-items-center rounded-lg border border-neutral-300 dark:border-carbon-700"
              >
                {dark ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}
              </button>

              <div ref={notificationsRef} className="relative">
                <button
                  type="button"
                  aria-label={`Notificações${unread ? ` (${unread} não lidas)` : ''}`}
                  aria-haspopup="true"
                  aria-expanded={showNotifications}
                  onClick={() => { setShowNotifications((s) => !s); setShowProfile(false); }}
                  className="density-target relative grid min-w-10 place-items-center rounded-lg border border-neutral-300 dark:border-carbon-700"
                >
                  <Bell size={18} aria-hidden />
                  {unread > 0 && (
                    <span aria-hidden className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-calango px-1 text-[11px] font-bold text-black">
                      {unread > 99 ? '99+' : unread}
                    </span>
                  )}
                </button>
                {showNotifications && (
                  <div className="absolute right-0 top-full z-40 mt-1 w-80 max-w-[90vw] overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl dark:border-carbon-700 dark:bg-carbon-850">
                    <div className="flex items-center justify-between gap-2 border-b border-neutral-200 px-3 py-2 dark:border-carbon-700">
                      <p className="text-sm font-bold">Notificações</p>
                      {unread > 0 && (
                        <button
                          type="button"
                          className="min-h-8 rounded-lg px-2 text-xs font-bold text-yellow-800 hover:underline dark:text-calango"
                          onClick={() => {
                            for (const n of data.notifications.filter((x) => !x.is_read)) {
                              void updateRecord('notifications', n.id, { is_read: true });
                            }
                          }}
                        >
                          Marcar todas como lidas
                        </button>
                      )}
                    </div>
                    {data.notifications.length === 0 && (
                      <p className="px-3 py-4 text-sm text-neutral-600 dark:text-neutral-400">Nenhuma notificação.</p>
                    )}
                    <ul className="max-h-80 overflow-y-auto">
                      {data.notifications.slice(0, 10).map((n) => (
                        <li key={n.id}>
                          <button
                            type="button"
                            title={n.title}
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

              <div ref={profileRef} className="relative">
                <button
                  type="button"
                  onClick={() => { setShowProfile((s) => !s); setShowNotifications(false); }}
                  aria-label={`Menu de perfil de ${currentUser.full_name}`}
                  aria-haspopup="true"
                  aria-expanded={showProfile}
                  title={currentUser.full_name}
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
                  <div className="absolute right-0 top-full z-40 mt-1 w-72 max-w-[90vw] overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl dark:border-carbon-700 dark:bg-carbon-850">
                    <div className="border-b border-neutral-200 px-3 py-2.5 dark:border-carbon-700">
                      <p title={currentUser.full_name} className="break-words text-sm font-bold leading-snug">
                        {currentUser.full_name}
                      </p>
                      <p title={currentUser.email} className="break-all text-xs leading-snug text-neutral-600 dark:text-neutral-400">
                        {currentUser.email}
                      </p>
                      <p className="mt-1 break-words text-xs leading-snug text-neutral-600 dark:text-neutral-400">
                        {currentUser.roles.length
                          ? currentUser.roles.map((r) => ROLE_LABELS[r]).join(' · ')
                          : 'Sem cargo atribuído'}
                      </p>
                    </div>
                    <Link
                      href="/administracao?aba=configuracoes"
                      onClick={() => setShowProfile(false)}
                      className="flex min-h-10 items-center gap-2 px-3 py-2.5 text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
                    >
                      <Settings size={16} aria-hidden className="shrink-0" /> Configurações e perfil
                    </Link>
                    <button
                      type="button"
                      className="flex min-h-10 w-full items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
                      onClick={async () => { await signOut(); router.replace('/login'); }}
                    >
                      <LogOut size={16} aria-hidden className="shrink-0" />
                      Sair{mode === 'demo' ? ' (trocar de perfil demo)' : ''}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        <a href="#conteudo" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[80] focus:rounded-lg focus:bg-calango focus:px-3 focus:py-2 focus:font-bold focus:text-black">Pular para o conteúdo</a>
        <main id="conteudo" tabIndex={-1} className="mx-auto w-full min-w-0 max-w-7xl px-3 pb-24 pt-5 sm:px-5 lg:pb-5">
          <Suspense fallback={<BreadcrumbTrail hubLabel={currentHub?.label} />}>
            <Breadcrumb currentUser={currentUser} />
          </Suspense>
          {loadError && (
            <div className="mb-4 break-words rounded-xl border border-red-500/50 bg-red-50 px-4 py-3 text-sm leading-relaxed text-red-800 dark:bg-red-950 dark:text-red-100" role="alert">
              Falha ao carregar dados: {loadError}
            </div>
          )}
          {currentUser.status === 'pendente' || currentUser.roles.length === 0 ? (
            <EmptyState
              title="Acesso aguardando aprovação"
              hint="Seu perfil ainda não tem cargo na equipe — cadastro público não concede acesso. Peça a um administrador ou à capitania para atribuir seu cargo e subsistema em Administração."
            />
          ) : currentUser.status === 'arquivado' ? (
            <EmptyState
              title="Conta arquivada"
              hint="Este perfil foi arquivado e não tem acesso aos módulos. O histórico foi preservado. Fale com a capitania se isso for um engano."
            />
          ) : (
            children
          )}
          <footer className="mt-10 break-words border-t border-neutral-200 pt-4 text-xs leading-relaxed text-neutral-500 dark:border-carbon-700 dark:text-neutral-400">
            Calangoverso — plataforma interna da CalangoTec Baja (SENAI CIMATEC, Salvador–BA), equipe desde 2017.
            Sete times. Um carro. Uma plataforma.
            {mode === 'demo' && ' Ambiente de demonstração: nenhum dado aqui é oficial.'}
          </footer>
        </main>
      </div>

      {can(currentUser, 'ai.use') && !pathname.startsWith('/cali') && (
        <CaliWidget />
      )}

      {/* Mascote companheiro (esquerda; CalangoGPT segue à direita).
          Suspense: o painel lê ?aba= p/ saber a tela atual. */}
      <Suspense fallback={null}>
        <MascoteCompanheiro sidebarCollapsed={collapsed} />
      </Suspense>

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
                  aria-label={badge ? `${hub.label} — ${badge.label}` : hub.label}
                  title={hub.label}
                  className={`relative flex min-h-12 flex-col items-center justify-center gap-0.5 px-1 py-2 text-[10px] font-medium leading-tight ${
                    active ? 'font-bold text-calango' : 'text-neutral-400'
                  }`}
                >
                  <span className="relative">
                    <Icon size={20} aria-hidden />
                    {badge && (
                      <span aria-hidden className="absolute -right-2.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-calango px-0.5 text-[10px] font-bold leading-none text-black">
                        {badge.count > 9 ? '9+' : badge.count}
                      </span>
                    )}
                  </span>
                  <span className="line-clamp-2 w-full break-words text-center">
                    {hub.shortLabel ?? hub.label}
                  </span>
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
