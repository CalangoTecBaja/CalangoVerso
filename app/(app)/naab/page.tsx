'use client';

import dynamic from 'next/dynamic';
import { Suspense } from 'react';

import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';
// Chunk próprio, fora do First Load da rota.
const NaabModule = dynamic(
  () => import('@/components/modules/naab').then((m) => m.NaabModule),
  { loading: () => <ModuleLoading label="NAAB" /> },
);

// NAAB (0055): Núcleo de Apoio e Acolhimento ao Bajeiro. Registro
// para a liderança de Recursos Humanos, visível só para quem
// enviou e para essa liderança, imposto no servidor.
export default function Page() {
  return (
    <Suspense fallback={<ModuleLoading label="NAAB" />}>
      <HubView hubSlug="naab" aba="naab">
        {() => <NaabModule />}
      </HubView>
    </Suspense>
  );
}
