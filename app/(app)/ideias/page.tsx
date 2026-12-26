'use client';

import dynamic from 'next/dynamic';

import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';

// Hub de aba única (Onda A): mesma guarda de permissão dos hubs com abas.
// OR7: módulo em chunk próprio, fora do First Load da rota.
const IdeiasModule = dynamic(
  () => import('@/components/modules/colaboracao').then((m) => m.IdeiasModule),
  { loading: () => <ModuleLoading label="RIC" /> },
);

export default function Page() {
  return (
    <HubView hubSlug="ideias">
      <IdeiasModule />
    </HubView>
  );
}
