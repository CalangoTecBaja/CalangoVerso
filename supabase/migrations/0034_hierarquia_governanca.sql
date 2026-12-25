-- Calangoverso: 0034, governança da hierarquia H1+H2 (2026-12-25).
-- Estende a 0029 com as regras aprovadas da proposta de hierarquia.
-- Aplicar depois da 0033, nesta ordem, antes do deploy do código novo.
--
-- Quem concede cada cargo (conceder e remover, mesma autoridade):
--   Capitania, Vice-capitania, Orientador -> só a Capitania
--   Gerente, Membro, Trainee              -> Capitania ou Vice
--   Líder                                 -> Capitania, Vice ou Gerente
--                                            do subsistema (subsistema
--                                            comum entre gerente e pessoa)
--   Selo de Administrador                 -> outro administrador aprova;
--                                            pessoa designada não pode
--                                            ser trainee nem o próprio ator
--   Líder de núcleo de Gestão             -> Capitania, Vice ou Gerente
--                                            de Gestão
--   Função Piloto                         -> Capitania ou Vice
-- Ninguém adiciona cargo a si mesmo, ninguém se autoaprova na fila e
-- ninguém se nomeia líder de núcleo nem concede selo/piloto a si.
--
-- Últimos protegidos (recusa no banco, nomeie o próximo antes):
-- última Capitania, última Vice depois de ocupada, último ativo com
-- members.approve/manage, último administrador (selo), gerente de
-- subsistema ativo que já teve um e líder de núcleo que já teve um.
-- Selo cai se a pessoa virar trainee ou for arquivada, auditado; se
-- for o último selo, a troca/arquivamento é recusado antes.
--
-- RPCs transacionais e auditadas: assign_member_roles_subsystems
-- (refeita), approve_registration/reject_registration (members.approve),
-- grant_system_admin, revoke_system_admin, set_member_pilot,
-- set_nucleo_member e set_nucleo_leader. Escrita direta em
-- system_admins/nucleo_members/profiles.is_pilot continua possível só
-- pelos caminhos estreitos da 0033 (policy + trigger de governança +
-- auditoria), para a interface atual não quebrar; as RPCs são o
-- caminho preferido e registram a ação em audit_logs.
--
-- Slug de interface: a interface canoniza o Líder como
-- 'lider-subsistema' (hífen) e a Vice pode chegar como
-- 'vice_capitania'; as RPCs aceitam os aliases e gravam o slug do
-- banco (lider_subsistema, vice-capitania).

-- ---------------------------------------------------------------------------
-- Helpers internos (sem execute para authenticated/anon/public)
-- ---------------------------------------------------------------------------

create or replace function public.governance_normalize_role_slug(
  p_slug text
)
returns text
language sql
immutable
as $$
  select case lower(btrim(coalesce(p_slug, '')))
    when 'lider-subsistema' then 'lider_subsistema'
    when 'lider' then 'lider_subsistema'
    when 'vice_capitania' then 'vice-capitania'
    else lower(btrim(coalesce(p_slug, '')))
  end;
$$;

revoke execute on function public.governance_normalize_role_slug(text)
  from public, anon, authenticated;

-- O ator da sessão pode conceder/remover este cargo? (Gerente concedendo
-- Líder passa aqui; o subsistema comum é conferido na RPC de cargos.)
create or replace function public.governance_actor_can_grant(p_slug text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case public.governance_normalize_role_slug(p_slug)
    when 'capitania' then
      public.governance_actor_has_role(array['capitania'])
    when 'vice-capitania' then
      public.governance_actor_has_role(array['capitania'])
    when 'orientador' then
      public.governance_actor_has_role(array['capitania'])
    when 'lider_subsistema' then
      public.governance_actor_has_role(
        array['capitania', 'vice-capitania', 'gerente'])
    when 'gerente' then
      public.governance_actor_has_role(array['capitania', 'vice-capitania'])
    when 'membro' then
      public.governance_actor_has_role(array['capitania', 'vice-capitania'])
    when 'trainee' then
      public.governance_actor_has_role(array['capitania', 'vice-capitania'])
    else false
  end;
$$;

revoke execute on function public.governance_actor_can_grant(text)
  from public, anon, authenticated;

-- Contagens de governança (assinatura nova: a da 0029 sai).
drop function if exists public.governance_counts();
create function public.governance_counts()
returns table (
  managers bigint,
  approvers bigint,
  administradores bigint,
  capitanias bigint,
  vices bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.role_permissions rp on rp.role_id = ur.role_id
       join public.permissions perm on perm.id = rp.permission_id
      where p.status = 'ativo' and perm.slug = 'members.manage'),
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.role_permissions rp on rp.role_id = ur.role_id
       join public.permissions perm on perm.id = rp.permission_id
      where p.status = 'ativo' and perm.slug = 'members.approve'),
    (select count(*)
       from public.system_admins sa
       join public.profiles p on p.id = sa.user_id
      where p.status = 'ativo'
        and not exists (
          select 1 from public.user_roles ur
          join public.roles r on r.id = ur.role_id
          where ur.user_id = sa.user_id and r.slug = 'trainee')),
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.roles r on r.id = ur.role_id
      where p.status = 'ativo' and r.slug = 'capitania'),
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.roles r on r.id = ur.role_id
      where p.status = 'ativo' and r.slug = 'vice-capitania');
$$;

revoke execute on function public.governance_counts()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. Cargos/subsistemas de um membro, transacional e por diferença
-- ---------------------------------------------------------------------------
create or replace function public.assign_member_roles_subsystems(
  p_member_id uuid,
  p_role_slugs text[],
  p_subsystem_ids uuid[],
  p_primary_subsystem_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_actor_is_command boolean;
  v_actor_is_gerente boolean;
  v_current_roles text[];
  v_next_roles text[];
  v_added_roles text[];
  v_removed_roles text[];
  v_changed_roles text[];
  v_current_subs uuid[];
  v_next_subs uuid[];
  v_added_subs uuid[];
  v_removed_subs uuid[];
  v_before record;
  v_post record;
  v_slug text;
  v_sub uuid;
  v_has_seal boolean;
  v_seal_falls boolean;
begin
  if v_actor is null then
    raise exception 'Sessão necessária.';
  end if;
  v_actor_is_command := public.has_permission('members.approve');
  v_actor_is_gerente :=
    public.governance_actor_has_role(array['gerente']);
  if not v_actor_is_command and not v_actor_is_gerente then
    raise exception 'Sem permissão para alterar cargos. Aprovação e concessão de cargo são de Capitania e Vice-capitania; Gerente só concede Líder do subsistema dele.';
  end if;
  if p_member_id is null then
    raise exception 'Membro não informado.';
  end if;

  select * into v_profile
  from public.profiles
  where id = p_member_id
  for update;
  if not found then
    raise exception 'Perfil do membro não encontrado. Cargo e subsistema só são definidos depois da aprovação do cadastro.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));

  -- Estado desejado validado contra o banco, com alias de interface
  -- canonizado e sem duplicata.
  if exists (
    select 1
    from unnest(coalesce(p_role_slugs, '{}'::text[])) as raw
    where raw is null
       or public.governance_normalize_role_slug(raw)
          not in (select slug from public.roles)
  ) then
    raise exception 'Cargo inválido na lista enviada.';
  end if;
  if exists (
    select 1 from unnest(coalesce(p_subsystem_ids, '{}'::uuid[])) as sid
    where sid is null or sid not in (select id from public.subsystems)
  ) then
    raise exception 'Subsistema inválido na lista enviada.';
  end if;
  select coalesce(array_agg(distinct slug), '{}'::text[])
    into v_next_roles
    from (
      select public.governance_normalize_role_slug(raw) as slug
      from unnest(coalesce(p_role_slugs, '{}'::text[])) as raw
    ) normalized;
  select coalesce(array_agg(distinct sid), '{}'::uuid[])
    into v_next_subs
    from unnest(coalesce(p_subsystem_ids, '{}'::uuid[])) as sid;
  if p_primary_subsystem_id is not null
     and not (p_primary_subsystem_id = any (v_next_subs)) then
    raise exception 'O subsistema principal precisa estar entre os subsistemas selecionados.';
  end if;

  select coalesce(array_agg(r.slug), '{}'::text[])
    into v_current_roles
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
   where ur.user_id = p_member_id;
  select coalesce(array_agg(sm.subsystem_id), '{}'::uuid[])
    into v_current_subs
    from public.subsystem_members sm
   where sm.user_id = p_member_id;

  select coalesce(array_agg(slug), '{}'::text[]) into v_added_roles
    from unnest(v_next_roles) as slug
   where slug <> all (v_current_roles);
  select coalesce(array_agg(slug), '{}'::text[]) into v_removed_roles
    from unnest(v_current_roles) as slug
   where slug <> all (v_next_roles);
  v_changed_roles := v_added_roles || v_removed_roles;
  select coalesce(array_agg(sid), '{}'::uuid[]) into v_added_subs
    from unnest(v_next_subs) as sid
   where sid <> all (v_current_subs);
  select coalesce(array_agg(sid), '{}'::uuid[]) into v_removed_subs
    from unnest(v_current_subs) as sid
   where sid <> all (v_next_subs);

  -- Ninguém se eleva.
  if p_member_id = v_actor and cardinality(v_added_roles) > 0 then
    raise exception 'Você não pode adicionar cargos a si mesmo. Peça a Capitania ou à Vice-capitania.';
  end if;

  if not v_actor_is_command then
    -- Gerente sem comando: só Líder, de outra pessoa, do subsistema
    -- dele, sem mexer em subsistema nem principal.
    if cardinality(v_changed_roles) = 0
       and cardinality(v_added_subs) = 0
       and cardinality(v_removed_subs) = 0
       and p_primary_subsystem_id is not distinct from
           v_profile.primary_subsystem_id then
      return; -- nada a fazer
    end if;
    if exists (
      select 1 from unnest(v_changed_roles) as slug
      where slug <> 'lider_subsistema') then
      raise exception 'Gerente só concede ou remove o cargo Líder. Os demais cargos são decisão de Capitania e Vice-capitania.';
    end if;
    if cardinality(v_added_subs) > 0 or cardinality(v_removed_subs) > 0 then
      raise exception 'Gerente não altera subsistemas nesta operação. Peça a Capitania ou à Vice-capitania.';
    end if;
    -- Principal é preservado como está: a interface manda o primeiro
    -- subsistema como principal padrão e isso não pode travar a
    -- concessão de Líder nem trocar o principal pelas mãos do Gerente.
    p_primary_subsystem_id := v_profile.primary_subsystem_id;
    if p_member_id = v_actor then
      raise exception 'Você não pode alterar o próprio cargo de Líder. Peça a Capitania ou à Vice-capitania.';
    end if;
    if not exists (
      select 1
      from public.subsystem_members actor_sm
      join public.subsystem_members target_sm
        on target_sm.subsystem_id = actor_sm.subsystem_id
      where actor_sm.user_id = v_actor
        and target_sm.user_id = p_member_id) then
      raise exception 'Gerente só concede ou remove Líder dentro do próprio subsistema.';
    end if;
  end if;

  -- Autoridade por cargo alterado (conceder e remover).
  foreach v_slug in array v_changed_roles loop
    if not public.governance_actor_can_grant(v_slug) then
      raise exception 'Cargo % só pode ser concedido ou removido por quem tem autoridade sobre ele na hierarquia.',
        (select label from public.roles where slug = v_slug);
    end if;
  end loop;

  if v_profile.status = 'ativo' and cardinality(v_next_roles) = 0 then
    raise exception 'Membro ativo precisa de ao menos um cargo. Selecione um cargo ou arquive o cadastro.';
  end if;

  -- Trainee não lidera núcleo: remover a liderança antes (nomeando o
  -- próximo líder se for o único).
  if 'trainee' = any (v_next_roles)
     and not ('trainee' = any (v_current_roles))
     and exists (
       select 1 from public.nucleo_members nm
       where nm.user_id = p_member_id and nm.is_leader) then
    raise exception 'Esta pessoa lidera um núcleo de Gestão. Nomeie a próxima liderança do núcleo antes de torná-la trainee.';
  end if;

  -- Últimos protegidos: estado resultante calculado antes de gravar.
  -- Só recusa quando a troca derruba uma função que hoje existe.
  select * into v_before from public.governance_counts();
  v_has_seal := exists (
    select 1 from public.system_admins where user_id = p_member_id);
  v_seal_falls := v_has_seal and 'trainee' = any (v_next_roles);
  select
    v_before.capitanias
      - (case when v_profile.status = 'ativo'
                and 'capitania' = any (v_current_roles) then 1 else 0 end)
      + (case when v_profile.status = 'ativo'
                and 'capitania' = any (v_next_roles) then 1 else 0 end)
      as capitanias,
    v_before.vices
      - (case when v_profile.status = 'ativo'
                and 'vice-capitania' = any (v_current_roles) then 1 else 0 end)
      + (case when v_profile.status = 'ativo'
                and 'vice-capitania' = any (v_next_roles) then 1 else 0 end)
      as vices,
    v_before.approvers
      - (case when v_profile.status = 'ativo' and exists (
           select 1 from public.roles r
           join public.role_permissions rp on rp.role_id = r.id
           join public.permissions perm on perm.id = rp.permission_id
           where r.slug = any (v_current_roles)
             and perm.slug = 'members.approve') then 1 else 0 end)
      + (case when v_profile.status = 'ativo' and exists (
           select 1 from public.roles r
           join public.role_permissions rp on rp.role_id = r.id
           join public.permissions perm on perm.id = rp.permission_id
           where r.slug = any (v_next_roles)
             and perm.slug = 'members.approve') then 1 else 0 end)
      as approvers,
    v_before.managers
      - (case when v_profile.status = 'ativo' and exists (
           select 1 from public.roles r
           join public.role_permissions rp on rp.role_id = r.id
           join public.permissions perm on perm.id = rp.permission_id
           where r.slug = any (v_current_roles)
             and perm.slug = 'members.manage') then 1 else 0 end)
      + (case when v_profile.status = 'ativo' and exists (
           select 1 from public.roles r
           join public.role_permissions rp on rp.role_id = r.id
           join public.permissions perm on perm.id = rp.permission_id
           where r.slug = any (v_next_roles)
             and perm.slug = 'members.manage') then 1 else 0 end)
      as managers,
    v_before.administradores
      - (case when v_seal_falls and v_profile.status = 'ativo'
                and not ('trainee' = any (v_current_roles))
              then 1 else 0 end)
      as administradores
  into v_post;

  if v_before.capitanias > 0 and v_post.capitanias = 0 then
    raise exception 'A equipe ficaria sem capitania ativa. Atribua o cargo Capitania a outra pessoa ativa antes.';
  end if;
  if v_before.vices > 0 and v_post.vices = 0 then
    raise exception 'A equipe ficaria sem vice-capitania ativa. Atribua o cargo Vice-capitania a outra pessoa ativa antes.';
  end if;
  if v_before.approvers > 0 and v_post.approvers = 0 then
    raise exception 'A equipe ficaria sem ninguém com permissão de aprovar cadastros. Atribua Capitania ou Vice-capitania a outra pessoa ativa antes.';
  end if;
  if v_before.managers > 0 and v_post.managers = 0 then
    raise exception 'A equipe ficaria sem ninguém com permissão de gerenciar membros. Atribua Capitania ou Vice-capitania a outra pessoa ativa antes.';
  end if;
  if v_before.administradores > 0 and v_post.administradores = 0 then
    raise exception 'A equipe ficaria sem administrador ativo (selo técnico). Aprove o selo de outra pessoa ativa antes.';
  end if;

  -- Gerente de subsistema ativo que já teve um: tirar o cargo ou o
  -- vínculo do último gerente ativo daquele subsistema é recusado.
  if v_profile.status = 'ativo' and 'gerente' = any (v_current_roles) then
    foreach v_sub in array v_current_subs loop
      if 'gerente' = any (v_next_roles) and v_sub = any (v_next_subs) then
        continue;
      end if;
      if exists (
        select 1 from public.subsystems s
        where s.id = v_sub and s.is_active)
         and not exists (
        select 1
        from public.subsystem_members sm
        join public.profiles p on p.id = sm.user_id
        join public.user_roles ur on ur.user_id = sm.user_id
        join public.roles r on r.id = ur.role_id
        where sm.subsystem_id = v_sub
          and sm.user_id <> p_member_id
          and p.status = 'ativo' and r.slug = 'gerente') then
        raise exception 'Um subsistema ativo ficaria sem gerente. Nomeie o próximo gerente do subsistema antes de tirar o atual.';
      end if;
    end loop;
  end if;

  -- Grava por diferença, tudo na mesma transação.
  insert into public.user_roles (user_id, role_id, granted_by)
  select p_member_id, r.id, v_actor
  from public.roles r
  where r.slug = any (v_added_roles)
  on conflict do nothing;
  delete from public.user_roles
  where user_id = p_member_id
    and role_id in (select id from public.roles
                     where slug = any (v_removed_roles));

  insert into public.subsystem_members (user_id, subsystem_id, is_primary)
  select p_member_id, sid, false
  from unnest(v_added_subs) as sid
  on conflict (user_id, subsystem_id) do nothing;
  delete from public.subsystem_members
  where user_id = p_member_id
    and subsystem_id = any (v_removed_subs);

  update public.subsystem_members
     set is_primary = false
   where user_id = p_member_id
     and is_primary
     and subsystem_id is distinct from p_primary_subsystem_id;
  if p_primary_subsystem_id is not null then
    update public.subsystem_members
       set is_primary = true
     where user_id = p_member_id
       and subsystem_id = p_primary_subsystem_id
       and not is_primary;
  end if;
  update public.profiles
     set primary_subsystem_id = p_primary_subsystem_id
   where id = p_member_id
     and primary_subsystem_id is distinct from p_primary_subsystem_id;

  -- Selo cai ao virar trainee, auditado pelos triggers da 0033. A flag
  -- marca que esta RPC já validou o último administrador acima.
  if v_seal_falls then
    perform set_config('app.governance_rpc', 'on', true);
    delete from public.system_admins where user_id = p_member_id;
    perform set_config('app.governance_rpc', 'off', true);
  end if;
end;
$$;

revoke execute on function public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid) from public, anon;
grant execute on function public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid) to authenticated;

comment on function public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid) is
  'Cargos/subsistemas/principal (0034): transacional, por diferença. '
  'Capitania/Vice por members.approve com autoridade por cargo; Gerente '
  'só Líder do próprio subsistema. Sem autoelevação, últimos '
  'protegidos (Capitania, Vice, aprovador, gestor, selo, gerente de '
  'subsistema) e selo caindo ao virar trainee.';

-- ---------------------------------------------------------------------------
-- 2. Arquivamento: ativo para fora não zera a governança e derruba o selo
-- ---------------------------------------------------------------------------
create or replace function public.guard_last_governance_on_archive()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_others record;
  v_roles text[];
  v_sub uuid;
  v_nucleo uuid;
begin
  if old.status <> 'ativo' or new.status = 'ativo' then
    return new;
  end if;
  if auth.uid() is null then
    return new; -- SQL Editor/service role, dono do banco
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));

  select coalesce(array_agg(r.slug), '{}'::text[]) into v_roles
  from public.user_roles ur
  join public.roles r on r.id = ur.role_id
  where ur.user_id = old.id;

  select
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.roles r on r.id = ur.role_id
      where p.status = 'ativo' and p.id <> old.id
        and r.slug = 'capitania') as capitanias,
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.roles r on r.id = ur.role_id
      where p.status = 'ativo' and p.id <> old.id
        and r.slug = 'vice-capitania') as vices,
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.role_permissions rp on rp.role_id = ur.role_id
       join public.permissions perm on perm.id = rp.permission_id
      where p.status = 'ativo' and p.id <> old.id
        and perm.slug = 'members.approve') as approvers,
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.role_permissions rp on rp.role_id = ur.role_id
       join public.permissions perm on perm.id = rp.permission_id
      where p.status = 'ativo' and p.id <> old.id
        and perm.slug = 'members.manage') as managers,
    (select count(*)
       from public.system_admins sa
       join public.profiles p on p.id = sa.user_id
      where sa.user_id <> old.id and p.status = 'ativo'
        and not exists (
          select 1 from public.user_roles ur
          join public.roles r on r.id = ur.role_id
          where ur.user_id = sa.user_id and r.slug = 'trainee'))
      as administradores
  into v_others;

  if 'capitania' = any (v_roles) and v_others.capitanias = 0 then
    raise exception 'A equipe ficaria sem capitania ativa. Atribua o cargo Capitania a outra pessoa ativa antes de arquivar.';
  end if;
  if 'vice-capitania' = any (v_roles) and v_others.vices = 0 then
    raise exception 'A equipe ficaria sem vice-capitania ativa. Atribua o cargo Vice-capitania a outra pessoa ativa antes de arquivar.';
  end if;
  if exists (
       select 1 from public.roles r
       join public.role_permissions rp on rp.role_id = r.id
       join public.permissions perm on perm.id = rp.permission_id
       where r.slug = any (v_roles) and perm.slug = 'members.approve')
     and v_others.approvers = 0 then
    raise exception 'A equipe ficaria sem ninguém com permissão de aprovar cadastros. Atribua Capitania ou Vice-capitania a outra pessoa ativa antes de arquivar.';
  end if;
  if exists (
       select 1 from public.roles r
       join public.role_permissions rp on rp.role_id = r.id
       join public.permissions perm on perm.id = rp.permission_id
       where r.slug = any (v_roles) and perm.slug = 'members.manage')
     and v_others.managers = 0 then
    raise exception 'A equipe ficaria sem ninguém com permissão de gerenciar membros. Atribua Capitania ou Vice-capitania a outra pessoa ativa antes de arquivar.';
  end if;
  if exists (select 1 from public.system_admins where user_id = old.id)
     and not ('trainee' = any (v_roles))
     and v_others.administradores = 0 then
    raise exception 'A equipe ficaria sem administrador ativo (selo técnico). Aprove o selo de outra pessoa ativa antes de arquivar.';
  end if;

  -- Último gerente ativo de subsistema ativo que já teve um.
  if 'gerente' = any (v_roles) then
    for v_sub in
      select sm.subsystem_id
      from public.subsystem_members sm
      join public.subsystems s on s.id = sm.subsystem_id
      where sm.user_id = old.id and s.is_active
    loop
      if not exists (
        select 1
        from public.subsystem_members sm
        join public.profiles p on p.id = sm.user_id
        join public.user_roles ur on ur.user_id = sm.user_id
        join public.roles r on r.id = ur.role_id
        where sm.subsystem_id = v_sub
          and sm.user_id <> old.id
          and p.status = 'ativo' and r.slug = 'gerente') then
        raise exception 'Um subsistema ativo ficaria sem gerente. Nomeie o próximo gerente do subsistema antes de arquivar o atual.';
      end if;
    end loop;
  end if;

  -- Último líder ativo de núcleo ativo que já teve um.
  for v_nucleo in
    select nm.nucleo_id
    from public.nucleo_members nm
    join public.gestao_nucleos gn on gn.id = nm.nucleo_id
    where nm.user_id = old.id and nm.is_leader and gn.is_active
  loop
    if not exists (
      select 1
      from public.nucleo_members nm
      join public.profiles p on p.id = nm.user_id
      where nm.nucleo_id = v_nucleo and nm.is_leader
        and nm.user_id <> old.id and p.status = 'ativo') then
      raise exception 'Um núcleo de Gestão ficaria sem líder. Nomeie a próxima liderança do núcleo antes de arquivar a atual.';
    end if;
  end loop;

  -- Selo cai ao arquivar, auditado pelos triggers da 0033.
  perform set_config('app.governance_rpc', 'on', true);
  delete from public.system_admins where user_id = old.id;
  perform set_config('app.governance_rpc', 'off', true);
  return new;
end;
$$;

revoke execute on function public.guard_last_governance_on_archive()
  from public, anon, authenticated;

drop trigger if exists profiles_last_governance_guard on public.profiles;
create trigger profiles_last_governance_guard
  before update of status on public.profiles
  for each row execute function public.guard_last_governance_on_archive();

-- ---------------------------------------------------------------------------
-- 3. Aprovação e recusa de cadastro: members.approve, autoridade por
--    cargo concedido, sem autoaprovação
-- ---------------------------------------------------------------------------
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
  v_slug text := public.governance_normalize_role_slug(p_role_slug);
begin
  if auth.uid() is null or not public.has_permission('members.approve') then
    raise exception 'Sem permissão para aprovar cadastros. Aprovação é poder da Capitania e da Vice-capitania; o selo de Administrador não aprova cadastro.';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Ninguém aprova o próprio cadastro. Peça a Capitania ou à Vice-capitania.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));

  select * into v_pending
  from public.pending_registrations
  where id = p_user_id
  for update;
  if not found then
    raise exception 'Cadastro pendente não encontrado.';
  end if;
  if exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'Já existe perfil para este cadastro. A aprovação não reativa nem sobrescreve perfil existente.';
  end if;

  select id into v_role_id from public.roles where slug = v_slug;
  if v_role_id is null then
    raise exception 'Cargo inválido: %', p_role_slug;
  end if;
  if not public.governance_actor_can_grant(v_slug) then
    raise exception 'Cargo % só pode ser concedido por quem tem autoridade sobre ele na hierarquia.',
      (select label from public.roles where slug = v_slug);
  end if;
  if p_subsystem_id is not null
     and not exists (select 1 from public.subsystems
                      where id = p_subsystem_id) then
    raise exception 'Subsistema inválido.';
  end if;

  insert into public.profiles (id, full_name, email, status, primary_subsystem_id)
  values (v_pending.id, v_pending.full_name, v_pending.email, 'ativo',
          p_subsystem_id);

  insert into public.user_roles (user_id, role_id, granted_by)
  values (p_user_id, v_role_id, auth.uid());

  if p_subsystem_id is not null then
    insert into public.subsystem_members (user_id, subsystem_id, is_primary)
    values (p_user_id, p_subsystem_id, true);
  end if;

  delete from public.pending_registrations where id = p_user_id;

  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (auth.uid(), 'pending_registrations', p_user_id::text,
    'approve_registration',
    jsonb_build_object('role', v_slug, 'subsystem_id', p_subsystem_id));
end;
$$;

revoke execute on function public.approve_registration(uuid, text, uuid)
  from public, anon;
grant execute on function public.approve_registration(uuid, text, uuid)
  to authenticated;

comment on function public.approve_registration(uuid, text, uuid) is
  'Aprovação de cadastro (0034): exige members.approve (Capitania/Vice), '
  'autoridade sobre o cargo concedido, sem autoaprovação; cria perfil '
  'ativo com cargo e subsistema numa transação.';

create or replace function public.reject_registration(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.has_permission('members.approve') then
    raise exception 'Sem permissão para recusar cadastros. Recusa é poder da Capitania e da Vice-capitania.';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Ninguém recusa o próprio cadastro nesta fila.';
  end if;
  delete from public.pending_registrations where id = p_user_id;
  if not found then
    raise exception 'Cadastro pendente não encontrado.';
  end if;
  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (auth.uid(), 'pending_registrations', p_user_id::text,
    'reject_registration', null);
end;
$$;

revoke execute on function public.reject_registration(uuid)
  from public, anon;
grant execute on function public.reject_registration(uuid)
  to authenticated;

comment on function public.reject_registration(uuid) is
  'Recusa de cadastro (0034): exige members.approve (Capitania/Vice) e '
  'registra a decisão em audit_logs.';

-- ---------------------------------------------------------------------------
-- 4. Selo técnico: conceder e remover por RPC auditada
-- ---------------------------------------------------------------------------
create or replace function public.grant_system_admin(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_system_admin(auth.uid()) then
    raise exception 'Selo de Administrador só é concedido por quem já é administrador ativo.';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Ninguém concede o selo de Administrador a si mesmo: outro administrador precisa aprovar.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));
  if exists (select 1 from public.system_admins where user_id = p_user_id) then
    raise exception 'Esta pessoa já tem o selo de Administrador.';
  end if;
  -- A guarda da 0033 confere pessoa ativa e não trainee e grava
  -- granted_by/approved_by a partir do ator.
  insert into public.system_admins (user_id, granted_by, approved_by)
  values (p_user_id, auth.uid(), auth.uid());
  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (auth.uid(), 'system_admins', p_user_id::text,
    'grant_system_admin', null);
end;
$$;

revoke execute on function public.grant_system_admin(uuid)
  from public, anon;
grant execute on function public.grant_system_admin(uuid) to authenticated;

comment on function public.grant_system_admin(uuid) is
  'Concede o selo técnico (0034): outro administrador aprova, pessoa '
  'ativa e não trainee, sem autoconcessão, auditado.';

create or replace function public.revoke_system_admin(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_system_admin(auth.uid()) then
    raise exception 'Selo de Administrador só é removido por quem já é administrador ativo.';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Você não remove o próprio selo de Administrador: outro administrador faz essa troca.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));
  -- A guarda da 0033 protege o último administrador ativo.
  delete from public.system_admins where user_id = p_user_id;
  if not found then
    raise exception 'Esta pessoa não tem o selo de Administrador.';
  end if;
  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (auth.uid(), 'system_admins', p_user_id::text,
    'revoke_system_admin', null);
end;
$$;

revoke execute on function public.revoke_system_admin(uuid)
  from public, anon;
grant execute on function public.revoke_system_admin(uuid) to authenticated;

comment on function public.revoke_system_admin(uuid) is
  'Remove o selo técnico (0034): outro administrador, último '
  'administrador protegido, auditado. O cargo da pessoa não muda.';

-- ---------------------------------------------------------------------------
-- 5. Função Piloto por RPC auditada
-- ---------------------------------------------------------------------------
create or replace function public.set_member_pilot(
  p_user_id uuid,
  p_is_pilot boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.profiles%rowtype;
begin
  if auth.uid() is null
     or not public.governance_actor_has_role(
          array['capitania', 'vice-capitania']) then
    raise exception 'Função Piloto só é concedida ou removida pela Capitania ou pela Vice-capitania.';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Função Piloto não é concedida nem removida pela própria pessoa. Peça a Capitania ou à Vice-capitania.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));
  select * into v_profile from public.profiles
  where id = p_user_id for update;
  if not found then
    raise exception 'Perfil do membro não encontrado.';
  end if;
  if v_profile.status <> 'ativo' then
    raise exception 'Função Piloto só para pessoa ativa na equipe.';
  end if;
  if v_profile.is_pilot = p_is_pilot then
    raise exception '%',
      case when p_is_pilot
        then 'Esta pessoa já tem a função Piloto.'
        else 'Esta pessoa não tem a função Piloto.' end;
  end if;
  perform set_config('app.governance_rpc', 'on', true);
  update public.profiles set is_pilot = p_is_pilot where id = p_user_id;
  perform set_config('app.governance_rpc', 'off', true);
  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (auth.uid(), 'profiles', p_user_id::text, 'set_member_pilot',
    jsonb_build_object('is_pilot', p_is_pilot));
end;
$$;

revoke execute on function public.set_member_pilot(uuid, boolean)
  from public, anon;
grant execute on function public.set_member_pilot(uuid, boolean)
  to authenticated;

comment on function public.set_member_pilot(uuid, boolean) is
  'Função Piloto (0034): Capitania/Vice concede e remove, pessoa ativa, '
  'sem autoconcessão, auditado. O cargo da pessoa não muda.';

-- ---------------------------------------------------------------------------
-- 6. Núcleos de Gestão: vínculo e liderança por RPC auditada
-- ---------------------------------------------------------------------------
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

  if not p_is_member then
    -- A guarda da 0033 protege o último líder do núcleo.
    delete from public.nucleo_members
    where user_id = p_user_id and nucleo_id = p_nucleo_id;
    if not found then
      raise exception 'Esta pessoa não está neste núcleo.';
    end if;
  else
    -- Principal único: desmarca o anterior antes de marcar o novo.
    if p_is_primary then
      update public.nucleo_members
         set is_primary = false
       where user_id = p_user_id and is_primary
         and nucleo_id <> p_nucleo_id;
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
  'Vínculo de núcleo (0034): Capitania, Vice ou Gerente de Gestão; '
  'principal único, liderança com travas da 0033, auditado.';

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
  v_has_primary boolean;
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

  -- Nova liderança entra primeiro; a anterior sai depois, sem o núcleo
  -- passar por um estado sem líder. A guarda da 0033 confere trainee e
  -- pessoa ativa na escrita.
  select exists (
    select 1 from public.nucleo_members
    where user_id = p_user_id and is_primary) into v_has_primary;
  insert into public.nucleo_members
    (user_id, nucleo_id, is_primary, is_leader)
  values (p_user_id, p_nucleo_id, not v_has_primary, true)
  on conflict (user_id, nucleo_id) do update set is_leader = true;

  update public.nucleo_members
     set is_leader = false
   where nucleo_id = p_nucleo_id and is_leader and user_id <> p_user_id;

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
  'Liderança de núcleo (0034): Capitania, Vice ou Gerente de Gestão '
  'nomeia pessoa ativa, sem autonomeação; troca sem deixar o núcleo '
  'sem líder, auditado.';
