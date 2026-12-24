'use client';

import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';

// Hub Oficina e estoque (R1): Oficina, Ferramentas e Estoque como abas
// com permissão por aba — /oficina-e-estoque?aba=<slug>. As rotas antigas
// /oficina, /ferramentas e /estoque redirecionam para a aba exata. A base
// sem ?aba= abre Oficina (ou a primeira aba permitida).
//
// Fase 10: chunk por aba — Oficina (engenharia.tsx) e Ferramentas/
// Estoque (recursos.tsx, que também carrega Financeiro/Compras/
// Patrocínios) não baixam um pelo outro.
const OficinaModule = dynamic(
  () => import('@/components/modules/engenharia').then((m) => m.OficinaModule),
  { loading: () => <ModuleLoading label="Oficina" /> },
);
const FerramentasModule = dynamic(
  () => import('@/components/modules/recursos').then((m) => m.FerramentasModule),
  { loading: () => <ModuleLoading label="Ferramentas" /> },
);
const EstoqueModule = dynamic(
  () => import('@/components/modules/recursos').then((m) => m.EstoqueModule),
  { loading: () => <ModuleLoading label="Estoque" /> },
);

function Hub() {
  const searchParams = useSearchParams();
  return (
    <HubView hubSlug="oficina-estoque" aba={searchParams.get('aba')}>
      {(tab) => {
        switch (tab.slug) {
          case 'ferramentas': return <FerramentasModule />;
          case 'estoque': return <EstoqueModule />;
          default: return <OficinaModule />;
        }
      }}
    </HubView>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<p role="status" className="text-sm text-neutral-600 dark:text-neutral-400">Carregando…</p>}>
      <Hub />
    </Suspense>
  );
}
