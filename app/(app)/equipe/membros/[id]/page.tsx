import { HubView } from '@/components/hub-view';
import { MembroPerfilModule } from '@/components/modules/membro-perfil';

// Perfil individual do membro: rota própria dentro do hub Equipe, mesma
// permissão da aba Membros (members.view_directory). ?voltar= guarda a
// busca/filtros/visão do diretório para o retorno não perder o contexto.
// Categorias sensíveis têm permissão própria dentro do perfil (RLS).
export default async function Page({
  params, searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ voltar?: string }>;
}) {
  const { id } = await params;
  const { voltar } = await searchParams;
  return (
    <HubView hubSlug="equipe">
      <MembroPerfilModule id={id} voltar={voltar ?? null} />
    </HubView>
  );
}
