import { HubView } from '@/components/hub-view';
import { ProjetoDetalheModule } from '@/components/modules/projetos';

// Página do projeto (P2): rota própria dentro do hub Projetos, mesma
// permissão da aba (projects.view). ?voltar= guarda a query de filtros da
// aba para o retorno não perder busca/filtros/visão.
export default async function Page({
  params, searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ voltar?: string }>;
}) {
  const { id } = await params;
  const { voltar } = await searchParams;
  return (
    <HubView hubSlug="projetos">
      <ProjetoDetalheModule id={id} voltar={voltar ?? null} />
    </HubView>
  );
}
