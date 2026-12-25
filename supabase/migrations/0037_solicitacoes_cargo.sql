-- Calangoverso: 0037, solicitações de mudança de cargo e edição direta
-- do administrador (2026-12-25). Aditiva e idempotente. Aplicar depois
-- da 0036. Não apaga dado e não muda a concessão direta H2.
--
-- Regra nova de Marcelo:
-- 1. Administrador ativo (selo em system_admins, perfil ativo, sem ser
--    trainee) edita cargo e subsistemas de qualquer pessoa, inclusive
--    o próprio cargo, direto pela RPC assign_member_roles_subsystems,
--    sem autoridade por cargo e sem trava de autoelevação. Continuam
--    valendo: validação de cargo/subsistema/principal, membro ativo
--    com ao menos um cargo, trainee não lidera núcleo, últimos
--    protegidos (Capitania, Vice ocupada, aprovador, gestor, selo e
--    gerente de subsistema) e selo caindo ao virar trainee. A edição
--    direta do administrador com mudança real grava auditoria
--    explícita em audit_logs (ator, alvo, antes e depois).
-- 2. Quem não é administrador e não tem autoridade direta H2 sobre a
--    mudança solicita por request_role_change e aguarda um
--    administrador autorizar em decide_role_change_request. A
--    concessão direta H2 de Capitania, Vice e Gerente continua igual:
--    solicitação é o caminho de quem não tem autoridade direta, não
--    substitui a concessão de quem tem. Administrador não solicita:
--    a RPC recusa e orienta a edição direta.
-- 3. Solicitar para si: qualquer pessoa ativa. Solicitar para outra
--    pessoa: só Capitania, Vice-capitania, Gerente ou Líder. Alvo
--    precisa estar ativo, cargo pedido válido e ao menos um,
--    justificativa obrigatória, mudança real em relação ao estado
--    atual e no máximo uma solicitação pendente por alvo.
-- 4. Decidir: só administrador ativo, nunca a própria solicitação e
--    nunca solicitação sobre si mesmo (nesse caso edita direto ou
--    outro administrador decide). Recusa exige nota; aprovação aceita
--    nota opcional. Na aprovação, se os cargos atuais do alvo mudaram
--    desde o snapshot da solicitação, a aprovação é recusada com
--    erro pedindo nova solicitação e nada é sobrescrito; a
--    solicitação continua pendente para o administrador recusar com
--    nota ou o solicitante cancelar. A aplicação aprovada usa as
--    mesmas proteções de últimos e de selo da edição direta.
-- 5. Cancelar: só o solicitante, só pendente. O cancelamento grava
--    decided_by com o solicitante e decided_at, para a linha não
--    ficar sem desfecho registrado.
--
-- Semântica de subsistemas no pedido: requested_subsystem_ids nulo
-- significa manter os subsistemas atuais do alvo na aprovação;
-- lista enviada (inclusive vazia) é o conjunto desejado exato.
-- requested_primary_subsystem_id só acompanha lista enviada e precisa
-- estar nela; lista enviada com principal nulo remove o principal.
-- O snapshot conferido na aprovação é o de cargos, como pedido; não
-- há snapshot de subsistemas na tabela.
--
-- Refatoração: o corpo da assign_member_roles_subsystems da 0034 foi
-- extraído para a função interna
-- governance_apply_member_roles_subsystems, com dois parâmetros a
-- mais: p_bypass_authority (verdadeiro só na edição direta do
-- administrador e na aplicação de solicitação aprovada, pulando
-- autoridade por cargo, autoelevação e a cerca do Gerente, sem pular
-- validação nem últimos protegidos) e p_audit_action (auditoria
-- explícita quando informada e houve mudança). A RPC pública mantém
-- a assinatura e, para quem não é administrador, o comportamento H2
-- exato da 0034. A função interna não tem execute para
-- authenticated, anon nem public.
--
-- Notificações usam o schema real da 0001: notifications(user_id,
-- title, body, href, is_read). href aponta para /administracao, rota
-- existente. Auditoria usa audit_logs(actor_id, table_name,
-- record_id, action, details), também da 0001.

-- ---------------------------------------------------------------------------
-- 1. Helper do selo ativo, com a sessão como padrão
-- ---------------------------------------------------------------------------
-- is_system_admin(uuid) da 0033 já exige perfil ativo, linha em
-- system_admins e ausência do cargo trainee. Este helper só dá o nome
-- claro e o padrão auth.uid() para policy e RPCs desta migration.
create or replace function public.is_active_system_admin(
  p_user uuid default auth.uid()
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_system_admin(p_user);
$$;

revoke execute on function public.is_active_system_admin(uuid)
  from public, anon;
grant execute on function public.is_active_system_admin(uuid)
  to authenticated;

comment on function public.is_active_system_admin(uuid) is
  'Administrador ativo (0037): selo em system_admins, perfil ativo e '
  'sem cargo trainee. Sem argumento, avalia a pessoa da sessão.';

-- ---------------------------------------------------------------------------
-- 2. Tabela de solicitações: leitura estreita, escrita só pelas RPCs
-- ---------------------------------------------------------------------------
create table if not exists public.role_change_requests (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null
    references public.profiles (id) on delete cascade,
  requested_by uuid not null
    references public.profiles (id) on delete cascade,
  current_role_slugs text[] not null default '{}'::text[],
  requested_role_slugs text[] not null
    check (cardinality(requested_role_slugs) > 0),
  requested_subsystem_ids uuid[],
  requested_primary_subsystem_id uuid,
  justification text not null check (btrim(justification) <> ''),
  status text not null default 'pendente'
    check (status in ('pendente', 'aprovada', 'recusada', 'cancelada')),
  decided_by uuid references public.profiles (id) on delete set null,
  decision_note text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  check ((status = 'pendente') = (decided_at is null)),
  check (
    requested_primary_subsystem_id is null
    or (
      requested_subsystem_ids is not null
      and requested_primary_subsystem_id = any (requested_subsystem_ids)
    )
  )
);

comment on table public.role_change_requests is
  'Solicitações de mudança de cargo (0037): quem não tem autoridade '
  'direta H2 pede e um administrador ativo autoriza ou recusa. '
  'current_role_slugs é o snapshot dos cargos do alvo no pedido, '
  'conferido de novo na aprovação. requested_subsystem_ids nulo '
  'mantém os subsistemas atuais na aprovação; lista enviada é o '
  'conjunto desejado exato. Escrita só pelas RPCs '
  'request_role_change, decide_role_change_request e '
  'cancel_role_change_request; leitura só solicitante, alvo ou '
  'administrador ativo.';

create index if not exists role_change_requests_member_status_idx
  on public.role_change_requests (member_id, status);
create index if not exists role_change_requests_requester_status_idx
  on public.role_change_requests (requested_by, status);
create index if not exists role_change_requests_status_created_idx
  on public.role_change_requests (status, created_at desc);
-- Uma pendente por alvo, também no índice: a RPC confere antes com
-- mensagem clara e este índice fecha a corrida entre pedidos.
create unique index if not exists role_change_requests_one_pending_idx
  on public.role_change_requests (member_id)
  where status = 'pendente';

alter table public.role_change_requests enable row level security;

drop policy if exists role_change_requests_select
  on public.role_change_requests;
create policy role_change_requests_select
  on public.role_change_requests
  for select to authenticated
  using (
    requested_by = auth.uid()
    or member_id = auth.uid()
    or public.is_active_system_admin(auth.uid())
  );
-- Sem policy de insert, update ou delete: escrita direta não existe,
-- nem para administrador. As RPCs security definer são o único caminho.

revoke all on public.role_change_requests from public, anon, authenticated;
revoke insert, update, delete on public.role_change_requests
  from authenticated, anon;
grant select on public.role_change_requests to authenticated;
grant all on public.role_change_requests to service_role;

-- ---------------------------------------------------------------------------
-- 3. Aplicação de cargos e subsistemas: corpo da 0034 extraído
-- ---------------------------------------------------------------------------
-- p_bypass_authority verdadeiro pula somente a autoridade por cargo,
-- a trava de autoelevação e a cerca do Gerente. Validação, membro
-- ativo com cargo, trainee líder de núcleo, últimos protegidos e selo
-- caindo ao virar trainee valem nos dois modos. Com bypass, os cargos
-- pedidos ficam restritos aos sete da hierarquia, mesmo se um slug
-- legado ainda existir na tabela roles.
create or replace function public.governance_apply_member_roles_subsystems(
  p_actor_id uuid,
  p_member_id uuid,
  p_role_slugs text[],
  p_subsystem_ids uuid[],
  p_primary_subsystem_id uuid,
  p_bypass_authority boolean,
  p_audit_action text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := p_actor_id;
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
  v_primary_before uuid;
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
  if not p_bypass_authority
     and not v_actor_is_command and not v_actor_is_gerente then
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
  v_primary_before := v_profile.primary_subsystem_id;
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
  select coalesce(array_agg(distinct slug order by slug), '{}'::text[])
    into v_next_roles
    from (
      select public.governance_normalize_role_slug(raw) as slug
      from unnest(coalesce(p_role_slugs, '{}'::text[])) as raw
    ) normalized;
  if p_bypass_authority and exists (
    select 1 from unnest(v_next_roles) as slug
    where slug not in (
      'capitania', 'vice-capitania', 'gerente', 'lider_subsistema',
      'membro', 'trainee', 'orientador')
  ) then
    raise exception 'Cargo inválido na lista enviada.';
  end if;
  select coalesce(array_agg(distinct sid order by sid), '{}'::uuid[])
    into v_next_subs
    from unnest(coalesce(p_subsystem_ids, '{}'::uuid[])) as sid;
  if p_primary_subsystem_id is not null
     and not (p_primary_subsystem_id = any (v_next_subs)) then
    raise exception 'O subsistema principal precisa estar entre os subsistemas selecionados.';
  end if;

  select coalesce(array_agg(r.slug order by r.slug), '{}'::text[])
    into v_current_roles
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
   where ur.user_id = p_member_id;
  select coalesce(array_agg(sm.subsystem_id order by sm.subsystem_id),
           '{}'::uuid[])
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

  -- Ninguém se eleva, exceto o administrador na edição direta e a
  -- aplicação de solicitação aprovada por outro administrador.
  if not p_bypass_authority
     and p_member_id = v_actor and cardinality(v_added_roles) > 0 then
    raise exception 'Você não pode adicionar cargos a si mesmo. Peça a Capitania ou à Vice-capitania.';
  end if;

  if not p_bypass_authority and not v_actor_is_command then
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

  -- Autoridade por cargo alterado (conceder e remover), só no caminho
  -- direto H2. Administrador e solicitação aprovada já passaram pela
  -- autorização própria deles.
  if not p_bypass_authority then
    foreach v_slug in array v_changed_roles loop
      if not public.governance_actor_can_grant(v_slug) then
        raise exception 'Cargo % só pode ser concedido ou removido por quem tem autoridade sobre ele na hierarquia.',
          (select label from public.roles where slug = v_slug);
      end if;
    end loop;
  end if;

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
  -- Vale também para o administrador e para a solicitação aprovada.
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
  -- marca que esta aplicação já validou o último administrador acima.
  if v_seal_falls then
    perform set_config('app.governance_rpc', 'on', true);
    delete from public.system_admins where user_id = p_member_id;
    perform set_config('app.governance_rpc', 'off', true);
  end if;

  -- Auditoria explícita pedida pelo chamador (edição direta do
  -- administrador), só quando houve mudança real de cargo,
  -- subsistema, principal ou queda do selo.
  if p_audit_action is not null
     and (
       cardinality(v_changed_roles) > 0
       or cardinality(v_added_subs) > 0
       or cardinality(v_removed_subs) > 0
       or p_primary_subsystem_id is distinct from v_primary_before
       or v_seal_falls
     ) then
    insert into public.audit_logs
      (actor_id, table_name, record_id, action, details)
    values (
      v_actor, 'profiles', p_member_id::text, p_audit_action,
      jsonb_build_object(
        'actor_id', v_actor,
        'member_id', p_member_id,
        'antes', jsonb_build_object(
          'role_slugs', to_jsonb(v_current_roles),
          'subsystem_ids', to_jsonb(v_current_subs),
          'primary_subsystem_id', v_primary_before),
        'depois', jsonb_build_object(
          'role_slugs', to_jsonb(v_next_roles),
          'subsystem_ids', to_jsonb(v_next_subs),
          'primary_subsystem_id', p_primary_subsystem_id),
        'selo_caiu', v_seal_falls));
  end if;
end;
$$;

revoke execute on function public.governance_apply_member_roles_subsystems(
  uuid, uuid, text[], uuid[], uuid, boolean, text)
  from public, anon, authenticated;

comment on function public.governance_apply_member_roles_subsystems(
  uuid, uuid, text[], uuid[], uuid, boolean, text) is
  'Aplicação interna de cargos e subsistemas (0037): corpo da 0034 '
  'extraído. Sem bypass, autoridade H2 exata; com bypass, só edição '
  'direta do administrador e solicitação aprovada, mantendo validação '
  'e últimos protegidos. Sem execute para a API.';

-- RPC pública de sempre, mesma assinatura: administrador ativo edita
-- direto qualquer pessoa, inclusive si mesmo, com auditoria explícita;
-- quem não é administrador segue exatamente a governança H2 da 0034.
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
  v_is_admin boolean;
begin
  if v_actor is null then
    raise exception 'Sessão necessária.';
  end if;
  v_is_admin := public.is_active_system_admin(v_actor);
  if not v_is_admin
     and not public.has_permission('members.approve')
     and not public.governance_actor_has_role(array['gerente']) then
    raise exception 'Sem permissão para alterar cargos. Aprovação e concessão de cargo são de Capitania e Vice-capitania; Gerente só concede Líder do subsistema dele.';
  end if;
  perform public.governance_apply_member_roles_subsystems(
    v_actor, p_member_id, p_role_slugs, p_subsystem_ids,
    p_primary_subsystem_id, v_is_admin,
    case when v_is_admin then 'admin_direct_role_edit' end);
end;
$$;

revoke execute on function public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid) from public, anon;
grant execute on function public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid) to authenticated;

comment on function public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid) is
  'Cargos, subsistemas e principal (0037): transacional, por '
  'diferença. Administrador ativo edita direto qualquer pessoa, '
  'inclusive o próprio cargo, com auditoria explícita e últimos '
  'protegidos. Sem o selo, vale a governança H2 da 0034: Capitania e '
  'Vice com autoridade por cargo, Gerente só Líder do próprio '
  'subsistema, sem autoelevação.';

-- ---------------------------------------------------------------------------
-- 4. Solicitar mudança de cargo: não aplica nada, aguarda administrador
-- ---------------------------------------------------------------------------
create or replace function public.request_role_change(
  p_member_id uuid,
  p_role_slugs text[],
  p_subsystem_ids uuid[],
  p_primary_subsystem_id uuid,
  p_justification text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_actor_profile public.profiles%rowtype;
  v_target public.profiles%rowtype;
  v_current_roles text[];
  v_requested_roles text[];
  v_current_subs uuid[];
  v_requested_subs uuid[];
  v_request_id uuid;
  v_actor_name text;
  v_target_name text;
  v_requested_labels text;
begin
  if v_actor is null then
    raise exception 'Sessão necessária.';
  end if;
  select * into v_actor_profile
  from public.profiles
  where id = v_actor;
  if not found or v_actor_profile.status <> 'ativo' then
    raise exception 'Solicitação de cargo só para pessoa ativa na equipe.';
  end if;
  if public.is_active_system_admin(v_actor) then
    raise exception 'Administrador não solicita mudança de cargo: edite o cargo diretamente na ficha da pessoa.';
  end if;
  if p_member_id is null then
    raise exception 'Membro não informado.';
  end if;
  if p_member_id <> v_actor
     and not public.governance_actor_has_role(
       array['capitania', 'vice-capitania', 'gerente',
             'lider_subsistema']) then
    raise exception 'Solicitação para outra pessoa só pode ser feita por Capitania, Vice-capitania, Gerente ou Líder. Para o seu próprio cargo, você pode solicitar.';
  end if;
  if p_justification is null or btrim(p_justification) = '' then
    raise exception 'Justificativa obrigatória: explique o motivo da mudança de cargo solicitada.';
  end if;

  select * into v_target
  from public.profiles
  where id = p_member_id
  for update;
  if not found then
    raise exception 'Perfil do membro não encontrado.';
  end if;
  if v_target.status <> 'ativo' then
    raise exception 'Solicitação de cargo só para pessoa ativa na equipe.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));

  -- Cargos pedidos: válidos, dos sete da hierarquia, ao menos um, com
  -- alias de interface canonizado e sem duplicata.
  if p_role_slugs is null or cardinality(p_role_slugs) = 0 then
    raise exception 'Selecione ao menos um cargo para a solicitação.';
  end if;
  if exists (
    select 1
    from unnest(p_role_slugs) as raw
    where raw is null
       or public.governance_normalize_role_slug(raw) not in (
         'capitania', 'vice-capitania', 'gerente', 'lider_subsistema',
         'membro', 'trainee', 'orientador')
       or public.governance_normalize_role_slug(raw)
          not in (select slug from public.roles)
  ) then
    raise exception 'Cargo inválido na lista enviada.';
  end if;
  select coalesce(array_agg(distinct slug order by slug), '{}'::text[])
    into v_requested_roles
    from (
      select public.governance_normalize_role_slug(raw) as slug
      from unnest(p_role_slugs) as raw
    ) normalized;

  -- Subsistemas pedidos: nulo mantém os atuais na aprovação; lista
  -- enviada é o conjunto desejado exato e o principal precisa estar
  -- nela.
  if p_subsystem_ids is not null then
    if exists (
      select 1 from unnest(p_subsystem_ids) as sid
      where sid is null or sid not in (select id from public.subsystems)
    ) then
      raise exception 'Subsistema inválido na lista enviada.';
    end if;
    select coalesce(array_agg(distinct sid order by sid), '{}'::uuid[])
      into v_requested_subs
      from unnest(p_subsystem_ids) as sid;
    if p_primary_subsystem_id is not null
       and not (p_primary_subsystem_id = any (v_requested_subs)) then
      raise exception 'O subsistema principal precisa estar entre os subsistemas selecionados.';
    end if;
  elsif p_primary_subsystem_id is not null then
    raise exception 'Subsistema principal só pode ser solicitado junto com a lista de subsistemas.';
  end if;

  select coalesce(array_agg(r.slug order by r.slug), '{}'::text[])
    into v_current_roles
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
   where ur.user_id = p_member_id;
  select coalesce(array_agg(sm.subsystem_id order by sm.subsystem_id),
           '{}'::uuid[])
    into v_current_subs
    from public.subsystem_members sm
   where sm.user_id = p_member_id;

  -- Mudança real: cargo diferente, ou subsistemas e principal
  -- diferentes quando a lista foi enviada.
  if v_requested_roles = v_current_roles
     and (
       p_subsystem_ids is null
       or (
         v_requested_subs = v_current_subs
         and p_primary_subsystem_id is not distinct from
             v_target.primary_subsystem_id
       )
     ) then
    raise exception 'A solicitação não muda nada: os cargos pedidos já são os cargos atuais desta pessoa.';
  end if;

  if exists (
    select 1 from public.role_change_requests
    where member_id = p_member_id and status = 'pendente'
  ) then
    raise exception 'Já existe uma solicitação de cargo pendente para esta pessoa. Aguarde a decisão do administrador ou cancele a anterior.';
  end if;

  insert into public.role_change_requests (
    member_id, requested_by, current_role_slugs, requested_role_slugs,
    requested_subsystem_ids, requested_primary_subsystem_id,
    justification)
  values (
    p_member_id, v_actor, v_current_roles, v_requested_roles,
    v_requested_subs, p_primary_subsystem_id, btrim(p_justification))
  returning id into v_request_id;

  insert into public.audit_logs
    (actor_id, table_name, record_id, action, details)
  values (
    v_actor, 'role_change_requests', v_request_id::text,
    'request_role_change',
    jsonb_build_object(
      'member_id', p_member_id,
      'requested_by', v_actor,
      'current_role_slugs', to_jsonb(v_current_roles),
      'requested_role_slugs', to_jsonb(v_requested_roles),
      'requested_subsystem_ids', to_jsonb(v_requested_subs),
      'requested_primary_subsystem_id', p_primary_subsystem_id));

  -- Notifica todos os administradores ativos. O solicitante nunca é
  -- administrador aqui, mas a exclusão fica explícita.
  v_actor_name := coalesce(
    nullif(btrim(v_actor_profile.full_name), ''), 'Membro da equipe');
  v_target_name := coalesce(
    nullif(btrim(v_target.full_name), ''), 'Membro da equipe');
  select string_agg(label, ', ' order by label)
    into v_requested_labels
    from public.roles
   where slug = any (v_requested_roles);
  insert into public.notifications (user_id, title, body, href)
  select sa.user_id,
    'Solicitação de mudança de cargo',
    format('%s solicitou mudança de cargo para %s: %s. Justificativa: %s',
      v_actor_name, v_target_name,
      coalesce(v_requested_labels, 'cargo solicitado'),
      btrim(p_justification)),
    '/administracao'
  from public.system_admins sa
  where sa.user_id <> v_actor
    and public.is_active_system_admin(sa.user_id);

  return v_request_id;
end;
$$;

revoke execute on function public.request_role_change(
  uuid, text[], uuid[], uuid, text) from public, anon;
grant execute on function public.request_role_change(
  uuid, text[], uuid[], uuid, text) to authenticated;

comment on function public.request_role_change(
  uuid, text[], uuid[], uuid, text) is
  'Solicita mudança de cargo (0037): pessoa ativa pede para si sempre '
  'e para outra pessoa só Capitania, Vice, Gerente ou Líder. '
  'Administrador é recusado e orientado a editar direto. Grava '
  'snapshot dos cargos atuais, uma pendente por alvo, notifica os '
  'administradores ativos e audita. Não aplica cargo nenhum.';

-- ---------------------------------------------------------------------------
-- 5. Decidir a solicitação: só administrador ativo, sem decidir a si
-- ---------------------------------------------------------------------------
create or replace function public.decide_role_change_request(
  p_request_id uuid,
  p_approve boolean,
  p_decision_note text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_request public.role_change_requests%rowtype;
  v_target public.profiles%rowtype;
  v_current_roles text[];
  v_snapshot_roles text[];
  v_current_subs uuid[];
  v_next_subs uuid[];
  v_next_primary uuid;
  v_note text := nullif(btrim(coalesce(p_decision_note, '')), '');
  v_target_name text;
begin
  if v_actor is null then
    raise exception 'Sessão necessária.';
  end if;
  if not public.is_active_system_admin(v_actor) then
    raise exception 'Solicitação de cargo só é decidida por administrador ativo.';
  end if;
  if p_request_id is null then
    raise exception 'Solicitação não informada.';
  end if;
  if p_approve is null then
    raise exception 'Informe se a solicitação é aprovada ou recusada.';
  end if;
  if not p_approve and v_note is null then
    raise exception 'Recusa exige nota: registre o motivo para quem solicitou.';
  end if;

  select * into v_request
  from public.role_change_requests
  where id = p_request_id
  for update;
  if not found then
    raise exception 'Solicitação de cargo não encontrada.';
  end if;
  if v_request.status <> 'pendente' then
    raise exception 'Esta solicitação já foi decidida ou cancelada.';
  end if;
  if v_request.requested_by = v_actor then
    raise exception 'Você não decide a própria solicitação. Edite o cargo diretamente ou cancele a solicitação.';
  end if;
  if v_request.member_id = v_actor then
    raise exception 'Você não decide solicitação sobre o seu próprio cargo. Edite o cargo diretamente ou peça a outro administrador.';
  end if;

  select * into v_target
  from public.profiles
  where id = v_request.member_id
  for update;
  if not found then
    raise exception 'Perfil do membro não encontrado.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));

  if p_approve then
    if v_target.status <> 'ativo' then
      raise exception 'Esta pessoa não está ativa na equipe. Recuse a solicitação com nota ou aguarde a reativação.';
    end if;
    -- Snapshot: cargo atual diferente do pedido significa que alguém
    -- já mexeu no meio do caminho. Não sobrescreve: a solicitação
    -- continua pendente e o caminho é recusar com nota ou cancelar
    -- para solicitar de novo sobre o estado atual.
    select coalesce(array_agg(r.slug order by r.slug), '{}'::text[])
      into v_current_roles
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
     where ur.user_id = v_request.member_id;
    select coalesce(array_agg(slug order by slug), '{}'::text[])
      into v_snapshot_roles
      from unnest(v_request.current_role_slugs) as slug;
    if v_current_roles <> v_snapshot_roles then
      raise exception 'Os cargos atuais desta pessoa mudaram desde a solicitação. Recuse esta solicitação com nota ou peça o cancelamento e uma nova solicitação sobre os cargos atuais.';
    end if;

    select coalesce(array_agg(sm.subsystem_id order by sm.subsystem_id),
             '{}'::uuid[])
      into v_current_subs
      from public.subsystem_members sm
     where sm.user_id = v_request.member_id;
    v_next_subs := coalesce(
      v_request.requested_subsystem_ids, v_current_subs);
    v_next_primary := case
      when v_request.requested_subsystem_ids is null
        then v_target.primary_subsystem_id
      else v_request.requested_primary_subsystem_id
    end;

    -- Mesmas proteções de últimos e de selo da edição direta do
    -- administrador, na mesma transação da decisão.
    perform public.governance_apply_member_roles_subsystems(
      v_actor, v_request.member_id, v_request.requested_role_slugs,
      v_next_subs, v_next_primary, true, null);
  end if;

  update public.role_change_requests
     set status = case when p_approve then 'aprovada' else 'recusada' end,
         decided_by = v_actor,
         decision_note = v_note,
         decided_at = now()
   where id = p_request_id;

  insert into public.audit_logs
    (actor_id, table_name, record_id, action, details)
  values (
    v_actor, 'role_change_requests', p_request_id::text,
    case when p_approve
      then 'approve_role_change_request'
      else 'reject_role_change_request' end,
    jsonb_build_object(
      'member_id', v_request.member_id,
      'requested_by', v_request.requested_by,
      'decided_by', v_actor,
      'current_role_slugs', to_jsonb(v_request.current_role_slugs),
      'requested_role_slugs', to_jsonb(v_request.requested_role_slugs),
      'requested_subsystem_ids',
        to_jsonb(v_request.requested_subsystem_ids),
      'requested_primary_subsystem_id',
        v_request.requested_primary_subsystem_id,
      'decision_note', v_note));

  v_target_name := coalesce(
    nullif(btrim(v_target.full_name), ''), 'Membro da equipe');
  insert into public.notifications (user_id, title, body, href)
  select distinct recipient.user_id,
    case when p_approve
      then 'Solicitação de cargo aprovada'
      else 'Solicitação de cargo recusada' end,
    format('A solicitação de mudança de cargo de %s foi %s.%s',
      v_target_name,
      case when p_approve then 'aprovada' else 'recusada' end,
      case when v_note is not null
        then format(' Nota do administrador: %s', v_note)
        else '' end),
    '/administracao'
  from (
    values (v_request.requested_by), (v_request.member_id)
  ) as recipient (user_id);
end;
$$;

revoke execute on function public.decide_role_change_request(
  uuid, boolean, text) from public, anon;
grant execute on function public.decide_role_change_request(
  uuid, boolean, text) to authenticated;

comment on function public.decide_role_change_request(
  uuid, boolean, text) is
  'Decide solicitação de cargo (0037): só administrador ativo, nunca '
  'a própria solicitação nem solicitação sobre si. Recusa exige nota. '
  'Aprovação confere o snapshot de cargos e aplica com as proteções '
  'de últimos e de selo, notifica solicitante e alvo e audita.';

-- ---------------------------------------------------------------------------
-- 6. Cancelar a própria solicitação pendente
-- ---------------------------------------------------------------------------
create or replace function public.cancel_role_change_request(
  p_request_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_request public.role_change_requests%rowtype;
begin
  if v_actor is null then
    raise exception 'Sessão necessária.';
  end if;
  if p_request_id is null then
    raise exception 'Solicitação não informada.';
  end if;
  select * into v_request
  from public.role_change_requests
  where id = p_request_id
  for update;
  if not found then
    raise exception 'Solicitação de cargo não encontrada.';
  end if;
  if v_request.requested_by <> v_actor then
    raise exception 'Só quem solicitou pode cancelar esta solicitação.';
  end if;
  if v_request.status <> 'pendente' then
    raise exception 'Esta solicitação já foi decidida ou cancelada.';
  end if;

  update public.role_change_requests
     set status = 'cancelada',
         decided_by = v_actor,
         decided_at = now()
   where id = p_request_id;

  insert into public.audit_logs
    (actor_id, table_name, record_id, action, details)
  values (
    v_actor, 'role_change_requests', p_request_id::text,
    'cancel_role_change_request',
    jsonb_build_object(
      'member_id', v_request.member_id,
      'requested_by', v_request.requested_by,
      'current_role_slugs', to_jsonb(v_request.current_role_slugs),
      'requested_role_slugs', to_jsonb(v_request.requested_role_slugs)));
end;
$$;

revoke execute on function public.cancel_role_change_request(uuid)
  from public, anon;
grant execute on function public.cancel_role_change_request(uuid)
  to authenticated;

comment on function public.cancel_role_change_request(uuid) is
  'Cancela solicitação de cargo pendente (0037): só o solicitante, '
  'com decided_by e decided_at registrados e auditoria.';
