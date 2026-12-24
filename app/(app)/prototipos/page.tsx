import { HubView } from '@/components/hub-view';
import { PrototiposModule } from '@/components/modules/engenharia';

// Hub de aba única (Onda A): mesma guarda de permissão dos hubs com abas.
export default function Page() {
  return (
    <HubView hubSlug="prototipos">
      <PrototiposModule />
    </HubView>
  );
}
