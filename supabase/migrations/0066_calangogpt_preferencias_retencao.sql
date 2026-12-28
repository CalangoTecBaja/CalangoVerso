-- Calangoverso: 0066, preferência do assistente por conta e retenção
-- agendada declarada do CalangoGPT (decisões 9 e 10, onda G5,
-- 2026-12-27). Aditiva e idempotente. Rodar depois da 0065 e antes
-- de subir o código G4+G5.
--
-- 1. Preferência sincronizada por conta: ocultar, silêncio, quais
--    dicas, último modo e movimento reduzido são escolha da pessoa,
--    não do aparelho. A linha é só do dono, sem dado da equipe e sem
--    dado sensível. O navegador continua guardando a cópia local
--    como reserva declarada quando a conta não responde; havendo
--    linha na conta, ela vence na entrada.
-- 2. Retenção executada sozinha: cali_apply_retention apaga conversa
--    e auditoria vencidas pelo prazo de ai_settings.retention_days,
--    que a equipe define no Control Center, mais rascunho e prévia
--    terminal vencidos e reserva expirada antiga. Memória aprovada,
--    extração conferida e trecho indexado nunca são apagados pela
--    retenção. O agendamento usa pg_cron quando a extensão está
--    disponível no projeto, sem segredo novo; sem pg_cron, a
--    migration não falha e o estado declara o passo manual em
--    docs/calangogpt-configuracao-provedor.md e no Control Center,
--    pela RPC cali_retention_status.

-- ---------------------------------------------------------------------------
-- 1. Preferência do assistente por conta
-- ---------------------------------------------------------------------------
create table if not exists public.ai_assistant_preferences (
  user_id uuid primary key
    references public.profiles (id) on delete cascade,
  mascote_visivel boolean not null default true,
  calango_gpt_visivel boolean not null default true,
  ultimo_modo text not null default 'dicas'
    check (ultimo_modo in ('dicas', 'perguntar')),
  quais_dicas text not null default 'importantes'
    check (quais_dicas in ('sempre', 'importantes', 'desligado')),
  silencio boolean not null default false,
  movimento_reduzido boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.ai_assistant_preferences enable row level security;

-- Só o dono, em qualquer operação. Selo de administrador não lê
-- preferência alheia: é escolha pessoal de interface.
drop policy if exists ai_assistant_preferences_owner
  on public.ai_assistant_preferences;
create policy ai_assistant_preferences_owner
  on public.ai_assistant_preferences
  for all to authenticated
  using (auth.uid() is not null and user_id = auth.uid())
  with check (auth.uid() is not null and user_id = auth.uid());

create or replace function public.guard_ai_assistant_preferences()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and new.user_id is distinct from auth.uid() then
    raise exception 'Preferência do assistente só em nome próprio.';
  end if;
  if tg_op = 'UPDATE' then
    if new.user_id is distinct from old.user_id then
      raise exception 'Dono da preferência é imutável.';
    end if;
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists guard_ai_assistant_preferences_trigger
  on public.ai_assistant_preferences;
create trigger guard_ai_assistant_preferences_trigger
  before insert or update on public.ai_assistant_preferences
  for each row execute function public.guard_ai_assistant_preferences();

comment on table public.ai_assistant_preferences is
  'Preferência do assistente sincronizada por conta (0066, decisão '
  '9): ocultar, silêncio, dicas, último modo e movimento reduzido. '
  'Só o dono lê e grava; a cópia do navegador é reserva declarada.';

-- ---------------------------------------------------------------------------
-- 2. Retenção: prazo da equipe, execução registrada, agendamento
-- ---------------------------------------------------------------------------
alter table public.ai_settings
  add column if not exists retention_last_run_at timestamptz;
alter table public.ai_settings
  add column if not exists retention_last_deleted integer;

create or replace function public.cali_apply_retention()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_settings public.ai_settings%rowtype;
  v_deleted integer := 0;
  v_count integer;
  v_cutoff timestamptz;
begin
  select * into v_settings from public.ai_settings limit 1;
  if v_settings.id is null or v_settings.retention_days is null then
    return 0;
  end if;
  v_cutoff := now() - make_interval(days => v_settings.retention_days);
  -- Conversa vencida leva as mensagens dela pela cascata. Memória,
  -- extração e trecho indexado ficam fora da retenção de propósito.
  delete from public.ai_conversations where updated_at < v_cutoff;
  get diagnostics v_count = row_count;
  v_deleted := v_deleted + v_count;
  delete from public.ai_drafts where updated_at < v_cutoff;
  get diagnostics v_count = row_count;
  v_deleted := v_deleted + v_count;
  -- Prévia terminal vencida: executada, recusada, expirada ou falha.
  -- Prévia aberta nunca é apagada pela retenção.
  delete from public.ai_action_runs
   where status in ('executada', 'recusada', 'expirada', 'falhou')
     and updated_at < v_cutoff;
  get diagnostics v_count = row_count;
  v_deleted := v_deleted + v_count;
  delete from public.ai_provider_reservations
   where status in ('concluida', 'liberada', 'expirada')
     and created_at < v_cutoff;
  get diagnostics v_count = row_count;
  v_deleted := v_deleted + v_count;
  delete from public.ai_audit_logs where created_at < v_cutoff;
  get diagnostics v_count = row_count;
  v_deleted := v_deleted + v_count;
  update public.ai_settings
     set retention_last_run_at = now(),
         retention_last_deleted = v_deleted
   where id = v_settings.id;
  if v_deleted > 0 then
    insert into public.ai_audit_logs (actor_id, action, tool, detail)
    values (null, 'retencao_executada', 'retencao',
      'Retenção agendada apagou ' || v_deleted
      || ' registros vencidos pelo prazo de '
      || v_settings.retention_days || ' dias.');
  end if;
  return v_deleted;
end;
$$;

revoke execute on function public.cali_apply_retention()
  from anon, authenticated, public;
grant execute on function public.cali_apply_retention()
  to service_role;

comment on function public.cali_apply_retention() is
  'Retenção do CalangoGPT (0066, decisão 10): apaga conversa, '
  'rascunho, prévia terminal, reserva fechada e auditoria vencidos '
  'pelo prazo de ai_settings.retention_days. Memória aprovada, '
  'extração conferida e trecho indexado nunca entram.';

-- Agendamento sem segredo novo: pg_cron roda dentro do banco. Se a
-- extensão não estiver disponível neste projeto, nada falha aqui e
-- o passo manual fica declarado no documento de configuração e no
-- Control Center. Horário em UTC do pg_cron: 07:00 UTC, madrugada
-- em Salvador.
do $$
begin
  if exists (
    select 1 from pg_available_extensions where name = 'pg_cron'
  ) then
    begin
      create extension if not exists pg_cron;
    exception when others then
      raise notice
        'pg_cron indisponível para criar nesta migration: %', sqlerrm;
    end;
  end if;
  if exists (
    select 1 from pg_extension where extname = 'pg_cron'
  ) then
    begin
      perform cron.unschedule('cali-retencao');
    exception when others then
      null;
    end;
    perform cron.schedule(
      'cali-retencao', '0 7 * * *',
      'select public.cali_apply_retention()');
  end if;
end;
$$;

-- Estado honesto da retenção para o Control Center: agendada ou
-- passo manual pendente, prazo vigente e última execução. Só
-- agregado, nenhum conteúdo de conversa ou auditoria.
create or replace function public.cali_retention_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_settings public.ai_settings%rowtype;
  v_cron boolean := false;
  v_job boolean := false;
  v_schedule text := null;
begin
  if auth.uid() is null
     or not public.has_permission('ai.view_usage') then
    raise exception 'Sem ai.view_usage para o estado da retenção.';
  end if;
  select * into v_settings from public.ai_settings limit 1;
  v_cron := exists (
    select 1 from pg_extension where extname = 'pg_cron');
  if v_cron then
    begin
      select true, schedule into v_job, v_schedule
        from cron.job where jobname = 'cali-retencao' and active
        limit 1;
    exception when others then
      v_job := false;
    end;
  end if;
  return jsonb_build_object(
    'retention_days', v_settings.retention_days,
    'pg_cron_installed', v_cron,
    'scheduled', coalesce(v_job, false),
    'schedule', v_schedule,
    'last_run_at', v_settings.retention_last_run_at,
    'last_deleted', v_settings.retention_last_deleted,
    'manual_step', case
      when coalesce(v_job, false) then null
      else 'Habilitar pg_cron no Supabase e agendar cali-retencao, '
        || 'conforme docs/calangogpt-configuracao-provedor.md.'
    end);
end;
$$;

revoke execute on function public.cali_retention_status()
  from anon, public;
grant execute on function public.cali_retention_status()
  to authenticated;

comment on function public.cali_retention_status() is
  'Estado da retenção do CalangoGPT (0066): prazo, agendamento '
  'pg_cron ou passo manual declarado e última execução, só para '
  'ai.view_usage e sem conteúdo de conversa.';
