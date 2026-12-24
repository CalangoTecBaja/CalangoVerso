'use client';

import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';

// Hub Engenharia (Onda A): Modelo CAD, Documentação, Mapa de Dependências,
// Testes e qualidade e Base de conhecimento como abas —
// /engenharia?aba=<slug>. A base sem
// ?aba= abre Documentação, que era o conteúdo da rota antiga /engenharia.
//
// Fase 10: cada aba é um chunk próprio (import dinâmico com fallback
// acessível). Abrir Documentação não baixa o Mapa de Dependências
// (módulo + lib/graph) nem o Modelo CAD — o visualizador three.js já
// era dinâmico dentro de modelo-cad.tsx e continua; agora a própria
// aba CAD também só baixa quando aberta.
const EngenhariaModule = dynamic(
  () => import('@/components/modules/engenharia').then((m) => m.EngenhariaModule),
  { loading: () => <ModuleLoading label="Documentação" /> },
);
const TestesModule = dynamic(
  () => import('@/components/modules/engenharia').then((m) => m.TestesModule),
  { loading: () => <ModuleLoading label="Testes e qualidade" /> },
);
const ConhecimentoModule = dynamic(
  () => import('@/components/modules/equipe').then((m) => m.ConhecimentoModule),
  { loading: () => <ModuleLoading label="Base de conhecimento" /> },
);
const MapaDependenciasModule = dynamic(
  () => import('@/components/modules/mapa-dependencias')
    .then((m) => m.MapaDependenciasModule),
  { loading: () => <ModuleLoading label="Mapa de Dependências" /> },
);
const ModeloCadModule = dynamic(
  () => import('@/components/modules/modelo-cad').then((m) => m.ModeloCadModule),
  { loading: () => <ModuleLoading label="Modelo CAD" /> },
);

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
