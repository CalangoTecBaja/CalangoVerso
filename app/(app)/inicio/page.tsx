'use client';

import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';

// Hub Início (R1): Dashboard, Minhas atividades, Calendário, Comunicados
// e Lembretes como abas — /inicio?aba=<slug>. O Calendário era hub próprio
// (/calendario redireciona para cá) e reúne eventos, tarefas com prazo e
// marcos. Rotas antigas redirecionam.
//
// Fase 10: chunk por aba (import dinâmico com fallback acessível). O
// Dashboard — tela de chegada — não baixa Lembretes (colaboracao.tsx,
// que também carrega o RIC) nem as demais abas do central.tsx.
const DashboardModule = dynamic(
  () => import('@/components/modules/inicio-dashboard')
    .then((m) => m.DashboardModule),
  { loading: () => <ModuleLoading label="Dashboard" /> },
);
const MinhasAtividadesModule = dynamic(
  () => import('@/components/modules/central').then((m) => m.MinhasAtividadesModule),
  { loading: () => <ModuleLoading label="Minhas atividades" /> },
);
const CalendarioModule = dynamic(
  () => import('@/components/modules/central').then((m) => m.CalendarioModule),
  { loading: () => <ModuleLoading label="Calendário" /> },
);
const ComunicadosModule = dynamic(
  () => import('@/components/modules/central').then((m) => m.ComunicadosModule),
  { loading: () => <ModuleLoading label="Comunicados" /> },
);
const LembretesModule = dynamic(
  () => import('@/components/modules/colaboracao').then((m) => m.LembretesModule),
  { loading: () => <ModuleLoading label="Lembretes" /> },
);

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
