-- Calangoverso — 0025: excluir item do estoque pela tela (2026-12-24).
-- Pedido de Marcelo após apagar um item de teste via SQL: botão Excluir
-- na aba Estoque. Como inventory_transactions, inventory_reservations e
-- purchase_receipts referenciam o item com on delete restrict, a exclusão
-- é uma RPC transacional única (security definer, mesmo padrão das op_*
-- da 0020): exige inventory.manage, trava a linha do item, apaga as
-- dependências restritivas na ordem certa e só então o item — tudo ou
-- nada. Sem permissão nova.
--
-- O que acontece com cada ligação (FKs conferidas nas migrations):
--   inventory_transactions  (restrict)  apagadas junto (histórico do item)
--   inventory_reservations  (restrict)  apagadas junto (0020)
--   purchase_receipts       (restrict)  apagados junto (0020)
--   material_needs.inventory_item_id    on delete set null (necessidade
--                                       sobrevive, desvinculada)
--   purchase_requests.inventory_item_id on delete set null (compra
--                                       sobrevive, desvinculada)
--   bom_items.inventory_item_id         on delete set null
--   operational_events.item_id          on delete set null (histórico do
--                                       fluxo preservado)
--   cad_component_links (0021)          on delete cascade (associação da
--                                       peça some com o item)
--   entity_relationships/graph_node_positions: trigger
--     cleanup_graph_entity da 0010 já limpa no delete do item.
-- Auditoria: insert em audit_logs (actor, item, nome/sku/saldo e contagens
-- apagadas) — a exclusão fica registrada mesmo sem o item existir mais.
-- Retorna jsonb com as contagens para a tela confirmar o que saiu.
-- Rollback: drop function public.delete_inventory_item(uuid); (dados
-- apagados não voltam — é exclusão de verdade, com confirmação na tela).

create or replace function public.delete_inventory_item(p_item_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item public.inventory_items%rowtype;
  v_transactions integer;
  v_reservations integer;
  v_receipts integer;
begin
  if auth.uid() is null or not public.has_permission('inventory.manage') then
    raise exception 'Sem permissão para excluir item do estoque (inventory.manage).'
      using errcode = '42501';
  end if;

  select * into v_item
    from public.inventory_items
   where id = p_item_id
   for update;
  if not found then
    raise exception 'Item não encontrado (pode já ter sido excluído).'
      using errcode = 'P0002';
  end if;

  delete from public.inventory_reservations where item_id = p_item_id;
  get diagnostics v_reservations = row_count;
  delete from public.purchase_receipts where item_id = p_item_id;
  get diagnostics v_receipts = row_count;
  delete from public.inventory_transactions where item_id = p_item_id;
  get diagnostics v_transactions = row_count;

  -- FKs set null/cascade e o trigger do mapa cuidam do restante.
  delete from public.inventory_items where id = p_item_id;

  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (
    auth.uid(), 'inventory_items', p_item_id::text, 'DELETE',
    jsonb_build_object(
      'name', v_item.name,
      'sku', v_item.sku,
      'quantity', v_item.quantity,
      'unit', v_item.unit,
      'location', v_item.location,
      'transactions_deleted', v_transactions,
      'reservations_deleted', v_reservations,
      'receipts_deleted', v_receipts
    )
  );

  return jsonb_build_object(
    'transactions_deleted', v_transactions,
    'reservations_deleted', v_reservations,
    'receipts_deleted', v_receipts
  );
end;
$$;

revoke all on function public.delete_inventory_item(uuid) from public, anon;
grant execute on function public.delete_inventory_item(uuid) to authenticated;

comment on function public.delete_inventory_item(uuid) is
  'Exclui item do estoque com movimentações/reservas/recebimentos ligados '
  '(0025), exigindo inventory.manage, em transação única e com auditoria.';
