-- Calangoverso: 0081, lideranca vale so no subsistema principal.
--
-- Correcao de Marcelo (2026-12-31): quem e Lider em um subsistema
-- e lider apenas nesse subsistema e nao aparece como lider em
-- subsistema secundario. Secundario e participacao sem lideranca:
-- trabalho comum continua, comando nao.
--
-- Declarado nesta onda: Gerente segue a mesma regra e comanda so o
-- subsistema principal dele. Lideranca de nucleo de Gestao so vale
-- com Gestao como subsistema principal; quem lidera subsistema
-- tecnico e participa de nucleo continua participando, sem segunda
-- lideranca. Financeiro completo e NAAB seguem a lideranca valida
-- do nucleo. Nomeacao antiga invalida nao e apagada nem convertida:
-- leitura ignora e gravacao nova recusa.
--
-- Aditiva e idempotente. Aplicar depois da 0080, antes do deploy
-- do codigo que depende dela.

-- ---------------------------------------------------------------------
-- 1. Helpers: principal, comando de subsistema e lideranca de nucleo
-- ---------------------------------------------------------------------
create or replace function public.primary_subsystem_id_of(p_user uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select p.primary_subsystem_id from public.profiles p
      where p.id = p_user),
    (select sm.subsystem_id from public.subsystem_members sm
      where sm.user_id = p_user and sm.is_primary
      limit 1));
$$;

revoke execute on function public.primary_subsystem_id_of(uuid)
  from public, anon;
grant execute on function public.primary_subsystem_id_of(uuid)
  to authenticated, service_role;

comment on function public.primary_subsystem_id_of(uuid) is
  'Subsistema principal da pessoa (0081): ficha, com vinculo marcado '
  'principal como reserva. Lideranca vale so nele.';

create or replace function public.user_has_role_slug(
  p_user uuid, p_slug text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.user_id = p_user and r.slug = p_slug);
$$;

revoke execute on function public.user_has_role_slug(uuid, text)
  from public, anon;
grant execute on function public.user_has_role_slug(uuid, text)
  to authenticated, service_role;

-- Gerente ou Lider ativo comandando este subsistema: so o principal.
create or replace function public.is_subsystem_command(
  p_user uuid, p_subsystem_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_subsystem_id is not null
    and public.primary_subsystem_id_of(p_user) = p_subsystem_id
    and exists (
      select 1 from public.profiles p
      where p.id = p_user and p.status = 'ativo')
    and (public.user_has_role_slug(p_user, 'gerente')
      or public.user_has_role_slug(p_user, 'lider_subsistema'));
$$;

revoke execute on function public.is_subsystem_command(uuid, uuid)
  from public, anon;
grant execute on function public.is_subsystem_command(uuid, uuid)
  to authenticated, service_role;

comment on function public.is_subsystem_command(uuid, uuid) is
  'Comando de subsistema (0081): Gerente ou Lider ativo, somente no '
  'subsistema principal. Secundario e participacao.';

-- Lideranca valida de nucleo: Gestao principal, pessoa ativa, nao
-- trainee, vinculo no nucleo e lideranca nomeada ou cargo Lider.
create or replace function public.is_nucleo_leader_valid(
  p_user uuid, p_nucleo_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo'
      and not public.user_has_role_slug(p.id, 'trainee')
      and public.primary_subsystem_id_of(p.id) = (
        select s.id from public.subsystems s where s.slug = 'gestao')
      and exists (
        select 1
        from public.nucleo_members nm
        join public.gestao_nucleos gn on gn.id = nm.nucleo_id
        where nm.user_id = p.id
          and nm.nucleo_id = p_nucleo_id
          and gn.is_active
          and (nm.is_leader
            or public.user_has_role_slug(p.id, 'lider_subsistema')))
    from public.profiles p
    where p.id = p_user
  ), false);
$$;

revoke execute on function public.is_nucleo_leader_valid(uuid, uuid)
  from public, anon;
grant execute on function public.is_nucleo_leader_valid(uuid, uuid)
  to authenticated, service_role;

comment on function public.is_nucleo_leader_valid(uuid, uuid) is
  'Lideranca de nucleo valida (0081): Gestao como subsistema '
  'principal, ativa, nao trainee, nomeada ou cargo Lider no nucleo.';

create or replace function public.is_nucleo_leader_by_slug(
  p_user uuid, p_slug text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.gestao_nucleos gn
    where gn.slug = p_slug
      and public.is_nucleo_leader_valid(p_user, gn.id));
$$;

revoke execute on function public.is_nucleo_leader_by_slug(uuid, text)
  from public, anon;
grant execute on function public.is_nucleo_leader_by_slug(uuid, text)
  to authenticated, service_role;

-- ---------------------------------------------------------------------
-- 2. Gerente de Gestao, nucleos, Financeiro e NAAB na regra nova
-- ---------------------------------------------------------------------
create or replace function public.actor_is_gestao_gerente()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.governance_actor_has_role(array['gerente'])
    and public.primary_subsystem_id_of(auth.uid()) = (
      select s.id from public.subsystems s where s.slug = 'gestao');
$$;

revoke execute on function public.actor_is_gestao_gerente()
  from public, anon;
grant execute on function public.actor_is_gestao_gerente()
  to authenticated;

comment on function public.actor_is_gestao_gerente() is
  'Gerente de Gestao (0035, 0081): cargo Gerente com Gestao como '
  'subsistema principal. Gestao secundaria nao comanda nucleos.';

create or replace function public.actor_can_manage_nucleos()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo' and (
      public.governance_actor_has_role(
        array['capitania', 'vice-capitania'])
      or public.actor_is_gestao_gerente())
    from public.profiles p
    where p.id = auth.uid()
  ), false);
$$;

revoke execute on function public.actor_can_manage_nucleos()
  from public, anon;
grant execute on function public.actor_can_manage_nucleos()
  to authenticated;

create or replace function public.actor_leads_nucleo(p_nucleo_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.actor_is_gestao_gerente()
    or public.is_nucleo_leader_valid(auth.uid(), p_nucleo_id);
$$;

revoke execute on function public.actor_leads_nucleo(uuid)
  from public, anon;
grant execute on function public.actor_leads_nucleo(uuid)
  to authenticated;

comment on function public.actor_leads_nucleo(uuid) is
  'Lideranca do nucleo (0035, 0081): Gerente de Gestao principal ou '
  'lideranca valida do nucleo. Participacao nao lidera.';

create or replace function public.finance_full_access(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo' and (
      public.user_has_role_slug(p.id, 'capitania')
      or public.user_has_role_slug(p.id, 'vice-capitania')
      or public.is_nucleo_leader_by_slug(
        p.id, 'financeiro-compras-logistica'))
    from public.profiles p
    where p.id = p_user
  ), false);
$$;

revoke execute on function public.finance_full_access(uuid)
  from public, anon;
grant execute on function public.finance_full_access(uuid)
  to authenticated, service_role;

comment on function public.finance_full_access(uuid) is
  'Lancamentos individuais (0047, 0081): Capitania, Vice-capitania '
  'ou lideranca valida do nucleo Financeiro, com Gestao principal. '
  'Nomeacao antiga com Gestao secundaria nao abre.';

create or replace function public.naab_is_rh_leader(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_nucleo_leader_by_slug(p_user, 'recursos-humanos');
$$;

revoke execute on function public.naab_is_rh_leader(uuid)
  from public, anon;
grant execute on function public.naab_is_rh_leader(uuid)
  to authenticated, service_role;

comment on function public.naab_is_rh_leader(uuid) is
  'Lideranca atual de Recursos Humanos (0055, 0076, 0079, 0081): '
  'lideranca valida do nucleo, com Gestao como principal.';

-- ---------------------------------------------------------------------
-- 3. subsystems.leader_id: nomeacao nova so de Lider do principal
-- ---------------------------------------------------------------------
create or replace function public.guard_subsystem_leader()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.leader_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.leader_id is not distinct from old.leader_id then
    return new;
  end if;
  if not exists (
    select 1 from public.profiles p
    where p.id = new.leader_id and p.status = 'ativo')
    or not public.user_has_role_slug(new.leader_id, 'lider_subsistema')
    or public.primary_subsystem_id_of(new.leader_id)
       is distinct from new.id then
    raise exception 'Lider do subsistema precisa ser pessoa ativa com cargo Lider e este subsistema como principal. Subsistema secundario e participacao, sem lideranca.';
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_subsystem_leader()
  from public, anon, authenticated;

drop trigger if exists subsystems_leader_guard on public.subsystems;
create trigger subsystems_leader_guard
  before insert or update of leader_id on public.subsystems
  for each row execute function public.guard_subsystem_leader();

comment on column public.subsystems.leader_id is
  'Lider nomeado do subsistema (0081): pessoa ativa, cargo Lider e '
  'este subsistema como principal. Nomeacao antiga fora da regra '
  'fica gravada, ignorada na leitura, ate corrigir o cadastro.';

-- ---------------------------------------------------------------------
-- 4. Assinaturas: cerca de criacao sem vinculo secundario comum
-- ---------------------------------------------------------------------
create or replace function public.signature_shares_scope(
  p_actor uuid, p_member uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
      select 1 from public.profiles a
      join public.profiles m on m.id = p_member
      where a.id = p_actor
        and a.status = 'ativo' and m.status = 'ativo')
    and (
      p_actor = p_member
      or (
        (public.user_has_role_slug(p_actor, 'gerente')
          or public.user_has_role_slug(p_actor, 'lider_subsistema'))
        and public.primary_subsystem_id_of(p_actor) is not null
        and public.primary_subsystem_id_of(p_actor)
          = public.primary_subsystem_id_of(p_member))
      or exists (
        select 1
        from public.nucleo_members nm
        where nm.user_id = p_member
          and public.is_nucleo_leader_valid(p_actor, nm.nucleo_id)));
$$;

revoke execute on function public.signature_shares_scope(uuid, uuid)
  from public, anon;
grant execute on function public.signature_shares_scope(uuid, uuid)
  to authenticated, service_role;

comment on function public.signature_shares_scope(uuid, uuid) is
  'Cerca de criacao de coleta (0073, 0081): mesmo subsistema '
  'principal do Gerente ou Lider, ou participante do nucleo que a '
  'pessoa lidera validamente. Secundario comum nao amplia.';

-- ---------------------------------------------------------------------
-- 5. Cerca de escopo: comando no principal, participacao no resto
-- ---------------------------------------------------------------------
create or replace function public.scope_actor_in_scope(
  p_area text,
  p_action text,
  p_subsystem_id uuid,
  p_nucleo_id uuid,
  p_owner_id uuid,
  p_assignee_ids uuid[],
  p_linked_subsystem_id uuid,
  p_target_subsystem_ids uuid[]
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_roles text[];
  v_own_subs uuid[];
  v_primary_id uuid;
  v_leadership boolean;
  v_gestao_id uuid;
  v_area_nucleo text := public.scope_area_nucleo_slug(p_area);
  v_operational boolean;
begin
  if v_actor is null then
    return true;
  end if;

  select coalesce(array_agg(r.slug), '{}')
    into v_roles
    from public.profiles p
    join public.user_roles ur on ur.user_id = p.id
    join public.roles r on r.id = ur.role_id
   where p.id = v_actor and p.status = 'ativo';
  if v_roles is null or cardinality(v_roles) = 0 then
    return false;
  end if;

  -- Comando escreve na equipe toda, em qualquer área.
  if v_roles && array['capitania', 'vice-capitania'] then
    return true;
  end if;

  -- Próprio registro: editar ou excluir o que é seu não gera aviso.
  -- Criar registro novo em outro subsistema não vira próprio só
  -- porque a pessoa é a autora. Na área de membros, a própria ficha
  -- é exceção em qualquer ação.
  if p_owner_id is not null and p_owner_id = v_actor
     and (p_action <> 'criar' or p_area = 'membros') then
    return true;
  end if;

  v_operational := v_roles && array['gerente', 'lider_subsistema', 'membro'];

  -- Tarefa atribuída à pessoa, mesmo de outro subsistema: mover e
  -- concluir a própria tarefa é exceção. Criar tarefa nova em outro
  -- subsistema se atribuindo não é.
  if p_area = 'tarefa' and v_operational and p_action <> 'criar'
     and p_assignee_ids is not null and v_actor = any (p_assignee_ids) then
    return true;
  end if;

  -- Compra ligada: compra da tarefa ou do projeto do subsistema da
  -- pessoa, ou da tarefa atribuída a ela, acompanha o trabalho dela.
  -- Aprovar compra continua cercado pelo subsistema da compra.
  if p_area = 'compra' and v_operational and p_action <> 'aprovar' then
    v_own_subs := public.actor_subsystem_ids(v_actor);
    if (p_linked_subsystem_id is not null
          and p_linked_subsystem_id = any (v_own_subs))
       or (p_assignee_ids is not null
          and v_actor = any (p_assignee_ids)) then
      return true;
    end if;
  end if;

  -- Orientador publica comunicado e calendário, sem escrita
  -- operacional. Trainee aprende e não escreve nestas áreas.
  if 'orientador' = any (v_roles)
     and p_area in ('comunicado', 'calendario') then
    return true;
  end if;
  if not v_operational then
    return false;
  end if;

  v_own_subs := public.actor_subsystem_ids(v_actor);
  v_primary_id := public.primary_subsystem_id_of(v_actor);
  v_leadership := v_roles && array['gerente', 'lider_subsistema'];
  select id into v_gestao_id from public.subsystems where slug = 'gestao';

  -- Gerente de Gestão comanda os seis núcleos: área fechada de Gestão,
  -- registro do subsistema Gestão ou de qualquer núcleo estão no
  -- escopo dele. Registro operacional de outro subsistema, não.
  if public.actor_is_gestao_gerente()
     and (v_area_nucleo is not null
          or (v_gestao_id is not null and p_subsystem_id = v_gestao_id)
          or p_nucleo_id is not null) then
    return true;
  end if;

  -- Núcleo da área fechada: Financeiro lança e aprova, Recursos
  -- Humanos cuida de pessoas e seletivos, Patrocínios cuida de
  -- patrocínio, Marketing publica, Qualidade cuida de qualidade e
  -- conhecimento. A área é da equipe: vale também para registro
  -- ligado a outro subsistema (lançamento do caixa, ficha de membro
  -- de Freios pelo RH), porque quem cuida da área é o núcleo.
  -- Compra é a exceção parcial: núcleo Financeiro aprova e acompanha
  -- compra de qualquer subsistema; pedir compra continua sendo do
  -- subsistema que pede (criar fora do próprio subsistema avisa).
  if v_area_nucleo is not null
     and public.actor_in_nucleo(v_area_nucleo)
     and not (p_area = 'compra' and p_action = 'criar'
              and p_subsystem_id is not null
              and not (p_subsystem_id = any (v_own_subs))) then
    return true;
  end if;

  -- Marketing aberto: comunicado e calendário da equipe também são de
  -- qualquer pessoa de Gestão, não só do núcleo de Marketing.
  if p_area in ('comunicado', 'calendario')
     and v_gestao_id is not null
     and v_gestao_id = any (v_own_subs) then
    return true;
  end if;

  -- Planejamento organiza projeto e tarefa de integração: registro
  -- sem subsistema ou de Gestão. Excluir projeto de outro subsistema
  -- continua fora.
  if p_area in ('projeto', 'tarefa') and p_action <> 'excluir'
     and public.actor_in_nucleo(
       'planejamento-estrategico-gestao-projetos')
     and (p_subsystem_id is null
          or (v_gestao_id is not null and p_subsystem_id = v_gestao_id)) then
    return true;
  end if;

  -- Registro ligado a núcleo: quem é do núcleo escreve nele.
  if p_nucleo_id is not null
     and p_nucleo_id = any (public.actor_nucleo_ids(v_actor)) then
    return true;
  end if;

  -- Conhecimento é escrita da equipe para quem já escreve: artigo de
  -- outro subsistema continua aberto, como a proposta prevê.
  if p_area = 'conhecimento' then
    return true;
  end if;

  -- Oficina sem subsistema do item fica fora da cerca.
  if p_area = 'oficina' and p_subsystem_id is null then
    return true;
  end if;

  -- Membros: Gerente e Lider acompanham quem tem o mesmo principal
  -- que eles. Vinculo secundario comum nao vira comando sobre a
  -- ficha de outra pessoa. Membro segue pelos vinculos dele.
  if p_area = 'membros' and v_leadership then
    return p_subsystem_id is not null
      and v_primary_id is not null
      and p_subsystem_id = v_primary_id;
  end if;

  -- Principal e o unico subsistema de comando. Secundario e
  -- participacao: trabalho comum dentro, aprovar e excluir como
  -- Gerente ou Lider fora. Membro participa de todos os vinculos.
  if p_subsystem_id is not null and p_subsystem_id = any (v_own_subs) then
    if p_subsystem_id = v_primary_id or not v_leadership then
      return true;
    end if;
    return p_action not in ('aprovar', 'excluir');
  end if;
  if p_area = 'membros' and p_target_subsystem_ids is not null
     and p_target_subsystem_ids && v_own_subs then
    return true;
  end if;

  return false;
end;
$$;

revoke execute on function public.scope_actor_in_scope(
  text, text, uuid, uuid, uuid, uuid[], uuid, uuid[])
  from public, anon;
grant execute on function public.scope_actor_in_scope(
  text, text, uuid, uuid, uuid, uuid[], uuid, uuid[])
  to authenticated;

comment on function public.scope_actor_in_scope(
  text, text, uuid, uuid, uuid, uuid[], uuid, uuid[]) is
  'Cerca de escopo H3 (0035, 0081): comando so no principal, '
  'participacao no secundario sem aprovar nem excluir. A escrita '
  'da sessao esta dentro do '
  'escopo? Espelho de lib/escopo.ts; permissão de cargo é a RLS.';

-- ---------------------------------------------------------------------
-- 6. Governanca de cargos: Gerente e ultimo gerente pelo principal
-- ---------------------------------------------------------------------
create or replace function public.governance_apply_member_roles_subsystems(
  p_actor_id uuid,
  p_member_id uuid,
  p_role_slugs text[],
  p_subsystem_ids uuid[],
  p_primary_subsystem_id uuid,
  p_bypass_authority boolean,
  p_audit_action text,
  p_nucleo_id uuid default null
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
  v_primary_nucleo_before uuid;
  v_has_primary_nucleo boolean;
  v_gestao_id uuid;
  v_needs_nucleo boolean;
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
  -- Cargo único (0038): mais de um cargo distinto é recusado antes de
  -- qualquer outra conferência de autoridade sobre a troca.
  if cardinality(v_next_roles) > 1 then
    raise exception 'Cada pessoa tem apenas um cargo. Selecione um único cargo para esta pessoa.';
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

  -- Núcleo principal (0038): estado final em Gestão com cargo não
  -- isento exige principal ativo já existente ou p_nucleo_id válido.
  select nm.nucleo_id into v_primary_nucleo_before
  from public.nucleo_members nm
  where nm.user_id = p_member_id and nm.is_primary;
  v_has_primary_nucleo :=
    public.governance_has_primary_nucleo(p_member_id);
  select id into v_gestao_id from public.subsystems where slug = 'gestao';
  v_needs_nucleo := v_gestao_id is not null
    and v_gestao_id = any (v_next_subs)
    and not (cardinality(v_next_roles) = 1
      and public.governance_role_is_nucleo_exempt(v_next_roles[1]));
  if p_nucleo_id is not null then
    if not exists (
      select 1 from public.gestao_nucleos
      where id = p_nucleo_id and is_active) then
      raise exception 'Núcleo de Gestão inválido ou inativo. Selecione um dos núcleos de Gestão ativos.';
    end if;
    if not p_bypass_authority
       and p_nucleo_id is distinct from v_primary_nucleo_before
       and not public.actor_can_manage_nucleos() then
      raise exception 'Núcleo principal só é definido por Capitania, Vice-capitania ou Gerente de Gestão.';
    end if;
  end if;

  -- Ninguém se eleva, exceto o administrador na edição direta e a
  -- aplicação de solicitação aprovada por outro administrador.
  if not p_bypass_authority
     and p_member_id = v_actor and cardinality(v_added_roles) > 0 then
    raise exception 'Você não pode adicionar cargos a si mesmo. Peça a Capitania ou à Vice-capitania.';
  end if;

  if not p_bypass_authority and not v_actor_is_command then
    -- Gerente sem comando: só Líder, de outra pessoa, do subsistema
    -- dele, sem mexer em subsistema nem principal. Trocar o núcleo
    -- principal junto só se ele for Gerente de Gestão (conferido
    -- acima); operação sem mudança nenhuma só retorna sem gravar se
    -- também não houver pendência de núcleo a resolver.
    if cardinality(v_changed_roles) = 0
       and cardinality(v_added_subs) = 0
       and cardinality(v_removed_subs) = 0
       and p_primary_subsystem_id is not distinct from
           v_profile.primary_subsystem_id
       and (p_nucleo_id is null
            or p_nucleo_id is not distinct from v_primary_nucleo_before)
       and not (v_needs_nucleo and p_nucleo_id is null
                and not v_has_primary_nucleo) then
      return; -- nada a fazer
    end if;
    -- Com cargo único, conceder Líder é trocar Membro por Líder e
    -- remover Líder é voltar a Membro: o Gerente faz essa troca no
    -- subsistema dele. Tirar trainee, gerente, orientador, capitania
    -- ou vice de alguém continua decisão de Capitania/Vice, e
    -- operação só de núcleo (sem troca de cargo) também passa aqui.
    if cardinality(v_changed_roles) > 0
       and not (
         (v_next_roles = array['lider_subsistema']
          and (cardinality(v_current_roles) = 0
               or v_current_roles = array['membro']
               or v_current_roles = array['lider_subsistema']))
         or (v_next_roles = array['membro']
             and v_current_roles = array['lider_subsistema'])) then
      raise exception 'Gerente só concede ou remove o cargo Líder, trocando entre Membro e Líder. Os demais cargos são decisão de Capitania e Vice-capitania.';
    end if;
    if cardinality(v_added_subs) > 0 or cardinality(v_removed_subs) > 0 then
      raise exception 'Gerente não altera subsistemas nesta operação. Peça a Capitania ou à Vice-capitania.';
    end if;
    -- Principal é preservado como está: a interface manda o primeiro
    -- subsistema como principal padrão e isso não pode travar a
    -- concessão de Líder nem trocar o principal pelas mãos do Gerente.
    p_primary_subsystem_id := v_profile.primary_subsystem_id;
    if p_member_id = v_actor then
      raise exception 'Você não pode alterar o próprio cargo de Líder nem o próprio núcleo principal nesta operação. Peça a Capitania ou à Vice-capitania.';
    end if;
    if public.primary_subsystem_id_of(v_actor) is null
       or public.primary_subsystem_id_of(v_actor)
          is distinct from v_profile.primary_subsystem_id then
      raise exception 'Gerente só concede ou remove Líder de quem tem o mesmo subsistema principal que ele. Vínculo secundário não basta.';
    end if;
  end if;

  -- Autoridade por cargo alterado (conceder e remover), só no caminho
  -- direto H2. Administrador e solicitação aprovada já passaram pela
  -- autorização própria deles.
  if not p_bypass_authority then
    foreach v_slug in array v_changed_roles loop
      -- Troca Membro <-> Líder do Gerente, já validada acima: o
      -- Membro que sai ou volta nessa troca não exige a autoridade
      -- de Capitania/Vice sobre o cargo Membro.
      if not v_actor_is_command and v_slug = 'membro'
         and ((v_next_roles = array['lider_subsistema']
               and v_current_roles = array['membro'])
              or (v_next_roles = array['membro']
                  and v_current_roles = array['lider_subsistema'])) then
        continue;
      end if;
      if not public.governance_actor_can_grant(v_slug) then
        raise exception 'Cargo % só pode ser concedido ou removido por quem tem autoridade sobre ele na hierarquia.',
          (select label from public.roles where slug = v_slug);
      end if;
    end loop;
  end if;

  if v_profile.status = 'ativo' and cardinality(v_next_roles) = 0 then
    raise exception 'Membro ativo precisa de um cargo. Selecione um cargo ou arquive o cadastro.';
  end if;

  -- Exigência do núcleo principal no estado final (0038). Vale
  -- também quando a gravação só mantém a pessoa em Gestão: pendência
  -- antiga se resolve nesta gravação, com p_nucleo_id, ou a gravação
  -- é recusada. O acesso da pessoa, sem gravação, não é travado.
  if v_needs_nucleo and p_nucleo_id is null
     and not v_has_primary_nucleo then
    raise exception 'Pessoa de Gestão com este cargo precisa de um núcleo principal. Selecione o núcleo principal de Gestão para salvar.';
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

  -- Ultimo gerente do subsistema principal: gerente de vinculo
  -- secundario nao conta como gerente daquele subsistema.
  if v_profile.status = 'ativo' and 'gerente' = any (v_current_roles)
     and v_primary_before is not null
     and not ('gerente' = any (v_next_roles)
              and p_primary_subsystem_id = v_primary_before) then
    if exists (
      select 1 from public.subsystems s
      where s.id = v_primary_before and s.is_active)
       and not exists (
      select 1
      from public.profiles p
      where p.id <> p_member_id
        and p.status = 'ativo'
        and public.user_has_role_slug(p.id, 'gerente')
        and public.primary_subsystem_id_of(p.id) = v_primary_before) then
      raise exception 'Um subsistema ativo ficaria sem gerente. Nomeie o próximo gerente do subsistema antes de tirar o atual.';
    end if;
  end if;

  -- Grava por diferença, tudo na mesma transação. Cargo troca
  -- apagando o anterior antes de inserir o novo: com o índice único
  -- da 0038, inserir primeiro violaria o cargo único no meio da troca.
  delete from public.user_roles
  where user_id = p_member_id
    and role_id in (select id from public.roles
                     where slug = any (v_removed_roles));
  insert into public.user_roles (user_id, role_id, granted_by)
  select p_member_id, r.id, v_actor
  from public.roles r
  where r.slug = any (v_added_roles)
  on conflict do nothing;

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
  -- Subsistema principal no perfil sob a flag interna: a troca já
  -- foi autorizada e validada acima, e administrador sem
  -- members.manage não pode esbarrar na guarda do perfil aqui.
  perform set_config('app.governance_rpc', 'on', true);
  update public.profiles
     set primary_subsystem_id = p_primary_subsystem_id
   where id = p_member_id
     and primary_subsystem_id is distinct from p_primary_subsystem_id;
  perform set_config('app.governance_rpc', 'off', true);

  -- Núcleo principal informado vira o principal, preservando vínculo
  -- e liderança. Sem p_nucleo_id, o principal atual fica como está.
  if p_nucleo_id is not null then
    perform public.governance_apply_primary_nucleo(
      p_member_id, p_nucleo_id);
  end if;

  -- Selo cai ao virar trainee, auditado pelos triggers da 0033. A flag
  -- marca que esta aplicação já validou o último administrador acima.
  if v_seal_falls then
    perform set_config('app.governance_rpc', 'on', true);
    delete from public.system_admins where user_id = p_member_id;
    perform set_config('app.governance_rpc', 'off', true);
  end if;

  -- Auditoria explícita pedida pelo chamador (edição direta do
  -- administrador), só quando houve mudança real de cargo,
  -- subsistema, principal, núcleo principal ou queda do selo.
  if p_audit_action is not null
     and (
       cardinality(v_changed_roles) > 0
       or cardinality(v_added_subs) > 0
       or cardinality(v_removed_subs) > 0
       or p_primary_subsystem_id is distinct from v_primary_before
       or (p_nucleo_id is not null
           and p_nucleo_id is distinct from v_primary_nucleo_before)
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
          'primary_subsystem_id', v_primary_before,
          'nucleo_id', v_primary_nucleo_before),
        'depois', jsonb_build_object(
          'role_slugs', to_jsonb(v_next_roles),
          'subsystem_ids', to_jsonb(v_next_subs),
          'primary_subsystem_id', p_primary_subsystem_id,
          'nucleo_id', coalesce(p_nucleo_id, v_primary_nucleo_before)),
        'selo_caiu', v_seal_falls));
  end if;
end;
$$;

revoke execute on function public.governance_apply_member_roles_subsystems(
  uuid, uuid, text[], uuid[], uuid, boolean, text, uuid)
  from public, anon, authenticated;

comment on function public.governance_apply_member_roles_subsystems(
  uuid, uuid, text[], uuid[], uuid, boolean, text, uuid) is
  'Aplicação interna de cargo único, subsistemas e núcleo principal '
  '(0038, 0081): Gerente concede Lider so no mesmo principal e '
  'ultimo gerente conta so pelo principal. Corpo da 0037 mais '
  'recusa de mais de um cargo, exigência '
  'de núcleo principal em Gestão para cargo não isento (existente ou '
  'p_nucleo_id) e troca de cargo apagando antes de inserir. Sem '
  'bypass, autoridade H2; com bypass, só edição direta do '
  'administrador e solicitação aprovada. Sem execute para a API.';

-- ---------------------------------------------------------------------
-- 7. Arquivar: ultimos contados pela lideranca valida
-- ---------------------------------------------------------------------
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

  -- Ultimo gerente ativo do subsistema principal dele.
  if 'gerente' = any (v_roles)
     and public.primary_subsystem_id_of(old.id) is not null then
    v_sub := public.primary_subsystem_id_of(old.id);
    if exists (
      select 1 from public.subsystems s
      where s.id = v_sub and s.is_active)
       and not exists (
      select 1 from public.profiles p
      where p.id <> old.id and p.status = 'ativo'
        and public.user_has_role_slug(p.id, 'gerente')
        and public.primary_subsystem_id_of(p.id) = v_sub) then
      raise exception 'Um subsistema ativo ficaria sem gerente. Nomeie o próximo gerente do subsistema antes de arquivar o atual.';
    end if;
  end if;

  -- Ultima lideranca valida de nucleo ativo.
  for v_nucleo in
    select nm.nucleo_id
    from public.nucleo_members nm
    join public.gestao_nucleos gn on gn.id = nm.nucleo_id
    where nm.user_id = old.id and gn.is_active
      and public.is_nucleo_leader_valid(old.id, nm.nucleo_id)
  loop
    if not exists (
      select 1 from public.profiles p
      where p.id <> old.id
        and public.is_nucleo_leader_valid(p.id, v_nucleo)) then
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

-- ---------------------------------------------------------------------
-- 8. Nucleo: nomeacao so com Gestao principal, ultimo pela valida
-- ---------------------------------------------------------------------
create or replace function public.guard_nucleo_member_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_others bigint;
begin
  if auth.uid() is null
     or coalesce(current_setting('app.governance_rpc', true), '') = 'on' then
    return coalesce(new, old);
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));
  if not public.actor_can_manage_nucleos() then
    raise exception 'Vínculo e liderança de núcleo só são alterados por Capitania, Vice-capitania ou Gerente de Gestão.';
  end if;
  -- Ninguém se nomeia líder de núcleo.
  if tg_op in ('INSERT', 'UPDATE') and new.is_leader
     and new.user_id = auth.uid()
     and (tg_op = 'INSERT' or not old.is_leader) then
    raise exception 'Você não pode se nomear líder de núcleo. Peça a Capitania, à Vice-capitania ou ao Gerente de Gestão.';
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.is_leader then
    if not exists (
      select 1 from public.profiles p
      where p.id = new.user_id and p.status = 'ativo') then
      raise exception 'Líder de núcleo precisa ser pessoa ativa da equipe.';
    end if;
    if exists (
      select 1 from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      where ur.user_id = new.user_id and r.slug = 'trainee') then
      raise exception 'Trainee não lidera núcleo. Efetive a pessoa antes de nomear a liderança.';
    end if;
    if public.primary_subsystem_id_of(new.user_id) is distinct from (
      select s.id from public.subsystems s where s.slug = 'gestao') then
      raise exception 'Liderança de núcleo só vale com Gestão como subsistema principal. Quem tem outro principal participa do núcleo sem liderar.';
    end if;
  end if;
  -- Último núcleo principal de quem precisa dele (0038): pessoa de
  -- Gestão com cargo não isento não fica sem principal por remoção
  -- nem por desmarcação. Definir outro principal antes, sair de
  -- Gestão ou virar gerente, capitania ou vice-capitania libera.
  if tg_op = 'DELETE' and old.is_primary
     and public.governance_member_needs_primary_nucleo(old.user_id)
     and not exists (
       select 1 from public.nucleo_members nm
       where nm.user_id = old.user_id and nm.is_primary
         and nm.nucleo_id <> old.nucleo_id) then
    raise exception 'Esta pessoa é de Gestão e precisa de um núcleo principal. Defina outro núcleo principal antes de remover este, ou tire a pessoa de Gestão ou mude o cargo para Gerente, Capitania ou Vice-capitania.';
  end if;
  if tg_op = 'UPDATE' and old.is_primary
     and (not new.is_primary or new.user_id <> old.user_id)
     and public.governance_member_needs_primary_nucleo(old.user_id)
     and not exists (
       select 1 from public.nucleo_members nm
       where nm.user_id = old.user_id and nm.is_primary
         and nm.nucleo_id <> old.nucleo_id) then
    raise exception 'Esta pessoa é de Gestão e precisa de um núcleo principal. Defina outro núcleo principal antes de desmarcar este, ou tire a pessoa de Gestão ou mude o cargo para Gerente, Capitania ou Vice-capitania.';
  end if;
  -- Núcleo ativo que já teve líder não fica sem: nomear o próximo
  -- antes de tirar o atual (troca pela RPC set_nucleo_leader entra com
  -- a nova liderança primeiro, então esta guarda enxerga o substituto).
  if tg_op = 'DELETE' and old.is_leader then
    select count(*) into v_others
    from public.profiles p
    where p.id <> old.user_id
      and public.is_nucleo_leader_valid(p.id, old.nucleo_id);
    if v_others = 0 and exists (
      select 1 from public.gestao_nucleos gn
      where gn.id = old.nucleo_id and gn.is_active) then
      raise exception 'O núcleo ficaria sem líder. Nomeie a próxima liderança antes de tirar a atual.';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.is_leader
     and (not new.is_leader or new.nucleo_id <> old.nucleo_id
          or new.user_id <> old.user_id) then
    select count(*) into v_others
    from public.profiles p
    where p.id <> old.user_id
      and public.is_nucleo_leader_valid(p.id, old.nucleo_id);
    if v_others = 0 and exists (
      select 1 from public.gestao_nucleos gn
      where gn.id = old.nucleo_id and gn.is_active) then
      raise exception 'O núcleo ficaria sem líder. Nomeie a próxima liderança antes de tirar a atual.';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

revoke execute on function public.guard_nucleo_member_write()
  from public, anon, authenticated;

drop trigger if exists nucleo_members_guard on public.nucleo_members;
create trigger nucleo_members_guard
  before insert or update or delete on public.nucleo_members
  for each row execute function public.guard_nucleo_member_write();

-- ---------------------------------------------------------------------
-- 9. Troca e nomeacao de nucleo na mesma regra
-- ---------------------------------------------------------------------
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
       and public.is_nucleo_leader_valid(p_user, nm.nucleo_id)
       and not exists (
         select 1 from public.profiles other
          where other.id <> p_user
            and public.is_nucleo_leader_valid(other.id, nm.nucleo_id))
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
    if public.is_nucleo_leader_valid(p_user_id, p_nucleo_id)
       and not exists (
      select 1 from public.profiles p
      where p.id <> p_user_id
        and public.is_nucleo_leader_valid(p.id, p_nucleo_id)) then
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
    if p_is_leader then
      if not exists (
        select 1 from public.profiles
        where id = p_user_id and status = 'ativo') then
        raise exception 'Líder de núcleo precisa ser pessoa ativa da equipe.';
      end if;
      if public.user_has_role_slug(p_user_id, 'trainee') then
        raise exception 'Trainee não lidera núcleo. Efetive a pessoa antes de nomear a liderança.';
      end if;
      if public.primary_subsystem_id_of(p_user_id) is distinct from (
        select s.id from public.subsystems s where s.slug = 'gestao') then
        raise exception 'Liderança de núcleo só vale com Gestão como subsistema principal. Quem tem outro principal participa do núcleo sem liderar.';
      end if;
    end if;
    -- Troca de nucleo de quem lidera sozinho o atual: recusar ate
    -- nomear a proxima lideranca daquele nucleo.
    if v_current.nucleo_id is not null
       and v_current.nucleo_id <> p_nucleo_id
       and public.is_nucleo_leader_valid(p_user_id, v_current.nucleo_id)
       and not exists (
         select 1 from public.profiles p
         where p.id <> p_user_id
           and public.is_nucleo_leader_valid(p.id, v_current.nucleo_id)) then
      select name into v_current_name
      from public.gestao_nucleos where id = v_current.nucleo_id;
      raise exception 'O núcleo % ficaria sem liderança. Nomeie a próxima pessoa líder antes de trocar esta pessoa de núcleo.', v_current_name;
    end if;
    if v_existing.nucleo_id is not null
       and public.is_nucleo_leader_valid(p_user_id, p_nucleo_id)
       and not p_is_leader and not exists (
         select 1 from public.profiles p
         where p.id <> p_user_id
           and public.is_nucleo_leader_valid(p.id, p_nucleo_id)) then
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
  if public.user_has_role_slug(p_user_id, 'trainee') then
    raise exception 'Trainee não lidera núcleo. Efetive a pessoa antes de nomear a liderança.';
  end if;
  if public.primary_subsystem_id_of(p_user_id) is distinct from (
    select s.id from public.subsystems s where s.slug = 'gestao') then
    raise exception 'Liderança de núcleo só vale com Gestão como subsistema principal. Quem tem outro principal participa do núcleo sem liderar.';
  end if;

  select * into v_current
  from public.nucleo_members
  where user_id = p_user_id;
  if v_current.nucleo_id is not null
     and v_current.nucleo_id <> p_nucleo_id
     and public.is_nucleo_leader_valid(p_user_id, v_current.nucleo_id)
     and not exists (
       select 1 from public.profiles p
       where p.id <> p_user_id
         and public.is_nucleo_leader_valid(p.id, v_current.nucleo_id)) then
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

-- ---------------------------------------------------------------------
-- 10. RIC: responsavel pela lideranca valida de Qualidade
-- ---------------------------------------------------------------------
create or replace function public.ric_responsible_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  with leaders as (
    select p.id as user_id
    from public.profiles p
    where public.is_nucleo_leader_by_slug(
      p.id, 'qualidade-processos-gestao-conhecimento')
  )
  select user_id from leaders
  union all
  select ur.user_id
  from public.user_roles ur
  join public.roles r on r.id = ur.role_id
  join public.profiles p on p.id = ur.user_id
  where r.slug in ('capitania', 'vice-capitania') and p.status = 'ativo'
    and not exists (select 1 from leaders)
$$;

revoke execute on function public.ric_responsible_ids()
  from public, anon;
grant execute on function public.ric_responsible_ids()
  to authenticated, service_role;

comment on function public.ric_responsible_ids() is
  'Responsavel do RIC (0058, 0081): lideranca valida do nucleo '
  'Qualidade, com Gestao principal. Sem lideranca valida, Capitania '
  'e Vice-capitania recebem os avisos do processo.';
