'use client';

import dynamic from 'next/dynamic';
import { Suspense } from 'react';

import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';

// Hub de aba única com URL direta do carro (?carro=id, R3).
// OR7: módulo em chunk próprio; engenharia.tsx inteiro não entra no
// First Load de quem só abre Protótipos.
const PrototiposModule = dynamic(
  () => import('@/components/modules/engenharia')
    .then((m) => m.PrototiposModule),
  { loading: () => <ModuleLoading label="protótipos" /> },
);

export default function Page() {
  return (
    <HubView hubSlug="prototipos">
      <Suspense fallback={<ModuleLoading label="protótipos" />}>
        <PrototiposModule />
      </Suspense>
    </HubView>
  );
}
