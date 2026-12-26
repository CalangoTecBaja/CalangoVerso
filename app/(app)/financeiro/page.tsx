'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';
import { FinanceiroPatrociniosModule } from '@/components/modules/patrocinios';
import {
  ComprasModule, FinanceiroModule,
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
          case 'patrocinios': return <FinanceiroPatrociniosModule />;
          default: return <FinanceiroModule />;
        }
      }}
    </HubView>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<ModuleLoading label="Financeiro" />}>
      <Hub />
    </Suspense>
  );
}
