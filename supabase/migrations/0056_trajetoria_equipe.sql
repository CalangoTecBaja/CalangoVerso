-- Calangoverso: 0056 trajetoria na equipe.
--
-- Decisao de Marcelo (2026-12-26): o perfil nao mostra mais o
-- historico do site (cargo atribuido e removido a cada troca).
-- No lugar, a pessoa cadastra o proprio historico na equipe como
-- linha do tempo da trajetoria: mes e ano, cargo ou funcao,
-- subsistema ou nucleo de Gestao, descricao curta opcional e o
-- marco atual destacado. Exemplo dele: abril de 2025 trainee de
-- Freios, janeiro de 2026 membro de Freios, novembro de 2026
-- lider do nucleo Planejamento Estrategico e Gestao de Projetos.
--
-- O historico do site nao e apagado: member_history e audit_logs
-- continuam gravando para auditoria, so saem do perfil.
--
-- Cadastro pela propria pessoa; Capitania e Vice-capitania
-- corrigem com auditoria em audit_logs (ator, marco, acao e
-- membro, sem descricao). Selo de administrador sozinho nao
-- edita trajetoria alheia. Leitura de quem ve o diretorio, como
-- o restante do perfil institucional. Escrita direta revogada,
-- so pelas RPCs abaixo. Sem permissao nova: matriz segue 63 x 7.
--
-- Aditiva e idempotente. SCHEMA_MIGRATION continua 0055 ate
-- Marcelo rodar esta migration.

-- ---------------------------------------------------------------------
-- 1. Tabela
-- ---------------------------------------------------------------------

create table if not exists public.member_trajectory_entries (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles (id)
    on delete cascade,
  month integer not null check (month between 1 and 12),
  -- A equipe compete desde 2017: marco anterior nao e trajetoria
  -- na CalangoTec. Marco futuro a RPC recusa pelo mes civil.
  year integer not null check (year between 2017 and 2100),
  role_label text not null
    check (char_length(btrim(role_label)) between 2 and 80),
  subsystem_id uuid references public.subsystems (id)
    on delete set null,
  nucleo_id uuid references public.gestao_nucleos (id)
    on delete set null,
  description text check (
    description is null
    or char_length(btrim(description)) between 1 and 280),
  is_current boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Um contexto por marco: subsistema, nucleo ou equipe inteira.
  check (subsystem_id is null or nucleo_id is null)
);

create index if not exists member_trajectory_member_idx
  on public.member_trajectory_entries (member_id, year, month);

-- No maximo um marco atual por pessoa, imposto no banco.
create unique index if not exists member_trajectory_one_current_idx
  on public.member_trajectory_entries (member_id)
  where is_current;

comment on table public.member_trajectory_entries is
  'Trajetoria na equipe (0056): linha do tempo cadastrada pela '
  'propria pessoa no perfil, no lugar dos eventos do site. '
  'Capitania e Vice corrigem com auditoria. O historico do site '
  'continua em member_history e audit_logs.';

-- ---------------------------------------------------------------------
-- 2. Quem edita: propria pessoa, Capitania ou Vice-capitania
-- ---------------------------------------------------------------------
-- Cargo conferido em user_roles, nao por permissao generica:
-- selo de administrador sozinho nao entra, e Gerente tambem nao.

create or replace function public.trajectory_can_edit(p_member uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and (
    auth.uid() = p_member
    or exists (
      select 1
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      join public.profiles p on p.id = ur.user_id
      where ur.user_id = auth.uid()
        and p.status = 'ativo'
        and r.slug in ('capitania', 'vice-capitania')
    )
  );
$$;

revoke execute on function public.trajectory_can_edit(uuid)
  from public, anon;
grant execute on function public.trajectory_can_edit(uuid)
  to authenticated, service_role;

comment on function public.trajectory_can_edit(uuid) is
  'Quem cadastra e corrige a trajetoria (0056): a propria pessoa, '
  'Capitania ou Vice-capitania ativa. Selo sozinho nao entra.';

-- ---------------------------------------------------------------------
-- 3. RLS e grants: leitura do diretorio, escrita so por RPC
-- ---------------------------------------------------------------------

alter table public.member_trajectory_entries enable row level security;

drop policy if exists member_trajectory_select
  on public.member_trajectory_entries;
create policy member_trajectory_select on public.member_trajectory_entries
  for select to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.view_directory')));

revoke all on public.member_trajectory_entries
  from anon, authenticated;
grant select on public.member_trajectory_entries to authenticated;

-- ---------------------------------------------------------------------
-- 4. RPCs de escrita, com auditoria
-- ---------------------------------------------------------------------
-- Auditoria sem conteudo: ator, marco, acao, membro e se a
-- correcao foi de terceiro. Descricao nao entra no log.

create or replace function public.save_member_trajectory_entry(
  p_id uuid,
  p_member_id uuid,
  p_month integer,
  p_year integer,
  p_role_label text,
  p_subsystem_id uuid default null,
  p_nucleo_id uuid default null,
  p_description text default null,
  p_is_current boolean default false
)
returns public.member_trajectory_entries
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.member_trajectory_entries%rowtype;
  v_existing public.member_trajectory_entries%rowtype;
  v_today date := (now() at time zone 'America/Bahia')::date;
begin
  if not public.trajectory_can_edit(p_member_id) then
    raise exception
      'Trajetoria e cadastrada pela propria pessoa. Capitania e Vice-capitania podem corrigir.';
  end if;
  if not exists (
    select 1 from public.profiles where id = p_member_id
  ) then
    raise exception 'Trajetoria: membro nao encontrado.';
  end if;
  if p_month is null or p_month < 1 or p_month > 12 then
    raise exception 'Trajetoria: escolha o mes do marco.';
  end if;
  if p_year is null or p_year < 2017 then
    raise exception
      'Trajetoria: ano a partir de 2017, quando a equipe comecou.';
  end if;
  if p_year > extract(year from v_today)::integer
     or (p_year = extract(year from v_today)::integer
       and p_month > extract(month from v_today)::integer) then
    raise exception
      'Trajetoria: marco no futuro nao entra. Cadastre quando acontecer.';
  end if;
  if p_role_label is null
     or char_length(btrim(p_role_label)) < 2
     or char_length(btrim(p_role_label)) > 80 then
    raise exception
      'Trajetoria: cargo ou funcao com 2 a 80 caracteres.';
  end if;
  if p_subsystem_id is not null and p_nucleo_id is not null then
    raise exception
      'Trajetoria: escolha subsistema ou nucleo de Gestao, um dos dois.';
  end if;
  if p_subsystem_id is not null and not exists (
    select 1 from public.subsystems where id = p_subsystem_id
  ) then
    raise exception 'Trajetoria: subsistema nao encontrado.';
  end if;
  if p_nucleo_id is not null and not exists (
    select 1 from public.gestao_nucleos where id = p_nucleo_id
  ) then
    raise exception 'Trajetoria: nucleo nao encontrado.';
  end if;
  if p_description is not null
     and char_length(btrim(p_description)) > 280 then
    raise exception 'Trajetoria: descricao curta, ate 280 caracteres.';
  end if;

  if p_id is not null then
    select * into v_existing
    from public.member_trajectory_entries
    where id = p_id and member_id = p_member_id
    for update;
    if v_existing.id is null then
      raise exception 'Trajetoria: marco nao encontrado.';
    end if;
  end if;

  -- Marco atual unico: desmarca o anterior na mesma transacao,
  -- antes de gravar o novo, para o indice parcial nao recusar.
  if coalesce(p_is_current, false) then
    update public.member_trajectory_entries
       set is_current = false, updated_at = now()
     where member_id = p_member_id
       and is_current
       and (p_id is null or id <> p_id);
  end if;

  if p_id is null then
    insert into public.member_trajectory_entries (
      member_id, month, year, role_label, subsystem_id, nucleo_id,
      description, is_current, created_by, updated_by)
    values (
      p_member_id, p_month, p_year, btrim(p_role_label),
      p_subsystem_id, p_nucleo_id,
      nullif(btrim(coalesce(p_description, '')), ''),
      coalesce(p_is_current, false), auth.uid(), auth.uid())
    returning * into v_row;
  else
    update public.member_trajectory_entries
       set month = p_month,
           year = p_year,
           role_label = btrim(p_role_label),
           subsystem_id = p_subsystem_id,
           nucleo_id = p_nucleo_id,
           description = nullif(btrim(coalesce(p_description, '')), ''),
           is_current = coalesce(p_is_current, false),
           updated_by = auth.uid(),
           updated_at = now()
     where id = p_id
    returning * into v_row;
  end if;

  insert into public.audit_logs (
    actor_id, table_name, record_id, action, details)
  values (
    auth.uid(), 'member_trajectory_entries', v_row.id::text,
    case when p_id is null then 'INSERT' else 'UPDATE' end,
    jsonb_build_object(
      'member_id', p_member_id,
      'correcao_de_terceiro', auth.uid() <> p_member_id));

  return v_row;
end;
$$;

create or replace function public.delete_member_trajectory_entry(
  p_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.member_trajectory_entries%rowtype;
begin
  select * into v_existing
  from public.member_trajectory_entries
  where id = p_id
  for update;
  if v_existing.id is null then
    raise exception 'Trajetoria: marco nao encontrado.';
  end if;
  if not public.trajectory_can_edit(v_existing.member_id) then
    raise exception
      'Trajetoria e cadastrada pela propria pessoa. Capitania e Vice-capitania podem corrigir.';
  end if;
  delete from public.member_trajectory_entries where id = p_id;
  insert into public.audit_logs (
    actor_id, table_name, record_id, action, details)
  values (
    auth.uid(), 'member_trajectory_entries', p_id::text, 'DELETE',
    jsonb_build_object(
      'member_id', v_existing.member_id,
      'correcao_de_terceiro', auth.uid() <> v_existing.member_id));
  return true;
end;
$$;

revoke execute on function public.save_member_trajectory_entry(
  uuid, uuid, integer, integer, text, uuid, uuid, text, boolean)
  from public, anon;
revoke execute on function public.delete_member_trajectory_entry(uuid)
  from public, anon;
grant execute on function public.save_member_trajectory_entry(
  uuid, uuid, integer, integer, text, uuid, uuid, text, boolean)
  to authenticated;
grant execute on function public.delete_member_trajectory_entry(uuid)
  to authenticated;

-- Rollback: dropar as RPCs e a tabela apaga a trajetoria
-- cadastrada pelas pessoas. O historico do site em
-- member_history nao e tocado por esta migration nem pelo
-- rollback dela.
