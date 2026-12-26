'use client';

import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect } from 'react';

import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';
// OR7: chunk por aba, como nos demais hubs. Administração, Relatórios,
// Configurações e Status só baixam quando a aba abre.
const AdministracaoModule = dynamic(
  () => import('@/components/modules/sistema').then((m) => m.AdministracaoModule),
  { loading: () => <ModuleLoading label="Administração" /> },
);
const RelatoriosModule = dynamic(
  () => import('@/components/modules/sistema').then((m) => m.RelatoriosModule),
  { loading: () => <ModuleLoading label="Relatórios" /> },
);
const ConfiguracoesModule = dynamic(
  () => import('@/components/modules/sistema').then((m) => m.ConfiguracoesModule),
  { loading: () => <ModuleLoading label="Configurações" /> },
);
const StatusPlataformaModule = dynamic(
  () => import('@/components/modules/sistema').then((m) => m.StatusPlataformaModule),
  { loading: () => <ModuleLoading label="Status" /> },
);
import { resolveLegacyHref } from '@/lib/nav';

// Hub Administração (R1): Relatórios, Configurações e Administração como
// abas com permissão por aba — /administracao?aba=<slug>. A base sem
// ?aba= abre Administração para o comando ou o selo técnico e cai
// na primeira aba permitida para os demais. A aba Em breve saiu na R1
// (prévias superadas removidas); link antigo ?aba=em-breve&modulo=<slug>
// cai no destino sensato da prévia, sem 404.
function Hub() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const aba = searchParams.get('aba');
  const modulo = searchParams.get('modulo');
  useEffect(() => {
    if (aba === 'em-breve') {
      router.replace(resolveLegacyHref(
        `/administracao?aba=em-breve${modulo ? `&modulo=${encodeURIComponent(modulo)}` : ''}`,
      ));
    }
  }, [aba, modulo, router]);
  return (
    <HubView hubSlug="administracao" aba={aba}>
      {(tab) => {
        switch (tab.slug) {
          case 'relatorios': return <RelatoriosModule />;
          case 'configuracoes': return <ConfiguracoesModule />;
          case 'status': return <StatusPlataformaModule />;
          default: return <AdministracaoModule />;
        }
      }}
    </HubView>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<ModuleLoading label="Administração" />}>
      <Hub />
    </Suspense>
  );
}
