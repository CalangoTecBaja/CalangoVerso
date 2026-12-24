'use client';

import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';

// Hub CalangoGPT: Conversa, Memória, Rascunhos e briefings, Base
// indexada e Control Center — /cali?aba=<slug>. Substitui a antiga prévia
// CalangoAI; /futuro/calango-ai redireciona para cá.
//
// Fase 10: conversa e painéis são chunks separados (import dinâmico com
// fallback acessível) — abrir a Conversa não baixa os painéis de
// Memória/Rascunhos/Base/Controle, e vice-versa.
const CaliChat = dynamic(
  () => import('@/components/cali/cali-chat').then((m) => m.CaliChat),
  { loading: () => <ModuleLoading label="Conversa do CalangoGPT" /> },
);
const CaliMemoryPanel = dynamic(
  () => import('@/components/cali/cali-panels').then((m) => m.CaliMemoryPanel),
  { loading: () => <ModuleLoading label="Memória do CalangoGPT" /> },
);
const CaliDraftsPanel = dynamic(
  () => import('@/components/cali/cali-panels').then((m) => m.CaliDraftsPanel),
  { loading: () => <ModuleLoading label="Rascunhos e briefings" /> },
);
const CaliKnowledgePanel = dynamic(
  () => import('@/components/cali/cali-panels').then((m) => m.CaliKnowledgePanel),
  { loading: () => <ModuleLoading label="Base indexada" /> },
);
const CaliControlPanel = dynamic(
  () => import('@/components/cali/cali-panels').then((m) => m.CaliControlPanel),
  { loading: () => <ModuleLoading label="Control Center" /> },
);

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
