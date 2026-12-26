'use client';

import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';

// Hub Oficina e estoque: OR6 fundiu Oficina e Ferramentas numa aba só
// (Oficina e ferramentas, slug 'oficina'; ?aba=ferramentas antigo cai
// nela pelo alias em lib/nav.ts) e Estoque segue aba própria, com
// permissão por aba. As rotas antigas /oficina, /ferramentas e
// /estoque redirecionam para a aba exata.
const OficinaFerramentasModule = dynamic(
  () => import('@/components/modules/recursos').then((m) => m.OficinaFerramentasModule),
  { loading: () => <ModuleLoading label="Oficina e ferramentas" /> },
);
const EstoqueModule = dynamic(
  () => import('@/components/modules/recursos').then((m) => m.EstoqueModule),
  { loading: () => <ModuleLoading label="Estoque" /> },
);

function Hub() {
  const searchParams = useSearchParams();
  return (
    <HubView hubSlug="oficina-estoque" aba={searchParams.get('aba')}>
      {(tab) => (tab.slug === 'estoque'
        ? <EstoqueModule />
        : <OficinaFerramentasModule />)}
    </HubView>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<ModuleLoading label="Oficina e estoque" />}>
      <Hub />
    </Suspense>
  );
}
