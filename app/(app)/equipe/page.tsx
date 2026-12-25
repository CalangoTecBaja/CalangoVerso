'use client';

import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';

// Hub Equipe (Onda A): Membros, Pilotos e Processos seletivos como abas
// com permissão por aba — /equipe?aba=<slug>. Pilotos: lista completa
// só Capitania, Vice-capitania e Orientador (drivers.view); quem tem a
// função Piloto abre a própria ficha (drivers.own). Sem nenhum dos
// dois a aba some e a URL antiga /pilotos cai no aviso de acesso.
//
// Fase 10: chunk por aba. Membros (o módulo mais pesado do hub) é
// importado direto de membros.tsx, sem passar pelo re-export de
// equipe.tsx; Pilotos/Seletivos só baixam quando abertos.
const MembrosModule = dynamic(
  () => import('@/components/modules/membros').then((m) => m.MembrosModule),
  { loading: () => <ModuleLoading label="Membros" /> },
);
const PilotosModule = dynamic(
  () => import('@/components/modules/equipe').then((m) => m.PilotosModule),
  { loading: () => <ModuleLoading label="Pilotos" /> },
);
const SeletivosModule = dynamic(
  () => import('@/components/modules/equipe').then((m) => m.SeletivosModule),
  { loading: () => <ModuleLoading label="Seletivos" /> },
);

function Hub() {
  const searchParams = useSearchParams();
  return (
    <HubView hubSlug="equipe" aba={searchParams.get('aba')}>
      {(tab) => {
        switch (tab.slug) {
          case 'pilotos': return <PilotosModule />;
          case 'processos-seletivos': return <SeletivosModule />;
          default: return <MembrosModule />;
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
