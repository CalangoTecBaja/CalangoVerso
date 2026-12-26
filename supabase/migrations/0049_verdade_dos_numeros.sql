-- Calangoverso: 0049, verdade dos numeros (Operacao Refinamento OR3).
--
-- Aditiva e idempotente. Aplicar depois da 0048, antes do deploy do
-- codigo da OR3. Nao apaga dado, nao cria permissao nova, nao muda a
-- matriz e nao enfraquece RLS: finance_dashboard continua exigindo
-- pessoa ativa da equipe e devolvendo so numeros, sem descricao,
-- categoria, credor ou id de lancamento.
-- SCHEMA_MIGRATION continua 0048 ate Marcelo aplicar e confirmar.
--
-- O que muda:
-- 1. finance_dashboard passa a devolver tambem years (anos com
--    lancamento, para o seletor de ano de quem so tem agregado nao
--    depender de enxergar lancamento individual) e totals (receitas
--    e despesas realizadas, previstos e contagem, somados no
--    servidor). Financeiro, Inicio, Relatorios e CalangoGPT leem a
--    mesma fonte: nenhuma tela soma subconjunto paginado em memoria
--    como se fosse total, e o saldo do detalhe e o saldo do
--    dashboard sao o mesmo numero por construcao.
-- 2. Indices (created_at, id) nas colecoes que crescem e sao lidas
--    paginadas com ordem estavel pela interface e pelo servidor do
--    CalangoGPT. Sem indice a paginacao continua correta, so mais
--    lenta conforme a tabela cresce.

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
      coalesce((select sum(total) from spending), 0),
    'years', coalesce((
      select jsonb_agg(distinct extract(year from tx_date)::integer
        order by extract(year from tx_date)::integer desc)
      from tx
      where tx_date is not null
    ), '[]'::jsonb),
    'totals', jsonb_build_object(
      'receitas_realizadas', coalesce((
        select sum(amount) from tx
        where type = 'receita' and status = 'realizado'
      ), 0),
      'despesas_realizadas', coalesce((
        select sum(amount) from tx
        where type = 'despesa' and status = 'realizado'
      ), 0),
      'previstos_count', (
        select count(*) from tx where status = 'previsto'
      ),
      'previstos_receitas', coalesce((
        select sum(amount) from tx
        where type = 'receita' and status = 'previsto'
      ), 0),
      'previstos_despesas', coalesce((
        select sum(amount) from tx
        where type = 'despesa' and status = 'previsto'
      ), 0),
      'previstos_net', coalesce((
        select sum(case when type = 'receita' then amount else -amount end)
        from tx where status = 'previsto'
      ), 0),
      'lancamentos_count', (select count(*) from tx)
    )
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
  'Dashboard agregado do Financeiro (0047, ampliado na 0049): saldo, '
  'meta do mes com progresso, despesas da semana, contas a pagar '
  'agregadas sem credor, gastos por subsistema acumulados no ano, '
  'anos com lancamento e totais do detalhe somados no servidor. '
  'Fonte unica de Financeiro, Inicio, Relatorios e CalangoGPT. '
  'Nenhum lancamento individual sai daqui.';

-- Indices da paginacao estavel (created_at, id) nas colecoes que
-- crescem sem teto natural.
create index if not exists tasks_created_id_idx
  on public.tasks (created_at, id);
create index if not exists task_history_created_id_idx
  on public.task_history (created_at, id);
create index if not exists inventory_transactions_created_id_idx
  on public.inventory_transactions (created_at, id);
create index if not exists financial_transactions_created_id_idx
  on public.financial_transactions (created_at, id);
create index if not exists notifications_created_id_idx
  on public.notifications (created_at, id);
create index if not exists operational_events_created_id_idx
  on public.operational_events (created_at, id);
create index if not exists sensitive_access_logs_created_id_idx
  on public.sensitive_data_access_logs (created_at, id);
create index if not exists ai_messages_created_id_idx
  on public.ai_messages (created_at, id);
create index if not exists ai_audit_logs_created_id_idx
  on public.ai_audit_logs (created_at, id);
create index if not exists ai_usage_records_created_id_idx
  on public.ai_usage_records (created_at, id);
create index if not exists competition_participants_created_id_idx
  on public.competition_participants (created_at, id);

-- Rollback: reaplicar a definicao de finance_dashboard da 0047 e
-- dropar os indices acima. Nenhum dado e apagado.
