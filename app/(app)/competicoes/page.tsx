'use client';

import dynamic from 'next/dynamic';
import { Suspense } from 'react';

import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';

// Hub de aba única com URL direta da etapa (?etapa=id, R3).
// Chunk próprio por import dinâmico, como os demais hubs: importar
// equipe.tsx estaticamente colocava Pilotos, Seletivos, Conhecimento
// e, via re-export, Membros inteiro no First Load desta rota (OR1).
const CompeticoesModule = dynamic(
  () => import('@/components/modules/equipe')
    .then((m) => m.CompeticoesModule),
  { loading: () => <ModuleLoading label="competições" /> },
);

export default function Page() {
  return (
    <HubView hubSlug="competicoes">
      <Suspense fallback={<ModuleLoading label="competições" />}>
        <CompeticoesModule />
      </Suspense>
    </HubView>
  );
}
