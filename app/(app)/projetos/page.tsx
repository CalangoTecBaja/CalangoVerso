'use client';

import dynamic from 'next/dynamic';
import { Suspense } from 'react';

import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';

// Hub de aba única (Onda A): mesma guarda de permissão dos hubs com abas.
// Suspense porque a aba lê busca/filtros/detalhe da query (?q=&tarefa=...).
// OR7: módulo em chunk próprio, fora do First Load da rota.
const ProjetosModule = dynamic(
  () => import('@/components/modules/projetos').then((m) => m.ProjetosModule),
  { loading: () => <ModuleLoading label="projetos" /> },
);

export default function Page() {
  return (
    <HubView hubSlug="projetos">
      <Suspense fallback={<ModuleLoading label="projetos" />}>
        <ProjetosModule />
      </Suspense>
    </HubView>
  );
}
