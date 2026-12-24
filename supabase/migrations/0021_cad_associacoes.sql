-- Calangoverso — 0021: associações de componente do Modelo CAD (Fase 4
-- restante do P2). Liga um componente (peça) de uma versão do modelo CAD a
-- registros que já existem na plataforma: tarefa, compra, documento, item
-- de estoque ou subsistema. Aditiva: só cria a tabela
-- public.cad_component_links, índices, RLS e trigger de auditoria.
-- Nenhuma permissão nova:
--   ver associações    = engineering.view
--   criar/remover      = engineering.manage
-- (as mesmas do Modelo CAD desde a 0008).
--
-- Identidade do componente: component_key é a chave estável derivada no
-- cliente do caminho de montagem + nome da peça no arquivo
-- (lib/cad-tree.ts, cadComponentKey), porque o arquivo CAD não traz id de
-- peça no banco. A associação pertence a UMA versão (cad_model_id): trocar
-- o modelo atual não reaponta associação por adivinhação — peça renomeada
-- numa versão nova nasce sem associação até alguém ligar de novo.
-- component_name/subsystem_slug são retrato do rótulo no momento do
-- vínculo, para a lista continuar legível mesmo sem carregar o 3D.
--
-- Integridade: exatamente UM alvo preenchido, o do link_type (check);
-- FKs com on delete cascade (apagar o registro apaga a associação, nunca
-- o contrário); unicidade por (versão, componente, tipo, alvo) — ligar o
-- mesmo registro duas vezes na mesma peça é recusado pelo banco.
-- Sem a migration, o código degrada: árvore/modos visuais funcionam e a
-- tela avisa que falta rodar esta 0021 para associar.

create table if not exists public.cad_component_links (
  id uuid primary key default gen_random_uuid(),
  cad_model_id uuid not null
    references public.cad_models (id) on delete cascade,
  component_key text not null
    check (char_length(component_key) between 1 and 500),
  component_name text not null
    check (char_length(component_name) between 1 and 300),
  subsystem_slug text
    check (subsystem_slug is null or subsystem_slug in (
      'powertrain', 'suspensao-direcao', 'freios', 'eletronica',
      'estrutura', 'ergonomia', 'gestao', 'completo'
    )),
  link_type text not null
    check (link_type in ('tarefa', 'compra', 'documento', 'estoque', 'subsistema')),
  task_id uuid references public.tasks (id) on delete cascade,
  purchase_request_id uuid
    references public.purchase_requests (id) on delete cascade,
  document_id uuid references public.documents (id) on delete cascade,
  inventory_item_id uuid
    references public.inventory_items (id) on delete cascade,
  subsystem_id uuid references public.subsystems (id) on delete cascade,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  -- Exatamente um alvo, e ele é o do tipo declarado.
  check (
    (link_type = 'tarefa' and task_id is not null
      and purchase_request_id is null and document_id is null
      and inventory_item_id is null and subsystem_id is null)
    or (link_type = 'compra' and purchase_request_id is not null
      and task_id is null and document_id is null
      and inventory_item_id is null and subsystem_id is null)
    or (link_type = 'documento' and document_id is not null
      and task_id is null and purchase_request_id is null
      and inventory_item_id is null and subsystem_id is null)
    or (link_type = 'estoque' and inventory_item_id is not null
      and task_id is null and purchase_request_id is null
      and document_id is null and subsystem_id is null)
    or (link_type = 'subsistema' and subsystem_id is not null
      and task_id is null and purchase_request_id is null
      and document_id is null and inventory_item_id is null)
  )
);

-- Leitura da tela: todas as associações de uma versão, e as de um
-- componente dela.
create index if not exists cad_component_links_model_idx
  on public.cad_component_links (cad_model_id, component_key);

-- A mesma associação não entra duas vezes (um índice único parcial por
-- tipo de alvo; o check acima garante que só um alvo está preenchido).
create unique index if not exists cad_component_links_unique_task
  on public.cad_component_links (cad_model_id, component_key, task_id)
  where task_id is not null;
create unique index if not exists cad_component_links_unique_purchase
  on public.cad_component_links (cad_model_id, component_key, purchase_request_id)
  where purchase_request_id is not null;
create unique index if not exists cad_component_links_unique_document
  on public.cad_component_links (cad_model_id, component_key, document_id)
  where document_id is not null;
create unique index if not exists cad_component_links_unique_inventory
  on public.cad_component_links (cad_model_id, component_key, inventory_item_id)
  where inventory_item_id is not null;
create unique index if not exists cad_component_links_unique_subsystem
  on public.cad_component_links (cad_model_id, component_key, subsystem_id)
  where subsystem_id is not null;

-- ---------------------------------------------------------------------------
-- RLS (sessão nula negada explicitamente) + auditoria pelo log_audit()
-- existente (0004). Delete é permitido a quem gerencia engenharia:
-- remover associação é função da tela (diferente do histórico de versões
-- do cad_models, que não se apaga pela aplicação).
-- ---------------------------------------------------------------------------
alter table public.cad_component_links enable row level security;

drop policy if exists cad_component_links_select on public.cad_component_links;
create policy cad_component_links_select on public.cad_component_links
  for select to authenticated
  using (auth.uid() is not null and public.has_permission('engineering.view'));

drop policy if exists cad_component_links_insert on public.cad_component_links;
create policy cad_component_links_insert on public.cad_component_links
  for insert to authenticated
  with check (
    auth.uid() is not null
    and public.has_permission('engineering.manage')
    and created_by = auth.uid()
  );

drop policy if exists cad_component_links_delete on public.cad_component_links;
create policy cad_component_links_delete on public.cad_component_links
  for delete to authenticated
  using (auth.uid() is not null and public.has_permission('engineering.manage'));

-- Sem policy de update de propósito: associação não se edita, remove-se e
-- cria-se outra (o retrato component_name não fica dessincronizado).
revoke all on public.cad_component_links from anon;
grant select, insert, delete on public.cad_component_links to authenticated;

drop trigger if exists audit_cad_component_links on public.cad_component_links;
create trigger audit_cad_component_links
  after insert or update or delete on public.cad_component_links
  for each row execute function public.log_audit();

comment on table public.cad_component_links is
  'Associação componente do Modelo CAD (component_key de lib/cad-tree.ts, '
  'por versão cad_model_id) ↔ tarefa/compra/documento/estoque/subsistema. '
  'Ver = engineering.view; criar/remover = engineering.manage (0021).';
