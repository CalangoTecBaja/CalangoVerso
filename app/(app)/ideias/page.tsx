import { HubView } from '@/components/hub-view';
import { IdeiasModule } from '@/components/modules/colaboracao';

// Hub de aba única (Onda A): mesma guarda de permissão dos hubs com abas.
export default function Page() {
  return (
    <HubView hubSlug="ideias">
      <IdeiasModule />
    </HubView>
  );
}
