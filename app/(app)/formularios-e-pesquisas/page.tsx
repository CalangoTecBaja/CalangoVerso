'use client';

import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';

// Hub Formulários e pesquisas: Para responder, Meus formulários e
// Modelos como abas, no grupo Dia a dia depois de Documentos e
// assinaturas. Estado local por conta no módulo, fora das coleções
// globais (padrão NAAB e assinaturas).
const FormulariosModule = dynamic(
  () => import('@/components/modules/formularios')
    .then((m) => m.FormulariosModule),
  { loading: () => <ModuleLoading label="Formulários e pesquisas" /> },
);

function Hub() {
  const searchParams = useSearchParams();
  return (
    <HubView hubSlug="formularios-pesquisas" aba={searchParams.get('aba')}>
      {(tab) => (
        <FormulariosModule
          tab={tab.slug as 'para-responder' | 'meus-formularios'
            | 'modelos'}
        />
      )}
    </HubView>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<ModuleLoading label="Formulários e pesquisas" />}>
      <Hub />
    </Suspense>
  );
}
