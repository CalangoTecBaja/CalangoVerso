'use client';

import dynamic from 'next/dynamic';
import { use } from 'react';

import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';

// OR7: módulo em chunk próprio, fora do First Load da rota.
const SubsistemaDetalheModule = dynamic(
  () => import('@/components/modules/engenharia')
    .then((m) => m.SubsistemaDetalheModule),
  { loading: () => <ModuleLoading label="subsistema" /> },
);

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <HubView hubSlug="subsistemas">
      <SubsistemaDetalheModule id={id} />
    </HubView>
  );
}
