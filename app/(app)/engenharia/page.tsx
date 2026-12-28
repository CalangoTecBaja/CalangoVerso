'use client';

import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';

// Hub Engenharia (Onda A): Modelo CAD, Documentação, Testes e
// qualidade e Base de conhecimento como abas — /engenharia?aba=<slug>.
// A base sem ?aba= abre Documentação, que era o conteúdo da rota
// antiga /engenharia. O Mapa saiu daqui para Projetos em 2026-12-27;
// link antigo com ?aba=mapa-dependencias redireciona (next.config.js).
//
// Fase 10: cada aba é um chunk próprio (import dinâmico com fallback
// acessível). Abrir Documentação não baixa o Modelo CAD — o
// visualizador three.js já era dinâmico dentro de modelo-cad.tsx e
// continua; agora a própria aba CAD também só baixa quando aberta.
const EngenhariaModule = dynamic(
  () => import('@/components/modules/engenharia').then((m) => m.EngenhariaModule),
  { loading: () => <ModuleLoading label="Documentação" /> },
);
const TestesModule = dynamic(
  () => import('@/components/modules/engenharia').then((m) => m.TestesModule),
  { loading: () => <ModuleLoading label="Testes" /> },
);
const ConhecimentoModule = dynamic(
  () => import('@/components/modules/equipe').then((m) => m.ConhecimentoModule),
  { loading: () => <ModuleLoading label="Conhecimento" /> },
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
    <Suspense fallback={<ModuleLoading label="Engenharia" />}>
      <Hub />
    </Suspense>
  );
}
