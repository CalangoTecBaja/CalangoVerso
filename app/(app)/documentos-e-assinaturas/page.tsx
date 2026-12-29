'use client';

import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';

// Hub Documentos e assinaturas (0073): Para assinar, Meus
// documentos, Coletas e Modelos como abas, no grupo Dia a dia
// depois de Regulamento. Estado local por conta no módulo, fora
// das coleções globais (padrão NAAB).
const AssinaturasModule = dynamic(
  () => import('@/components/modules/assinaturas')
    .then((m) => m.AssinaturasModule),
  { loading: () => <ModuleLoading label="Documentos e assinaturas" /> },
);

function Hub() {
  const searchParams = useSearchParams();
  return (
    <HubView hubSlug="documentos-assinaturas" aba={searchParams.get('aba')}>
      {(tab) => (
        <AssinaturasModule
          tab={tab.slug as 'para-assinar' | 'meus-documentos'
            | 'coletas' | 'modelos'}
        />
      )}
    </HubView>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<ModuleLoading label="Documentos e assinaturas" />}>
      <Hub />
    </Suspense>
  );
}
