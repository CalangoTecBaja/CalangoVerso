'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Bell, ChevronRight, LayoutGrid, LogOut, Menu, Moon, Package,
  PanelLeftClose, PanelLeftOpen, Search, Settings, Sun, X,
} from 'lucide-react';
import { Fragment, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  findHubByPathname, findHubTab, hubEntryHref, mobilePrimaryHubs,
  resolveLegacyHref, searchableTabs, visibleHubs,
} from '@/lib/nav';
import { NAV_ICONS } from './nav-icons';
import { can } from '@/lib/permissions';
import { useHub } from '@/lib/store';
import { ROLE_LABELS } from '@/lib/types';
import { CaliWidget } from './cali/cali-widget';
import { EmptyState } from './ui';

export function useTheme() {
  const [dark, setDark] = useState(true);
  useEffect(() => {
    setDark(document.documentElement.classList.contains('dark'));
  }, []);
  const toggle = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    try { localStorage.setItem('calangoverso-theme', next ? 'dark' : 'light'); } catch { /* ignora */ }
  };
  return { dark, toggle };
}

function BreadcrumbTrail({
  hubLabel, hubHref, tabLabel,
}: {
  hubLabel?: string;
  hubHref?: string;
  tabLabel?: string;
}) {
  return (
    <nav aria-label="Trilha de navegação" className="mb-3 flex flex-wrap items-center gap-1 text-xs text-neutral-500 dark:text-neutral-400">
      <Link href="/inicio?aba=dashboard" className="hover:text-calango-dark dark:hover:text-calango">Calangoverso</Link>
      {hubLabel && (
        <>
          <ChevronRight size={12} />
          {tabLabel && hubHref ? (
            <Link href={hubHref} className="hover:text-calango-dark dark:hover:text-calango">{hubLabel}</Link>
          ) : (
            <span aria-current="page" className="font-semibold text-neutral-700 dark:text-neutral-200">{hubLabel}</span>
          )}
        </>
      )}
      {tabLabel && (
        <>
          <ChevronRight size={12} />
          <span aria-current="page" className="font-semibold text-neutral-700 dark:text-neutral-200">{tabLabel}</span>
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

export default function Shell({ children }: { children: ReactNode }) {
  const { mode, data, loading, loadError, currentUser, authUserId, signOut, updateRecord,
    selectedSeasonId, selectedPrototypeId, setSelectedSeasonId, setSelectedPrototypeId } = useHub();
  const pathname = usePathname();
  const router = useRouter();
  const { dark, toggle } = useTheme();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [showResults, setShowResults] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setMobileOpen(false); setShowResults(false); }, [pathname]);

  useEffect(() => {
    // Sem sessão: login. Com sessão mas sem perfil: cadastro aguardando
    // aprovação (perfil só surge após aprovação na Administração).
    if (!loading && !currentUser && !authUserId) router.replace('/login');
  }, [loading, currentUser, authUserId, router]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) setShowResults(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const unread = data.notifications.filter((n) => !n.is_read).length;
  const has = (permission: Parameters<typeof can>[1]) => can(currentUser, permission);
  const currentHub = findHubByPathname(pathname);
  const hubs = visibleHubs(has);
  const mobilePrimary = mobilePrimaryHubs(has);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const out: { label: string; href: string; kind: string }[] = [];
    // Módulos: só abas permitidas (busca não anuncia Financeiro/Pilotos
    // para quem não pode abrir) e o link cai na aba exata do hub.
    for (const { hub, tab, href } of searchableTabs(has)) {
      if (tab.label.toLowerCase().includes(q) || hub.label.toLowerCase().includes(q)) {
        out.push({
          label: hub.tabs.length > 1 ? `${hub.label} › ${tab.label}` : tab.label,
          href,
          kind: 'Módulo',
        });
      }
    }
    const push = (
      rows: { name?: string; title?: string; full_name?: string }[],
      href: string, kind: string, permission?: Parameters<typeof can>[1],
    ) => {
      if (permission && !has(permission)) return;
      for (const r of rows) {
        const label = r.name ?? r.title ?? r.full_name ?? '';
        if (label.toLowerCase().includes(q)) out.push({ label, href, kind });
      }
    };
    push(data.tasks, '/projetos', 'Tarefa', 'projects.view');
    push(data.inventory_items, '/oficina-e-estoque?aba=estoque', 'Estoque', 'inventory.view');
    // Membros na busca global: só nome (nunca CPF/RG/saúde/emergência) e o
    // link cai no perfil individual.
    if (has('members.view_directory')) {
      for (const m of data.members) {
        const label = m.display_name?.trim() || m.full_name;
        if (label.toLowerCase().includes(q) || m.full_name.toLowerCase().includes(q)) {
          out.push({ label, href: `/equipe/membros/${m.id}`, kind: 'Membro' });
        }
      }
    }
    push(data.prototypes, '/prototipos', 'Protótipo', 'prototypes.view');
    push(data.subsystems, '/subsistemas', 'Subsistema', 'subsystems.view');
    push(data.knowledge_articles, '/engenharia?aba=conhecimento', 'Artigo', 'knowledge.view');
    push(data.announcements, '/inicio?aba=comunicados', 'Comunicado', 'announcements.view');
    return out.slice(0, 10);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, data, currentUser]);

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-neutral-100 dark:bg-carbon-950">
        <p className="font-display text-2xl font-bold uppercase tracking-widest text-neutral-500 dark:text-neutral-400">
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
          className="inline-flex items-center gap-2 rounded-xl bg-calango px-4 py-2 font-bold text-black hover:brightness-110"
          onClick={async () => { await signOut(); router.replace('/login'); }}>
          <LogOut size={16} /> Sair
        </button>
      </div>
    );
  }

  const sidebar = (
    <div className="flex h-full flex-col">
      <Link href="/inicio?aba=dashboard" onClick={() => setMobileOpen(false)} className="flex items-center gap-3 px-4 py-4">
        <Image src="/logo-calangotec-baja.png" alt="Logo CalangoTec Baja" width={44} height={40} className="h-10 w-auto shrink-0" />
        {!collapsed && (
          <span className="min-w-0">
            <span className="block font-display text-2xl font-bold uppercase leading-none tracking-wide text-neutral-50">
              Calango<span className="text-calango">verso</span>
            </span>
            <span className="block truncate text-[11px] text-neutral-400">Sete times. Um carro. Uma plataforma.</span>
          </span>
        )}
      </Link>
      <nav aria-label="Navegação principal" className="flex-1 overflow-y-auto px-2 pb-4">
        <ul className="mt-2 space-y-0.5">
          {hubs.map((hub, index) => {
            const Icon = NAV_ICONS[hub.icon] ?? Package;
            const active = currentHub?.slug === hub.slug;
            const href = hubEntryHref(hub, has) ?? hub.href;
            // Grupos por frequência de uso (R1): Dia a dia / Carro / Gestão.
            const showGroup = !collapsed && hub.group !== hubs[index - 1]?.group;
            return (
              <Fragment key={hub.slug}>
              {showGroup && (
                <li aria-hidden className="px-2.5 pb-1 pt-4 text-[10px] font-bold uppercase tracking-widest text-neutral-500 first:pt-1">
                  {hub.group}
                </li>
              )}
              <li>
                <Link
                  href={href}
                  onClick={() => setMobileOpen(false)}
                  title={collapsed ? hub.label : undefined}
                  aria-current={active ? 'page' : undefined}
                  className={`flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition ${
                    active
                      ? 'bg-calango font-bold text-black'
                      : 'text-neutral-300 hover:bg-carbon-800 hover:text-white'
                  }`}
                >
                  <Icon size={18} className="shrink-0" />
                  {!collapsed && <span className="truncate">{hub.label}</span>}
                </Link>
              </li>
              </Fragment>
            );
          })}
        </ul>
      </nav>
      <button
        type="button"
        onClick={() => setCollapsed((c) => !c)}
        className="hidden items-center gap-2 border-t border-carbon-700 px-4 py-3 text-sm text-neutral-400 hover:text-white lg:flex"
        aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}
      >
        {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
        {!collapsed && 'Recolher'}
      </button>
    </div>
  );

  return (
    <div className="min-h-dvh bg-neutral-100 text-neutral-900 dark:bg-carbon-950 dark:text-neutral-100">
      {/* Sidebar desktop */}
      <aside className={`fixed inset-y-0 left-0 z-40 hidden border-r border-carbon-700 bg-carbon-900 transition-all lg:block ${collapsed ? 'w-[68px]' : 'w-64'}`}>
        {sidebar}
      </aside>
      {/* Drawer mobile */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button type="button" aria-label="Fechar menu" className="absolute inset-0 bg-black/70" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] border-r border-carbon-700 bg-carbon-900">
            <button type="button" aria-label="Fechar menu" onClick={() => setMobileOpen(false)} className="absolute right-3 top-3 rounded-lg border border-carbon-700 p-1.5 text-neutral-300">
              <X size={18} />
            </button>
            {sidebar}
          </aside>
        </div>
      )}

      <div className={`transition-all ${collapsed ? 'lg:pl-[68px]' : 'lg:pl-64'}`}>
        {mode === 'demo' && (
          <div className="bg-calango px-4 py-1.5 text-center text-xs font-bold text-black" role="status">
            MODO DEMONSTRAÇÃO — dados fictícios [DEMO] neste navegador; a entrada por perfil não é login real.
          </div>
        )}
        <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white/90 backdrop-blur dark:border-carbon-700 dark:bg-carbon-900/90">
          <div className="flex items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-5">
            <button type="button" className="rounded-lg border border-neutral-300 p-2 dark:border-carbon-700 lg:hidden" aria-label="Abrir menu" onClick={() => { setCollapsed(false); setMobileOpen(true); }}>
              <Menu size={18} />
            </button>
            <div ref={searchRef} className="relative min-w-0 flex-1 sm:max-w-sm">
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
              <input
                value={query}
                onChange={(e) => { setQuery(e.target.value); setShowResults(true); }}
                onFocus={() => setShowResults(true)}
                placeholder="Buscar módulo, tarefa, peça, membro…"
                aria-label="Busca global"
                className="w-full rounded-lg border border-neutral-300 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-calango-dark dark:border-carbon-700 dark:bg-carbon-850"
              />
              {showResults && searchResults.length > 0 && (
                <ul className="absolute left-0 right-0 top-full z-40 mt-1 overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl dark:border-carbon-700 dark:bg-carbon-850">
                  {searchResults.map((r, i) => (
                    <li key={`${r.href}-${r.label}-${i}`}>
                      <Link href={r.href} onClick={() => { setShowResults(false); setQuery(''); }} className="flex items-center justify-between gap-2 px-3 py-2 text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800">
                        <span className="truncate">{r.label}</span>
                        <span className="shrink-0 text-[11px] font-bold uppercase text-neutral-400">{r.kind}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
              <label className="hidden items-center gap-1 text-xs text-neutral-500 dark:text-neutral-400 md:flex">
                Temporada
                <select
                  aria-label="Selecionar temporada"
                  value={selectedSeasonId ?? ''}
                  onChange={(e) => setSelectedSeasonId(e.target.value || null)}
                  className="rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-sm dark:border-carbon-700 dark:bg-carbon-850"
                >
                  <option value="">Todas</option>
                  {data.seasons.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
              <label className="hidden items-center gap-1 text-xs text-neutral-500 dark:text-neutral-400 xl:flex">
                Protótipo
                <select
                  aria-label="Selecionar protótipo"
                  value={selectedPrototypeId ?? ''}
                  onChange={(e) => setSelectedPrototypeId(e.target.value || null)}
                  className="max-w-44 rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-sm dark:border-carbon-700 dark:bg-carbon-850"
                >
                  <option value="">Todos</option>
                  {data.prototypes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
              <button type="button" onClick={toggle} aria-label={dark ? 'Tema claro' : 'Tema escuro'} className="rounded-lg border border-neutral-300 p-2 dark:border-carbon-700">
                {dark ? <Sun size={18} /> : <Moon size={18} />}
              </button>
              <div className="relative">
                <button
                  type="button"
                  aria-label={`Notificações${unread ? ` (${unread} não lidas)` : ''}`}
                  onClick={() => { setShowNotifications((s) => !s); setShowProfile(false); }}
                  className="relative rounded-lg border border-neutral-300 p-2 dark:border-carbon-700"
                >
                  <Bell size={18} />
                  {unread > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-calango px-1 text-[11px] font-bold text-black">
                      {unread}
                    </span>
                  )}
                </button>
                {showNotifications && (
                  <div className="absolute right-0 top-full z-40 mt-1 w-80 max-w-[90vw] overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl dark:border-carbon-700 dark:bg-carbon-850">
                    <p className="border-b border-neutral-200 px-3 py-2 text-sm font-bold dark:border-carbon-700">Notificações</p>
                    {data.notifications.length === 0 && (
                      <p className="px-3 py-4 text-sm text-neutral-500">Nenhuma notificação.</p>
                    )}
                    <ul className="max-h-80 overflow-y-auto">
                      {data.notifications.slice(0, 10).map((n) => (
                        <li key={n.id}>
                          <button
                            type="button"
                            className="block w-full px-3 py-2.5 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
                            onClick={() => {
                              void updateRecord('notifications', n.id, { is_read: true });
                              setShowNotifications(false);
                              if (n.href) router.push(resolveLegacyHref(n.href));
                            }}
                          >
                            <span className={n.is_read ? '' : 'font-bold'}>{n.title}</span>
                            {n.body && <span className="block text-xs text-neutral-500 dark:text-neutral-400">{n.body}</span>}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => { setShowProfile((s) => !s); setShowNotifications(false); }}
                  aria-label="Menu de perfil"
                  className="flex items-center gap-2 rounded-lg border border-neutral-300 px-2 py-1.5 dark:border-carbon-700"
                >
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-calango font-display text-sm font-bold text-black">
                    {currentUser.full_name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="hidden max-w-32 truncate text-sm font-medium sm:block">{currentUser.full_name}</span>
                </button>
                {showProfile && (
                  <div className="absolute right-0 top-full z-40 mt-1 w-64 max-w-[90vw] overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl dark:border-carbon-700 dark:bg-carbon-850">
                    <div className="border-b border-neutral-200 px-3 py-2.5 dark:border-carbon-700">
                      <p className="truncate text-sm font-bold">{currentUser.full_name}</p>
                      <p className="truncate text-xs text-neutral-500 dark:text-neutral-400">{currentUser.email}</p>
                      <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                        {currentUser.roles.length
                          ? currentUser.roles.map((r) => ROLE_LABELS[r]).join(' · ')
                          : 'Sem cargo atribuído'}
                      </p>
                    </div>
                    <Link href="/administracao?aba=configuracoes" onClick={() => setShowProfile(false)} className="flex items-center gap-2 px-3 py-2.5 text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800">
                      <Settings size={16} /> Configurações e perfil
                    </Link>
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
                      onClick={async () => { await signOut(); router.replace('/login'); }}
                    >
                      <LogOut size={16} /> Sair{mode === 'demo' ? ' (trocar de perfil demo)' : ''}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl px-3 pb-24 pt-5 sm:px-5 lg:pb-5">
          <Suspense fallback={<BreadcrumbTrail hubLabel={currentHub?.label} />}>
            <Breadcrumb currentUser={currentUser} />
          </Suspense>
          {loadError && (
            <div className="mb-4 rounded-xl border border-red-500/50 bg-red-50 px-4 py-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-100" role="alert">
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
          <footer className="mt-10 border-t border-neutral-200 pt-4 text-xs text-neutral-400 dark:border-carbon-700">
            Calangoverso — plataforma interna da CalangoTec Baja (SENAI CIMATEC, Salvador–BA), equipe desde 2017.
            Sete times. Um carro. Uma plataforma.
            {mode === 'demo' && ' Ambiente de demonstração: nenhum dado aqui é oficial.'}
          </footer>
        </main>
      </div>

      <CaliWidget />

      {/* Barra mobile: hubs principais + acesso aos demais (drawer) */}
      <nav
        aria-label="Navegação móvel"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-carbon-700 bg-carbon-900 pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <ul className="grid grid-cols-5">
          {mobilePrimary.map((hub) => {
            const Icon = NAV_ICONS[hub.icon] ?? Package;
            const active = currentHub?.slug === hub.slug;
            return (
              <li key={hub.slug} className="min-w-0">
                <Link
                  href={hubEntryHref(hub, has) ?? hub.href}
                  aria-current={active ? 'page' : undefined}
                  className={`flex flex-col items-center gap-0.5 px-1 py-2 text-[10px] font-medium ${
                    active ? 'font-bold text-calango' : 'text-neutral-400'
                  }`}
                >
                  <Icon size={20} />
                  <span className="w-full truncate text-center">{hub.label}</span>
                </Link>
              </li>
            );
          })}
          <li className="min-w-0">
            <button
              type="button"
              onClick={() => { setCollapsed(false); setMobileOpen(true); }}
              aria-label="Mais hubs"
              className="flex w-full flex-col items-center gap-0.5 px-1 py-2 text-[10px] font-medium text-neutral-400"
            >
              <LayoutGrid size={20} />
              <span className="w-full truncate text-center">Mais</span>
            </button>
          </li>
        </ul>
      </nav>
    </div>
  );
}
