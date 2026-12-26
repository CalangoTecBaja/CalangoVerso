-- Calangoverso: 0047, Financeiro restrito com dashboard agregado.
--
-- Regra de Marcelo: todos os lançamentos individuais só para
-- Capitania, Vice-capitania e liderança do núcleo Financeiro,
-- Compras e Logística. Decisão registrada sem ampliar acesso:
-- Gerente de Gestão NÃO entra pelo cargo (se a mesma pessoa lidera
-- o núcleo Financeiro, entra pela liderança), Orientador perde o
-- finance.view que tinha, membro do núcleo sem liderança perde o
-- CRUD que a 0035 dava ao núcleo inteiro, e o selo técnico continua
-- sem abrir financeiro. Para os demais, a RPC finance_dashboard
-- devolve só agregados: saldo em caixa, meta de captação do mês com
-- progresso, despesas da semana, contas a pagar agregadas sem
-- credor e gastos por subsistema acumulados no ano.
--
-- finance.view e finance.manage passam a derivar dessa regra em
-- has_permission e ai_user_has_permission, então RLS, CalangoGPT,
-- exportação e busca herdam o mesmo corte sem lista paralela.

-- ---------------------------------------------------------------------------
-- 1. Derivação do acesso completo
-- ---------------------------------------------------------------------------

create or replace function public.finance_full_access(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo' and (
      exists (
        select 1
        from public.user_roles ur
        join public.roles r on r.id = ur.role_id
        where ur.user_id = p.id
          and r.slug in ('capitania', 'vice-capitania')
      )
      or (
        not exists (
          select 1
          from public.user_roles ur
          join public.roles r on r.id = ur.role_id
          where ur.user_id = p.id and r.slug = 'trainee'
        )
        and exists (
          select 1
          from public.nucleo_members nm
          join public.gestao_nucleos gn on gn.id = nm.nucleo_id
          where nm.user_id = p.id
            and gn.slug = 'financeiro-compras-logistica'
            and gn.is_active
            and nm.is_leader
        )
      )
    )
    from public.profiles p
    where p.id = p_user
  ), false);
$$;

revoke execute on function public.finance_full_access(uuid)
  from public, anon;
grant execute on function public.finance_full_access(uuid)
  to authenticated, service_role;

comment on function public.finance_full_access(uuid) is
  'Acesso completo aos lançamentos (0047): Capitania, Vice-capitania '
  'ou liderança do núcleo Financeiro, Compras e Logística. Gerente '
  'de Gestão, Orientador, membro do núcleo sem liderança e selo '
  'técnico não entram.';

create or replace function public.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo' and (
      case
        when p_permission in ('admin.access', 'settings.manage')
          then public.is_system_admin(p.id)
        when p_permission in ('finance.view', 'finance.manage')
          then public.finance_full_access(p.id)
        else exists (
          select 1
          from public.user_roles ur
          join public.role_permissions rp on rp.role_id = ur.role_id
          join public.permissions perm on perm.id = rp.permission_id
          where ur.user_id = p.id and perm.slug = p_permission
        )
      end
    )
    from public.profiles p
    where p.id = auth.uid()
  ), false);
$$;

revoke execute on function public.has_permission(text) from anon;
grant execute on function public.has_permission(text) to authenticated;

comment on function public.has_permission(text) is
  'Permissão da sessão (0047): admin.access/settings.manage derivam só '
  'do selo técnico; finance.view/finance.manage derivam só de '
  'Capitania, Vice-capitania ou liderança do núcleo Financeiro; as '
  'demais vêm da matriz cargo x permissão. Sem sessão ativa: false.';

create or replace function public.ai_user_has_permission(
  p_user uuid, p_permission text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo' and (
      case
        when p_permission in ('admin.access', 'settings.manage')
          then public.is_system_admin(p.id)
        when p_permission in ('finance.view', 'finance.manage')
          then public.finance_full_access(p.id)
        else exists (
          select 1
          from public.user_roles ur
          join public.role_permissions rp on rp.role_id = ur.role_id
          join public.permissions perm on perm.id = rp.permission_id
          where ur.user_id = p.id and perm.slug = p_permission
        )
      end
    )
    from public.profiles p
    where p.id = p_user
  ), false);
$$;

revoke execute on function public.ai_user_has_permission(uuid, text)
  from anon, authenticated, public;
grant execute on function public.ai_user_has_permission(uuid, text)
  to service_role;

-- Matriz limpa: finance.view/manage só restam no comando. A derivação
-- acima já recusaria os demais, isto mantém a matriz honesta.
delete from public.role_permissions rp
using public.roles r, public.permissions perm
where rp.role_id = r.id
  and rp.permission_id = perm.id
  and perm.slug in ('finance.view', 'finance.manage')
  and r.slug not in ('capitania', 'vice-capitania');

-- A 0035 dava CRUD de lançamentos e orçamento ao núcleo Financeiro
-- inteiro, e actor_in_nucleo ainda incluía o Gerente de Gestão.
-- Saem essas políticas: restam as da 0004, por finance.view/manage.
drop policy if exists financial_transactions_nucleo_select
  on public.financial_transactions;
drop policy if exists financial_transactions_nucleo_insert
  on public.financial_transactions;
drop policy if exists financial_transactions_nucleo_update
  on public.financial_transactions;
drop policy if exists financial_transactions_nucleo_delete
  on public.financial_transactions;
drop policy if exists budgets_nucleo_select on public.budgets;
drop policy if exists budgets_nucleo_insert on public.budgets;
drop policy if exists budgets_nucleo_update on public.budgets;
drop policy if exists budgets_nucleo_delete on public.budgets;

-- ---------------------------------------------------------------------------
-- 2. Meta de captação do mês, com histórico
-- ---------------------------------------------------------------------------

create table if not exists public.finance_goals (
  id uuid primary key default gen_random_uuid(),
  month date not null unique
    check (extract(day from month) = 1),
  amount numeric not null check (amount >= 0),
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.finance_goal_history (
  id uuid primary key default gen_random_uuid(),
  month date not null,
  previous_amount numeric,
  amount numeric not null check (amount >= 0),
  changed_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists finance_goal_history_month_idx
  on public.finance_goal_history (month, created_at desc);

comment on table public.finance_goals is
  'Meta de captação do mês (0047). Tabela só para acesso completo; '
  'o dashboard geral recebe meta e progresso pela RPC agregada.';
comment on table public.finance_goal_history is
  'Histórico de troca da meta de captação (0047), só acesso completo.';

alter table public.finance_goals enable row level security;
alter table public.finance_goal_history enable row level security;

drop policy if exists finance_goals_select on public.finance_goals;
create policy finance_goals_select on public.finance_goals
  for select to authenticated
  using (public.has_permission('finance.view'));

drop policy if exists finance_goal_history_select
  on public.finance_goal_history;
create policy finance_goal_history_select
  on public.finance_goal_history
  for select to authenticated
  using (public.has_permission('finance.view'));

revoke all on public.finance_goals from anon;
revoke all on public.finance_goal_history from anon;
grant select on public.finance_goals to authenticated;
revoke insert, update, delete on public.finance_goals from authenticated;
grant select on public.finance_goal_history to authenticated;
revoke insert, update, delete
  on public.finance_goal_history from authenticated;
grant all on public.finance_goals to service_role;
grant all on public.finance_goal_history to service_role;

-- Escrita da meta só por quem tem acesso completo, com histórico na
-- mesma transação. Mês fora do dia 1 é normalizado para o dia 1.
create or replace function public.set_finance_goal(
  p_month date, p_amount numeric
)
returns public.finance_goals
language plpgsql
security definer
set search_path = public
as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_previous numeric;
  v_goal public.finance_goals%rowtype;
begin
  if auth.uid() is null
     or not public.finance_full_access(auth.uid()) then
    raise exception 'Meta de captação só muda por Capitania, Vice-capitania ou liderança do núcleo Financeiro.';
  end if;
  if p_amount is null or p_amount < 0 then
    raise exception 'Meta de captação precisa ser zero ou mais.';
  end if;
  select amount into v_previous
  from public.finance_goals where month = v_month;
  insert into public.finance_goals (month, amount, updated_by)
  values (v_month, p_amount, auth.uid())
  on conflict (month) do update
    set amount = excluded.amount,
        updated_by = excluded.updated_by,
        updated_at = now()
  returning * into v_goal;
  insert into public.finance_goal_history
    (month, previous_amount, amount, changed_by)
  values (v_month, v_previous, p_amount, auth.uid());
  return v_goal;
end;
$$;

revoke execute on function public.set_finance_goal(date, numeric)
  from public, anon;
grant execute on function public.set_finance_goal(date, numeric)
  to authenticated;

comment on function public.set_finance_goal(date, numeric) is
  'Define a meta de captação do mês (0047): só acesso completo ao '
  'Financeiro, histórico gravado na mesma transação.';

-- ---------------------------------------------------------------------------
-- 3. Dashboard agregado para a equipe
-- ---------------------------------------------------------------------------
-- Só números: nenhuma descrição, categoria, credor ou id de
-- lançamento sai desta RPC. Data do realizado: pagamento, depois
-- vencimento, depois criação, no fuso da equipe.

create or replace function public.finance_dashboard(
  p_year integer default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'America/Bahia')::date;
  v_year integer := coalesce(
    p_year, extract(year from v_today)::integer);
  v_month date := date_trunc('month', v_today)::date;
  v_week_start date := date_trunc('week', v_today)::date;
  v_result jsonb;
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'Dashboard do Financeiro só para pessoa ativa da equipe.';
  end if;
  with tx as (
    select
      t.type, t.amount, t.status, t.subsystem_id,
      coalesce(
        (t.paid_at at time zone 'America/Bahia')::date,
        (t.due_at at time zone 'America/Bahia')::date,
        (t.created_at at time zone 'America/Bahia')::date
      ) as tx_date,
      (t.due_at at time zone 'America/Bahia')::date as due_date
    from public.financial_transactions t
  ),
  goal as (
    select amount from public.finance_goals where month = v_month
  ),
  captured as (
    select coalesce(sum(amount), 0) as total
    from tx
    where type = 'receita' and status = 'realizado'
      and date_trunc('month', tx_date)::date = v_month
  ),
  payables as (
    select * from tx where type = 'despesa' and status = 'previsto'
  ),
  spending_months as (
    select
      tx.subsystem_id,
      extract(month from tx.tx_date)::integer as month_number,
      sum(tx.amount) as total
    from tx
    where tx.type = 'despesa' and tx.status = 'realizado'
      and extract(year from tx.tx_date)::integer = v_year
    group by tx.subsystem_id, extract(month from tx.tx_date)
  ),
  spending as (
    select
      sm.subsystem_id,
      coalesce(s.name, 'Sem subsistema') as subsystem_name,
      sum(sm.total) as total,
      jsonb_agg(
        coalesce((
          select sum(sm2.total)
          from spending_months sm2
          where sm2.subsystem_id is not distinct from sm.subsystem_id
            and sm2.month_number <= months.month_number
        ), 0)
        order by months.month_number
      ) as cumulative_by_month
    from spending_months sm
    left join public.subsystems s on s.id = sm.subsystem_id
    cross join generate_series(1, 12) as months(month_number)
    group by sm.subsystem_id, s.name
  )
  select jsonb_build_object(
    'full_access', public.finance_full_access(auth.uid()),
    'year', v_year,
    'balance', coalesce((
      select sum(case when type = 'receita' then amount else -amount end)
      from tx where status = 'realizado'
    ), 0),
    'goal', jsonb_build_object(
      'month', v_month,
      'amount', (select amount from goal),
      'captured', (select total from captured),
      'progress', case
        when (select amount from goal) > 0
          then least(
            (select total from captured) / (select amount from goal), 1)
        else null
      end
    ),
    'week_expenses', jsonb_build_object(
      'starts_at', v_week_start,
      'ends_at', v_week_start + 6,
      'total', coalesce((
        select sum(amount) from tx
        where type = 'despesa' and status = 'realizado'
          and tx_date between v_week_start and v_week_start + 6
      ), 0)
    ),
    'payables', jsonb_build_object(
      'total', coalesce((select sum(amount) from payables), 0),
      'count', (select count(*) from payables),
      'overdue_total', coalesce((
        select sum(amount) from payables where due_date < v_today
      ), 0),
      'overdue_count', (
        select count(*) from payables where due_date < v_today
      ),
      'next_30_total', coalesce((
        select sum(amount) from payables
        where due_date between v_today and v_today + 30
      ), 0),
      'next_30_count', (
        select count(*) from payables
        where due_date between v_today and v_today + 30
      ),
      'next_due_at', (
        select min(due_date) from payables where due_date >= v_today
      ),
      'next_due_total', coalesce((
        select sum(amount) from payables
        where due_date = (
          select min(due_date) from payables where due_date >= v_today
        )
      ), 0)
    ),
    'subsystem_spending', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'subsystem_id', subsystem_id,
          'subsystem_name', subsystem_name,
          'total', total,
          'share', case
            when (select sum(total) from spending) > 0
              then total / (select sum(total) from spending)
            else 0
          end,
          'cumulative_by_month', cumulative_by_month
        )
        order by total desc, subsystem_name
      )
      from spending
    ), '[]'::jsonb),
    'subsystem_spending_total',
      coalesce((select sum(total) from spending), 0)
  )
  into v_result;
  return v_result;
end;
$$;

revoke execute on function public.finance_dashboard(integer)
  from public, anon;
grant execute on function public.finance_dashboard(integer)
  to authenticated;

comment on function public.finance_dashboard(integer) is
  'Dashboard agregado do Financeiro (0047): saldo, meta do mês com '
  'progresso, despesas da semana, contas a pagar agregadas sem '
  'credor e gastos por subsistema acumulados no ano. Nenhum '
  'lançamento individual sai daqui.';
