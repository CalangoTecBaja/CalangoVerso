'use client';

import { ChevronDown, LoaderCircle, Package } from 'lucide-react';
import Link, { useLinkStatus } from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState,
  type KeyboardEvent, type ReactNode,
} from 'react';
import { collectionsForHub } from '@/lib/lazy-collections';
import {
  hubEntryHref, partitionOverflowTabs, resolveHubTab, tabHref,
  type Hub, type HubTab,
} from '@/lib/nav';
import { canHierarquia as can } from '@/lib/hierarquia';
import { useHub } from '@/lib/store';
import { ModuleLoading } from './module-loading';
import { NAV_ICONS } from './nav-icons';
import { EmptyState, RestrictedNotice } from './ui';

/**
 * Casca de um hub (Onda A + P1): barra de abas compacta + permissão por
 * aba. P1: sem selo COMPLETO/PARCIAL nas abas (estado vive em
 * Administração › Status da Plataforma), sem rolagem horizontal — o que
 * não cabe vai para o menu "Mais", com a aba ativa sempre visível
 * (priorizada) e teclado (setas/Home/End/Esc). C4: é nav com links e
 * aria-current, não role=tablist: aba aqui navega por URL e não tem
 * tabpanel associado, então anunciar aba seria prometer comportamento
 * que não existe. A descrição de cada aba vai em texto visualmente
 * oculto ligado por aria-describedby (title sozinho não alcança toque
 * nem teclado); no menu "Mais" ela já é texto visível. A aba ativa fica sempre
 * em ?aba= na URL (base sem ?aba= é canonicalizada preservando os demais
 * parâmetros), então recarregar/compartilhar mantém a aba.
 * Aba sem permissão não aparece na barra nem no "Mais" e o módulo dela
 * nem é renderizado quando a URL é aberta direto.
 */
export function HubView({
  hubSlug, aba, children, hideTabBar = false,
}: {
  hubSlug: string;
  aba?: string | null;
  // CalangoGPT (L1, 2026-12-31): as áreas secundárias moram no rodapé
  // da coluna lateral de conversas, no padrão das outras IA, e a
  // barra de abas do topo sai só neste hub. URLs ?aba=, permissão por
  // aba e canonicalização seguem iguais.
  hideTabBar?: boolean;
  // Hub com abas passa uma função aba -> módulo; hub de aba única passa
  // o módulo direto (só renderiza se a aba for permitida).
  children: ReactNode | ((activeTab: HubTab) => ReactNode);
}) {
  const { currentUser, loadedCollections, ensureCollections } = useHub();
  const router = useRouter();
  const pathname = usePathname();
  const has = (p: Parameters<typeof can>[1]) => can(currentUser, p);
  const resolution = resolveHubTab(hubSlug, aba, has);

  // Fase 10: coleções preguiçosas da aba (lib/lazy-collections.ts) são
  // buscadas na abertura do hub+aba, só com a aba permitida. O módulo
  // só renderiza com elas em memória — coleção não buscada nunca vira
  // "nenhum registro". Falha mostra erro com nova tentativa, não vazio.
  const needed = resolution?.state === 'ok'
    ? collectionsForHub(hubSlug, resolution.active.slug, pathname)
    : [];
  const neededKey = needed.join(',');
  const collectionsReady = needed.every((c) => loadedCollections.includes(c));
  const [collectionsFailed, setCollectionsFailed] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  useEffect(() => {
    if (!neededKey || collectionsReady) return;
    let alive = true;
    setCollectionsFailed(false);
    void ensureCollections(neededKey.split(',') as typeof needed)
      .then((ok) => { if (alive && !ok) setCollectionsFailed(true); });
    return () => { alive = false; };
    // needed deriva de hubSlug/aba/pathname; neededKey é a identidade.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [neededKey, collectionsReady, ensureCollections, retryTick]);

  // Canonicaliza ?aba= (só hub com abas e aba válida/permitida): a base
  // sem parâmetro abre a padrão, mas a URL passa a dizer qual é.
  const canonicalTab = resolution?.state === 'ok' && resolution.hub.tabs.length > 1
    ? resolution.active.slug : null;
  useEffect(() => {
    if (!canonicalTab || aba) return;
    const params = new URLSearchParams(window.location.search);
    params.set('aba', canonicalTab);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }, [canonicalTab, aba, pathname, router]);

  if (!resolution) return null;
  const { hub, permitted } = resolution;

  // Destino seguro para quem cai em rota sem permissão ou aba
  // inexistente: aviso honesto com saída, nunca tela morta. Aba
  // permitida do próprio hub quando existe; senão, o Início.
  const safeHref = hubEntryHref(hub, has) ?? '/inicio?aba=dashboard';
  const safeLabel = hubEntryHref(hub, has)
    ? `Ir para ${hub.label}` : 'Ir para o Início';
  const safeExit = (
    <p className="mt-3">
      <Link
        href={safeHref}
        className="inline-flex min-h-10 items-center rounded-lg bg-calango px-3 py-1.5 font-bold text-black hover:brightness-110"
      >
        {safeLabel}
      </Link>
    </p>
  );

  if (resolution.state === 'hidden') {
    return (
      <div>
        <RestrictedNotice what={`o hub ${hub.label}`} />
        {safeExit}
      </div>
    );
  }

  return (
    <div>
      {hub.tabs.length > 1 && !hideTabBar && (
        <TabBar hub={hub} permitted={permitted}
          activeSlug={resolution.state === 'ok' ? resolution.active.slug : null} />
      )}
      {resolution.state === 'ok' && !collectionsReady && (
        collectionsFailed ? (
          <div role="alert" className="rounded-xl border border-red-500/50 bg-red-50 px-4 py-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-100">
            <p className="break-words">
              Erro ao carregar {resolution.active.label}.
              Nada foi apagado. Confira a conexão e tente de novo.
            </p>
            <button
              type="button"
              onClick={() => setRetryTick((t) => t + 1)}
              className="mt-2 inline-flex min-h-10 items-center rounded-lg bg-calango px-3 py-1.5 font-bold text-black hover:brightness-110"
            >
              Tentar de novo
            </button>
          </div>
        ) : (
          <ModuleLoading label={resolution.active.label} />
        )
      )}
      {resolution.state === 'ok' && collectionsReady &&
        (typeof children === 'function' ? children(resolution.active) : children)}
      {resolution.state === 'restricted' && (
        <div>
          <RestrictedNotice what={`a aba ${resolution.requested.label} de ${hub.label}`} />
          {safeExit}
        </div>
      )}
      {resolution.state === 'invalid-tab' && (
        <div>
          <EmptyState
            title="Aba não encontrada"
            hint={`Aba “${resolution.requestedSlug}” não existe em ${hub.label}. ${hideTabBar ? 'Volte para a conversa e escolha uma área na coluna lateral.' : 'Escolha uma acima.'}`}
          />
          {safeExit}
        </div>
      )}
    </div>
  );
}

/** Giro imediato no clique da aba (auditoria de 2026-12-28). */
function TabPending() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <span role="status" className="inline-flex shrink-0 items-center">
      <LoaderCircle size={14} aria-hidden className="animate-spin" />
      <span className="sr-only">Carregando</span>
    </span>
  );
}

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;
const TAB_GAP = 6; // gap-1.5

function tabClass(active: boolean): string {
  return `flex min-h-10 max-w-full items-center gap-2 rounded-lg px-3 py-2 text-sm transition ${
    active
      ? 'bg-neutral-900 text-white dark:bg-neutral-100 dark:text-black font-bold'
      : 'font-medium text-neutral-600 hover:bg-neutral-200/70 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-carbon-800 dark:hover:text-white'
  }`;
}

function TabBar({
  hub, permitted, activeSlug,
}: {
  hub: Hub;
  permitted: HubTab[];
  activeSlug: string | null;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const linkRefs = useRef(new Map<string, HTMLAnchorElement>());
  const menuItemRefs = useRef(new Map<string, HTMLAnchorElement>());
  const moreRef = useRef<HTMLButtonElement>(null);
  const [fitsCount, setFitsCount] = useState(permitted.length);
  const [menuOpen, setMenuOpen] = useState(false);
  const [focusMenuSlug, setFocusMenuSlug] = useState<string | null>(null);

  const measure = useCallback(() => {
    const container = containerRef.current;
    const row = measureRef.current;
    if (!container || !row) return;
    const available = container.clientWidth;
    const widths = Array.from(row.children).map((el) => (el as HTMLElement).offsetWidth);
    const maisWidth = widths[permitted.length] ?? 84;
    const tabWidths = widths.slice(0, permitted.length);
    const total = tabWidths.reduce((sum, w) => sum + w, 0)
      + TAB_GAP * Math.max(0, permitted.length - 1);
    if (total <= available) {
      setFitsCount(permitted.length);
      return;
    }
    // Quantas abas (em ordem) cabem ao lado do botão "Mais".
    let used = maisWidth;
    let count = 0;
    for (const w of tabWidths) {
      if (used + TAB_GAP + w > available && count > 0) break;
      used += TAB_GAP + w;
      count += 1;
    }
    // A ativa priorizada pode ser mais larga que a deslocada: encolhe o
    // conjunto visível até caber de verdade (sem rolagem horizontal).
    const widthOf = new Map(permitted.map((t, i) => [t.slug, tabWidths[i] ?? 0]));
    let { visible } = partitionOverflowTabs(permitted, activeSlug, count);
    const visibleWidth = () => visible.reduce((sum, t) => sum + (widthOf.get(t.slug) ?? 0), 0)
      + TAB_GAP * visible.length + maisWidth;
    while (visible.length > 1 && visibleWidth() > available) {
      count -= 1;
      visible = partitionOverflowTabs(permitted, activeSlug, count).visible;
    }
    setFitsCount(Math.max(1, count));
  }, [permitted, activeSlug]);

  useIsoLayoutEffect(() => {
    measure();
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, [measure]);

  // Trocar de aba fecha o "Mais" (a ativa já está visível na barra).
  useEffect(() => { setMenuOpen(false); }, [activeSlug]);

  // Fecha ao clicar fora.
  useEffect(() => {
    if (!menuOpen) return;
    const onClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [menuOpen]);

  const { visible, overflow } = useMemo(
    () => partitionOverflowTabs(permitted, activeSlug, fitsCount),
    [permitted, activeSlug, fitsCount],
  );

  // Foco programado num item do menu (setas/End a partir da barra).
  useEffect(() => {
    if (menuOpen && focusMenuSlug) {
      menuItemRefs.current.get(focusMenuSlug)?.focus();
      setFocusMenuSlug(null);
    }
  }, [menuOpen, focusMenuSlug]);

  const openMenuAt = (slug: string | undefined) => {
    if (!slug) return;
    setMenuOpen(true);
    setFocusMenuSlug(slug);
  };

  const onBarKeyDown = (e: KeyboardEvent) => {
    const order: (string | 'mais')[] = [
      ...visible.map((t) => t.slug),
      ...(overflow.length ? ['mais' as const] : []),
    ];
    const current = document.activeElement === moreRef.current
      ? 'mais'
      : visible.find((t) => linkRefs.current.get(t.slug) === document.activeElement)?.slug;
    if (!current) return;
    const index = order.indexOf(current);
    const focusAt = (target: string | 'mais' | undefined) => {
      if (!target) return;
      e.preventDefault();
      if (target === 'mais') moreRef.current?.focus();
      else linkRefs.current.get(target)?.focus();
    };
    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        if (current === 'mais') { e.preventDefault(); openMenuAt(overflow[0]?.slug); }
        else focusAt(order[Math.min(index + 1, order.length - 1)]);
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        focusAt(order[Math.max(index - 1, 0)]);
        break;
      case 'Home':
        focusAt(order[0]);
        break;
      case 'End':
        // Última aba de verdade: se está no overflow, abre o menu nela.
        if (overflow.length) {
          e.preventDefault();
          openMenuAt(overflow[overflow.length - 1]?.slug);
        } else focusAt(order[order.length - 1]);
        break;
      case 'Escape':
        if (menuOpen) { e.preventDefault(); setMenuOpen(false); moreRef.current?.focus(); }
        break;
      default:
        break;
    }
  };

  const onMenuKeyDown = (e: KeyboardEvent) => {
    const current = overflow.find(
      (t) => menuItemRefs.current.get(t.slug) === document.activeElement,
    )?.slug;
    const index = current ? overflow.findIndex((t) => t.slug === current) : -1;
    const focusAt = (i: number) => {
      const tab = overflow[Math.max(0, Math.min(i, overflow.length - 1))];
      if (tab) { e.preventDefault(); menuItemRefs.current.get(tab.slug)?.focus(); }
    };
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowRight': focusAt(index + 1); break;
      case 'ArrowUp':
      case 'ArrowLeft': focusAt(index - 1); break;
      case 'Home': focusAt(0); break;
      case 'End': focusAt(overflow.length - 1); break;
      case 'Escape':
        e.preventDefault();
        setMenuOpen(false);
        moreRef.current?.focus();
        break;
      case 'Tab':
        setMenuOpen(false);
        break;
      default:
        break;
    }
  };

  return (
    <div ref={containerRef} className="relative mb-5">
      {/* Linha de medição invisível: larguras naturais das abas + "Mais". */}
      <div
        ref={measureRef}
        aria-hidden
        className="pointer-events-none invisible absolute left-0 top-0 flex gap-1.5"
      >
        {permitted.map((tab) => {
          const Icon = NAV_ICONS[tab.icon] ?? Package;
          return (
            <span key={tab.slug} className={`${tabClass(tab.slug === activeSlug)} whitespace-nowrap`}>
              <Icon size={16} className="shrink-0" />
              {tab.label}
            </span>
          );
        })}
        <span className={`${tabClass(false)} whitespace-nowrap`}>
          Mais <ChevronDown size={16} className="shrink-0" />
        </span>
      </div>

      <nav aria-label={`Abas de ${hub.label}`}>
        <ul
          className="flex items-center gap-1.5 border-b border-neutral-200 pb-2 dark:border-carbon-700"
          onKeyDown={onBarKeyDown}
        >
          {visible.map((tab) => {
            const Icon = NAV_ICONS[tab.icon] ?? Package;
            const active = tab.slug === activeSlug;
            return (
              <li key={tab.slug} className="min-w-0">
                <Link
                  ref={(el) => {
                    if (el) linkRefs.current.set(tab.slug, el);
                    else linkRefs.current.delete(tab.slug);
                  }}
                  href={tabHref(hub, tab)}
                  aria-current={active ? 'page' : undefined}
                  aria-label={tab.label}
                  aria-describedby={tab.description
                    ? `${hub.slug}-aba-${tab.slug}-descricao` : undefined}
                  className={tabClass(active)}
                >
                  <Icon size={16} className="shrink-0" aria-hidden />
                  <span className="min-w-0 truncate">{tab.label}</span>
                  <TabPending />
                  {tab.description && (
                    <span id={`${hub.slug}-aba-${tab.slug}-descricao`} className="sr-only">
                      {tab.description}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
          {overflow.length > 0 && (
            <li className="relative shrink-0">
              <button
                ref={moreRef}
                type="button"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label={`Mais abas de ${hub.label} (${overflow.length})`}
                aria-describedby={`${hub.slug}-mais-abas-descricao`}
                onClick={() => setMenuOpen((open) => !open)}
                className={tabClass(false)}
              >
                <span id={`${hub.slug}-mais-abas-descricao`} className="sr-only">
                  {`Abas no menu: ${overflow.map((t) => t.label).join(', ')}`}
                </span>
                Mais
                <span className="rounded-full bg-neutral-500/20 px-1.5 text-[11px] font-bold">
                  {overflow.length}
                </span>
                <ChevronDown
                  size={16}
                  aria-hidden
                  className={`shrink-0 transition-transform ${menuOpen ? 'rotate-180' : ''}`}
                />
              </button>
              {menuOpen && (
                <ul
                  role="menu"
                  aria-label={`Mais abas de ${hub.label}`}
                  onKeyDown={onMenuKeyDown}
                  className="absolute right-0 top-full z-40 mt-1 max-h-[70dvh] w-72 max-w-[90vw] overflow-y-auto rounded-xl border border-neutral-200 bg-white p-1.5 shadow-xl dark:border-carbon-700 dark:bg-carbon-850"
                >
                  {overflow.map((tab) => {
                    const Icon = NAV_ICONS[tab.icon] ?? Package;
                    const active = tab.slug === activeSlug;
                    return (
                      <li key={tab.slug} role="none">
                        <Link
                          ref={(el) => {
                            if (el) menuItemRefs.current.set(tab.slug, el);
                            else menuItemRefs.current.delete(tab.slug);
                          }}
                          role="menuitem"
                          href={tabHref(hub, tab)}
                          aria-current={active ? 'page' : undefined}
                          aria-label={tab.label}
                          aria-describedby={tab.description
                            ? `${hub.slug}-aba-${tab.slug}-menu-descricao` : undefined}
                          className="flex min-h-10 items-start gap-2.5 rounded-lg px-3 py-2 text-sm text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-carbon-800"
                        >
                          <Icon size={16} className="mt-0.5 shrink-0" aria-hidden />
                          <span className="min-w-0">
                            <span className="block break-words font-semibold leading-snug">
                              {tab.label}
                            </span>
                            <span id={`${hub.slug}-aba-${tab.slug}-menu-descricao`} className="block break-words text-xs leading-snug text-neutral-600 dark:text-neutral-400">
                              {tab.description}
                            </span>
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          )}
        </ul>
      </nav>
    </div>
  );
}
