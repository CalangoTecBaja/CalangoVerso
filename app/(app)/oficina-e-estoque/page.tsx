'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { HubView } from '@/components/hub-view';
import { OficinaModule } from '@/components/modules/engenharia';
import { EstoqueModule, FerramentasModule } from '@/components/modules/recursos';

// Hub Oficina e estoque (R1): Oficina, Ferramentas e Estoque como abas
// com permissão por aba — /oficina-e-estoque?aba=<slug>. As rotas antigas
// /oficina, /ferramentas e /estoque redirecionam para a aba exata. A base
// sem ?aba= abre Oficina (ou a primeira aba permitida).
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
