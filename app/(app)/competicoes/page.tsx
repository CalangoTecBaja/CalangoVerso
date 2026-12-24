import { HubView } from '@/components/hub-view';
import { CompeticoesModule } from '@/components/modules/equipe';

// Hub de aba única (Onda A): mesma guarda de permissão dos hubs com abas.
export default function Page() {
  return (
    <HubView hubSlug="competicoes">
      <CompeticoesModule />
    </HubView>
  );
}
