-- Calangoverso: 0079, um nucleo de Gestao por pessoa.
--
-- Defeito relatado por Marcelo em 2026-12-30: a ficha dele ainda
-- mostrava Planejamento Estrategico e Gestao de Projetos como
-- principal e Recursos Humanos ao lado. Causa: residuo criado antes
-- da 0077, que so corrigia a troca futura e preservava vinculo
-- secundario e lideranca nomeada de outro nucleo. A 0077 nao limpava
-- quem ja tinha dois vinculos.
--
-- Regra nova, decidida por Marcelo: uma pessoa fica em apenas um
-- nucleo por vez. Esta migration mantem o vinculo principal de quem
-- tem residuo, apaga os demais sem tocar cargo nem subsistema, cria
-- indice unico por pessoa e faz ficha, solicitacao aprovada, painel
-- de nucleos e nomeacao de lideranca trocarem o vinculo inteiro.
-- Trocar quem e a unica lideranca do nucleo atual e recusado ate
-- nomear a proxima lideranca, para nenhum nucleo ficar sem lider.
--
-- Aditiva e idempotente. Aplicar antes do deploy do codigo.

-- Limpeza do residuo: principal vence; sem principal, lideranca
-- nomeada vence; depois ordem do nucleo. O vinculo mantido vira
-- principal, porque e o unico da pessoa.
do $$
begin
  perform set_config('app.governance_rpc', 'on', true);
  delete from public.nucleo_members nm
  using (
    select ranked.user_id, ranked.nucleo_id
    from (
      select nm2.user_id, nm2.nucleo_id,
        row_number() over (
          partition by nm2.user_id
          order by nm2.is_primary desc, nm2.is_leader desc,
            gn.sort_order, gn.slug
        ) as posicao
      from public.nucleo_members nm2
      join public.gestao_nucleos gn on gn.id = nm2.nucleo_id
    ) ranked
    where ranked.posicao > 1
  ) residuo
  where nm.user_id = residuo.user_id
    and nm.nucleo_id = residuo.nucleo_id;
  update public.nucleo_members
     set is_primary = true
   where not is_primary;
  perform set_config('app.governance_rpc', 'off', true);
end;
$$;

-- Trava dura: segundo vinculo de nucleo para a mesma pessoa nao
-- entra, nem por escrita direta.
create unique index if not exists nucleo_members_one_per_user
  on public.nucleo_members (user_id);

comment on table public.nucleo_members is
  'Vinculo pessoa x nucleo de Gestao (0033, 0079): uma pessoa fica '
  'em apenas um nucleo por vez, sempre principal, com lideranca '
  'marcada quando nomeada. Indice unico por pessoa. Trocar de '
  'nucleo substitui o vinculo inteiro, sem mudar cargo nem '
  'subsistema.';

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
  if exists (
    select 1
      from public.nucleo_members nm
      join public.gestao_nucleos gn on gn.id = nm.nucleo_id
     where nm.user_id = p_user
       and nm.nucleo_id <> p_nucleo_id
       and nm.is_leader
       and not exists (
         select 1 from public.nucleo_members other
          where other.nucleo_id = nm.nucleo_id
            and other.user_id <> p_user
            and other.is_leader)
  ) then
    raise exception 'A troca deixaria o núcleo atual sem liderança. Nomeie a próxima pessoa líder antes de mover esta pessoa.';
  end if;
  perform set_config('app.governance_rpc', 'on', true);
  delete from public.nucleo_members
   where user_id = p_user and nucleo_id <> p_nucleo_id;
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
  'Grava o nucleo unico da pessoa (0038, 0079): apaga qualquer outro '
  'vinculo de nucleo, mantem lideranca nomeada do mesmo nucleo e nao '
  'muda cargo nem subsistema. Uso interno das RPCs de governanca.';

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
  v_current public.nucleo_members%rowtype;
  v_current_name text;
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
  select * into v_current
  from public.nucleo_members
  where user_id = p_user_id;

  if not p_is_member then
    if not found or v_existing.nucleo_id is null then
      raise exception 'Esta pessoa não está neste núcleo.';
    end if;
    if v_existing.is_primary
       and public.governance_member_needs_primary_nucleo(p_user_id) then
      raise exception 'Esta pessoa é de Gestão e precisa de um núcleo. Defina outro núcleo antes de remover este, ou tire a pessoa de Gestão ou mude o cargo para Gerente, Capitania ou Vice-capitania.';
    end if;
    if v_existing.is_leader and not exists (
      select 1 from public.nucleo_members nm
      join public.profiles p on p.id = nm.user_id
      where nm.nucleo_id = p_nucleo_id and nm.is_leader
        and nm.user_id <> p_user_id and p.status = 'ativo') then
      select name into v_current_name
      from public.gestao_nucleos where id = p_nucleo_id;
      raise exception 'O núcleo % ficaria sem liderança. Nomeie a próxima pessoa líder antes de tirar a atual.', v_current_name;
    end if;
    delete from public.nucleo_members
    where user_id = p_user_id and nucleo_id = p_nucleo_id;
  else
    if not exists (
      select 1 from public.gestao_nucleos
      where id = p_nucleo_id and is_active) then
      raise exception 'Núcleo de Gestão inativo não pode ser o núcleo da pessoa. Selecione um dos núcleos de Gestão ativos.';
    end if;
    -- Troca de nucleo de quem lidera sozinho o atual: recusar ate
    -- nomear a proxima lideranca daquele nucleo.
    if v_current.nucleo_id is not null
       and v_current.nucleo_id <> p_nucleo_id and v_current.is_leader
       and not exists (
         select 1 from public.nucleo_members nm
         join public.profiles p on p.id = nm.user_id
         where nm.nucleo_id = v_current.nucleo_id and nm.is_leader
           and nm.user_id <> p_user_id and p.status = 'ativo') then
      select name into v_current_name
      from public.gestao_nucleos where id = v_current.nucleo_id;
      raise exception 'O núcleo % ficaria sem liderança. Nomeie a próxima pessoa líder antes de trocar esta pessoa de núcleo.', v_current_name;
    end if;
    if v_existing.nucleo_id is not null and v_existing.is_leader
       and not p_is_leader and not exists (
         select 1 from public.nucleo_members nm
         join public.profiles p on p.id = nm.user_id
         where nm.nucleo_id = p_nucleo_id and nm.is_leader
           and nm.user_id <> p_user_id and p.status = 'ativo') then
      select name into v_current_name
      from public.gestao_nucleos where id = p_nucleo_id;
      raise exception 'O núcleo % ficaria sem liderança. Nomeie a próxima pessoa líder antes de tirar a atual.', v_current_name;
    end if;
    perform set_config('app.governance_rpc', 'on', true);
    delete from public.nucleo_members
     where user_id = p_user_id and nucleo_id <> p_nucleo_id;
    insert into public.nucleo_members
      (user_id, nucleo_id, is_primary, is_leader)
    values (p_user_id, p_nucleo_id, true, p_is_leader)
    on conflict (user_id, nucleo_id) do update
      set is_primary = true,
          is_leader = excluded.is_leader;
    perform set_config('app.governance_rpc', 'off', true);
  end if;

  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (auth.uid(), 'nucleo_members', p_user_id::text, 'set_nucleo_member',
    jsonb_build_object('nucleo_id', p_nucleo_id, 'is_member', p_is_member,
      'is_primary', true, 'is_leader', p_is_leader));
end;
$$;

revoke execute on function public.set_nucleo_member(
  uuid, uuid, boolean, boolean, boolean) from public, anon;
grant execute on function public.set_nucleo_member(
  uuid, uuid, boolean, boolean, boolean) to authenticated;

comment on function public.set_nucleo_member(uuid, uuid, boolean, boolean, boolean) is
  'Vinculo de nucleo (0038, 0079): um nucleo por pessoa. Vincular a '
  'outro nucleo troca o vinculo inteiro; unica lideranca do nucleo '
  'atual bloqueia a troca ate nomear a proxima. Auditado.';

create or replace function public.set_nucleo_leader(
  p_nucleo_id uuid,
  p_user_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current public.nucleo_members%rowtype;
  v_current_name text;
begin
  if auth.uid() is null or not public.actor_can_manage_nucleos() then
    raise exception 'Liderança de núcleo só é nomeada por Capitania, Vice-capitania ou Gerente de Gestão.';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Você não pode se nomear líder de núcleo. Peça a Capitania, à Vice-capitania ou ao Gerente de Gestão.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));
  if not exists (
    select 1 from public.gestao_nucleos
    where id = p_nucleo_id and is_active) then
    raise exception 'Núcleo de Gestão ativo não encontrado.';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = p_user_id and status = 'ativo') then
    raise exception 'Nomeie uma pessoa ativa da equipe para liderar o núcleo.';
  end if;

  select * into v_current
  from public.nucleo_members
  where user_id = p_user_id;
  if v_current.nucleo_id is not null
     and v_current.nucleo_id <> p_nucleo_id and v_current.is_leader
     and not exists (
       select 1 from public.nucleo_members nm
       join public.profiles p on p.id = nm.user_id
       where nm.nucleo_id = v_current.nucleo_id and nm.is_leader
         and nm.user_id <> p_user_id and p.status = 'ativo') then
    select name into v_current_name
    from public.gestao_nucleos where id = v_current.nucleo_id;
    raise exception 'O núcleo % ficaria sem liderança. Nomeie a próxima pessoa líder antes de mover esta pessoa.', v_current_name;
  end if;

  -- Nomear lideranca move a pessoa para este nucleo, o unico dela.
  -- A lideranca anterior deste nucleo sai do papel e continua nele.
  perform set_config('app.governance_rpc', 'on', true);
  delete from public.nucleo_members
   where user_id = p_user_id and nucleo_id <> p_nucleo_id;
  insert into public.nucleo_members
    (user_id, nucleo_id, is_primary, is_leader)
  values (p_user_id, p_nucleo_id, true, true)
  on conflict (user_id, nucleo_id) do update
    set is_primary = true, is_leader = true;
  update public.nucleo_members
     set is_leader = false
   where nucleo_id = p_nucleo_id and is_leader and user_id <> p_user_id;
  perform set_config('app.governance_rpc', 'off', true);

  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (auth.uid(), 'nucleo_members', p_user_id::text, 'set_nucleo_leader',
    jsonb_build_object('nucleo_id', p_nucleo_id));
end;
$$;

revoke execute on function public.set_nucleo_leader(uuid, uuid)
  from public, anon;
grant execute on function public.set_nucleo_leader(uuid, uuid)
  to authenticated;

comment on function public.set_nucleo_leader(uuid, uuid) is
  'Lideranca de nucleo (0034, 0079): nomear move a pessoa para este '
  'nucleo, o unico dela, como principal e lideranca. Unica lideranca '
  'de outro nucleo bloqueia ate nomear a proxima. Auditado.';

-- NAAB na mesma regra: o vinculo de RH e o unico da pessoa e sempre
-- principal, entao lideranca nomeada secundaria nao existe mais.
create or replace function public.naab_is_rh_leader(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo'
      and not exists (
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
          and gn.slug = 'recursos-humanos'
          and gn.is_active
          and nm.is_primary
          and (
            nm.is_leader
            or exists (
              select 1
              from public.user_roles ur
              join public.roles r on r.id = ur.role_id
              where ur.user_id = p.id
                and r.slug = 'lider_subsistema'
            )
          )
      )
    from public.profiles p
    where p.id = p_user
  ), false);
$$;

revoke execute on function public.naab_is_rh_leader(uuid)
  from public, anon;
grant execute on function public.naab_is_rh_leader(uuid)
  to authenticated, service_role;

comment on function public.naab_is_rh_leader(uuid) is
  'Lideranca atual de Recursos Humanos (0055, 0076, 0079): pessoa '
  'ativa, nao trainee, cujo unico nucleo e Recursos Humanos, com '
  'lideranca nomeada ou cargo Lider. Outro cargo e selo nao entram.';
