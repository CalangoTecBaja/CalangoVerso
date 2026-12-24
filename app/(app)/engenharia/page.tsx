'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { HubView } from '@/components/hub-view';
import { EngenhariaModule, TestesModule } from '@/components/modules/engenharia';
import { ConhecimentoModule } from '@/components/modules/equipe';
import { MapaDependenciasModule } from '@/components/modules/mapa-dependencias';
import { ModeloCadModule } from '@/components/modules/modelo-cad';

// Hub Engenharia (Onda A): Modelo CAD, Documentação, Mapa de Dependências,
// Testes e qualidade e Base de conhecimento como abas —
// /engenharia?aba=<slug>. A base sem
// ?aba= abre Documentação, que era o conteúdo da rota antiga /engenharia.
function Hub() {
  const searchParams = useSearchParams();
  return (
    <HubView hubSlug="engenharia" aba={searchParams.get('aba')}>
      {(tab) => {
        switch (tab.slug) {
          case 'modelo-cad': return <ModeloCadModule />;
          case 'mapa-dependencias': return <MapaDependenciasModule />;
          case 'testes': return <TestesModule />;
          case 'conhecimento': return <ConhecimentoModule />;
          default: return <EngenhariaModule />;
        }
      }}
    </HubView>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<p role="status" className="text-sm text-neutral-600 dark:text-neutral-400">Carregando…</p>}>
      <Hub />
    </Suspense>
  );
}
