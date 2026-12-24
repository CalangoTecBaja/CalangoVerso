-- Calangoverso — 0020: integração operacional (P2 Fase 6, 2026-12-24).
-- Fluxo: atividade (tasks) → necessidade de material → estoque/reserva ou
-- compra → aprovação → financeiro (previsto) → compra (realizado) →
-- recebimento parcial → entrada no estoque + reserva automática →
-- retirada da reserva → revisão de desbloqueio (humana, nunca automática).
--
-- Reaproveita as tabelas existentes (tasks, inventory_items,
-- inventory_transactions, purchase_requests, financial_transactions) e só
-- adiciona o que faltava para ligar o fluxo:
--   material_needs          necessidade de material de uma atividade
--   inventory_reservations  reserva REAL de estoque (a transação legada
--                           type='reserva' da 0004 era só intenção, sem
--                           vínculo nem saldo reservado; ela NÃO entra no
--                           cálculo de reservado)
--   purchase_receipts       recebimentos (parciais) de uma compra
--   operational_events      histórico quem/quando de cada passo do fluxo
--   operational_idempotency_keys  chave de idempotência das RPCs críticas
-- Colunas de ligação nas tabelas existentes (todas nullable/aditivas).
--
-- Saldos DERIVADOS (view inventory_stock_balances + lib/integracao-
-- operacional.ts, mesmas fórmulas): físico = inventory_items.quantity;
-- reservado = Σ(quantity − consumed_quantity) das reservas ativas;
-- disponível = físico − reservado. A RPC inventory_move é substituída
-- (mesma assinatura) para retirada/ajuste nunca furarem o reservado —
-- sem isso, "disponível" seria ficção.
--
-- Escrita SOMENTE pelas RPCs op_* (security definer, permissão conferida
-- dentro, lock de linha, idempotência por chave): as tabelas novas não têm
-- policy de insert/update/delete. Compra ligada a necessidade também só
-- muda de status pela RPC (trigger guard), para aprovação não pular o
-- lançamento financeiro nem recebimento pular a entrada no estoque.
-- Sem permissão nova: necessidade = tasks.manage/responsável da tarefa;
-- reserva/retirada/recebimento = inventory.move; pedir compra =
-- purchases.request; aprovar/comprar = purchases.approve. O lançamento
-- financeiro previsto nasce dentro da RPC de aprovação (quem aprova pode
-- não ter finance.manage; LER o financeiro continua exigindo
-- finance.view) e vira realizado ao marcar comprada pelo valor real
-- informado (ou o estimado, editável depois por finance.manage).

-- ---------------------------------------------------------------------------
-- 1. Necessidade de material da atividade
-- ---------------------------------------------------------------------------
create table if not exists public.material_needs (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  notes text,
  inventory_item_id uuid references public.inventory_items (id) on delete set null,
  subsystem_id uuid references public.subsystems (id) on delete set null,
  quantity_needed numeric not null check (quantity_needed > 0),
  unit text not null default 'un',
  status text not null default 'aberta'
    check (status in ('aberta', 'aguardando_compra', 'atendida', 'cancelada')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists material_needs_task_idx
  on public.material_needs (task_id, status);
create index if not exists material_needs_item_idx
  on public.material_needs (inventory_item_id) where inventory_item_id is not null;

-- ---------------------------------------------------------------------------
-- 2. Reserva real de estoque para uma necessidade
-- ---------------------------------------------------------------------------
create table if not exists public.inventory_reservations (
  id uuid primary key default gen_random_uuid(),
  material_need_id uuid not null
    references public.material_needs (id) on delete cascade,
  item_id uuid not null
    references public.inventory_items (id) on delete restrict,
  quantity numeric not null check (quantity > 0),
  consumed_quantity numeric not null default 0
    check (consumed_quantity >= 0 and consumed_quantity <= quantity),
  status text not null default 'ativa'
    check (status in ('ativa', 'consumida', 'liberada')),
  reserved_by uuid references public.profiles (id) on delete set null,
  released_by uuid references public.profiles (id) on delete set null,
  released_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists inventory_reservations_item_idx
  on public.inventory_reservations (item_id, status);
create index if not exists inventory_reservations_need_idx
  on public.inventory_reservations (material_need_id, status);

-- ---------------------------------------------------------------------------
-- 3. Recebimentos de compra (parciais) e histórico do fluxo
-- ---------------------------------------------------------------------------
create table if not exists public.purchase_receipts (
  id uuid primary key default gen_random_uuid(),
  purchase_request_id uuid not null
    references public.purchase_requests (id) on delete restrict,
  material_need_id uuid references public.material_needs (id) on delete set null,
  item_id uuid not null
    references public.inventory_items (id) on delete restrict,
  quantity_received numeric not null check (quantity_received > 0),
  unit_cost numeric check (unit_cost is null or unit_cost >= 0),
  inventory_transaction_id uuid
    references public.inventory_transactions (id) on delete set null,
  received_by uuid references public.profiles (id) on delete set null,
  notes text,
  idempotency_key text not null unique,
  created_at timestamptz not null default now()
);
create index if not exists purchase_receipts_purchase_idx
  on public.purchase_receipts (purchase_request_id, created_at);
create index if not exists purchase_receipts_need_idx
  on public.purchase_receipts (material_need_id) where material_need_id is not null;

create table if not exists public.operational_events (
  id uuid primary key default gen_random_uuid(),
  material_need_id uuid references public.material_needs (id) on delete set null,
  purchase_request_id uuid
    references public.purchase_requests (id) on delete set null,
  item_id uuid references public.inventory_items (id) on delete set null,
  task_id uuid references public.tasks (id) on delete set null,
  event_type text not null,
  detail text not null,
  actor_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists operational_events_need_idx
  on public.operational_events (material_need_id, created_at desc);
create index if not exists operational_events_task_idx
  on public.operational_events (task_id, created_at desc);

-- Idempotência: uma chave = uma intenção. Retry com a mesma chave (mesma
-- operação e mesmo ator) devolve o resultado original sem reaplicar
-- efeito; chave reusada para outra operação/ator é erro explícito.
create table if not exists public.operational_idempotency_keys (
  key text primary key check (length(key) between 8 and 128),
  operation text not null,
  actor_id uuid not null,
  result jsonb,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 4. Colunas de ligação nas tabelas existentes (aditivas, nullable)
-- ---------------------------------------------------------------------------
alter table public.purchase_requests
  add column if not exists task_id uuid
    references public.tasks (id) on delete set null;
alter table public.purchase_requests
  add column if not exists material_need_id uuid
    references public.material_needs (id) on delete set null;
alter table public.purchase_requests
  add column if not exists inventory_item_id uuid
    references public.inventory_items (id) on delete set null;
alter table public.purchase_requests
  add column if not exists quantity_requested numeric
    check (quantity_requested is null or quantity_requested > 0);
alter table public.purchase_requests
  add column if not exists unit text;
alter table public.purchase_requests
  add column if not exists approved_at timestamptz;
alter table public.purchase_requests
  add column if not exists purchased_at timestamptz;
create index if not exists purchase_requests_need_idx
  on public.purchase_requests (material_need_id)
  where material_need_id is not null;
create index if not exists purchase_requests_task_idx
  on public.purchase_requests (task_id) where task_id is not null;

alter table public.material_needs
  add column if not exists purchase_request_id uuid
    references public.purchase_requests (id) on delete set null;

alter table public.financial_transactions
  add column if not exists purchase_request_id uuid
    references public.purchase_requests (id) on delete set null;
-- Um lançamento financeiro vivo por compra: aprovar duas vezes (ou retry)
-- nunca duplica o previsto.
create unique index if not exists financial_one_per_purchase_idx
  on public.financial_transactions (purchase_request_id)
  where purchase_request_id is not null and status <> 'cancelado';

alter table public.inventory_transactions
  add column if not exists material_need_id uuid
    references public.material_needs (id) on delete set null;
create index if not exists inventory_tx_need_idx
  on public.inventory_transactions (material_need_id)
  where material_need_id is not null;

-- ---------------------------------------------------------------------------
-- 5. Saldos derivados (físico / reservado / disponível)
-- ---------------------------------------------------------------------------
create or replace view public.inventory_stock_balances
with (security_invoker = true) as
select
  i.id as item_id,
  i.quantity as physical_quantity,
  coalesce(r.reserved_quantity, 0) as reserved_quantity,
  i.quantity - coalesce(r.reserved_quantity, 0) as available_quantity
from public.inventory_items i
left join (
  select item_id, sum(quantity - consumed_quantity) as reserved_quantity
  from public.inventory_reservations
  where status = 'ativa'
  group by item_id
) r on r.item_id = i.id;

grant select on public.inventory_stock_balances to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Helpers internos (sem execute para o cliente)
-- ---------------------------------------------------------------------------
create or replace function public.op_claim_idempotency(
  p_key text, p_operation text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_claimed text;
  v_row public.operational_idempotency_keys%rowtype;
begin
  if p_key is null or length(trim(p_key)) < 8 or length(p_key) > 128 then
    raise exception 'Chave de idempotência inválida.';
  end if;
  insert into public.operational_idempotency_keys (key, operation, actor_id)
  values (p_key, p_operation, auth.uid())
  on conflict (key) do nothing
  returning key into v_claimed;
  if v_claimed is not null then
    return null; -- intenção nova: quem chamou executa e grava o resultado
  end if;
  -- Replay (ou corrida com a mesma chave): espera a transação original
  -- terminar e devolve o resultado dela, sem reaplicar efeito.
  select * into v_row from public.operational_idempotency_keys
   where key = p_key for update;
  if v_row.operation <> p_operation or v_row.actor_id <> auth.uid() then
    raise exception 'Chave de idempotência já usada para outra operação.';
  end if;
  if v_row.result is null then
    raise exception 'Operação com esta chave ainda está em andamento; tente de novo.';
  end if;
  return v_row.result || jsonb_build_object('replayed', true);
end;
$$;

create or replace function public.op_store_idempotency(
  p_key text, p_result jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.operational_idempotency_keys
     set result = p_result
   where key = p_key;
  return p_result || jsonb_build_object('replayed', false);
end;
$$;

create or replace function public.op_log_event(
  p_need_id uuid, p_purchase_id uuid, p_item_id uuid, p_task_id uuid,
  p_event_type text, p_detail text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.operational_events
    (material_need_id, purchase_request_id, item_id, task_id,
     event_type, detail, actor_id)
  values (p_need_id, p_purchase_id, p_item_id, p_task_id,
          p_event_type, p_detail, auth.uid());
end;
$$;

-- Progresso derivado da necessidade (mesmas fórmulas de
-- lib/integracao-operacional.ts): atendido / reservado ativo / em compra.
create or replace function public.op_need_progress(p_need_id uuid)
returns table (fulfilled numeric, reserved_active numeric, on_order numeric)
language sql
stable
security definer
set search_path = public
as $$
  select
    coalesce((select sum(consumed_quantity)
                from public.inventory_reservations
               where material_need_id = p_need_id), 0),
    coalesce((select sum(quantity - consumed_quantity)
                from public.inventory_reservations
               where material_need_id = p_need_id and status = 'ativa'), 0),
    coalesce((select sum(quantity_requested)
                from public.purchase_requests
               where material_need_id = p_need_id
                 and status in ('solicitada', 'em_cotacao', 'aprovada', 'comprada')), 0);
$$;

create or replace function public.op_refresh_need_status(p_need_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_need public.material_needs%rowtype;
  v_progress record;
  v_status text;
begin
  select * into v_need from public.material_needs where id = p_need_id;
  if not found or v_need.status = 'cancelada' then
    return v_need.status;
  end if;
  select * into v_progress from public.op_need_progress(p_need_id);
  v_status := case
    when v_progress.fulfilled >= v_need.quantity_needed then 'atendida'
    when exists (select 1 from public.purchase_requests
                  where material_need_id = p_need_id
                    and status in ('solicitada', 'em_cotacao', 'aprovada', 'comprada'))
      then 'aguardando_compra'
    else 'aberta'
  end;
  update public.material_needs
     set status = v_status, updated_at = now()
   where id = p_need_id;
  return v_status;
end;
$$;

-- Revisão de desbloqueio: cruza necessidades + dependências da tarefa.
-- NÃO muda status de tarefa nenhuma: liberar é decisão de pessoa.
create or replace function public.op_unlock_review(p_task_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_needs_total integer;
  v_needs_fulfilled integer;
  v_pending_deps integer;
begin
  select count(*) into v_needs_total
    from public.material_needs
   where task_id = p_task_id and status <> 'cancelada';
  select count(*) into v_needs_fulfilled
    from public.material_needs n
   where n.task_id = p_task_id and n.status = 'atendida';
  select count(*) into v_pending_deps
    from public.tasks t
    cross join lateral unnest(coalesce(t.depends_on_ids, '{}')) as dep_id
    left join public.tasks dep on dep.id = dep_id
   where t.id = p_task_id
     and (dep.id is null or dep.status <> 'concluido');
  return jsonb_build_object(
    'task_id', p_task_id,
    'needs_total', v_needs_total,
    'needs_fulfilled', v_needs_fulfilled,
    'pending_dependencies', v_pending_deps,
    'ready_for_review', v_needs_total > 0
      and v_needs_fulfilled = v_needs_total
      and v_pending_deps = 0
  );
end;
$$;

revoke execute on function public.op_claim_idempotency(text, text)
  from anon, authenticated, public;
revoke execute on function public.op_store_idempotency(text, jsonb)
  from anon, authenticated, public;
revoke execute on function public.op_log_event(uuid, uuid, uuid, uuid, text, text)
  from anon, authenticated, public;
revoke execute on function public.op_need_progress(uuid)
  from anon, authenticated, public;
revoke execute on function public.op_refresh_need_status(uuid)
  from anon, authenticated, public;
revoke execute on function public.op_unlock_review(uuid)
  from anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- 7. inventory_move reforçada: retirada/ajuste respeitam o reservado
--    (mesma assinatura e regras da 0004; só soma a trava do reservado)
-- ---------------------------------------------------------------------------
create or replace function public.inventory_move(
  p_item_id uuid,
  p_type text,
  p_quantity numeric,
  p_reason text default null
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
begin
  if auth.uid() is null then
    raise exception 'Sessão necessária.';
  end if;
  if p_type = 'ajuste' then
    if not public.has_permission('inventory.adjust') then
      raise exception 'Sem permissão para ajuste de estoque.';
    end if;
    if p_quantity < 0 then
      raise exception 'Ajuste não pode deixar saldo negativo.';
    end if;
  else
    if not public.has_permission('inventory.move') then
      raise exception 'Sem permissão para movimentar estoque.';
    end if;
    if p_quantity <= 0 then
      raise exception 'Quantidade deve ser maior que zero.';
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
    when 'reserva' then v_item.quantity -- legado: intenção, não reserva real
    else null
  end;
  if v_balance is null then
    raise exception 'Tipo de movimentação inválido: %', p_type;
  end if;
  if v_balance < 0 then
    raise exception 'Saldo insuficiente: há % % em estoque. O estoque nunca fica negativo.',
      v_item.quantity, v_item.unit;
  end if;
  -- 0020: o físico nunca cai abaixo do reservado para necessidades —
  -- retirar material reservado é consumir a reserva (op_consume_reservation).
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

  return v_tx;
end;
$$;

revoke execute on function public.inventory_move(uuid, text, numeric, text) from anon;
grant execute on function public.inventory_move(uuid, text, numeric, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Guards: compra ligada / lançamento ligado só nascem e mudam pela RPC
-- ---------------------------------------------------------------------------
create or replace function public.guard_linked_purchase()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(current_setting('app.op_rpc', true), '') = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' and new.material_need_id is not null then
    raise exception 'Compra ligada a necessidade nasce pelo fluxo operacional (op_request_purchase_for_need).';
  end if;
  if tg_op = 'UPDATE' and old.material_need_id is not null
     and new.status is distinct from old.status then
    raise exception 'Compra ligada a necessidade muda de status pelo fluxo operacional (aprovação gera o financeiro; recebimento dá entrada no estoque).';
  end if;
  if tg_op = 'UPDATE'
     and new.material_need_id is distinct from old.material_need_id then
    raise exception 'Vínculo compra/necessidade só muda pelo fluxo operacional.';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_linked_purchase on public.purchase_requests;
create trigger guard_linked_purchase
  before insert or update on public.purchase_requests
  for each row execute function public.guard_linked_purchase();

create or replace function public.guard_linked_financial()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(current_setting('app.op_rpc', true), '') = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' and new.purchase_request_id is not null then
    raise exception 'Lançamento ligado a compra nasce na aprovação (op_decide_purchase).';
  end if;
  if tg_op = 'UPDATE'
     and new.purchase_request_id is distinct from old.purchase_request_id then
    raise exception 'Vínculo financeiro/compra só muda pelo fluxo operacional.';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_linked_financial on public.financial_transactions;
create trigger guard_linked_financial
  before insert or update on public.financial_transactions
  for each row execute function public.guard_linked_financial();

revoke execute on function public.guard_linked_purchase()
  from anon, authenticated, public;
revoke execute on function public.guard_linked_financial()
  from anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- 9. RPCs do fluxo (todas idempotentes por chave, com histórico)
-- ---------------------------------------------------------------------------

-- 9.1 Atividade → necessidade de material
create or replace function public.op_create_material_need(
  p_task_id uuid,
  p_title text,
  p_inventory_item_id uuid,
  p_quantity numeric,
  p_unit text,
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
  v_task public.tasks%rowtype;
  v_item_name text;
  v_item_unit text;
  v_need public.material_needs%rowtype;
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'Sessão de membro ativo necessária.';
  end if;
  v_replay := public.op_claim_idempotency(p_idempotency_key, 'op_create_material_need');
  if v_replay is not null then return v_replay; end if;

  select * into v_task from public.tasks where id = p_task_id;
  if not found then raise exception 'Atividade não encontrada.'; end if;
  if not (public.has_permission('tasks.manage')
          or auth.uid() = any (v_task.assignee_ids)
          or v_task.created_by = auth.uid()) then
    raise exception 'Sem permissão para registrar necessidade nesta atividade.';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantidade necessária deve ser maior que zero.';
  end if;
  if p_inventory_item_id is not null then
    select name, unit into v_item_name, v_item_unit
      from public.inventory_items where id = p_inventory_item_id;
    if not found then raise exception 'Item de estoque não encontrado.'; end if;
  end if;

  insert into public.material_needs
    (task_id, title, notes, inventory_item_id, subsystem_id,
     quantity_needed, unit, created_by)
  values
    (p_task_id,
     coalesce(nullif(trim(p_title), ''), v_item_name, 'Material da atividade'),
     nullif(trim(coalesce(p_notes, '')), ''),
     p_inventory_item_id, v_task.subsystem_id, p_quantity,
     coalesce(nullif(trim(coalesce(p_unit, '')), ''), v_item_unit, 'un'),
     auth.uid())
  returning * into v_need;

  perform public.op_log_event(v_need.id, null, p_inventory_item_id, p_task_id,
    'necessidade_criada',
    format('Necessidade registrada: %s %s de "%s" para a atividade.',
           p_quantity, v_need.unit, v_need.title));
  return public.op_store_idempotency(p_idempotency_key,
    jsonb_build_object('need', to_jsonb(v_need)));
end;
$$;

-- 9.2 Necessidade → reserva do estoque (disponível derivado, transacional)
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

-- 9.3 Liberar reserva (devolve ao disponível; físico não muda)
create or replace function public.op_release_reservation(
  p_reservation_id uuid,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_replay jsonb;
  v_reservation public.inventory_reservations%rowtype;
  v_need public.material_needs%rowtype;
begin
  if auth.uid() is null or not public.has_permission('inventory.move') then
    raise exception 'Sem permissão para liberar reserva (inventory.move).';
  end if;
  v_replay := public.op_claim_idempotency(p_idempotency_key, 'op_release_reservation');
  if v_replay is not null then return v_replay; end if;

  select * into v_reservation from public.inventory_reservations
   where id = p_reservation_id for update;
  if not found then raise exception 'Reserva não encontrada.'; end if;
  if v_reservation.status <> 'ativa' then
    raise exception 'Reserva já está %; nada a liberar.', v_reservation.status;
  end if;
  update public.inventory_reservations
     set status = 'liberada', released_by = auth.uid(),
         released_at = now(), updated_at = now()
   where id = p_reservation_id
  returning * into v_reservation;

  select * into v_need from public.material_needs
   where id = v_reservation.material_need_id;
  perform public.op_log_event(v_reservation.material_need_id, null,
    v_reservation.item_id, v_need.task_id, 'reserva_liberada',
    format('Reserva liberada: %s devolvidos ao disponível.',
           v_reservation.quantity - v_reservation.consumed_quantity));
  perform public.op_refresh_need_status(v_reservation.material_need_id);
  return public.op_store_idempotency(p_idempotency_key,
    jsonb_build_object('reservation', to_jsonb(v_reservation)));
end;
$$;

-- 9.4 Retirar da reserva para a atividade (baixa o físico, atende a
--     necessidade; parcial permitido)
create or replace function public.op_consume_reservation(
  p_reservation_id uuid,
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
  v_reservation public.inventory_reservations%rowtype;
  v_need public.material_needs%rowtype;
  v_item public.inventory_items%rowtype;
  v_remaining numeric;
  v_balance numeric;
  v_status text;
begin
  if auth.uid() is null or not public.has_permission('inventory.move') then
    raise exception 'Sem permissão para retirar do estoque (inventory.move).';
  end if;
  v_replay := public.op_claim_idempotency(p_idempotency_key, 'op_consume_reservation');
  if v_replay is not null then return v_replay; end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantidade a retirar deve ser maior que zero.';
  end if;

  select * into v_reservation from public.inventory_reservations
   where id = p_reservation_id for update;
  if not found then raise exception 'Reserva não encontrada.'; end if;
  if v_reservation.status <> 'ativa' then
    raise exception 'Reserva está %; só reserva ativa pode ser retirada.',
      v_reservation.status;
  end if;
  v_remaining := v_reservation.quantity - v_reservation.consumed_quantity;
  if p_quantity > v_remaining then
    raise exception 'Restam % nesta reserva; retirada maior não é permitida.',
      v_remaining;
  end if;

  select * into v_need from public.material_needs
   where id = v_reservation.material_need_id for update;
  select * into v_item from public.inventory_items
   where id = v_reservation.item_id for update;
  v_balance := v_item.quantity - p_quantity;
  if v_balance < 0 then
    raise exception 'Saldo físico insuficiente para a retirada. O estoque nunca fica negativo.';
  end if;

  perform set_config('app.inventory_rpc', 'on', true);
  update public.inventory_items
     set quantity = v_balance, updated_at = now()
   where id = v_item.id;
  insert into public.inventory_transactions
    (item_id, type, quantity, balance_after, reason, performed_by, material_need_id)
  values (v_item.id, 'retirada', p_quantity, v_balance,
          format('Retirada da reserva para a necessidade "%s"', v_need.title),
          auth.uid(), v_need.id);

  update public.inventory_reservations
     set consumed_quantity = consumed_quantity + p_quantity,
         status = case when consumed_quantity + p_quantity >= quantity
                       then 'consumida' else 'ativa' end,
         updated_at = now()
   where id = p_reservation_id
  returning * into v_reservation;

  v_status := public.op_refresh_need_status(v_need.id);
  perform public.op_log_event(v_need.id, null, v_item.id, v_need.task_id,
    'reserva_consumida',
    format('Retirados %s %s de "%s" para a atividade. Necessidade: %s.',
           p_quantity, v_item.unit, v_item.name, v_status));
  return public.op_store_idempotency(p_idempotency_key, jsonb_build_object(
    'reservation', to_jsonb(v_reservation),
    'need_status', v_status,
    'unlock_review', public.op_unlock_review(v_need.task_id)));
end;
$$;

-- 9.5 Necessidade → solicitação de compra ligada (falta derivada)
create or replace function public.op_request_purchase_for_need(
  p_need_id uuid,
  p_title text,
  p_quantity numeric,
  p_estimated_value numeric,
  p_supplier_name text,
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
  v_task public.tasks%rowtype;
  v_progress record;
  v_to_buy numeric;
  v_purchase public.purchase_requests%rowtype;
begin
  if auth.uid() is null or not public.has_permission('purchases.request') then
    raise exception 'Sem permissão para solicitar compra (purchases.request).';
  end if;
  v_replay := public.op_claim_idempotency(p_idempotency_key, 'op_request_purchase_for_need');
  if v_replay is not null then return v_replay; end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantidade a comprar deve ser maior que zero.';
  end if;
  if p_estimated_value is null or p_estimated_value <= 0 then
    raise exception 'Valor estimado deve ser maior que zero (ele vira o financeiro previsto na aprovação).';
  end if;

  select * into v_need from public.material_needs where id = p_need_id for update;
  if not found then raise exception 'Necessidade não encontrada.'; end if;
  if v_need.status in ('cancelada', 'atendida') then
    raise exception 'Necessidade % não aceita compra.', v_need.status;
  end if;
  select * into v_progress from public.op_need_progress(p_need_id);
  v_to_buy := v_need.quantity_needed - v_progress.fulfilled
    - v_progress.reserved_active - v_progress.on_order;
  if p_quantity > v_to_buy then
    raise exception 'Falta comprar % % (atendido %, reservado %, já em compra %).',
      greatest(v_to_buy, 0), v_need.unit, v_progress.fulfilled,
      v_progress.reserved_active, v_progress.on_order;
  end if;
  select * into v_task from public.tasks where id = v_need.task_id;

  perform set_config('app.op_rpc', 'on', true);
  insert into public.purchase_requests
    (title, description, subsystem_id, project_id, estimated_value,
     supplier_name, status, requested_by, task_id, material_need_id,
     inventory_item_id, quantity_requested, unit)
  values
    (coalesce(nullif(trim(p_title), ''), v_need.title),
     format('Compra para a necessidade da atividade "%s".', v_task.title),
     v_need.subsystem_id, v_task.project_id, p_estimated_value,
     nullif(trim(coalesce(p_supplier_name, '')), ''),
     'solicitada', auth.uid(), v_need.task_id, p_need_id,
     v_need.inventory_item_id, p_quantity, v_need.unit)
  returning * into v_purchase;

  update public.material_needs
     set purchase_request_id = v_purchase.id, updated_at = now()
   where id = p_need_id;
  perform public.op_refresh_need_status(p_need_id);
  perform public.op_log_event(p_need_id, v_purchase.id,
    v_need.inventory_item_id, v_need.task_id, 'compra_solicitada',
    format('Compra solicitada: %s %s, estimado R$ %s.',
           p_quantity, v_need.unit, p_estimated_value));
  return public.op_store_idempotency(p_idempotency_key,
    jsonb_build_object('purchase', to_jsonb(v_purchase)));
end;
$$;

-- 9.6 Aprovação → financeiro previsto (um por compra, idempotente)
create or replace function public.op_decide_purchase(
  p_purchase_id uuid,
  p_decision text,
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
  v_financial_id uuid;
begin
  if auth.uid() is null or not public.has_permission('purchases.approve') then
    raise exception 'Sem permissão para aprovar compra (purchases.approve).';
  end if;
  v_replay := public.op_claim_idempotency(p_idempotency_key, 'op_decide_purchase');
  if v_replay is not null then return v_replay; end if;
  if p_decision not in ('aprovada', 'rejeitada') then
    raise exception 'Decisão inválida: % (use aprovada ou rejeitada).', p_decision;
  end if;

  select * into v_purchase from public.purchase_requests
   where id = p_purchase_id for update;
  if not found then raise exception 'Compra não encontrada.'; end if;
  if v_purchase.status not in ('solicitada', 'em_cotacao') then
    raise exception 'Compra já está %; decisão só sobre solicitada/em cotação.',
      v_purchase.status;
  end if;

  perform set_config('app.op_rpc', 'on', true);
  update public.purchase_requests
     set status = p_decision,
         approved_by = case when p_decision = 'aprovada' then auth.uid()
                            else approved_by end,
         approved_at = case when p_decision = 'aprovada' then now()
                            else approved_at end,
         updated_at = now()
   where id = p_purchase_id
  returning * into v_purchase;

  if p_decision = 'aprovada' then
    insert into public.financial_transactions
      (description, category, type, amount, status, subsystem_id,
       created_by, purchase_request_id)
    values
      (format('Compra aprovada: %s', v_purchase.title), 'Peças', 'despesa',
       v_purchase.estimated_value, 'previsto', v_purchase.subsystem_id,
       auth.uid(), p_purchase_id)
    on conflict (purchase_request_id)
      where purchase_request_id is not null and status <> 'cancelado'
      do nothing
    returning * into v_financial;
    v_financial_id := v_financial.id;
    if v_financial_id is null then
      select * into v_financial from public.financial_transactions
       where purchase_request_id = p_purchase_id and status <> 'cancelado';
      v_financial_id := v_financial.id;
    end if;
  end if;

  if v_purchase.material_need_id is not null then
    perform public.op_refresh_need_status(v_purchase.material_need_id);
  end if;
  perform public.op_log_event(v_purchase.material_need_id, p_purchase_id,
    v_purchase.inventory_item_id, v_purchase.task_id,
    case when p_decision = 'aprovada' then 'compra_aprovada'
         else 'compra_rejeitada' end,
    case when p_decision = 'aprovada'
      then format('Compra aprovada; despesa prevista de R$ %s lançada no financeiro.',
                  v_purchase.estimated_value)
      else 'Compra rejeitada; a necessidade volta a ficar aberta para nova decisão.'
    end);
  return public.op_store_idempotency(p_idempotency_key, jsonb_build_object(
    'purchase', to_jsonb(v_purchase),
    'financial', case when v_financial_id is null then null
                      else to_jsonb(v_financial) end));
end;
$$;

-- 9.7 Comprada → financeiro realizado pelo valor real (ou estimado)
create or replace function public.op_mark_purchase_bought(
  p_purchase_id uuid,
  p_actual_value numeric,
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
begin
  if auth.uid() is null or not public.has_permission('purchases.approve') then
    raise exception 'Sem permissão para marcar compra como comprada (purchases.approve).';
  end if;
  v_replay := public.op_claim_idempotency(p_idempotency_key, 'op_mark_purchase_bought');
  if v_replay is not null then return v_replay; end if;
  if p_actual_value is not null and p_actual_value < 0 then
    raise exception 'Valor real não pode ser negativo.';
  end if;

  select * into v_purchase from public.purchase_requests
   where id = p_purchase_id for update;
  if not found then raise exception 'Compra não encontrada.'; end if;
  if v_purchase.status <> 'aprovada' then
    raise exception 'Só compra aprovada pode ser marcada como comprada (atual: %).',
      v_purchase.status;
  end if;

  perform set_config('app.op_rpc', 'on', true);
  update public.purchase_requests
     set status = 'comprada', purchased_at = now(), updated_at = now()
   where id = p_purchase_id
  returning * into v_purchase;

  update public.financial_transactions
     set status = 'realizado',
         amount = coalesce(p_actual_value, amount),
         paid_at = now(), updated_at = now()
   where purchase_request_id = p_purchase_id and status = 'previsto'
  returning * into v_financial;
  if v_financial.id is null then
    -- Aprovada antes da 0020 (sem previsto ligado): nasce realizado aqui.
    insert into public.financial_transactions
      (description, category, type, amount, status, paid_at, subsystem_id,
       created_by, purchase_request_id)
    values
      (format('Compra realizada: %s', v_purchase.title), 'Peças', 'despesa',
       coalesce(p_actual_value, v_purchase.estimated_value), 'realizado',
       now(), v_purchase.subsystem_id, auth.uid(), p_purchase_id)
    on conflict (purchase_request_id)
      where purchase_request_id is not null and status <> 'cancelado'
      do nothing
    returning * into v_financial;
    if v_financial.id is null then
      select * into v_financial from public.financial_transactions
       where purchase_request_id = p_purchase_id and status <> 'cancelado';
    end if;
  end if;

  perform public.op_log_event(v_purchase.material_need_id, p_purchase_id,
    v_purchase.inventory_item_id, v_purchase.task_id, 'compra_realizada',
    format('Compra realizada; despesa de R$ %s no financeiro realizado.',
           v_financial.amount));
  return public.op_store_idempotency(p_idempotency_key, jsonb_build_object(
    'purchase', to_jsonb(v_purchase),
    'financial', to_jsonb(v_financial)));
end;
$$;

-- 9.8 Recebimento (parcial) → entrada no estoque + reserva automática
--     para a necessidade + revisão de desbloqueio no retorno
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
  select coalesce(sum(quantity_received), 0) into v_received_before
    from public.purchase_receipts
   where purchase_request_id = p_purchase_id;
  if v_purchase.quantity_requested is not null then
    v_remaining := v_purchase.quantity_requested - v_received_before;
    if p_quantity > v_remaining then
      raise exception 'Recebimento excede o restante da compra (% de %).',
        greatest(v_remaining, 0), v_purchase.quantity_requested;
    end if;
  end if;

  if v_purchase.material_need_id is not null then
    select * into v_need from public.material_needs
     where id = v_purchase.material_need_id for update;
    v_has_need := found;
  end if;
  select * into v_item from public.inventory_items where id = p_item_id for update;
  if not found then raise exception 'Item de estoque não encontrado.'; end if;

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
    or (v_purchase.quantity_requested is not null
        and v_received_before + p_quantity >= v_purchase.quantity_requested);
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

-- 9.9 Cancelar necessidade (libera reservas; compra aberta NÃO é
--     cancelada sozinha — decisão de quem aprova, avisada no histórico)
create or replace function public.op_cancel_material_need(
  p_need_id uuid,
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
  v_released integer;
  v_open_purchases integer;
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'Sessão de membro ativo necessária.';
  end if;
  v_replay := public.op_claim_idempotency(p_idempotency_key, 'op_cancel_material_need');
  if v_replay is not null then return v_replay; end if;

  select * into v_need from public.material_needs where id = p_need_id for update;
  if not found then raise exception 'Necessidade não encontrada.'; end if;
  if not (v_need.created_by = auth.uid()
          or public.has_permission('tasks.manage')) then
    raise exception 'Só quem registrou ou quem gerencia tarefas cancela a necessidade.';
  end if;
  if v_need.status = 'cancelada' then
    raise exception 'Necessidade já está cancelada.';
  end if;

  update public.inventory_reservations
     set status = 'liberada', released_by = auth.uid(),
         released_at = now(), updated_at = now()
   where material_need_id = p_need_id and status = 'ativa';
  get diagnostics v_released = row_count;
  select count(*) into v_open_purchases from public.purchase_requests
   where material_need_id = p_need_id
     and status in ('solicitada', 'em_cotacao', 'aprovada', 'comprada');

  update public.material_needs
     set status = 'cancelada', updated_at = now()
   where id = p_need_id
  returning * into v_need;
  perform public.op_log_event(p_need_id, null, v_need.inventory_item_id,
    v_need.task_id, 'necessidade_cancelada',
    format('Necessidade cancelada; %s reserva(s) liberada(s).%s',
           v_released,
           case when v_open_purchases > 0
             then format(' Atenção: %s compra(s) ligada(s) seguem abertas e precisam de decisão de quem aprova.',
                         v_open_purchases)
             else '' end));
  return public.op_store_idempotency(p_idempotency_key, jsonb_build_object(
    'need', to_jsonb(v_need),
    'reservations_released', v_released,
    'open_purchases', v_open_purchases));
end;
$$;

revoke execute on function public.op_create_material_need(uuid, text, uuid, numeric, text, text, text) from anon, public;
revoke execute on function public.op_reserve_material(uuid, uuid, numeric, text) from anon, public;
revoke execute on function public.op_release_reservation(uuid, text) from anon, public;
revoke execute on function public.op_consume_reservation(uuid, numeric, text) from anon, public;
revoke execute on function public.op_request_purchase_for_need(uuid, text, numeric, numeric, text, text) from anon, public;
revoke execute on function public.op_decide_purchase(uuid, text, text) from anon, public;
revoke execute on function public.op_mark_purchase_bought(uuid, numeric, text) from anon, public;
revoke execute on function public.op_receive_purchase(uuid, uuid, numeric, numeric, boolean, text, text) from anon, public;
revoke execute on function public.op_cancel_material_need(uuid, text) from anon, public;
grant execute on function public.op_create_material_need(uuid, text, uuid, numeric, text, text, text) to authenticated;
grant execute on function public.op_reserve_material(uuid, uuid, numeric, text) to authenticated;
grant execute on function public.op_release_reservation(uuid, text) to authenticated;
grant execute on function public.op_consume_reservation(uuid, numeric, text) to authenticated;
grant execute on function public.op_request_purchase_for_need(uuid, text, numeric, numeric, text, text) to authenticated;
grant execute on function public.op_decide_purchase(uuid, text, text) to authenticated;
grant execute on function public.op_mark_purchase_bought(uuid, numeric, text) to authenticated;
grant execute on function public.op_receive_purchase(uuid, uuid, numeric, numeric, boolean, text, text) to authenticated;
grant execute on function public.op_cancel_material_need(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 10. RLS: leitura por permissão existente; escrita NENHUMA direta
--     (só as RPCs security definer acima gravam)
-- ---------------------------------------------------------------------------
alter table public.material_needs enable row level security;
alter table public.inventory_reservations enable row level security;
alter table public.purchase_receipts enable row level security;
alter table public.operational_events enable row level security;
alter table public.operational_idempotency_keys enable row level security;

create policy material_needs_select on public.material_needs
  for select to authenticated
  using (public.has_permission('projects.view') or created_by = auth.uid());
create policy inventory_reservations_select on public.inventory_reservations
  for select to authenticated
  using (public.has_permission('inventory.view') or reserved_by = auth.uid());
create policy purchase_receipts_select on public.purchase_receipts
  for select to authenticated
  using (public.has_permission('purchases.view')
         or public.has_permission('inventory.view')
         or received_by = auth.uid());
create policy operational_events_select on public.operational_events
  for select to authenticated
  using (public.has_permission('projects.view') or actor_id = auth.uid());
-- operational_idempotency_keys: nenhuma policy = nenhum acesso do cliente.

revoke insert, update, delete on public.material_needs from authenticated, anon;
revoke insert, update, delete on public.inventory_reservations from authenticated, anon;
revoke insert, update, delete on public.purchase_receipts from authenticated, anon;
revoke insert, update, delete on public.operational_events from authenticated, anon;
revoke all on public.operational_idempotency_keys from authenticated, anon;
grant select on public.material_needs to authenticated;
grant select on public.inventory_reservations to authenticated;
grant select on public.purchase_receipts to authenticated;
grant select on public.operational_events to authenticated;

comment on table public.material_needs is
  'Necessidade de material de uma atividade (0020). Status mantido pelas '
  'RPCs op_* a partir do progresso derivado; escrita só por RPC.';
comment on table public.inventory_reservations is
  'Reserva real de estoque para necessidade (0020). Reservado = '
  'quantity − consumed_quantity das ativas; disponível = físico − reservado.';
comment on table public.purchase_receipts is
  'Recebimentos parciais de compra (0020), cada um com entrada no estoque '
  'e chave de idempotência única.';
comment on table public.operational_events is
  'Histórico quem/quando do fluxo operacional (0020); só RPC grava.';
comment on view public.inventory_stock_balances is
  'Saldos derivados por item: físico, reservado (reservas ativas) e '
  'disponível (físico − reservado).';
