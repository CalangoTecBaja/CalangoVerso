import { Suspense } from 'react';
import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';
import { CompeticoesModule } from '@/components/modules/equipe';

// Hub de aba única com URL direta da etapa (?etapa=id, R3).
export default function Page() {
  return (
    <HubView hubSlug="competicoes">
      <Suspense fallback={<ModuleLoading label="competições" />}>
        <CompeticoesModule />
      </Suspense>
    </HubView>
  );
}
