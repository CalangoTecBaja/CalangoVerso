-- Calangoverso: 0070, acumulado por subsistema e contas sem vencimento.
--
-- Aditiva e idempotente. Aplicar depois da 0069. Nao apaga dado,
-- nao cria permissao nova, nao muda a matriz e nao enfraquece RLS:
-- finance_dashboard continua devolvendo so numeros agregados.
--
-- Defeito da auditoria ao vivo de 2026-12-28: no Financeiro, a
-- linha "Sem subsistema" mostrava total diferente do acumulado ate
-- dezembro. Causa: a CTE spending cruzava os 12 meses com uma linha
-- por mes com lancamento, entao cumulative_by_month vinha com uma
-- copia dos 12 meses por mes presente, e o indice de dezembro lia
-- uma copia antiga. A correcao distingue o subsistema antes do
-- cross join: cumulative_by_month volta a ter exatamente 12
-- posicoes e a ultima e o total. O mesmo valia para arrecadacao.
--
-- Contas a pagar: previstas sem vencimento entram no total em
-- aberto e nao aparecem como vencidas nem nos proximos 30 dias.
-- A RPC passa a separar no_due_total e no_due_count para a tela
-- declarar isso com numero, sem credor nem lancamento individual.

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
    where type = 'arrecadacao' and status = 'realizado'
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
      ids.subsystem_id,
      coalesce(s.name, 'Sem subsistema') as subsystem_name,
      (select coalesce(sum(sm2.total), 0) from spending_months sm2
        where sm2.subsystem_id is not distinct from ids.subsystem_id)
        as total,
      jsonb_agg(
        coalesce((
          select sum(sm2.total)
          from spending_months sm2
          where sm2.subsystem_id is not distinct from ids.subsystem_id
            and sm2.month_number <= months.month_number
        ), 0)
        order by months.month_number
      ) as cumulative_by_month
    from (select distinct subsystem_id from spending_months) ids
    left join public.subsystems s on s.id = ids.subsystem_id
    cross join generate_series(1, 12) as months(month_number)
    group by ids.subsystem_id, s.name
  ),
  fundraising_months as (
    select
      tx.subsystem_id,
      extract(month from tx.tx_date)::integer as month_number,
      sum(tx.amount) as total
    from tx
    where tx.type = 'arrecadacao' and tx.status = 'realizado'
      and extract(year from tx.tx_date)::integer = v_year
    group by tx.subsystem_id, extract(month from tx.tx_date)
  ),
  fundraising as (
    select
      ids.subsystem_id,
      coalesce(s.name, 'Sem subsistema') as subsystem_name,
      (select coalesce(sum(fm2.total), 0) from fundraising_months fm2
        where fm2.subsystem_id is not distinct from ids.subsystem_id)
        as total,
      jsonb_agg(
        coalesce((
          select sum(fm2.total)
          from fundraising_months fm2
          where fm2.subsystem_id is not distinct from ids.subsystem_id
            and fm2.month_number <= months.month_number
        ), 0)
        order by months.month_number
      ) as cumulative_by_month
    from (select distinct subsystem_id from fundraising_months) ids
    left join public.subsystems s on s.id = ids.subsystem_id
    cross join generate_series(1, 12) as months(month_number)
    group by ids.subsystem_id, s.name
  )
  select jsonb_build_object(
    'full_access', public.finance_full_access(auth.uid()),
    'year', v_year,
    'balance', coalesce((
      select sum(case
        when type in ('receita', 'arrecadacao') then amount
        else -amount end)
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
      ), 0),
      'no_due_total', coalesce((
        select sum(amount) from payables where due_date is null
      ), 0),
      'no_due_count', (
        select count(*) from payables where due_date is null
      )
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
    'subsystem_fundraising', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'subsystem_id', subsystem_id,
          'subsystem_name', subsystem_name,
          'total', total,
          'share', case
            when (select sum(total) from fundraising) > 0
              then total / (select sum(total) from fundraising)
            else 0
          end,
          'cumulative_by_month', cumulative_by_month
        )
        order by total desc, subsystem_name
      )
      from fundraising
    ), '[]'::jsonb),
    'subsystem_fundraising_total',
      coalesce((select sum(total) from fundraising), 0),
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
      'arrecadacoes_realizadas', coalesce((
        select sum(amount) from tx
        where type = 'arrecadacao' and status = 'realizado'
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
      'previstos_arrecadacoes', coalesce((
        select sum(amount) from tx
        where type = 'arrecadacao' and status = 'previsto'
      ), 0),
      'previstos_despesas', coalesce((
        select sum(amount) from tx
        where type = 'despesa' and status = 'previsto'
      ), 0),
      'previstos_net', coalesce((
        select sum(case
          when type in ('receita', 'arrecadacao') then amount
          else -amount end)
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
  'Dashboard agregado do Financeiro (0047, ampliado na 0049 e na '
  '0053): saldo com receita e arrecadacao realizadas menos despesa, '
  'meta de arrecadacao do mes so com arrecadacao realizada, despesas '
  'da semana, contas a pagar agregadas sem credor, gastos e '
  'arrecadacao por subsistema acumulados no ano, anos com lancamento '
  'e totais separados por tipo somados no servidor. Fonte unica de '
  'Financeiro, Inicio, Relatorios e CalangoGPT. Nenhum lancamento '
  'individual sai daqui.';

-- Rollback: reaplicar a definicao de finance_dashboard da 0049 e de
-- set_finance_goal da 0047, dropar a constraint de distincao e
-- voltar a constraint de tipo para receita e despesa. Lancamento de
-- arrecadacao ja gravado precisa ser reclassificado antes, senao a
-- constraint antiga recusa. Nenhum dado e apagado aqui.
