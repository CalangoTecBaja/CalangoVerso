-- Calangoverso: 0050, orcamento global do CalangoGPT com reserva
-- atomica (Operacao Refinamento OR4).
--
-- Aditiva e idempotente. Aplicar depois da 0049, antes do deploy do
-- codigo da OR4. Nao apaga dado, nao cria permissao nova, nao muda a
-- matriz e nao enfraquece RLS. SCHEMA_MIGRATION continua 0048 ate
-- Marcelo aplicar 0049 e 0050 e confirmar.
--
-- Problema corrigido: o orcamento mensal somava so os registros
-- visiveis pela RLS de quem perguntava (nao era global da equipe) e
-- limite diario e orcamento eram check-then-act no servidor de
-- aplicacao: duas chamadas concorrentes passavam juntas e estouravam
-- o teto. A contagem do cliente ainda divergia da do servidor.
--
-- Desenho:
-- 1. ai_provider_reservations guarda a reserva de cada chamada de
--    provedor ANTES da chamada externa, com o custo maximo estimado
--    pelo servidor (nunca pelo cliente). Tabela sem policy e sem
--    grant para authenticated/anon: ninguem le reserva de ninguem.
-- 2. reserve_ai_provider_usage_server e o unico caminho de reserva:
--    security definer, execute so para service_role, ator validado
--    (perfil ativo com ai.use), configuracao lida de ai_settings
--    dentro da funcao e trava consultiva transacional global que
--    serializa reserva contra reserva. Dentro da trava ela soma o
--    uso de provedor da EQUIPE INTEIRA no mes (ai_usage_records mais
--    reservas ativas) e os usos de provedor da pessoa no dia, e so
--    insere a reserva se couber nos dois tetos. Concorrencia nao
--    estoura: quem chega depois enxerga a reserva de quem chegou
--    antes, mesmo com a chamada externa ainda em voo.
-- 3. Custo desconhecido continua fail-closed: com orcamento
--    configurado, uso de provedor sem custo conhecido no mes, ou
--    reserva sem custo maximo estimavel (sem preco configurado),
--    bloqueia o provedor. Modo local nao passa por aqui e nao
--    consome cota nenhuma.
-- 4. resolve_ai_provider_reservation_server fecha a reserva:
--    concluida quando o uso real foi gravado em ai_usage_records
--    (a contagem passa a vir do registro, sem duplicar) ou liberada
--    quando a chamada falhou sem uso gravado. Reserva esquecida
--    expira em 15 minutos e para de contar, com a expiracao aplicada
--    na proxima reserva.
-- 5. cali_limits_status devolve so agregados para a tela de limites:
--    teto diario, usos de provedor da propria pessoa hoje (inclui
--    reserva ativa dela), teto mensal e soma global conhecida do
--    mes com a contagem de custos desconhecidos. Nenhum registro,
--    ator, provedor ou detalhe de outra pessoa sai daqui. Exige
--    ai.use, a mesma permissao da rota de status.
--
-- Dia e mes seguem America/Sao_Paulo, como o cheque anterior do
-- servidor de aplicacao ja fazia.

create table if not exists public.ai_provider_reservations (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  route text not null check (route in (
    'chat', 'embeddings', 'external-search', 'test')),
  reserved_cost_usd numeric
    check (reserved_cost_usd is null or reserved_cost_usd >= 0),
  count_daily boolean not null default true,
  status text not null default 'reservada' check (status in (
    'reservada', 'concluida', 'liberada', 'expirada')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '15 minutes',
  resolved_at timestamptz
);

create index if not exists ai_provider_reservations_status_idx
  on public.ai_provider_reservations (status, expires_at);
create index if not exists ai_provider_reservations_actor_idx
  on public.ai_provider_reservations (actor_id, created_at);
create index if not exists ai_provider_reservations_created_idx
  on public.ai_provider_reservations (created_at, id);

alter table public.ai_provider_reservations enable row level security;
revoke all on public.ai_provider_reservations
  from public, anon, authenticated;
grant select, insert, update on public.ai_provider_reservations
  to service_role;

comment on table public.ai_provider_reservations is
  'Reserva atomica de uso de provedor do CalangoGPT (0050): criada '
  'pelo servidor antes da chamada externa, com custo maximo estimado '
  'no servidor. Sem leitura para authenticated: orcamento global e '
  'limite diario contam uso gravado mais reserva ativa, sem expor '
  'registro de outra pessoa. Modo local nunca reserva.';

-- Retrato dos limites em um lugar so, para reserva e status nunca
-- divergirem. Interna: sem execute para nenhum papel da API; so as
-- funcoes security definer abaixo a chamam.
create or replace function public.cali_limits_snapshot(p_actor uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_daily_limit integer;
  v_budget numeric;
  v_day_start timestamptz :=
    date_trunc('day', now() at time zone 'America/Sao_Paulo')
      at time zone 'America/Sao_Paulo';
  v_month_start timestamptz :=
    date_trunc('month', now() at time zone 'America/Sao_Paulo')
      at time zone 'America/Sao_Paulo';
  v_used_today bigint;
  v_spent_known numeric;
  v_unknown bigint;
begin
  select daily_message_limit, monthly_budget_usd
    into v_daily_limit, v_budget
    from public.ai_settings
    order by created_at asc
    limit 1;
  v_daily_limit := coalesce(v_daily_limit, 200);

  select
    (select count(*) from public.ai_usage_records u
      where u.actor_id = p_actor and u.mode = 'provedor'
        and u.created_at >= v_day_start)
    + (select count(*) from public.ai_provider_reservations r
      where r.actor_id = p_actor and r.count_daily
        and r.status = 'reservada' and r.expires_at > now()
        and r.created_at >= v_day_start)
    into v_used_today;

  select
    coalesce((select sum(u.estimated_cost_usd)
      from public.ai_usage_records u
      where u.mode = 'provedor' and u.created_at >= v_month_start), 0)
    + coalesce((select sum(r.reserved_cost_usd)
      from public.ai_provider_reservations r
      where r.status = 'reservada' and r.expires_at > now()
        and r.created_at >= v_month_start), 0),
    (select count(*) from public.ai_usage_records u
      where u.mode = 'provedor' and u.estimated_cost_usd is null
        and u.created_at >= v_month_start)
    + (select count(*) from public.ai_provider_reservations r
      where r.status = 'reservada' and r.expires_at > now()
        and r.reserved_cost_usd is null
        and r.created_at >= v_month_start)
    into v_spent_known, v_unknown;

  return jsonb_build_object(
    'daily_limit', v_daily_limit,
    'provider_used_today', v_used_today,
    'monthly_budget_usd', v_budget,
    'budget_spent_known_usd', v_spent_known,
    'budget_unknown_count', v_unknown);
end;
$$;

revoke execute on function public.cali_limits_snapshot(uuid)
  from public, anon, authenticated, service_role;

create or replace function public.reserve_ai_provider_usage_server(
  p_actor_id uuid,
  p_route text,
  p_reserved_cost_usd numeric default null,
  p_count_daily boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_snapshot jsonb;
  v_reservation_id uuid;
begin
  if p_actor_id is null
     or not public.ai_user_has_permission(p_actor_id, 'ai.use') then
    raise exception 'Ator sem perfil ativo com ai.use.';
  end if;
  if p_route is null or p_route not in (
    'chat', 'embeddings', 'external-search', 'test') then
    raise exception 'Rota de reserva fora da lista fechada: %.', p_route;
  end if;
  if p_reserved_cost_usd is not null and p_reserved_cost_usd < 0 then
    raise exception 'Custo reservado nao pode ser negativo.';
  end if;

  -- Serializa todas as reservas de provedor: e esta trava, somada a
  -- contagem dentro da mesma transacao, que fecha o check-then-act.
  perform pg_advisory_xact_lock(
    hashtext('calangoverso:cali_provider_budget'));

  update public.ai_provider_reservations
     set status = 'expirada', resolved_at = now()
   where status = 'reservada' and expires_at <= now();

  v_snapshot := public.cali_limits_snapshot(p_actor_id);

  if coalesce(p_count_daily, true)
     and (v_snapshot ->> 'provider_used_today')::bigint
       >= (v_snapshot ->> 'daily_limit')::bigint then
    return v_snapshot || jsonb_build_object(
      'ok', false, 'reason', 'limite_diario');
  end if;

  if v_snapshot -> 'monthly_budget_usd' is not null
     and jsonb_typeof(v_snapshot -> 'monthly_budget_usd') <> 'null' then
    if (v_snapshot ->> 'budget_unknown_count')::bigint > 0
       or p_reserved_cost_usd is null then
      return v_snapshot || jsonb_build_object(
        'ok', false, 'reason', 'custo_desconhecido');
    end if;
    if (v_snapshot ->> 'budget_spent_known_usd')::numeric
       + p_reserved_cost_usd
       > (v_snapshot ->> 'monthly_budget_usd')::numeric then
      return v_snapshot || jsonb_build_object(
        'ok', false, 'reason', 'orcamento_mensal');
    end if;
  end if;

  insert into public.ai_provider_reservations (
    actor_id, route, reserved_cost_usd, count_daily)
  values (
    p_actor_id, p_route, p_reserved_cost_usd,
    coalesce(p_count_daily, true))
  returning id into v_reservation_id;

  return v_snapshot || jsonb_build_object(
    'ok', true, 'reservation_id', v_reservation_id);
end;
$$;

revoke execute on function public.reserve_ai_provider_usage_server(
  uuid, text, numeric, boolean)
  from public, anon, authenticated;
grant execute on function public.reserve_ai_provider_usage_server(
  uuid, text, numeric, boolean) to service_role;

comment on function public.reserve_ai_provider_usage_server(
  uuid, text, numeric, boolean) is
  'Reserva atomica de provedor do CalangoGPT (0050): so service_role, '
  'ator validado pelo servidor, trava global, orcamento mensal da '
  'equipe inteira e limite diario da pessoa contando uso gravado '
  'mais reserva ativa. Custo desconhecido com orcamento bloqueia. '
  'Modo local nao reserva e nao consome cota.';

create or replace function public.resolve_ai_provider_reservation_server(
  p_reservation_id uuid,
  p_actor_id uuid,
  p_outcome text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rows integer;
begin
  if p_outcome is null or p_outcome not in ('concluida', 'liberada') then
    raise exception 'Desfecho de reserva invalido: %.', p_outcome;
  end if;
  update public.ai_provider_reservations
     set status = p_outcome, resolved_at = now()
   where id = p_reservation_id
     and actor_id = p_actor_id
     and status = 'reservada';
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

revoke execute on function public.resolve_ai_provider_reservation_server(
  uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.resolve_ai_provider_reservation_server(
  uuid, uuid, text) to service_role;

comment on function public.resolve_ai_provider_reservation_server(
  uuid, uuid, text) is
  'Fecha a reserva de provedor (0050): concluida apos gravar o uso '
  'real, liberada apos falha sem uso gravado. So service_role.';

create or replace function public.cali_limits_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_snapshot jsonb;
begin
  if auth.uid() is null
     or not public.has_permission('ai.use') then
    raise exception 'Limites do CalangoGPT so para quem tem ai.use.';
  end if;
  v_snapshot := public.cali_limits_snapshot(auth.uid());
  -- Sem teto mensal, gasto global nao e exibido: o agregado do mes
  -- so aparece quando existe orcamento para acompanhar.
  if jsonb_typeof(v_snapshot -> 'monthly_budget_usd') = 'null' then
    v_snapshot := v_snapshot || jsonb_build_object(
      'budget_spent_known_usd', null,
      'budget_unknown_count', null);
  end if;
  return v_snapshot;
end;
$$;

revoke execute on function public.cali_limits_status()
  from public, anon;
grant execute on function public.cali_limits_status()
  to authenticated;

comment on function public.cali_limits_status() is
  'Limites do CalangoGPT em agregados (0050): teto e usos de '
  'provedor da propria pessoa hoje, teto mensal e soma global '
  'conhecida do mes. Nenhum registro de outra pessoa sai daqui.';

-- Rollback: dropar as tres funcoes e a tabela de reservas. O codigo
-- da OR4 sem a 0050 bloqueia o provedor declarando a falta e mantem
-- o modo local; voltar o codigo junto se o rollback for definitivo.
