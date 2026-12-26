'use client';

import { Suspense } from 'react';

import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';
import { GestaoPatrociniosModule } from '@/components/modules/patrocinios';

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
