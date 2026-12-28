'use client';

import dynamic from 'next/dynamic';
import { use } from 'react';

import { HubView } from '@/components/hub-view';
import { ModuleLoading } from '@/components/module-loading';

// Página do projeto (P2): rota própria dentro do hub Projetos, mesma
// permissão da aba Projetos (projects.view, aba fixada abaixo: com o
// Mapa no mesmo hub, o detalhe não pode cair na resolução da outra
// aba). ?voltar= guarda a query de filtros da aba para o retorno não
// perder busca/filtros/visão.
// OR7: módulo em chunk próprio, fora do First Load da rota.
const ProjetoDetalheModule = dynamic(
  () => import('@/components/modules/projetos')
    .then((m) => m.ProjetoDetalheModule),
  { loading: () => <ModuleLoading label="projeto" /> },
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
    <HubView hubSlug="projetos" aba="projetos">
      <ProjetoDetalheModule id={id} voltar={voltar ?? null} />
    </HubView>
  );
}
