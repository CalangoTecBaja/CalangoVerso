'use client';

import dynamic from 'next/dynamic';

import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';

// Hub de aba única: regulamento da competição com leitura online e
// download, acesso rápido de todo membro aprovado.
const RegulamentoModule = dynamic(
  () => import('@/components/modules/regulamento')
    .then((m) => m.RegulamentoModule),
  { loading: () => <ModuleLoading label="regulamento" /> },
);

export default function Page() {
  return (
    <HubView hubSlug="regulamento">
      <RegulamentoModule />
    </HubView>
  );
}
