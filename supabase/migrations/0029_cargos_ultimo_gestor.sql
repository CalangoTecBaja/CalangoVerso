-- Calangoverso: 0029, cargos com hierarquia e último gestor, aprovação
-- refeita, arquivamento protegido e temporada atual transacional
-- (2026-12-25). Aditiva e idempotente: create or replace, drop trigger
-- if exists e revokes repetíveis. Não apaga dado.
--
-- Fecha a mesma classe do defeito de auto-remoção de cargos já corrigido
-- no cliente (diffAssignment), agora no servidor, onde a RLS sozinha
-- não enxerga o estado resultante:
-- 1. assign_member_roles_subsystems: cargos/subsistemas/principal numa
--    transação só, por diferença, com hierarquia (administrador só por
--    administrador ativo; capitania só por capitania/administrador
--    ativo), sem autoelevação e sem deixar a equipe sem ativo com
--    members.manage, sem administrador ativo ou sem capitania ativa,
--    nem membro ativo sem nenhum cargo.
-- 2. Trigger em profiles: ativo para arquivado/pendente recusado se
--    deixar a equipe sem gestor/administrador/capitania ativos. Vale
--    para auto-desativação e arquivamento por terceiro.
-- 3. approve_registration refeita: trava a linha pendente, recusa se já
--    existe perfil para o id e aplica a mesma hierarquia de cargo.
-- 4. set_current_season: desmarca e marca na mesma transação
--    (admin.access), sem janela com zero ou duas temporadas atuais.
-- 5. Estrutura protegida: sem delete de authenticated/anon em roles,
--    permissions, role_permissions e profiles; a matriz de cargos é
--    leitura na interface (Administração) e membro não é excluído pela
--    aplicação (arquiva). Insert/update da matriz também saem de
--    authenticated/anon: nenhum fluxo legítimo escreve nela, e mexer
--    em role_permissions por API poderia zerar members.manage.
--    Escrita direta em user_roles/subsystem_members também sai de
--    authenticated/anon (só as RPCs acima escrevem, senão a
--    hierarquia seria só da interface) e seasons só troca a atual
--    pela RPC. Migrations e SQL Editor rodam como dono do banco e
--    não são afetados; service_role também não.

-- ---------------------------------------------------------------------------
-- Helpers internos (sem execute para authenticated/anon/public: só as
-- funções security definer abaixo, que rodam como dono, os chamam)
-- ---------------------------------------------------------------------------

-- Ator da sessão tem algum dos cargos, com perfil ativo?
create or replace function public.governance_actor_has_role(p_slugs text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo' and exists (
      select 1
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      where ur.user_id = p.id and r.slug = any (p_slugs)
    )
    from public.profiles p
    where p.id = auth.uid()
  ), false);
$$;

-- Quantos perfis ativos sustentam cada função de governança hoje.
create or replace function public.governance_counts()
returns table (managers bigint, administradores bigint, capitanias bigint)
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
       join public.roles r on r.id = ur.role_id
      where p.status = 'ativo' and r.slug = 'administrador'),
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.roles r on r.id = ur.role_id
      where p.status = 'ativo' and r.slug = 'capitania');
$$;

revoke execute on function public.governance_actor_has_role(text[])
  from public, anon, authenticated;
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
  v_current_roles text[];
  v_next_roles text[];
  v_added_roles text[];
  v_removed_roles text[];
  v_current_subs uuid[];
  v_next_subs uuid[];
  v_added_subs uuid[];
  v_removed_subs uuid[];
  v_before record;
  v_post_managers bigint;
  v_post_admins bigint;
  v_post_capitanias bigint;
begin
  if v_actor is null or not public.has_permission('members.manage') then
    raise exception 'Sem permissão para alterar cargos e subsistemas.';
  end if;
  if p_member_id is null then
    raise exception 'Membro não informado.';
  end if;

  -- Trava o perfil e serializa mudanças de governança: duas trocas
  -- simultâneas removendo os dois últimos gestores não passam juntas,
  -- porque a segunda só relê as contagens depois da primeira.
  select * into v_profile
  from public.profiles
  where id = p_member_id
  for update;
  if not found then
    raise exception 'Perfil do membro não encontrado. Cargo e subsistema só são definidos depois da aprovação do cadastro.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));

  -- Estado desejado validado contra o banco, sem duplicata.
  if exists (
    select 1 from unnest(coalesce(p_role_slugs, '{}'::text[])) as slug
    where slug is null or slug not in (select slug from public.roles)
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
    from unnest(coalesce(p_role_slugs, '{}'::text[])) as slug;
  select coalesce(array_agg(distinct sid), '{}'::uuid[])
    into v_next_subs
    from unnest(coalesce(p_subsystem_ids, '{}'::uuid[])) as sid;
  if p_primary_subsystem_id is not null
     and not (p_primary_subsystem_id = any (v_next_subs)) then
    raise exception 'O subsistema principal precisa estar entre os subsistemas selecionados.';
  end if;

  -- Estado atual relido dentro da transação, já com as travas.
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
  select coalesce(array_agg(sid), '{}'::uuid[]) into v_added_subs
    from unnest(v_next_subs) as sid
   where sid <> all (v_current_subs);
  select coalesce(array_agg(sid), '{}'::uuid[]) into v_removed_subs
    from unnest(v_current_subs) as sid
   where sid <> all (v_next_subs);

  -- Hierarquia: ninguém se eleva; administrador e capitania só mudam
  -- pelas mãos de quem já sustenta o cargo.
  if p_member_id = v_actor and cardinality(v_added_roles) > 0 then
    raise exception 'Você não pode adicionar cargos a si mesmo. Peça a outra pessoa com permissão de gerenciar membros.';
  end if;
  if ('administrador' = any (v_added_roles)
      or 'administrador' = any (v_removed_roles))
     and not public.governance_actor_has_role(array['administrador']) then
    raise exception 'Cargo Administrador só pode ser concedido ou removido por quem já é administrador ativo.';
  end if;
  if ('capitania' = any (v_added_roles)
      or 'capitania' = any (v_removed_roles))
     and not public.governance_actor_has_role(
           array['capitania', 'administrador']) then
    raise exception 'Cargo Capitania só pode ser concedido ou removido por quem já é capitania ou administrador ativo.';
  end if;

  if v_profile.status = 'ativo' and cardinality(v_next_roles) = 0 then
    raise exception 'Membro ativo precisa de ao menos um cargo. Selecione um cargo ou arquive o cadastro.';
  end if;

  -- Último gestor: estado resultante calculado antes de gravar. Só
  -- recusa quando a troca derruba uma função que hoje existe.
  select * into v_before from public.governance_counts();
  v_post_managers := v_before.managers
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
           and perm.slug = 'members.manage') then 1 else 0 end);
  v_post_admins := v_before.administradores
    - (case when v_profile.status = 'ativo'
              and 'administrador' = any (v_current_roles) then 1 else 0 end)
    + (case when v_profile.status = 'ativo'
              and 'administrador' = any (v_next_roles) then 1 else 0 end);
  v_post_capitanias := v_before.capitanias
    - (case when v_profile.status = 'ativo'
              and 'capitania' = any (v_current_roles) then 1 else 0 end)
    + (case when v_profile.status = 'ativo'
              and 'capitania' = any (v_next_roles) then 1 else 0 end);
  if v_before.managers > 0 and v_post_managers = 0 then
    raise exception 'A equipe ficaria sem ninguém com permissão de gerenciar membros. Atribua um cargo de gestão a outra pessoa ativa antes.';
  end if;
  if v_before.administradores > 0 and v_post_admins = 0 then
    raise exception 'A equipe ficaria sem administrador ativo. Atribua o cargo Administrador a outra pessoa ativa antes.';
  end if;
  if v_before.capitanias > 0 and v_post_capitanias = 0 then
    raise exception 'A equipe ficaria sem capitania ativa. Atribua o cargo Capitania a outra pessoa ativa antes.';
  end if;

  -- Grava por diferença: insere o que entrou antes de remover o que
  -- saiu, tudo na mesma transação. Sem mudança, nada é tocado.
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

  -- Principal: desmarca o antigo antes de marcar o novo (índice único
  -- parcial de um principal por pessoa) e sincroniza o perfil.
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
end;
$$;

revoke execute on function public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid) from public, anon;
grant execute on function public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid) to authenticated;

comment on function public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid) is
  'Cargos/subsistemas/principal de um membro (0029): transacional, por '
  'diferença, exige members.manage, hierarquia de administrador e '
  'capitania, sem autoelevação e sem zerar gestor/administrador/'
  'capitania ativos nem deixar membro ativo sem cargo.';

-- ---------------------------------------------------------------------------
-- 2. Arquivamento: ativo para fora não zera a governança
-- ---------------------------------------------------------------------------
create or replace function public.guard_last_governance_on_archive()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_others record;
  v_was_manager boolean;
begin
  if old.status <> 'ativo' or new.status = 'ativo' then
    return new;
  end if;
  -- auth.uid() nulo = SQL Editor/service role (dono do banco), como nas
  -- guardas da 0012/0018. Sessão de usuário, própria ou de terceiro,
  -- passa pela trava.
  if auth.uid() is null then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));

  select
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.role_permissions rp on rp.role_id = ur.role_id
       join public.permissions perm on perm.id = rp.permission_id
      where p.status = 'ativo' and p.id <> old.id
        and perm.slug = 'members.manage') as managers,
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.roles r on r.id = ur.role_id
      where p.status = 'ativo' and p.id <> old.id
        and r.slug = 'administrador') as administradores,
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.roles r on r.id = ur.role_id
      where p.status = 'ativo' and p.id <> old.id
        and r.slug = 'capitania') as capitanias
  into v_others;

  select exists (
    select 1
    from public.user_roles ur
    join public.role_permissions rp on rp.role_id = ur.role_id
    join public.permissions perm on perm.id = rp.permission_id
    where ur.user_id = old.id and perm.slug = 'members.manage'
  ) into v_was_manager;

  if v_was_manager and v_others.managers = 0 then
    raise exception 'A equipe ficaria sem ninguém com permissão de gerenciar membros. Atribua um cargo de gestão a outra pessoa ativa antes de arquivar.';
  end if;
  if exists (
       select 1 from public.user_roles ur
       join public.roles r on r.id = ur.role_id
       where ur.user_id = old.id and r.slug = 'administrador')
     and v_others.administradores = 0 then
    raise exception 'A equipe ficaria sem administrador ativo. Atribua o cargo Administrador a outra pessoa ativa antes de arquivar.';
  end if;
  if exists (
       select 1 from public.user_roles ur
       join public.roles r on r.id = ur.role_id
       where ur.user_id = old.id and r.slug = 'capitania')
     and v_others.capitanias = 0 then
    raise exception 'A equipe ficaria sem capitania ativa. Atribua o cargo Capitania a outra pessoa ativa antes de arquivar.';
  end if;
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
-- 3. Aprovação refeita: trava, sem perfil duplicado, com hierarquia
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
begin
  if auth.uid() is null or not public.has_permission('members.manage') then
    raise exception 'Sem permissão para aprovar cadastros.';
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

  select id into v_role_id from public.roles where slug = p_role_slug;
  if v_role_id is null then
    raise exception 'Cargo inválido: %', p_role_slug;
  end if;
  if p_role_slug = 'administrador'
     and not public.governance_actor_has_role(array['administrador']) then
    raise exception 'Cargo Administrador só pode ser concedido por quem já é administrador ativo.';
  end if;
  if p_role_slug = 'capitania'
     and not public.governance_actor_has_role(
           array['capitania', 'administrador']) then
    raise exception 'Cargo Capitania só pode ser concedido por quem já é capitania ou administrador ativo.';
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
end;
$$;

revoke execute on function public.approve_registration(uuid, text, uuid)
  from public, anon;
grant execute on function public.approve_registration(uuid, text, uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Temporada atual transacional
-- ---------------------------------------------------------------------------
create or replace function public.set_current_season(p_season_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.has_permission('admin.access') then
    raise exception 'Sem permissão para definir a temporada atual.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:temporada-atual'));
  perform 1 from public.seasons where id = p_season_id for update;
  if not found then
    raise exception 'Temporada não encontrada.';
  end if;
  update public.seasons
     set is_current = false
   where is_current and id <> p_season_id;
  update public.seasons
     set is_current = true
   where id = p_season_id and not is_current;
end;
$$;

revoke execute on function public.set_current_season(uuid)
  from public, anon;
grant execute on function public.set_current_season(uuid) to authenticated;

comment on function public.set_current_season(uuid) is
  'Temporada atual (0029): exige admin.access e troca is_current numa '
  'transação só, sem janela com zero ou duas temporadas atuais.';

-- ---------------------------------------------------------------------------
-- 5. Estrutura: matriz e perfis sem exclusão pela API
-- ---------------------------------------------------------------------------
-- Conferido no cliente: ninguém apaga roles/permissions/
-- role_permissions (a matriz em Administração é leitura) nem profiles
-- (membro é arquivado, com histórico preservado). Revogar não quebra
-- fluxo legítimo; migrations/SQL Editor/service_role seguem donos.
revoke insert, update, delete on public.roles
  from authenticated, anon;
revoke insert, update, delete on public.permissions
  from authenticated, anon;
revoke insert, update, delete on public.role_permissions
  from authenticated, anon;
revoke delete on public.profiles from authenticated, anon;
drop policy if exists profiles_delete on public.profiles;

-- Escrita direta em cargos/subsistemas furaria a hierarquia da RPC:
-- quem gerencia membros poderia inserir administrador direto na API.
-- Sem fluxo legítimo de escrita direta no cliente (assignRoles e a
-- aprovação chamam RPC), insert/update/delete saem de authenticated/
-- anon e a escrita fica só nas RPCs security definer acima. Leitura
-- continua, para o diretório montar cargos e subsistemas.
revoke insert, update, delete on public.user_roles
  from authenticated, anon;
revoke insert, update, delete on public.subsystem_members
  from authenticated, anon;

-- Temporada: criar continua pela interface (insert com admin.access
-- na RLS), mas trocar a atual é só pela RPC transacional e excluir
-- temporada não tem fluxo na interface.
revoke update, delete on public.seasons from authenticated, anon;
