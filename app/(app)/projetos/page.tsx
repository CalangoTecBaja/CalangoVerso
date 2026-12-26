import { Suspense } from 'react';
import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';
import { ProjetosModule } from '@/components/modules/projetos';

// Hub de aba única (Onda A): mesma guarda de permissão dos hubs com abas.
// Suspense porque a aba lê busca/filtros/detalhe da query (?q=&tarefa=...).
export default function Page() {
  return (
    <HubView hubSlug="projetos">
      <Suspense fallback={<ModuleLoading label="projetos" />}>
        <ProjetosModule />
      </Suspense>
    </HubView>
  );
}
