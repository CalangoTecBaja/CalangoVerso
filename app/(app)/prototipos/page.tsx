import { Suspense } from 'react';
import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';
import { PrototiposModule } from '@/components/modules/engenharia';

// Hub de aba única com URL direta do carro (?carro=id, R3).
export default function Page() {
  return (
    <HubView hubSlug="prototipos">
      <Suspense fallback={<ModuleLoading label="protótipos" />}>
        <PrototiposModule />
      </Suspense>
    </HubView>
  );
}
