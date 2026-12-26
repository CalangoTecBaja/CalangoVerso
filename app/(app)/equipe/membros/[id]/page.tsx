'use client';

import dynamic from 'next/dynamic';
import { use } from 'react';

import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';

// Perfil individual do membro: rota própria dentro do hub Equipe, mesma
// permissão da aba Membros (members.view_directory). ?voltar= guarda a
// busca/filtros/visão do diretório para o retorno não perder o contexto.
// Categorias sensíveis têm permissão própria dentro do perfil (RLS).
// OR7: módulo em chunk próprio, fora do First Load da rota.
const MembroPerfilModule = dynamic(
  () => import('@/components/modules/membro-perfil')
    .then((m) => m.MembroPerfilModule),
  { loading: () => <ModuleLoading label="perfil" /> },
);

export default function Page({
  params, searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ voltar?: string }>;
}) {
  const { id } = use(params);
  const { voltar } = use(searchParams);
  return (
    <HubView hubSlug="equipe">
      <MembroPerfilModule id={id} voltar={voltar ?? null} />
    </HubView>
  );
}
