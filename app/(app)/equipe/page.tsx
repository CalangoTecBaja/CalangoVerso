'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { HubView } from '@/components/hub-view';
import { MembrosModule, PilotosModule, SeletivosModule } from '@/components/modules/equipe';

// Hub Equipe (Onda A): Membros, Pilotos e Processos seletivos como abas
// com permissão por aba — /equipe?aba=<slug>. Pilotos é restrito
// (drivers.view): sem permissão a aba some e a URL antiga /pilotos cai no
// aviso de acesso, sem renderizar o módulo.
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
