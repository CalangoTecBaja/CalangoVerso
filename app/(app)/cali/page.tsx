'use client';

import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';

import { CaliSidebar } from '@/components/cali/cali-sidebar';
import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';
import type { AiConversation } from '@/lib/types';

// Hub CalangoGPT: Conversa, Memória, Rascunhos e briefings, Base
// indexada e Control Center, /cali?aba=<slug>. Substitui a antiga
// prévia CalangoAI; /futuro/calango-ai redireciona para cá.
//
// L1 (2026-12-31): organização no padrão das outras IA. A coluna
// lateral de conversas fica encostada na borda da área do hub e as
// áreas secundárias moram no rodapé dela; a barra de abas do topo sai
// só neste hub (hideTabBar). URLs ?aba=, permissão por aba e chunks
// separados seguem iguais: abrir a Conversa não baixa os painéis de
// Memória/Rascunhos/Base/Controle, e vice-versa. A seleção de conversa
// vive aqui para a coluna e a conversa falarem a mesma língua em
// qualquer área.
const CaliChat = dynamic(
  () => import('@/components/cali/cali-chat').then((m) => m.CaliChat),
  { loading: () => <ModuleLoading label="Conversa do CalangoGPT" /> },
);
const CaliMemoryPanel = dynamic(
  () => import('@/components/cali/cali-memory-panel').then((m) => m.CaliMemoryPanel),
  { loading: () => <ModuleLoading label="Memória do CalangoGPT" /> },
);
const CaliDraftsPanel = dynamic(
  () => import('@/components/cali/cali-drafts-panel').then((m) => m.CaliDraftsPanel),
  { loading: () => <ModuleLoading label="Rascunhos" /> },
);
const CaliKnowledgePanel = dynamic(
  () => import('@/components/cali/cali-knowledge-panel').then((m) => m.CaliKnowledgePanel),
  { loading: () => <ModuleLoading label="Base indexada" /> },
);
const CaliControlPanel = dynamic(
  () => import('@/components/cali/cali-control-panel').then((m) => m.CaliControlPanel),
  { loading: () => <ModuleLoading label="Control Center" /> },
);

function Hub() {
  const searchParams = useSearchParams();
  const router = useRouter();
  // Conversa aberta (destaque na coluna) e seleção vinda da coluna:
  // tick muda a cada clique para a conversa aplicar a seleção mesmo
  // quando é a mesma conversa de novo.
  const [activeConversationId, setActiveConversationId] =
    useState<string | null>(null);
  const [selection, setSelection] = useState<{
    conversation: AiConversation | null; tick: number;
  }>({ conversation: null, tick: 0 });

  return (
    <HubView hubSlug="cali" aba={searchParams.get('aba')} hideTabBar>
      {(tab) => (
        <div className="-mx-3 sm:-mx-5 lg:flex lg:items-start">
          <div className="px-3 sm:px-5 lg:contents">
            <CaliSidebar
              activeTab={tab.slug}
              activeConversationId={activeConversationId}
              onSelectConversation={(conversation) => {
                setSelection((s) => ({ conversation, tick: s.tick + 1 }));
                if (tab.slug !== 'conversa') {
                  router.push('/cali?aba=conversa');
                }
              }}
              onNewConversation={() => {
                setSelection((s) => ({ conversation: null, tick: s.tick + 1 }));
                if (tab.slug !== 'conversa') {
                  router.push('/cali?aba=conversa');
                }
              }}
              onConversationDeleted={(id) => {
                if (id === activeConversationId) {
                  setActiveConversationId(null);
                  setSelection((s) => ({
                    conversation: null, tick: s.tick + 1,
                  }));
                }
              }}
            />
          </div>
          <div className="min-w-0 flex-1 px-3 sm:px-5">
            {(() => {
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
                    selection={selection}
                    onActiveConversationChange={setActiveConversationId}
                  />
                );
              }
            })()}
          </div>
        </div>
      )}
    </HubView>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<ModuleLoading label="CalangoGPT" />}>
      <Hub />
    </Suspense>
  );
}
