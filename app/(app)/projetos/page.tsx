import { Suspense } from 'react';
import { HubView } from '@/components/hub-view';
import { ProjetosModule } from '@/components/modules/projetos';

// Hub de aba única (Onda A): mesma guarda de permissão dos hubs com abas.
// Suspense porque a aba lê busca/filtros/detalhe da query (?q=&tarefa=...).
export default function Page() {
  return (
    <HubView hubSlug="projetos">
      <Suspense fallback={<p role="status" className="text-sm text-neutral-600 dark:text-neutral-400">Carregando projetos…</p>}>
        <ProjetosModule />
      </Suspense>
    </HubView>
  );
}
