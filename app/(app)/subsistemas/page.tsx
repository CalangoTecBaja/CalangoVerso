'use client';

import dynamic from 'next/dynamic';

import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';

// Hub de aba única (Onda A): mesma guarda de permissão dos hubs com abas.
// OR7: módulo em chunk próprio, fora do First Load da rota.
const SubsistemasModule = dynamic(
  () => import('@/components/modules/engenharia')
    .then((m) => m.SubsistemasModule),
  { loading: () => <ModuleLoading label="subsistemas" /> },
);

export default function Page() {
  return (
    <HubView hubSlug="subsistemas">
      <SubsistemasModule />
    </HubView>
  );
}
