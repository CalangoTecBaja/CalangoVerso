import { Suspense } from 'react';
import { HubView } from '@/components/hub-view';
import { CompeticoesModule } from '@/components/modules/equipe';

// Hub de aba única com URL direta da etapa (?etapa=id, R3).
export default function Page() {
  return (
    <HubView hubSlug="competicoes">
      <Suspense fallback={<p role="status" className="text-sm text-neutral-600 dark:text-neutral-400">Carregando competições…</p>}>
        <CompeticoesModule />
      </Suspense>
    </HubView>
  );
}
