'use client';

import { Package } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { resolveHubTab, tabHref, type Hub, type HubTab } from '@/lib/nav';
import { can } from '@/lib/permissions';
import { useHub } from '@/lib/store';
import { NAV_ICONS } from './nav-icons';
import { EmptyState, RestrictedNotice, StatusBadge } from './ui';

/**
 * Casca de um hub (Onda A): barra de abas internas + permissão por aba.
 * O conteúdo de cada aba é o componente de módulo que já existia — nada é
 * reescrito aqui. Aba sem permissão não aparece na barra e o módulo dela
 * nem é renderizado quando a URL é aberta direto (rota antiga redireciona
 * para cá e cai no aviso, sem vazar conteúdo).
 */
export function HubView({
  hubSlug, aba, children,
}: {
  hubSlug: string;
  aba?: string | null;
  // Hub com abas passa uma função aba -> módulo; hub de aba única passa
  // o módulo direto (só renderiza se a aba for permitida).
  children: ReactNode | ((activeTab: HubTab) => ReactNode);
}) {
  const { currentUser } = useHub();
  const has = (p: Parameters<typeof can>[1]) => can(currentUser, p);
  const resolution = resolveHubTab(hubSlug, aba, has);
  if (!resolution) return null;
  const { hub, permitted } = resolution;

  if (resolution.state === 'hidden') {
    return <RestrictedNotice what={`o hub ${hub.label}`} />;
  }

  return (
    <div>
      {hub.tabs.length > 1 && (
        <TabBar hub={hub} permitted={permitted}
          activeSlug={resolution.state === 'ok' ? resolution.active.slug : null} />
      )}
      {resolution.state === 'ok' &&
        (typeof children === 'function' ? children(resolution.active) : children)}
      {resolution.state === 'restricted' && (
        <RestrictedNotice what={`a aba ${resolution.requested.label} de ${hub.label}`} />
      )}
      {resolution.state === 'invalid-tab' && (
        <EmptyState
          title="Aba não encontrada"
          hint={`Não existe a aba “${resolution.requestedSlug}” em ${hub.label}. Escolha uma das abas acima.`}
        />
      )}
    </div>
  );
}

function TabBar({
  hub, permitted, activeSlug,
}: {
  hub: Hub;
  permitted: HubTab[];
  activeSlug: string | null;
}) {
  return (
    <nav
      aria-label={`Abas de ${hub.label}`}
      className="mb-5 -mx-3 overflow-x-auto px-3 sm:-mx-5 sm:px-5"
    >
      <ul className="flex min-w-max gap-1.5 border-b border-neutral-200 pb-2 dark:border-carbon-700">
        {permitted.map((tab) => {
          const Icon = NAV_ICONS[tab.icon] ?? Package;
          const active = tab.slug === activeSlug;
          return (
            <li key={tab.slug}>
              <Link
                href={tabHref(hub, tab)}
                aria-current={active ? 'page' : undefined}
                title={tab.description}
                className={`flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition ${
                  active
                    ? 'bg-calango font-bold text-black'
                    : 'text-neutral-600 hover:bg-neutral-200/70 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-carbon-800 dark:hover:text-white'
                }`}
              >
                <Icon size={16} className="shrink-0" />
                {tab.label}
                <StatusBadge status={tab.status} />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

