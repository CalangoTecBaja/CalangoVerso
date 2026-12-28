'use client';

import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';

// Hub Projetos: aba Projetos e aba Mapa (Mapa veio de Engenharia em
// 2026-12-27, pedido do Marcelo: gargalo é leitura de projeto e
// tarefa). Cada aba em chunk próprio (OR7): abrir Projetos não baixa
// o Mapa (módulo + lib/graph) e abrir o Mapa não baixa o quadro.
// Suspense porque as abas leem busca/filtros/recorte da query.
const ProjetosModule = dynamic(
  () => import('@/components/modules/projetos').then((m) => m.ProjetosModule),
  { loading: () => <ModuleLoading label="projetos" /> },
);
const MapaDependenciasModule = dynamic(
  () => import('@/components/modules/mapa-dependencias')
    .then((m) => m.MapaDependenciasModule),
  { loading: () => <ModuleLoading label="Mapa" /> },
);

function Hub() {
  const searchParams = useSearchParams();
  return (
    <HubView hubSlug="projetos" aba={searchParams.get('aba')}>
      {(tab) => (tab.slug === 'mapa-dependencias'
        ? <MapaDependenciasModule />
        : <ProjetosModule />)}
    </HubView>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<ModuleLoading label="projetos" />}>
      <Hub />
    </Suspense>
  );
}
