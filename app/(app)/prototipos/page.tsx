import { Suspense } from 'react';
import { HubView } from '@/components/hub-view';
import { PrototiposModule } from '@/components/modules/engenharia';

// Hub de aba única com URL direta do carro (?carro=id, R3).
export default function Page() {
  return (
    <HubView hubSlug="prototipos">
      <Suspense fallback={<p role="status" className="text-sm text-neutral-600 dark:text-neutral-400">Carregando protótipos…</p>}>
        <PrototiposModule />
      </Suspense>
    </HubView>
  );
}
