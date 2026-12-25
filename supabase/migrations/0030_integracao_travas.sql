-- Calangoverso: 0030, travas da integração operacional, estoque e
-- tarefas (2026-12-25). Aditiva e idempotente: create or replace,
-- drop trigger if exists, drop function if exists da assinatura antiga
-- de inventory_move e revokes/grants repetíveis. Não apaga dado.
--
-- Auditoria: o núcleo op_* da 0020 é transacional e idempotente, mas o
-- CRUD genérico e as policies antigas contornavam os guards. Esta
-- migration fecha os contornos no banco, sem permissão nova e sem
-- ampliar acesso:
-- 1. Compra ligada (material_need_id) e financeiro ligado
--    (purchase_request_id) não são excluídos fora das RPCs op_*
--    (flag transacional app.op_rpc da 0020); o caminho é o
--    cancelamento pelo fluxo operacional.
-- 2. Campos estruturais da compra ligada congelam após a aprovação
--    fora da RPC; financeiro ligado não muda valor, status nem tipo
--    fora da RPC.
-- 3. Compra não ligada nasce solicitada e segue máquina de estados por
--    trigger: solicitada/em_cotacao para em_cotacao, aprovada,
--    rejeitada ou cancelada; aprovada para comprada ou cancelada
--    (cancelada genérica só sem financeiro vivo; com financeiro, só
--    op_cancel_purchase estorna); comprada para recebida. Sem saltos,
--    sem reabertura livre, estados finais são finais. O status novo
--    cancelada entra no check da tabela.
-- 4. op_receive_purchase exige quantity_requested (teto sempre),
--    item igual ao da compra ou da necessidade quando definido e
--    unidade igual à da necessidade. op_reserve_material exige o
--    mesmo item e a mesma unidade da necessidade.
-- 5. delete_task (tasks.manage) recusa com necessidade ativa, reserva
--    ativa ou compra aberta ligada, nomeando o que impede; senão
--    apaga numa transação, com auditoria.
-- 6. delete_inventory_item recusa com reserva ativa, recebimento,
--    saldo maior que zero ou compra/necessidade aberta ligada. Item
--    de teste limpo (saldo zero, sem esses vínculos) segue excluível.
-- 7. inventory_move recusa o tipo reserva (reserva é do fluxo
--    operacional) e ganha p_idempotency_key opcional com default
--    null, reutilizando operational_idempotency_keys das op_*.
--    Assinatura: a função antiga de 4 argumentos é removida e entra
--    uma só de 5, com defaults em p_reason e p_idempotency_key.
--    Chamadores antigos por nome (4 argumentos nomeados, como o
--    PostgREST recebe do cliente) resolvem para a nova sem
--    ambiguidade; manter as duas geraria erro de ambiguidade no
--    PostgREST. Quem chama sem chave segue sem idempotência, como
--    antes; o cliente novo manda chave por envio.
-- 8. op_cancel_purchase cancela compra aprovada ou comprada sem
--    recebimento, cancela o financeiro ligado na mesma transação,
--    recalcula a necessidade e grava histórico. Idempotente.
-- 9. Concluir tarefa com necessidade de material não atendida e não
--    cancelada é recusado; dependência é avaliada pela união do
--    array antigo com o novo (remover dependência e concluir no
--    mesmo update não passa); completed_by e completed_at são sempre
--    auth.uid() e now() do servidor na transição.
-- 10. Item de estoque nasce com quantity zero (trigger de insert;
--     saldo só entra por movimentação) e ferramenta fora de em_uso
--     limpa responsible_id no banco, além do null explícito do
--     cliente.
--
-- Ordem: aplicar esta migration ANTES do deploy do cliente novo. O
-- cliente chama delete_task e op_cancel_purchase e manda
-- p_idempotency_key para inventory_move; sem a migration, essas
-- ações recusam declarando a falta, sem fallback inseguro.

-- ---------------------------------------------------------------------------
-- 0. Status cancelada na compra
-- ---------------------------------------------------------------------------
alter table public.purchase_requests
  drop constraint if exists purchase_requests_status_check;
alter table public.purchase_requests
  add constraint purchase_requests_status_check
  check (status in ('solicitada', 'em_cotacao', 'aprovada', 'rejeitada',
                    'comprada', 'recebida', 'cancelada'));

-- ---------------------------------------------------------------------------
-- 1. Guard da compra: ligada só muda pelas RPCs op_*; não ligada segue
--    a máquina de estados e nasce solicitada
-- ---------------------------------------------------------------------------
create or replace function public.guard_linked_purchase()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_has_live_financial boolean;
  v_valid boolean;
begin
  if coalesce(current_setting('app.op_rpc', true), '') = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if tg_op = 'DELETE' then
    if old.material_need_id is not null then
      raise exception 'Compra ligada a necessidade não pode ser excluída. Cancele pelo fluxo operacional (Integração operacional, Cancelar compra) para estornar o financeiro e recalcular a necessidade.';
    end if;
    if exists (select 1 from public.financial_transactions
                where purchase_request_id = old.id
                  and status <> 'cancelado') then
      raise exception 'Compra com lançamento financeiro ligado não pode ser excluída. Cancele pelo fluxo operacional para estornar o financeiro na mesma transação.';
    end if;
    if exists (select 1 from public.purchase_receipts
                where purchase_request_id = old.id) then
      raise exception 'Compra com recebimento registrado não pode ser excluída; o recebimento já entrou no estoque.';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.material_need_id is not null then
      raise exception 'Compra ligada a necessidade nasce pelo fluxo operacional (op_request_purchase_for_need).';
    end if;
    -- Compra avulsa nasce solicitada, sem carimbo de aprovação ou de
    -- compra vindo do cliente.
    new.status := 'solicitada';
    new.approved_by := null;
    new.approved_at := null;
    new.purchased_at := null;
    return new;
  end if;

  -- UPDATE
  -- Set null de chave estrangeira (excluir tarefa, necessidade ou
  -- item desvincula a compra) não é edição do usuário: profundidade
  -- de trigger maior que 1 e só vínculos virando null, sem tocar
  -- status nem campos estruturais.
  if pg_trigger_depth() > 1
     and new.status = old.status
     and new.estimated_value = old.estimated_value
     and new.quantity_requested is not distinct from old.quantity_requested
     and (new.material_need_id is null
          or new.material_need_id = old.material_need_id)
     and (new.task_id is null or new.task_id = old.task_id)
     and (new.inventory_item_id is null
          or new.inventory_item_id = old.inventory_item_id) then
    return new;
  end if;
  if new.material_need_id is distinct from old.material_need_id then
    raise exception 'Vínculo compra e necessidade só muda pelo fluxo operacional.';
  end if;

  if old.material_need_id is not null then
    if new.status is distinct from old.status then
      raise exception 'Compra ligada a necessidade muda de status pelo fluxo operacional (aprovação gera o financeiro; cancelamento estorna; recebimento dá entrada no estoque).';
    end if;
    if old.status in ('aprovada', 'comprada', 'recebida', 'cancelada')
       and (new.estimated_value is distinct from old.estimated_value
         or new.quantity_requested is distinct from old.quantity_requested
         or new.task_id is distinct from old.task_id
         or new.inventory_item_id is distinct from old.inventory_item_id
         or new.unit is distinct from old.unit) then
      raise exception 'Compra ligada já aprovada tem valor, quantidade, tarefa, item e unidade congelados fora do fluxo operacional. Para corrigir, cancele a compra pelo fluxo e solicite de novo.';
    end if;
    return new;
  end if;

  -- Compra não ligada: máquina de estados, sem salto nem reabertura.
  if new.status is distinct from old.status then
    v_valid := case
      when old.status = 'solicitada'
        then new.status in ('em_cotacao', 'aprovada', 'rejeitada', 'cancelada')
      when old.status = 'em_cotacao'
        then new.status in ('aprovada', 'rejeitada', 'cancelada')
      when old.status = 'aprovada'
        then new.status in ('comprada', 'cancelada')
      when old.status = 'comprada'
        then new.status in ('recebida')
      else false
    end;
    if not v_valid then
      if old.status = 'comprada' and new.status = 'cancelada' then
        raise exception 'Compra já comprada só cancela pelo fluxo operacional (op_cancel_purchase), que estorna o financeiro ligado na mesma transação.';
      end if;
      raise exception 'Transição de compra inválida: % para %. O fluxo é solicitada ou em cotação, depois aprovada, rejeitada ou cancelada; aprovada vira comprada ou cancelada; comprada vira recebida no recebimento.',
        old.status, new.status;
    end if;
    if new.status = 'cancelada' then
      select exists (select 1 from public.financial_transactions
                      where purchase_request_id = old.id
                        and status <> 'cancelado')
        into v_has_live_financial;
      if v_has_live_financial then
        raise exception 'Compra com financeiro ligado cancela pelo fluxo operacional (op_cancel_purchase), para estornar o lançamento na mesma transação.';
      end if;
    end if;
    if new.status = 'aprovada' then
      new.approved_by := auth.uid();
      new.approved_at := now();
    end if;
    if new.status = 'comprada' then
      new.purchased_at := coalesce(new.purchased_at, now());
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_linked_purchase on public.purchase_requests;
create trigger guard_linked_purchase
  before insert or update or delete on public.purchase_requests
  for each row execute function public.guard_linked_purchase();

-- ---------------------------------------------------------------------------
-- 2. Guard do financeiro ligado: sem excluir nem mudar valor, status
--    ou tipo fora das RPCs op_*
-- ---------------------------------------------------------------------------
create or replace function public.guard_linked_financial()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(current_setting('app.op_rpc', true), '') = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if tg_op = 'DELETE' then
    if old.purchase_request_id is not null then
      raise exception 'Lançamento ligado a compra não pode ser excluído. Cancele a compra pelo fluxo operacional para estornar este lançamento na mesma transação.';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.purchase_request_id is not null then
      raise exception 'Lançamento ligado a compra nasce na aprovação (op_decide_purchase).';
    end if;
    return new;
  end if;

  -- UPDATE
  -- Set null de chave estrangeira ao excluir a compra (só possível
  -- com o lançamento já cancelado) não é edição do usuário.
  if pg_trigger_depth() > 1
     and new.purchase_request_id is null
     and new.amount = old.amount
     and new.status = old.status
     and new.type = old.type then
    return new;
  end if;
  if new.purchase_request_id is distinct from old.purchase_request_id then
    raise exception 'Vínculo financeiro e compra só muda pelo fluxo operacional.';
  end if;
  if old.purchase_request_id is not null
     and (new.amount is distinct from old.amount
       or new.status is distinct from old.status
       or new.type is distinct from old.type) then
    raise exception 'Lançamento ligado a compra não muda valor, status nem tipo fora do fluxo operacional. Valor real entra ao marcar comprada; estorno entra ao cancelar a compra.';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_linked_financial on public.financial_transactions;
create trigger guard_linked_financial
  before insert or update or delete on public.financial_transactions
  for each row execute function public.guard_linked_financial();

revoke execute on function public.guard_linked_purchase()
  from anon, authenticated, public;
revoke execute on function public.guard_linked_financial()
  from anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- 3. Reserva e recebimento com item e unidade da necessidade
--    (corpos da 0020, mesmas assinaturas, só as travas novas)
-- ---------------------------------------------------------------------------
create or replace function public.op_reserve_material(
  p_need_id uuid,
  p_item_id uuid,
  p_quantity numeric,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_replay jsonb;
  v_need public.material_needs%rowtype;
  v_item public.inventory_items%rowtype;
  v_progress record;
  v_reserved numeric;
  v_available numeric;
  v_shortage numeric;
  v_reservation public.inventory_reservations%rowtype;
begin
  if auth.uid() is null or not public.has_permission('inventory.move') then
    raise exception 'Sem permissão para reservar estoque (inventory.move).';
  end if;
  v_replay := public.op_claim_idempotency(p_idempotency_key, 'op_reserve_material');
  if v_replay is not null then return v_replay; end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantidade a reservar deve ser maior que zero.';
  end if;

  select * into v_need from public.material_needs where id = p_need_id for update;
  if not found then raise exception 'Necessidade não encontrada.'; end if;
  if v_need.status in ('cancelada', 'atendida') then
    raise exception 'Necessidade % não aceita reserva.', v_need.status;
  end if;
  select * into v_item from public.inventory_items where id = p_item_id for update;
  if not found then raise exception 'Item de estoque não encontrado.'; end if;
  -- 0030: necessidade que define item só reserva esse item, e a
  -- unidade do item tem de ser a unidade da necessidade (quantidade
  -- reservada é comparada direto com a quantidade necessária).
  if v_need.inventory_item_id is not null
     and p_item_id <> v_need.inventory_item_id then
    raise exception 'A necessidade define o item de estoque dela; reserve esse item, não outro.';
  end if;
  if lower(trim(v_item.unit)) <> lower(trim(v_need.unit)) then
    raise exception 'Unidade diferente: a necessidade é em % e o item é em %. Reserve item na mesma unidade.',
      v_need.unit, v_item.unit;
  end if;

  select * into v_progress from public.op_need_progress(p_need_id);
  v_shortage := v_need.quantity_needed
    - v_progress.fulfilled - v_progress.reserved_active;
  if p_quantity > v_shortage then
    raise exception 'A necessidade só falta % %; reservar mais criaria sobra presa.',
      greatest(v_shortage, 0), v_need.unit;
  end if;
  select coalesce(sum(quantity - consumed_quantity), 0) into v_reserved
    from public.inventory_reservations
   where item_id = p_item_id and status = 'ativa';
  v_available := v_item.quantity - v_reserved;
  if p_quantity > v_available then
    raise exception 'Disponível insuficiente: físico % %, reservado %, disponível %.',
      v_item.quantity, v_item.unit, v_reserved, v_available;
  end if;

  insert into public.inventory_reservations
    (material_need_id, item_id, quantity, reserved_by)
  values (p_need_id, p_item_id, p_quantity, auth.uid())
  returning * into v_reservation;

  insert into public.inventory_transactions
    (item_id, type, quantity, balance_after, reason, performed_by, material_need_id)
  values (p_item_id, 'reserva', p_quantity, v_item.quantity,
          format('Reserva para a necessidade "%s"', v_need.title),
          auth.uid(), p_need_id);

  perform public.op_log_event(p_need_id, null, p_item_id, v_need.task_id,
    'reserva_criada',
    format('Reservados %s %s de "%s" (%s). Disponível após a reserva: %s.',
           p_quantity, v_item.unit, v_item.name, v_item.location,
           v_available - p_quantity));
  perform public.op_refresh_need_status(p_need_id);
  return public.op_store_idempotency(p_idempotency_key, jsonb_build_object(
    'reservation', to_jsonb(v_reservation),
    'balances', jsonb_build_object(
      'physical', v_item.quantity,
      'reserved', v_reserved + p_quantity,
      'available', v_available - p_quantity)));
end;
$$;


create or replace function public.op_receive_purchase(
  p_purchase_id uuid,
  p_item_id uuid,
  p_quantity numeric,
  p_unit_cost numeric,
  p_mark_complete boolean,
  p_notes text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_replay jsonb;
  v_purchase public.purchase_requests%rowtype;
  v_need public.material_needs%rowtype;
  v_has_need boolean := false;
  v_item public.inventory_items%rowtype;
  v_received_before numeric;
  v_remaining numeric;
  v_balance numeric;
  v_tx public.inventory_transactions%rowtype;
  v_receipt public.purchase_receipts%rowtype;
  v_progress record;
  v_reserve_qty numeric := 0;
  v_complete boolean;
  v_need_status text;
begin
  if auth.uid() is null or not public.has_permission('inventory.move') then
    raise exception 'Sem permissão para receber no estoque (inventory.move).';
  end if;
  v_replay := public.op_claim_idempotency(p_idempotency_key, 'op_receive_purchase');
  if v_replay is not null then return v_replay; end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantidade recebida deve ser maior que zero.';
  end if;
  if p_unit_cost is not null and p_unit_cost < 0 then
    raise exception 'Custo unitário não pode ser negativo.';
  end if;

  select * into v_purchase from public.purchase_requests
   where id = p_purchase_id for update;
  if not found then raise exception 'Compra não encontrada.'; end if;
  if v_purchase.status <> 'comprada' then
    raise exception 'Recebimento só de compra comprada (atual: %).',
      v_purchase.status;
  end if;
  -- 0030: sem quantidade pedida não há teto de recebimento; a compra
  -- legada sem quantidade não recebe até ser cancelada e solicitada
  -- de novo pelo fluxo, com quantidade registrada.
  if v_purchase.quantity_requested is null then
    raise exception 'Compra sem quantidade pedida registrada não aceita recebimento. Cancele a compra pelo fluxo operacional e solicite de novo, com a quantidade.';
  end if;
  select coalesce(sum(quantity_received), 0) into v_received_before
    from public.purchase_receipts
   where purchase_request_id = p_purchase_id;
  v_remaining := v_purchase.quantity_requested - v_received_before;
  if p_quantity > v_remaining then
    raise exception 'Recebimento excede o restante da compra (% de %).',
      greatest(v_remaining, 0), v_purchase.quantity_requested;
  end if;

  if v_purchase.material_need_id is not null then
    select * into v_need from public.material_needs
     where id = v_purchase.material_need_id for update;
    v_has_need := found;
  end if;
  select * into v_item from public.inventory_items where id = p_item_id for update;
  if not found then raise exception 'Item de estoque não encontrado.'; end if;
  -- 0030: o item recebido é o item definido na compra ou na
  -- necessidade, e a unidade é a da necessidade (ou a da compra,
  -- quando não há necessidade).
  if coalesce(v_purchase.inventory_item_id,
              case when v_has_need then v_need.inventory_item_id end)
       is not null
     and p_item_id <> coalesce(v_purchase.inventory_item_id,
                               v_need.inventory_item_id) then
    raise exception 'O recebimento tem de entrar no item definido na compra ou na necessidade, não em outro item.';
  end if;
  if v_has_need and lower(trim(v_item.unit)) <> lower(trim(v_need.unit)) then
    raise exception 'Unidade diferente: a necessidade é em % e o item é em %. Receba em item na mesma unidade.',
      v_need.unit, v_item.unit;
  end if;
  if not v_has_need and v_purchase.unit is not null
     and lower(trim(v_item.unit)) <> lower(trim(v_purchase.unit)) then
    raise exception 'Unidade diferente: a compra é em % e o item é em %. Receba em item na mesma unidade.',
      v_purchase.unit, v_item.unit;
  end if;

  -- Entrada no estoque (físico sobe; histórico com quem/quando).
  v_balance := v_item.quantity + p_quantity;
  perform set_config('app.inventory_rpc', 'on', true);
  update public.inventory_items
     set quantity = v_balance, updated_at = now()
   where id = p_item_id;
  insert into public.inventory_transactions
    (item_id, type, quantity, balance_after, reason, performed_by, material_need_id)
  values (p_item_id, 'entrada', p_quantity, v_balance,
          format('Recebimento da compra "%s"', v_purchase.title),
          auth.uid(), v_purchase.material_need_id)
  returning * into v_tx;

  insert into public.purchase_receipts
    (purchase_request_id, material_need_id, item_id, quantity_received,
     unit_cost, inventory_transaction_id, received_by, notes, idempotency_key)
  values (p_purchase_id, v_purchase.material_need_id, p_item_id, p_quantity,
          p_unit_cost, v_tx.id, auth.uid(),
          nullif(trim(coalesce(p_notes, '')), ''), p_idempotency_key)
  returning * into v_receipt;

  -- Reserva automática para a necessidade (até a falta): o material que
  -- chegou para a atividade não fica disponível para outra retirada.
  if v_has_need and v_need.status <> 'cancelada' then
    select * into v_progress from public.op_need_progress(v_need.id);
    v_reserve_qty := least(p_quantity, greatest(
      v_need.quantity_needed - v_progress.fulfilled
        - v_progress.reserved_active, 0));
    if v_reserve_qty > 0 then
      insert into public.inventory_reservations
        (material_need_id, item_id, quantity, reserved_by)
      values (v_need.id, p_item_id, v_reserve_qty, auth.uid());
      insert into public.inventory_transactions
        (item_id, type, quantity, balance_after, reason, performed_by,
         material_need_id)
      values (p_item_id, 'reserva', v_reserve_qty, v_balance,
              format('Reserva automática do recebimento para "%s"', v_need.title),
              auth.uid(), v_need.id);
    end if;
  end if;

  v_complete := coalesce(p_mark_complete, false)
    or v_received_before + p_quantity >= v_purchase.quantity_requested;
  if v_complete then
    perform set_config('app.op_rpc', 'on', true);
    update public.purchase_requests
       set status = 'recebida', updated_at = now()
     where id = p_purchase_id
    returning * into v_purchase;
  end if;

  if v_has_need then
    v_need_status := public.op_refresh_need_status(v_need.id);
  end if;
  perform public.op_log_event(v_purchase.material_need_id, p_purchase_id,
    p_item_id, v_purchase.task_id, 'recebimento',
    format('Recebidos %s %s de "%s" → estoque %s (físico %s).%s%s',
           p_quantity, v_item.unit, v_item.name, v_item.location, v_balance,
           case when v_reserve_qty > 0
             then format(' %s reservados para a necessidade.', v_reserve_qty)
             else '' end,
           case when v_complete then ' Compra completa: recebida.'
             else ' Recebimento parcial: compra segue aberta.' end));
  return public.op_store_idempotency(p_idempotency_key, jsonb_build_object(
    'receipt', to_jsonb(v_receipt),
    'purchase', to_jsonb(v_purchase),
    'purchase_complete', v_complete,
    'received_total', v_received_before + p_quantity,
    'reserved_for_need', v_reserve_qty,
    'need_status', v_need_status,
    'unlock_review', case when v_purchase.task_id is null then null
                          else public.op_unlock_review(v_purchase.task_id) end));
end;
$$;


-- ---------------------------------------------------------------------------
-- 4. inventory_move: sem tipo reserva e com idempotência opcional.
--    A assinatura antiga de 4 argumentos sai; fica uma só de 5, com
--    defaults, para o PostgREST não ficar ambíguo entre sobrecargas.
-- ---------------------------------------------------------------------------
drop function if exists public.inventory_move(uuid, text, numeric, text);

create or replace function public.inventory_move(
  p_item_id uuid,
  p_type text,
  p_quantity numeric,
  p_reason text default null,
  p_idempotency_key text default null
)
returns public.inventory_transactions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item public.inventory_items%rowtype;
  v_balance numeric;
  v_reserved numeric;
  v_tx public.inventory_transactions%rowtype;
  v_replay jsonb;
begin
  if auth.uid() is null then
    raise exception 'Sessão necessária.';
  end if;
  if p_type = 'reserva' then
    raise exception 'Reserva de estoque é pelo fluxo operacional (necessidade de material da atividade), não por movimentação avulsa.';
  end if;
  if p_type not in ('entrada', 'retirada', 'devolucao', 'ajuste') then
    raise exception 'Tipo de movimentação inválido: %', p_type;
  end if;
  if p_type = 'ajuste' then
    if not public.has_permission('inventory.adjust') then
      raise exception 'Sem permissão para ajuste de estoque.';
    end if;
    if p_quantity is null or p_quantity < 0 then
      raise exception 'Ajuste não pode deixar saldo negativo.';
    end if;
  else
    if not public.has_permission('inventory.move') then
      raise exception 'Sem permissão para movimentar estoque.';
    end if;
    if p_quantity is null or p_quantity <= 0 then
      raise exception 'Quantidade deve ser maior que zero.';
    end if;
  end if;

  -- Idempotência opcional, mesmo mecanismo das op_*: retry com a
  -- mesma chave devolve a movimentação original, sem reaplicar.
  if p_idempotency_key is not null then
    v_replay := public.op_claim_idempotency(p_idempotency_key, 'inventory_move');
    if v_replay is not null then
      select * into v_tx from public.inventory_transactions
       where id = (v_replay ->> 'transaction_id')::uuid;
      return v_tx;
    end if;
  end if;

  select * into v_item from public.inventory_items where id = p_item_id for update;
  if not found then
    raise exception 'Item não encontrado.';
  end if;

  v_balance := case p_type
    when 'entrada' then v_item.quantity + p_quantity
    when 'devolucao' then v_item.quantity + p_quantity
    when 'retirada' then v_item.quantity - p_quantity
    when 'ajuste' then p_quantity
  end;
  if v_balance < 0 then
    raise exception 'Saldo insuficiente: há % % em estoque. O estoque nunca fica negativo.',
      v_item.quantity, v_item.unit;
  end if;
  -- O físico nunca cai abaixo do reservado para necessidades (0020).
  select coalesce(sum(quantity - consumed_quantity), 0) into v_reserved
    from public.inventory_reservations
   where item_id = p_item_id and status = 'ativa';
  if v_balance < v_reserved then
    raise exception 'Saldo reservado: % % estão reservados para atividades (físico %, disponível %). Retire pela reserva da necessidade ou libere a reserva.',
      v_reserved, v_item.unit, v_item.quantity, v_item.quantity - v_reserved;
  end if;

  perform set_config('app.inventory_rpc', 'on', true);
  update public.inventory_items
     set quantity = v_balance, updated_at = now()
   where id = p_item_id;

  insert into public.inventory_transactions
    (item_id, type, quantity, balance_after, reason, performed_by)
  values
    (p_item_id, p_type, p_quantity, v_balance, p_reason, auth.uid())
  returning * into v_tx;

  if p_idempotency_key is not null then
    perform public.op_store_idempotency(p_idempotency_key,
      jsonb_build_object('transaction_id', v_tx.id,
                         'balance_after', v_balance));
  end if;

  return v_tx;
end;
$$;

revoke execute on function public.inventory_move(uuid, text, numeric, text, text)
  from anon, public;
grant execute on function public.inventory_move(uuid, text, numeric, text, text)
  to authenticated;

comment on function public.inventory_move(uuid, text, numeric, text, text) is
  'Movimentação de estoque (0030): sem tipo reserva, saldo nunca '
  'negativo nem abaixo do reservado, idempotência opcional por chave.';

-- ---------------------------------------------------------------------------
-- 5. Excluir tarefa só pela RPC: recusa com fluxo operacional aberto
-- ---------------------------------------------------------------------------
create or replace function public.delete_task(p_task_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_task public.tasks%rowtype;
  v_active_needs integer;
  v_active_reservations integer;
  v_open_purchases integer;
  v_blockers text[] := '{}';
begin
  if auth.uid() is null or not public.has_permission('tasks.manage') then
    raise exception 'Sem permissão para excluir tarefa (tasks.manage).'
      using errcode = '42501';
  end if;

  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then
    raise exception 'Tarefa não encontrada (pode já ter sido excluída).'
      using errcode = 'P0002';
  end if;

  select count(*) into v_active_needs
    from public.material_needs
   where task_id = p_task_id and status in ('aberta', 'aguardando_compra');
  select count(*) into v_active_reservations
    from public.inventory_reservations r
    join public.material_needs n on n.id = r.material_need_id
   where n.task_id = p_task_id and r.status = 'ativa';
  select count(*) into v_open_purchases
    from public.purchase_requests p
   where p.status in ('solicitada', 'em_cotacao', 'aprovada', 'comprada')
     and (p.task_id = p_task_id
          or p.material_need_id in (
            select id from public.material_needs where task_id = p_task_id));

  if v_active_needs > 0 then
    v_blockers := array_append(v_blockers,
      format('%s necessidade(s) de material ativa(s)', v_active_needs));
  end if;
  if v_active_reservations > 0 then
    v_blockers := array_append(v_blockers,
      format('%s reserva(s) de estoque ativa(s)', v_active_reservations));
  end if;
  if v_open_purchases > 0 then
    v_blockers := array_append(v_blockers,
      format('%s compra(s) aberta(s) ligada(s)', v_open_purchases));
  end if;
  if array_length(v_blockers, 1) is not null then
    raise exception 'Tarefa não pode ser excluída: há %. Cancele a necessidade, libere a reserva ou decida a compra no fluxo operacional antes de excluir.',
      array_to_string(v_blockers, ', ');
  end if;

  -- FKs cascade/set null e o trigger de dependências cuidam do resto
  -- (comentários, checklist, links, histórico e dependentes). A flag
  -- do fluxo libera os set null nas compras ligadas já encerradas.
  perform set_config('app.op_rpc', 'on', true);
  delete from public.tasks where id = p_task_id;

  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (
    auth.uid(), 'tasks', p_task_id::text, 'DELETE',
    jsonb_build_object('title', v_task.title, 'status', v_task.status)
  );

  return jsonb_build_object('deleted', true, 'task_id', p_task_id);
end;
$$;

revoke all on function public.delete_task(uuid) from public, anon;
grant execute on function public.delete_task(uuid) to authenticated;

comment on function public.delete_task(uuid) is
  'Exclui tarefa (0030) exigindo tasks.manage; recusa com necessidade '
  'ativa, reserva ativa ou compra aberta ligada, nomeando o impedimento.';

-- ---------------------------------------------------------------------------
-- 6. Excluir item de estoque: recusa com vínculo vivo ou saldo
-- ---------------------------------------------------------------------------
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
  v_active_reservations integer;
  v_open_purchases integer;
  v_open_needs integer;
  v_blockers text[] := '{}';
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

  select count(*) into v_active_reservations
    from public.inventory_reservations
   where item_id = p_item_id and status = 'ativa';
  select count(*) into v_receipts
    from public.purchase_receipts where item_id = p_item_id;
  select count(*) into v_open_purchases
    from public.purchase_requests
   where inventory_item_id = p_item_id
     and status in ('solicitada', 'em_cotacao', 'aprovada', 'comprada');
  select count(*) into v_open_needs
    from public.material_needs
   where inventory_item_id = p_item_id
     and status in ('aberta', 'aguardando_compra');

  if v_item.quantity > 0 then
    v_blockers := array_append(v_blockers,
      format('saldo de %s %s em estoque', v_item.quantity, v_item.unit));
  end if;
  if v_active_reservations > 0 then
    v_blockers := array_append(v_blockers,
      format('%s reserva(s) ativa(s)', v_active_reservations));
  end if;
  if v_receipts > 0 then
    v_blockers := array_append(v_blockers,
      format('%s recebimento(s) de compra', v_receipts));
  end if;
  if v_open_purchases > 0 then
    v_blockers := array_append(v_blockers,
      format('%s compra(s) aberta(s) ligada(s)', v_open_purchases));
  end if;
  if v_open_needs > 0 then
    v_blockers := array_append(v_blockers,
      format('%s necessidade(s) de material aberta(s)', v_open_needs));
  end if;
  if array_length(v_blockers, 1) is not null then
    raise exception 'Item não pode ser excluído: há %. Zere o saldo por movimentação, libere a reserva e decida compra e necessidade antes de excluir. Item de teste limpo, com saldo zero e sem esses vínculos, continua excluível.',
      array_to_string(v_blockers, ', ');
  end if;

  -- Sem vínculo vivo: reservas encerradas e histórico saem junto, como
  -- na 0025. Recebimento não existe aqui (bloqueou acima). A flag do
  -- fluxo libera os set null nas compras ligadas já encerradas.
  perform set_config('app.op_rpc', 'on', true);
  delete from public.inventory_reservations where item_id = p_item_id;
  get diagnostics v_reservations = row_count;
  delete from public.inventory_transactions where item_id = p_item_id;
  get diagnostics v_transactions = row_count;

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
      'receipts_deleted', 0
    )
  );

  return jsonb_build_object(
    'transactions_deleted', v_transactions,
    'reservations_deleted', v_reservations,
    'receipts_deleted', 0
  );
end;
$$;

revoke all on function public.delete_inventory_item(uuid) from public, anon;
grant execute on function public.delete_inventory_item(uuid) to authenticated;

comment on function public.delete_inventory_item(uuid) is
  'Exclui item de estoque limpo (0030), exigindo inventory.manage; '
  'recusa com saldo, reserva ativa, recebimento ou compra e '
  'necessidade abertas ligadas.';

-- ---------------------------------------------------------------------------
-- 7. Cancelar compra aprovada ou comprada sem recebimento, com
--    estorno do financeiro e recálculo da necessidade
-- ---------------------------------------------------------------------------
create or replace function public.op_cancel_purchase(
  p_purchase_id uuid,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_replay jsonb;
  v_purchase public.purchase_requests%rowtype;
  v_financial public.financial_transactions%rowtype;
  v_need_status text;
begin
  if auth.uid() is null or not public.has_permission('purchases.approve') then
    raise exception 'Sem permissão para cancelar compra (purchases.approve).';
  end if;
  v_replay := public.op_claim_idempotency(p_idempotency_key, 'op_cancel_purchase');
  if v_replay is not null then return v_replay; end if;

  select * into v_purchase from public.purchase_requests
   where id = p_purchase_id for update;
  if not found then raise exception 'Compra não encontrada.'; end if;
  if v_purchase.status not in ('aprovada', 'comprada') then
    raise exception 'Só compra aprovada ou comprada cancela por aqui (atual: %). Antes da aprovação, rejeite a solicitação.',
      v_purchase.status;
  end if;
  if exists (select 1 from public.purchase_receipts
              where purchase_request_id = p_purchase_id) then
    raise exception 'Compra com recebimento registrado não pode ser cancelada; o material já entrou no estoque.';
  end if;

  perform set_config('app.op_rpc', 'on', true);
  update public.purchase_requests
     set status = 'cancelada', updated_at = now()
   where id = p_purchase_id
  returning * into v_purchase;

  update public.financial_transactions
     set status = 'cancelado', updated_at = now()
   where purchase_request_id = p_purchase_id and status <> 'cancelado'
  returning * into v_financial;

  if v_purchase.material_need_id is not null then
    v_need_status := public.op_refresh_need_status(v_purchase.material_need_id);
  end if;
  perform public.op_log_event(v_purchase.material_need_id, p_purchase_id,
    v_purchase.inventory_item_id, v_purchase.task_id, 'compra_cancelada',
    case when v_financial.id is not null
      then format('Compra cancelada; lançamento financeiro de R$ %s estornado (cancelado) na mesma transação.',
                  v_financial.amount)
      else 'Compra cancelada; não havia lançamento financeiro ligado.'
    end);
  return public.op_store_idempotency(p_idempotency_key, jsonb_build_object(
    'purchase', to_jsonb(v_purchase),
    'financial', case when v_financial.id is null then null
                      else to_jsonb(v_financial) end,
    'need_status', v_need_status));
end;
$$;

revoke execute on function public.op_cancel_purchase(uuid, text) from anon, public;
grant execute on function public.op_cancel_purchase(uuid, text) to authenticated;

comment on function public.op_cancel_purchase(uuid, text) is
  'Cancela compra aprovada ou comprada sem recebimento (0030), '
  'estornando o financeiro ligado e recalculando a necessidade.';

-- ---------------------------------------------------------------------------
-- 8. Conclusão de tarefa: necessidade pendente e dependência antiga
--    bloqueiam; carimbo sempre do servidor
-- ---------------------------------------------------------------------------
create or replace function public.guard_task_completion()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pending_needs integer;
  v_first_need text;
  v_blocked boolean;
begin
  if new.depends_on_ids is null then
    new.depends_on_ids := '{}';
  end if;

  if new.status = 'concluido' then
    if tg_op = 'INSERT' or old.status is distinct from 'concluido' then
      -- Dependência pela união do array antigo com o novo: remover a
      -- dependência e concluir no mesmo update não libera a tarefa.
      select exists (
        select 1
        from unnest(
          coalesce(case when tg_op = 'UPDATE' then old.depends_on_ids end,
                   '{}'::uuid[])
          || new.depends_on_ids
        ) as dep(id)
        where not exists (
          select 1 from public.tasks t
          where t.id = dep.id and t.status = 'concluido'
        )
      ) into v_blocked;
      if coalesce(v_blocked, false) then
        raise exception 'Tarefa bloqueada: conclua antes as dependências (ou o marco) dela. Remover a dependência no mesmo salvamento não libera a conclusão.';
      end if;

      select count(*), min(title) into v_pending_needs, v_first_need
        from public.material_needs
       where task_id = new.id
         and status not in ('atendida', 'cancelada');
      if v_pending_needs > 0 then
        raise exception 'Tarefa com necessidade de material pendente não conclui: % necessidade(s) não atendida(s), começando por "%". Atenda ou cancele a necessidade no fluxo operacional antes de concluir.',
          v_pending_needs, v_first_need;
      end if;

      -- Carimbo sempre do servidor, nunca do cliente.
      new.completed_at := now();
      new.completed_by := auth.uid();
    else
      -- Editar tarefa já concluída não reescreve quem concluiu nem
      -- quando, e dependência nova pendente não entra em tarefa
      -- concluída.
      new.completed_at := old.completed_at;
      new.completed_by := old.completed_by;
      select exists (
        select 1
        from unnest(new.depends_on_ids) as dep(id)
        where not (dep.id = any (coalesce(old.depends_on_ids, '{}'::uuid[])))
          and not exists (
            select 1 from public.tasks t
            where t.id = dep.id and t.status = 'concluido'
          )
      ) into v_blocked;
      if coalesce(v_blocked, false) then
        raise exception 'Tarefa concluída não ganha dependência pendente. Reabra a tarefa antes de ligar a dependência.';
      end if;
    end if;
  else
    -- Reabrir (ou nascer aberta) limpa a conclusão de verdade.
    new.completed_at := null;
    new.completed_by := null;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_task_completion on public.tasks;
create trigger guard_task_completion
  before insert or update of status, completed_at, completed_by, depends_on_ids
  on public.tasks
  for each row execute function public.guard_task_completion();

revoke execute on function public.guard_task_completion()
  from anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- 9. Item nasce com saldo zero; ferramenta fora de uso sem responsável
-- ---------------------------------------------------------------------------
create or replace function public.guard_inventory_quantity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    -- Saldo inicial é sempre zero; entrada é movimentação, com
    -- histórico de quem e quando.
    new.quantity := 0;
    return new;
  end if;
  if new.quantity is distinct from old.quantity
     and coalesce(current_setting('app.inventory_rpc', true), '') <> 'on' then
    raise exception 'Saldo só muda por movimentação (inventory_move), para manter o histórico.';
  end if;
  return new;
end;
$$;

drop trigger if exists inventory_quantity_guard on public.inventory_items;
create trigger inventory_quantity_guard
  before insert or update on public.inventory_items
  for each row execute function public.guard_inventory_quantity();

create or replace function public.guard_tool_responsible()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status <> 'em_uso' then
    new.responsible_id := null;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_tool_responsible on public.tools;
create trigger guard_tool_responsible
  before insert or update on public.tools
  for each row execute function public.guard_tool_responsible();

revoke execute on function public.guard_inventory_quantity()
  from anon, authenticated, public;
revoke execute on function public.guard_tool_responsible()
  from anon, authenticated, public;
