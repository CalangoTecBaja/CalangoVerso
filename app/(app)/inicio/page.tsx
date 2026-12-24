'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { HubView } from '@/components/hub-view';
import {
  CalendarioModule, ComunicadosModule, DashboardModule, MinhasAtividadesModule,
} from '@/components/modules/central';
import { LembretesModule } from '@/components/modules/colaboracao';

// Hub Início (R1): Dashboard, Minhas atividades, Calendário, Comunicados
// e Lembretes como abas — /inicio?aba=<slug>. O Calendário era hub próprio
// (/calendario redireciona para cá) e reúne eventos, tarefas com prazo e
// marcos. Rotas antigas redirecionam.
function Hub() {
  const searchParams = useSearchParams();
  return (
    <HubView hubSlug="inicio" aba={searchParams.get('aba')}>
      {(tab) => {
        switch (tab.slug) {
          case 'minhas-atividades': return <MinhasAtividadesModule />;
          case 'calendario': return <CalendarioModule />;
          case 'comunicados': return <ComunicadosModule />;
          case 'lembretes': return <LembretesModule />;
          default: return <DashboardModule />;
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
