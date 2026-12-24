'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { CaliChat } from '@/components/cali/cali-chat';
import {
  CaliControlPanel, CaliDraftsPanel, CaliKnowledgePanel, CaliMemoryPanel,
} from '@/components/cali/cali-panels';
import { HubView } from '@/components/hub-view';

// Hub CalangoGPT: Conversa, Memória, Rascunhos e briefings, Base
// indexada e Control Center — /cali?aba=<slug>. Substitui a antiga prévia
// CalangoAI; /futuro/calango-ai redireciona para cá.
function Hub() {
  const searchParams = useSearchParams();
  return (
    <HubView hubSlug="cali" aba={searchParams.get('aba')}>
      {(tab) => {
        switch (tab.slug) {
          case 'memoria': return <CaliMemoryPanel />;
          case 'rascunhos': return <CaliDraftsPanel />;
          case 'base-indexada': return <CaliKnowledgePanel />;
          case 'controle': return <CaliControlPanel />;
          default: return (
            <CaliChat
              initialContext={searchParams.get('contexto')}
              initialQuestion={searchParams.get('pergunta')}
              initialSpecialty={searchParams.get('especialidade')}
            />
          );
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
