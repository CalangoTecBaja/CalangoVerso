import { HubView } from '@/components/hub-view';
import { SubsistemasModule } from '@/components/modules/engenharia';

// Hub de aba única (Onda A): mesma guarda de permissão dos hubs com abas.
export default function Page() {
  return (
    <HubView hubSlug="subsistemas">
      <SubsistemasModule />
    </HubView>
  );
}
