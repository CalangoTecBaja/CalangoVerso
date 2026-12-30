-- Calangoverso: 0077, troca de nucleo principal substitui o anterior.
--
-- Defeito relatado por Marcelo em 2026-12-30: ao trocar o nucleo
-- principal para testar o NAAB, o nucleo anterior continuou como
-- vinculo secundario. Ao voltar para Planejamento Estrategico e
-- Gestao de Projetos, Recursos Humanos nao saiu do perfil nem do
-- card. Causa: governance_apply_primary_nucleo e set_nucleo_member
-- apenas desmarcavam o principal anterior, preservando o vinculo.
--
-- Correcao: trocar o principal substitui o vinculo principal
-- anterior. Vinculo secundario que nao era o principal fica. Se o
-- principal anterior tambem e lideranca nomeada daquele nucleo, o
-- vinculo fica como secundario com a lideranca, para o nucleo nao
-- perder a lideranca numa troca de principal. Cargo nao muda.
--
-- Aditiva e idempotente. Aplicar antes do deploy do codigo.

create or replace function public.governance_apply_primary_nucleo(
  p_user uuid,
  p_nucleo_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_nucleo_id is null then
    return;
  end if;
  if not exists (
    select 1 from public.gestao_nucleos
    where id = p_nucleo_id and is_active) then
    raise exception 'Núcleo de Gestão inválido ou inativo. Selecione um dos núcleos de Gestão ativos.';
  end if;
  perform set_config('app.governance_rpc', 'on', true);
  -- Principal anterior sem lideranca nomeada sai na troca. Com
  -- lideranca nomeada, fica secundario liderando aquele nucleo.
  delete from public.nucleo_members
   where user_id = p_user and is_primary
     and nucleo_id <> p_nucleo_id and not is_leader;
  update public.nucleo_members
     set is_primary = false
   where user_id = p_user and is_primary and nucleo_id <> p_nucleo_id;
  insert into public.nucleo_members
    (user_id, nucleo_id, is_primary, is_leader)
  values (p_user, p_nucleo_id, true, false)
  on conflict (user_id, nucleo_id) do update set is_primary = true;
  perform set_config('app.governance_rpc', 'off', true);
end;
$$;

revoke execute on function public.governance_apply_primary_nucleo(uuid, uuid)
  from public, anon, authenticated;

comment on function public.governance_apply_primary_nucleo(uuid, uuid) is
  'Grava o nucleo principal (0038, 0077): trocar substitui o '
  'principal anterior sem lideranca nomeada, preserva secundarios '
  'e lideranca nomeada do anterior como secundaria. Uso interno '
  'das RPCs de governanca, sem execute na API.';

create or replace function public.set_nucleo_member(
  p_user_id uuid,
  p_nucleo_id uuid,
  p_is_member boolean,
  p_is_primary boolean default false,
  p_is_leader boolean default false
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.nucleo_members%rowtype;
begin
  if auth.uid() is null or not public.actor_can_manage_nucleos() then
    raise exception 'Vínculo e liderança de núcleo só são alterados por Capitania, Vice-capitania ou Gerente de Gestão.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'Perfil do membro não encontrado.';
  end if;
  if not exists (
    select 1 from public.gestao_nucleos where id = p_nucleo_id) then
    raise exception 'Núcleo de Gestão não encontrado.';
  end if;

  select * into v_existing
  from public.nucleo_members
  where user_id = p_user_id and nucleo_id = p_nucleo_id;

  if not p_is_member then
    if found and v_existing.is_primary
       and public.governance_member_needs_primary_nucleo(p_user_id) then
      raise exception 'Esta pessoa é de Gestão e precisa de um núcleo principal. Defina outro núcleo principal antes de remover este, ou tire a pessoa de Gestão ou mude o cargo para Gerente, Capitania ou Vice-capitania.';
    end if;
    delete from public.nucleo_members
    where user_id = p_user_id and nucleo_id = p_nucleo_id;
    if not found then
      raise exception 'Esta pessoa não está neste núcleo.';
    end if;
  else
    if p_is_primary and not exists (
      select 1 from public.gestao_nucleos
      where id = p_nucleo_id and is_active) then
      raise exception 'Núcleo de Gestão inativo não pode ser o núcleo principal. Selecione um dos núcleos de Gestão ativos.';
    end if;
    if not p_is_primary and v_existing.is_primary
       and public.governance_member_needs_primary_nucleo(p_user_id) then
      raise exception 'Esta pessoa é de Gestão e precisa de um núcleo principal. Defina outro núcleo principal antes de desmarcar este, ou tire a pessoa de Gestão ou mude o cargo para Gerente, Capitania ou Vice-capitania.';
    end if;
    if p_is_primary then
      perform set_config('app.governance_rpc', 'on', true);
      delete from public.nucleo_members
       where user_id = p_user_id and is_primary
         and nucleo_id <> p_nucleo_id and not is_leader;
      update public.nucleo_members
         set is_primary = false
       where user_id = p_user_id and is_primary
         and nucleo_id <> p_nucleo_id;
      perform set_config('app.governance_rpc', 'off', true);
    end if;
    insert into public.nucleo_members
      (user_id, nucleo_id, is_primary, is_leader)
    values (p_user_id, p_nucleo_id, p_is_primary, p_is_leader)
    on conflict (user_id, nucleo_id) do update
      set is_primary = excluded.is_primary,
          is_leader = excluded.is_leader;
  end if;

  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (auth.uid(), 'nucleo_members', p_user_id::text, 'set_nucleo_member',
    jsonb_build_object('nucleo_id', p_nucleo_id, 'is_member', p_is_member,
      'is_primary', p_is_primary, 'is_leader', p_is_leader));
end;
$$;

revoke execute on function public.set_nucleo_member(
  uuid, uuid, boolean, boolean, boolean) from public, anon;
grant execute on function public.set_nucleo_member(
  uuid, uuid, boolean, boolean, boolean) to authenticated;

comment on function public.set_nucleo_member(uuid, uuid, boolean, boolean, boolean) is
  'Vinculo de nucleo (0038, 0077): Capitania, Vice ou Gerente de '
  'Gestao; marcar principal novo substitui o principal anterior '
  'sem lideranca nomeada e preserva secundarios. Auditado.';
