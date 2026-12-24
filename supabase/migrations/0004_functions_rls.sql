-- Calangoverso — 0004: funções de permissão, RPC de estoque, triggers e RLS.
-- Princípio: a UI esconde, mas quem decide é o banco (RLS) + server actions.

-- Usuário é membro ativo com algum cargo?
create or replace function public.is_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo' and exists (
      select 1 from public.user_roles ur where ur.user_id = p.id
    )
    from public.profiles p
    where p.id = auth.uid()
  ), false);
$$;

-- Permissão do usuário da sessão. Sem sessão/perfil pendente => false
-- (coalesce evita o clássico "not (null ...)" que vazaria acesso).
create or replace function public.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo' and exists (
      select 1
      from public.user_roles ur
      join public.role_permissions rp on rp.role_id = ur.role_id
      join public.permissions perm on perm.id = rp.permission_id
      where ur.user_id = p.id and perm.slug = p_permission
    )
    from public.profiles p
    where p.id = auth.uid()
  ), false);
$$;

revoke execute on function public.is_member() from anon;
revoke execute on function public.has_permission(text) from anon;
grant execute on function public.is_member() to authenticated;
grant execute on function public.has_permission(text) to authenticated;

-- Cadastro/convite: cria perfil PENDENTE e sem cargo. Acesso só após aprovação.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email, status)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.email, ''),
    'pendente'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Estoque: movimentação transacional com lock de linha. Impede saldo
-- negativo, confere permissão dentro da RPC e grava responsável + data/hora.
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
    when 'reserva' then v_item.quantity -- reserva registra intenção, não baixa saldo
    else null
  end;
  if v_balance is null then
    raise exception 'Tipo de movimentação inválido: %', p_type;
  end if;
  if v_balance < 0 then
    raise exception 'Saldo insuficiente: há % % em estoque. O estoque nunca fica negativo.',
      v_item.quantity, v_item.unit;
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

-- Saldo só muda pela RPC: update direto de quantity é bloqueado (a RPC liga a
-- flag transacional app.inventory_rpc antes de atualizar).
create or replace function public.guard_inventory_quantity()
returns trigger
language plpgsql
as $$
begin
  if new.quantity is distinct from old.quantity
     and coalesce(current_setting('app.inventory_rpc', true), '') <> 'on' then
    raise exception 'Saldo só muda por movimentação (inventory_move), para manter o histórico.';
  end if;
  return new;
end;
$$;

drop trigger if exists inventory_quantity_guard on public.inventory_items;
create trigger inventory_quantity_guard
  before update on public.inventory_items
  for each row execute function public.guard_inventory_quantity();

-- Perfil: dono edita nome/curso/telefone, mas NÃO muda status/e-mail sozinho
-- (aprovação e arquivamento são de quem tem members.manage).
create or replace function public.guard_profile_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_permission('members.manage') then
    if new.status is distinct from old.status
       or new.email is distinct from old.email
       or new.id is distinct from old.id then
      raise exception 'Sem permissão para alterar status/e-mail do perfil.';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists profile_update_guard on public.profiles;
create trigger profile_update_guard
  before update on public.profiles
  for each row execute function public.guard_profile_update();

-- Auditoria mínima em tabelas sensíveis (leitura só com admin.access).
create or replace function public.log_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
begin
  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (
    auth.uid(), tg_table_name,
    coalesce(v_row ->> 'id', v_row ->> 'user_id'),
    tg_op, null
  );
  return coalesce(new, old);
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.roles enable row level security;
alter table public.permissions enable row level security;
alter table public.user_roles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.seasons enable row level security;
alter table public.prototypes enable row level security;
alter table public.subsystems enable row level security;
alter table public.subsystem_members enable row level security;
alter table public.projects enable row level security;
alter table public.tasks enable row level security;
alter table public.task_comments enable row level security;
alter table public.announcements enable row level security;
alter table public.events enable row level security;
alter table public.meetings enable row level security;
alter table public.attendance enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;
alter table public.inventory_items enable row level security;
alter table public.inventory_transactions enable row level security;
alter table public.tools enable row level security;
alter table public.reservations enable row level security;
alter table public.documents enable row level security;
alter table public.document_versions enable row level security;
alter table public.bom_items enable row level security;
alter table public.engineering_changes enable row level security;
alter table public.requirements enable row level security;
alter table public.validation_records enable row level security;
alter table public.nonconformities enable row level security;
alter table public.financial_transactions enable row level security;
alter table public.budgets enable row level security;
alter table public.suppliers enable row level security;
alter table public.purchase_requests enable row level security;
alter table public.quotations enable row level security;
alter table public.sponsors enable row level security;
alter table public.sponsorship_interactions enable row level security;
alter table public.competitions enable row level security;
alter table public.competition_checklists enable row level security;
alter table public.driver_records enable row level security;
alter table public.recruitment_processes enable row level security;
alter table public.candidates enable row level security;
alter table public.knowledge_articles enable row level security;

-- Perfis: membro ativo vê o diretório; cada um vê/edita o próprio (guard acima).
create policy profiles_select on public.profiles for select to authenticated
  using (public.is_member() or id = auth.uid());
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.has_permission('members.manage'))
  with check (id = auth.uid() or public.has_permission('members.manage'));
create policy profiles_delete on public.profiles for delete to authenticated
  using (public.has_permission('admin.access'));

-- RBAC: leitura para autenticados (a UI precisa da matriz); escrita admin.
create policy roles_select on public.roles for select to authenticated using (true);
create policy roles_write on public.roles for all to authenticated
  using (public.has_permission('admin.access')) with check (public.has_permission('admin.access'));
create policy permissions_select on public.permissions for select to authenticated using (true);
create policy permissions_write on public.permissions for all to authenticated
  using (public.has_permission('admin.access')) with check (public.has_permission('admin.access'));
create policy role_permissions_select on public.role_permissions for select to authenticated using (true);
create policy role_permissions_write on public.role_permissions for all to authenticated
  using (public.has_permission('admin.access')) with check (public.has_permission('admin.access'));

create policy user_roles_select on public.user_roles for select to authenticated
  using (public.is_member() or user_id = auth.uid());
create policy user_roles_write on public.user_roles for all to authenticated
  using (public.has_permission('members.manage')) with check (public.has_permission('members.manage'));
create policy subsystem_members_select on public.subsystem_members for select to authenticated
  using (public.is_member() or user_id = auth.uid());
create policy subsystem_members_write on public.subsystem_members for all to authenticated
  using (public.has_permission('members.manage') or public.has_permission('subsystems.manage'))
  with check (public.has_permission('members.manage') or public.has_permission('subsystems.manage'));

-- Políticas padrão por permissão (select = view, escrita = manage).
do $$
declare
  cfg record;
begin
  for cfg in
    select * from (values
      ('seasons', 'dashboard.view', 'admin.access'),
      ('prototypes', 'prototypes.view', 'prototypes.manage'),
      ('subsystems', 'subsystems.view', 'subsystems.manage'),
      ('projects', 'projects.view', 'projects.manage'),
      ('announcements', 'announcements.view', 'announcements.manage'),
      ('events', 'calendar.view', 'calendar.manage'),
      ('meetings', 'calendar.view', 'calendar.manage'),
      ('attendance', 'calendar.view', 'calendar.manage'),
      ('inventory_items', 'inventory.view', 'inventory.manage'),
      ('tools', 'tools.view', 'tools.manage'),
      ('reservations', 'workshop.view', 'workshop.manage'),
      ('documents', 'engineering.view', 'engineering.manage'),
      ('document_versions', 'engineering.view', 'engineering.manage'),
      ('bom_items', 'engineering.view', 'engineering.manage'),
      ('engineering_changes', 'engineering.view', 'engineering.manage'),
      ('requirements', 'quality.view', 'quality.manage'),
      ('validation_records', 'quality.view', 'quality.manage'),
      ('nonconformities', 'quality.view', 'quality.manage'),
      ('financial_transactions', 'finance.view', 'finance.manage'),
      ('budgets', 'finance.view', 'finance.manage'),
      ('suppliers', 'purchases.view', 'purchases.approve'),
      ('quotations', 'purchases.view', 'purchases.approve'),
      ('sponsors', 'sponsors.view', 'sponsors.manage'),
      ('sponsorship_interactions', 'sponsors.view', 'sponsors.manage'),
      ('competitions', 'competitions.view', 'competitions.manage'),
      ('competition_checklists', 'competitions.view', 'competitions.manage'),
      ('driver_records', 'drivers.view', 'drivers.manage'),
      ('recruitment_processes', 'recruitment.view', 'recruitment.manage'),
      ('candidates', 'recruitment.view', 'recruitment.manage'),
      ('knowledge_articles', 'knowledge.view', 'knowledge.manage')
    ) as t(tbl, view_perm, write_perm)
  loop
    execute format(
      'create policy %I on public.%I for select to authenticated using (public.has_permission(%L))',
      cfg.tbl || '_select', cfg.tbl, cfg.view_perm);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (public.has_permission(%L))',
      cfg.tbl || '_insert', cfg.tbl, cfg.write_perm);
    execute format(
      'create policy %I on public.%I for update to authenticated using (public.has_permission(%L)) with check (public.has_permission(%L))',
      cfg.tbl || '_update', cfg.tbl, cfg.write_perm, cfg.write_perm);
    execute format(
      'create policy %I on public.%I for delete to authenticated using (public.has_permission(%L))',
      cfg.tbl || '_delete', cfg.tbl, cfg.write_perm);
  end loop;
end;
$$;

-- Tarefas: quem gerencia tarefas escreve; responsável pode atualizar a própria.
create policy tasks_select on public.tasks for select to authenticated
  using (public.has_permission('projects.view'));
create policy tasks_insert on public.tasks for insert to authenticated
  with check (public.has_permission('tasks.manage'));
create policy tasks_update on public.tasks for update to authenticated
  using (public.has_permission('tasks.manage') or auth.uid() = any (assignee_ids))
  with check (public.has_permission('tasks.manage') or auth.uid() = any (assignee_ids));
create policy tasks_delete on public.tasks for delete to authenticated
  using (public.has_permission('tasks.manage'));

create policy task_comments_select on public.task_comments for select to authenticated
  using (public.has_permission('projects.view'));
create policy task_comments_insert on public.task_comments for insert to authenticated
  with check (public.is_member() and author_id = auth.uid());
create policy task_comments_delete on public.task_comments for delete to authenticated
  using (author_id = auth.uid() or public.has_permission('tasks.manage'));

-- Transações de estoque: leitura com inventory.view; escrita NENHUMA direta
-- (só a RPC security definer grava). Sem policy de insert/update/delete.
create policy inventory_tx_select on public.inventory_transactions for select to authenticated
  using (public.has_permission('inventory.view'));

-- Compras: solicitante vê as próprias; quem tem purchases.view vê todas;
-- cria quem tem purchases.request (como si mesmo); aprova quem tem approve.
create policy purchases_select on public.purchase_requests for select to authenticated
  using (public.has_permission('purchases.view') or requested_by = auth.uid());
create policy purchases_insert on public.purchase_requests for insert to authenticated
  with check (public.has_permission('purchases.request') and requested_by = auth.uid());
create policy purchases_update on public.purchase_requests for update to authenticated
  using (public.has_permission('purchases.approve'))
  with check (public.has_permission('purchases.approve'));
create policy purchases_delete on public.purchase_requests for delete to authenticated
  using (public.has_permission('purchases.approve'));

-- Notificações: cada um vê/marca as próprias (user_id nulo = aviso geral de membro).
create policy notifications_select on public.notifications for select to authenticated
  using (user_id = auth.uid() or (user_id is null and public.is_member()));
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = auth.uid() or (user_id is null and public.is_member()))
  with check (user_id = auth.uid() or (user_id is null and public.is_member()));
create policy notifications_insert on public.notifications for insert to authenticated
  with check (public.has_permission('announcements.manage'));

-- Auditoria: leitura só administração; escrita só pelos triggers (definer).
create policy audit_select on public.audit_logs for select to authenticated
  using (public.has_permission('admin.access'));

drop trigger if exists audit_profiles on public.profiles;
create trigger audit_profiles after insert or update or delete on public.profiles
  for each row execute function public.log_audit();
drop trigger if exists audit_user_roles on public.user_roles;
create trigger audit_user_roles after insert or update or delete on public.user_roles
  for each row execute function public.log_audit();
drop trigger if exists audit_financial on public.financial_transactions;
create trigger audit_financial after insert or update or delete on public.financial_transactions
  for each row execute function public.log_audit();
