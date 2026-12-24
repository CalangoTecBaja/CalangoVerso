-- 0015: perfil de membro só surge após aprovação na Administração.
-- Cadastro novo (público ou convite aceito) entra em pending_registrations,
-- sem perfil, sem cargo e sem acesso. A aprovação (RPC approve_registration,
-- exige members.manage) cria o perfil ativo já com cargo e subsistema.

create table if not exists public.pending_registrations (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  created_at timestamptz not null default now()
);

-- Novo usuário de autenticação vira cadastro pendente, não perfil.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.pending_registrations (id, full_name, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.email, '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Migra perfis pendentes já existentes para a fila e apaga os perfis.
insert into public.pending_registrations (id, full_name, email, created_at)
select id, full_name, email, created_at
from public.profiles
where status = 'pendente'
on conflict (id) do nothing;

delete from public.user_roles
where user_id in (select id from public.profiles where status = 'pendente');
delete from public.subsystem_members
where user_id in (select id from public.profiles where status = 'pendente');
delete from public.profiles where status = 'pendente';

-- RLS: a própria pessoa vê o seu cadastro pendente; quem gerencia membros
-- vê a fila. Sem insert/update/delete direto para authenticated — escrita
-- só pelo trigger de cadastro e pelas RPCs de aprovação/recusa.
alter table public.pending_registrations enable row level security;

drop policy if exists pending_registrations_select on public.pending_registrations;
create policy pending_registrations_select on public.pending_registrations
  for select to authenticated
  using (id = auth.uid() or public.has_permission('members.manage'));

grant select on public.pending_registrations to authenticated;
grant all on public.pending_registrations to service_role;

-- Aprovação: cria o perfil ativo com cargo (e subsistema principal, se
-- informado) e tira da fila, tudo numa transação.
create or replace function public.approve_registration(
  p_user_id uuid,
  p_role_slug text,
  p_subsystem_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pending public.pending_registrations%rowtype;
  v_role_id uuid;
begin
  if not public.has_permission('members.manage') then
    raise exception 'Sem permissão para aprovar cadastros.';
  end if;

  select * into v_pending
  from public.pending_registrations
  where id = p_user_id;
  if not found then
    raise exception 'Cadastro pendente não encontrado.';
  end if;

  select id into v_role_id from public.roles where slug = p_role_slug;
  if v_role_id is null then
    raise exception 'Cargo inválido: %', p_role_slug;
  end if;

  if p_subsystem_id is not null
     and not exists (select 1 from public.subsystems where id = p_subsystem_id) then
    raise exception 'Subsistema inválido.';
  end if;

  insert into public.profiles (id, full_name, email, status, primary_subsystem_id)
  values (v_pending.id, v_pending.full_name, v_pending.email, 'ativo', p_subsystem_id)
  on conflict (id) do update
    set status = 'ativo',
        primary_subsystem_id = coalesce(excluded.primary_subsystem_id, public.profiles.primary_subsystem_id);

  insert into public.user_roles (user_id, role_id, granted_by)
  values (p_user_id, v_role_id, auth.uid())
  on conflict do nothing;

  if p_subsystem_id is not null then
    insert into public.subsystem_members (user_id, subsystem_id, is_primary)
    values (p_user_id, p_subsystem_id, true)
    on conflict (user_id, subsystem_id) do update set is_primary = true;
  end if;

  delete from public.pending_registrations where id = p_user_id;
end;
$$;

grant execute on function public.approve_registration(uuid, text, uuid) to authenticated;

-- Recusa: tira da fila sem criar perfil. A conta de autenticação continua
-- existindo; se a pessoa tentar entrar, volta para a tela de espera sem
-- cadastro — para barrar de vez, apague o usuário em Authentication.
create or replace function public.reject_registration(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_permission('members.manage') then
    raise exception 'Sem permissão para recusar cadastros.';
  end if;
  delete from public.pending_registrations where id = p_user_id;
  if not found then
    raise exception 'Cadastro pendente não encontrado.';
  end if;
end;
$$;

grant execute on function public.reject_registration(uuid) to authenticated;
