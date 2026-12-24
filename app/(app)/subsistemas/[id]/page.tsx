import { HubView } from '@/components/hub-view';
import { SubsistemaDetalheModule } from '@/components/modules/engenharia';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <HubView hubSlug="subsistemas">
      <SubsistemaDetalheModule id={id} />
    </HubView>
  );
}
