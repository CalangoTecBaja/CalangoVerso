'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { HubView } from '@/components/hub-view';
import {
  ComprasModule, FinanceiroModule, PatrociniosModule,
} from '@/components/modules/recursos';

// Hub Financeiro (R1): Financeiro, Compras e Patrocínios como abas com
// permissão por aba — /financeiro?aba=<slug>. Compras era hub próprio
// (/compras redireciona para cá). Sem nenhuma permissão o hub some da
// navegação; quem só compra abre direto em Compras e ?aba=financeiro cai
// no aviso, sem vazar dados (e vice-versa).
function Hub() {
  const searchParams = useSearchParams();
  return (
    <HubView hubSlug="financeiro" aba={searchParams.get('aba')}>
      {(tab) => {
        switch (tab.slug) {
          case 'compras': return <ComprasModule />;
          case 'patrocinios': return <PatrociniosModule />;
          default: return <FinanceiroModule />;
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
