'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect } from 'react';

import { HubView } from '@/components/hub-view';
import {
  AdministracaoModule, ConfiguracoesModule, RelatoriosModule,
  StatusPlataformaModule,
} from '@/components/modules/sistema';
import { resolveLegacyHref } from '@/lib/nav';

// Hub Administração (R1): Relatórios, Configurações e Administração como
// abas com permissão por aba — /administracao?aba=<slug>. A base sem
// ?aba= abre Administração para quem tem admin.access (rota antiga) e cai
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
    <Suspense fallback={<p role="status" className="text-sm text-neutral-600 dark:text-neutral-400">Carregando…</p>}>
      <Hub />
    </Suspense>
  );
}
