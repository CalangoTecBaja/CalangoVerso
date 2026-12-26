'use client';

import dynamic from 'next/dynamic';
import { Suspense } from 'react';

import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';
// OR7: chunk próprio, fora do First Load da rota.
const GestaoPatrociniosModule = dynamic(
  () => import('@/components/modules/patrocinios')
    .then((m) => m.GestaoPatrociniosModule),
  { loading: () => <ModuleLoading label="Patrocínios" /> },
);

// Patrocínios na Gestão (0046): todos os patrocínios e em que pé
// estão. A verba financeira projeta para Financeiro › Patrocínios a
// partir da contribuição registrada aqui.
export default function Page() {
  return (
    <Suspense fallback={<ModuleLoading label="Patrocínios" />}>
      <HubView hubSlug="patrocinios" aba="patrocinios">
        {() => <GestaoPatrociniosModule />}
      </HubView>
    </Suspense>
  );
}
