'use client';

import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';
// OR7: chunk por aba. Financeiro, Compras e Patrocínios só baixam
// quando a aba abre; quem só compra não baixa o Financeiro inteiro.
const FinanceiroModule = dynamic(
  () => import('@/components/modules/recursos').then((m) => m.FinanceiroModule),
  { loading: () => <ModuleLoading label="Financeiro" /> },
);
const ComprasModule = dynamic(
  () => import('@/components/modules/recursos').then((m) => m.ComprasModule),
  { loading: () => <ModuleLoading label="Compras" /> },
);
const FinanceiroPatrociniosModule = dynamic(
  () => import('@/components/modules/patrocinios')
    .then((m) => m.FinanceiroPatrociniosModule),
  { loading: () => <ModuleLoading label="Patrocínios" /> },
);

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
