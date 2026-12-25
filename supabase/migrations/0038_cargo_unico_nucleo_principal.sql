-- Calangoverso: 0038, cargo único e núcleo principal obrigatório de
-- Gestão (2026-12-25). Aditiva e idempotente. Aplicar depois da 0037,
-- antes do deploy da interface nova. Não apaga dado além dos cargos
-- excedentes da transição declarada abaixo e não toca no selo
-- (system_admins) nem na função Piloto (profiles.is_pilot).
--
-- Regra nova de Marcelo:
-- 1. Cada pessoa tem apenas UM cargo. Na transição, quem tem mais de
--    um mantém o maior na hierarquia capitania > vice-capitania >
--    gerente > lider_subsistema > orientador > membro > trainee
--    (orientador acima de membro para não perder a consulta sensível;
--    slug desconhecido/legado fica abaixo de todos e só é mantido se
--    for o único cargo da pessoa). Os cargos removidos são declarados
--    em audit_logs (ação cargo_unico_transicao_0038) e em
--    member_history, além dos triggers de histórico/auditoria que já
--    registram cada remoção em user_roles. Pessoa ativa sem nenhum
--    cargo recebe membro, também declarado: ninguém ativo fica sem
--    cargo. O selo técnico é preservado como está, mesmo se a pessoa
--    mantiver trainee (selo continua existindo, inativo enquanto for
--    trainee, como já era). Depois da transição, índice único em
--    user_roles(user_id) barra um segundo cargo no banco.
-- 2. Pessoa do subsistema Gestão (slug gestao) cujo cargo não é
--    gerente, capitania nem vice-capitania precisa de um núcleo
--    principal ativo (um dos seis gestao_nucleos, em nucleo_members
--    com is_primary). Gerente de qualquer subsistema, capitania e
--    vice-capitania são isentos. Quem já está em Gestão sem núcleo
--    principal NÃO tem o acesso travado: vira pendência declarada na
--    view member_nucleo_pendency. Mas toda nova gravação pelas RPCs
--    que coloque ou mantenha a pessoa em Gestão com cargo não isento
--    exige núcleo principal já existente ou p_nucleo_id na chamada.
--    Remover ou desmarcar o último núcleo principal de quem precisa
--    dele é recusado (trigger em nucleo_members e RPC
--    set_nucleo_member); sair de Gestão ou virar cargo isento libera.
--
-- Assinaturas (parâmetro novo sempre opcional, no fim; chamada antiga
-- sem p_nucleo_id continua resolvendo para a função nova, e a
-- assinatura antiga é dropada explicitamente para não gerar
-- ambiguidade de overload no Postgres/PostgREST):
--   approve_registration(p_user_id uuid, p_role_slug text,
--     p_subsystem_id uuid default null, p_nucleo_id uuid default null)
--   assign_member_roles_subsystems(p_member_id uuid,
--     p_role_slugs text[], p_subsystem_ids uuid[],
--     p_primary_subsystem_id uuid, p_nucleo_id uuid default null)
--   governance_apply_member_roles_subsystems(p_actor_id uuid,
--     p_member_id uuid, p_role_slugs text[], p_subsystem_ids uuid[],
--     p_primary_subsystem_id uuid, p_bypass_authority boolean,
--     p_audit_action text, p_nucleo_id uuid default null) [interna]
--   request_role_change(p_member_id uuid, p_role_slugs text[],
--     p_subsystem_ids uuid[], p_primary_subsystem_id uuid,
--     p_justification text, p_nucleo_id uuid default null)
--   decide_role_change_request(p_request_id uuid, p_approve boolean,
--     p_decision_note text) [inalterada; aplica o núcleo guardado na
--     solicitação via governance_apply]
--   set_nucleo_member(p_user_id uuid, p_nucleo_id uuid,
--     p_is_member boolean, p_is_primary boolean default false,
--     p_is_leader boolean default false) [inalterada]
--
-- p_nucleo_id informado é validado (núcleo ativo) e gravado como
-- principal mesmo se a pessoa for isenta ou não estiver em Gestão:
-- é instrução explícita de quem chama, e a pendência só é cobrada de
-- quem precisa. Na governança sem bypass, trocar o núcleo principal
-- continua sendo ato de Capitania, Vice-capitania ou Gerente de
-- Gestão (actor_can_manage_nucleos); administrador na edição direta
-- e solicitação aprovada aplicam pelo bypass já autorizado na 0037.
-- Com cargo único, o Gerente conceder Líder vira a troca Membro ->
-- Líder (e remover vira Líder -> Membro) no subsistema dele; tirar
-- trainee, gerente, orientador, capitania ou vice de alguém continua
-- exigindo a autoridade de Capitania/Vice sobre o cargo que sai.
-- Na solicitação, o núcleo pedido fica em
-- role_change_requests.requested_nucleo_id e só é gravado na
-- aprovação. Solicitação pendente antiga com dois cargos não é
-- apagada nem convertida: a aprovação reaplica as validações e é
-- recusada, e o caminho é recusar com nota ou cancelar e solicitar
-- de novo com um cargo só.

-- ---------------------------------------------------------------------------
-- 1. Helpers internos da regra (sem execute para a API)
-- ---------------------------------------------------------------------------

-- Rank de transição: maior vence. Slug desconhecido vale 0.
create or replace function public.governance_role_rank(p_slug text)
returns integer
language sql
immutable
as $$
  select case public.governance_normalize_role_slug(p_slug)
    when 'capitania' then 7
    when 'vice-capitania' then 6
    when 'gerente' then 5
    when 'lider_subsistema' then 4
    when 'orientador' then 3
    when 'membro' then 2
    when 'trainee' then 1
    else 0
  end;
$$;

revoke execute on function public.governance_role_rank(text)
  from public, anon, authenticated;

-- Cargo isento da exigência de núcleo principal em Gestão.
create or replace function public.governance_role_is_nucleo_exempt(
  p_slug text
)
returns boolean
language sql
immutable
as $$
  select public.governance_normalize_role_slug(p_slug)
    in ('capitania', 'vice-capitania', 'gerente');
$$;

revoke execute on function public.governance_role_is_nucleo_exempt(text)
  from public, anon, authenticated;

-- A pessoa, no estado atual, precisa de núcleo principal? Está em
-- Gestão e o maior cargo dela (o único, depois da transição) não é
-- isento. Sem cargo em Gestão também precisa: isento é só os três.
-- Status não entra: arquivar não libera, sair de Gestão ou virar
-- isento libera. A pendência de acesso (view) é só de quem está ativo.
create or replace function public.governance_member_needs_primary_nucleo(
  p_user uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
      select 1 from public.profiles p where p.id = p_user)
    and exists (
      select 1
      from public.subsystem_members sm
      join public.subsystems s on s.id = sm.subsystem_id
      where sm.user_id = p_user and s.slug = 'gestao')
    and coalesce((
      select not public.governance_role_is_nucleo_exempt(r.slug)
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      where ur.user_id = p_user
      order by public.governance_role_rank(r.slug) desc, r.slug
      limit 1
    ), true);
$$;

revoke execute on function public.governance_member_needs_primary_nucleo(uuid)
  from public, anon, authenticated;

-- Já tem núcleo principal ativo?
create or replace function public.governance_has_primary_nucleo(
  p_user uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.nucleo_members nm
    join public.gestao_nucleos gn on gn.id = nm.nucleo_id
    where nm.user_id = p_user and nm.is_primary and gn.is_active);
$$;

revoke execute on function public.governance_has_primary_nucleo(uuid)
  from public, anon, authenticated;

-- Grava p_nucleo_id como principal da pessoa, preservando vínculo e
-- liderança dos núcleos em que ela já está. A troca desmarca o
-- principal anterior sob a flag app.governance_rpc (a mesma da 0033):
-- sem ela, o trigger de guarda recusaria o estado intermediário sem
-- principal, mesmo com o novo principal entrando na mesma transação.
-- Quem chama já validou autoridade e a exigência; aqui só valida que
-- o núcleo existe e está ativo. Erro no meio desfaz a transação
-- inteira da RPC chamadora, nunca sobra pessoa sem principal por
-- causa desta troca.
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
  'Grava o núcleo principal (0038): valida núcleo ativo, desmarca o '
  'anterior e marca o novo na mesma transação, preservando vínculo e '
  'liderança. Uso interno das RPCs de governança, sem execute na API.';

-- ---------------------------------------------------------------------------
-- 2. Guarda do vínculo de núcleo: a da 0033 mais o último principal
-- ---------------------------------------------------------------------------
-- Corpo da 0033 preservado (autoridade, autonomeação de líder, trainee
-- líder, núcleo sem líder) e acréscimo: remover ou desmarcar o último
-- núcleo principal de quem precisa dele (Gestão com cargo não isento)
-- é recusado. Trocar o principal é pela RPC set_nucleo_member com
-- p_is_primary no núcleo novo, que desmarca o anterior sob a flag
-- interna; sair de Gestão ou virar gerente/capitania/vice libera.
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
    from public.nucleo_members nm
    join public.profiles p on p.id = nm.user_id
    where nm.nucleo_id = old.nucleo_id and nm.is_leader
      and nm.user_id <> old.user_id and p.status = 'ativo';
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
    from public.nucleo_members nm
    join public.profiles p on p.id = nm.user_id
    where nm.nucleo_id = old.nucleo_id and nm.is_leader
      and nm.user_id <> old.user_id and p.status = 'ativo';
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

-- As policies de escrita direta em nucleo_members (0033) chamam
-- actor_can_manage_nucleos() como a pessoa da sessão, mas a função
-- não tinha execute para authenticated: escrita direta morria com
-- permission denied antes de chegar à guarda, em vez da recusa em
-- português. A função só diz se a própria sessão pode gerenciar
-- núcleos; conceder execute não abre dado nenhum.
grant execute on function public.actor_can_manage_nucleos()
  to authenticated;

-- Guarda do perfil: a da 0035 (RH edita ficha institucional) mais a
-- flag interna das RPCs de governança. Sem ela, administrador sem
-- members.manage decidindo solicitação (ou editando direto) que troca
-- o subsistema principal esbarrava na guarda ao gravar
-- profiles.primary_subsystem_id, mesmo com a troca já autorizada e
-- validada na RPC. A flag só é ligada dentro das RPCs security
-- definer, depois da validação, como já valia para selo, núcleo e
-- função Piloto; escrita direta continua com a guarda inteira.
create or replace function public.guard_profile_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.is_pilot is distinct from old.is_pilot
     and coalesce(current_setting('app.governance_rpc', true), '') <> 'on' then
    if old.id = auth.uid() then
      raise exception 'Função Piloto não é concedida nem removida pela própria pessoa. Peça a Capitania ou à Vice-capitania.';
    end if;
    if not public.governance_actor_has_role(
         array['capitania', 'vice-capitania']) then
      raise exception 'Função Piloto só é concedida ou removida pela Capitania ou pela Vice-capitania.';
    end if;
  end if;
  if coalesce(current_setting('app.governance_rpc', true), '') <> 'on'
     and not public.has_permission('members.manage') then
    if public.actor_in_nucleo('recursos-humanos')
       and old.id <> auth.uid() then
      -- RH em ficha de terceiro: institucional sim, identidade e
      -- status não.
      if new.email is distinct from old.email
         or new.id is distinct from old.id
         or new.status is distinct from old.status then
        raise exception 'Recursos Humanos edita a ficha institucional, mas não e-mail nem status do membro. Arquivar é decisão da Capitania ou da Vice-capitania.';
      end if;
    elsif new.email is distinct from old.email
       or new.id is distinct from old.id
       or new.entry_date is distinct from old.entry_date
       or new.entry_season_id is distinct from old.entry_season_id
       or new.primary_subsystem_id is distinct from old.primary_subsystem_id
       or (new.status is distinct from old.status
           and new.status <> 'arquivado')
       or (new.status is distinct from old.status
           and old.id <> auth.uid()) then
      raise exception 'Sem permissão para alterar dados institucionais do perfil.';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Transição para cargo único + índice único
-- ---------------------------------------------------------------------------
-- Idempotente: reaplicar não encontra ninguém com dois cargos nem
-- ativo sem cargo e não duplica auditoria. O selo não é tocado.
do $$
declare
  v_user uuid;
  v_slugs text[];
  v_labels text[];
  v_kept text;
  v_removed text[];
begin
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));

  for v_user in
    select user_id from public.user_roles
    group by user_id having count(*) > 1
  loop
    select array_agg(r.slug
             order by public.governance_role_rank(r.slug) desc, r.slug),
           array_agg(r.label
             order by public.governance_role_rank(r.slug) desc, r.slug)
      into v_slugs, v_labels
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
     where ur.user_id = v_user;
    v_kept := v_slugs[1];
    v_removed := v_slugs[2:];

    insert into public.audit_logs
      (actor_id, table_name, record_id, action, details)
    values (
      auth.uid(), 'profiles', v_user::text,
      'cargo_unico_transicao_0038',
      jsonb_build_object(
        'regra', 'cargo_unico_0038',
        'member_id', v_user,
        'kept_role_slug', v_kept,
        'removed_role_slugs', to_jsonb(v_removed),
        'selo_preservado', exists (
          select 1 from public.system_admins where user_id = v_user)));
    insert into public.member_history
      (member_id, event_type, detail, actor_id)
    values (
      v_user, 'cargo',
      'Cargo único (0038): mantido ' || v_labels[1]
        || '; removido(s): '
        || array_to_string(v_labels[2:], ', ') || '.',
      auth.uid());

    -- Os triggers de user_roles registram cada remoção também em
    -- member_history (Cargo removido: ...) e em audit_logs.
    delete from public.user_roles
    where user_id = v_user
      and role_id in (select id from public.roles
                       where slug = any (v_removed));
  end loop;

  -- Pessoa ativa sem cargo recebe membro, declarado. Arquivado sem
  -- cargo fica como está: reativação é decisão nomeada, não daqui.
  for v_user in
    select p.id from public.profiles p
    where p.status = 'ativo'
      and not exists (
        select 1 from public.user_roles ur where ur.user_id = p.id)
  loop
    insert into public.user_roles (user_id, role_id, granted_by)
    select v_user, id, null from public.roles where slug = 'membro'
    on conflict do nothing;
    if found then
      insert into public.audit_logs
        (actor_id, table_name, record_id, action, details)
      values (
        auth.uid(), 'profiles', v_user::text,
        'cargo_unico_transicao_0038',
        jsonb_build_object(
          'regra', 'cargo_unico_0038',
          'member_id', v_user,
          'kept_role_slug', 'membro',
          'removed_role_slugs', '[]'::jsonb,
          'motivo', 'pessoa ativa sem cargo',
          'selo_preservado', exists (
            select 1 from public.system_admins where user_id = v_user)));
      insert into public.member_history
        (member_id, event_type, detail, actor_id)
      values (
        v_user, 'cargo',
        'Cargo único (0038): pessoa ativa sem cargo recebeu Membro.',
        auth.uid());
    end if;
  end loop;
end;
$$;

create unique index if not exists user_roles_one_role_per_user
  on public.user_roles (user_id);

comment on index public.user_roles_one_role_per_user is
  'Cargo único por pessoa (0038): um segundo cargo em user_roles é '
  'recusado pelo banco, inclusive por escrita direta. Troca de cargo '
  'apaga o anterior e insere o novo na mesma transação.';

-- ---------------------------------------------------------------------------
-- 4. Núcleo pedido na solicitação de cargo
-- ---------------------------------------------------------------------------
alter table public.role_change_requests
  add column if not exists requested_nucleo_id uuid
    references public.gestao_nucleos (id) on delete set null;

comment on column public.role_change_requests.requested_nucleo_id is
  'Núcleo principal de Gestão pedido na solicitação (0038): guardado '
  'no pedido e gravado como principal só na aprovação, via '
  'governance_apply. Nulo mantém o principal atual; se o pedido '
  'coloca ou mantém a pessoa em Gestão com cargo não isento e ela '
  'não tem principal, o pedido sem núcleo é recusado.';

-- ---------------------------------------------------------------------------
-- 5. Aplicação de cargos e subsistemas: corpo da 0037 mais a regra nova
-- ---------------------------------------------------------------------------
-- Mudanças sobre a 0037: recusa mais de um cargo distinto, exige
-- núcleo principal quando o estado final é Gestão com cargo não
-- isento (já existente ou p_nucleo_id), grava p_nucleo_id como
-- principal e troca de cargo apaga antes de inserir, para não violar
-- o índice único. Autoridade, últimos protegidos e selo caindo ao
-- virar trainee continuam exatamente como na 0037.
drop function if exists public.governance_apply_member_roles_subsystems(
  uuid, uuid, text[], uuid[], uuid, boolean, text);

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
  '(0038): corpo da 0037 mais recusa de mais de um cargo, exigência '
  'de núcleo principal em Gestão para cargo não isento (existente ou '
  'p_nucleo_id) e troca de cargo apagando antes de inserir. Sem '
  'bypass, autoridade H2; com bypass, só edição direta do '
  'administrador e solicitação aprovada. Sem execute para a API.';

-- RPC pública, p_nucleo_id opcional no fim: administrador ativo edita
-- direto qualquer pessoa, inclusive si mesmo, com auditoria explícita;
-- quem não é administrador segue a governança H2 da 0034/0037.
drop function if exists public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid);

create or replace function public.assign_member_roles_subsystems(
  p_member_id uuid,
  p_role_slugs text[],
  p_subsystem_ids uuid[],
  p_primary_subsystem_id uuid,
  p_nucleo_id uuid default null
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
    case when v_is_admin then 'admin_direct_role_edit' end,
    p_nucleo_id);
end;
$$;

revoke execute on function public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid, uuid) from public, anon;
grant execute on function public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid, uuid) to authenticated;

comment on function public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid, uuid) is
  'Cargo único, subsistemas, principal e núcleo principal (0038): '
  'transacional, por diferença. Mais de um cargo distinto é '
  'recusado; Gestão com cargo não isento (gerente, capitania e vice '
  'são isentos) exige núcleo principal existente ou p_nucleo_id, que '
  'é gravado como principal. Administrador ativo edita direto '
  'qualquer pessoa, inclusive o próprio cargo, com auditoria '
  'explícita e últimos protegidos. Sem o selo, vale a governança H2.';

-- ---------------------------------------------------------------------------
-- 6. Solicitar mudança de cargo: um cargo só, núcleo guardado no pedido
-- ---------------------------------------------------------------------------
drop function if exists public.request_role_change(
  uuid, text[], uuid[], uuid, text);

create or replace function public.request_role_change(
  p_member_id uuid,
  p_role_slugs text[],
  p_subsystem_ids uuid[],
  p_primary_subsystem_id uuid,
  p_justification text,
  p_nucleo_id uuid default null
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
  v_final_subs uuid[];
  v_primary_nucleo_before uuid;
  v_gestao_id uuid;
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

  -- Cargo pedido: válido, dos sete da hierarquia, exatamente um, com
  -- alias de interface canonizado e sem duplicata.
  if p_role_slugs is null or cardinality(p_role_slugs) = 0 then
    raise exception 'Selecione um cargo para a solicitação.';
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
  if cardinality(v_requested_roles) > 1 then
    raise exception 'Cada pessoa tem apenas um cargo. Solicite um único cargo.';
  end if;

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

  if p_nucleo_id is not null and not exists (
    select 1 from public.gestao_nucleos
    where id = p_nucleo_id and is_active) then
    raise exception 'Núcleo de Gestão inválido ou inativo. Selecione um dos núcleos de Gestão ativos.';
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
  select nm.nucleo_id into v_primary_nucleo_before
  from public.nucleo_members nm
  where nm.user_id = p_member_id and nm.is_primary;

  -- Núcleo principal (0038): pedido que coloca ou mantém a pessoa em
  -- Gestão com cargo não isento exige principal já existente ou
  -- p_nucleo_id na solicitação, guardado para a decisão aplicar.
  v_final_subs := coalesce(v_requested_subs, v_current_subs);
  select id into v_gestao_id from public.subsystems where slug = 'gestao';
  if v_gestao_id is not null
     and v_gestao_id = any (v_final_subs)
     and not public.governance_role_is_nucleo_exempt(
       v_requested_roles[1])
     and p_nucleo_id is null
     and not public.governance_has_primary_nucleo(p_member_id) then
    raise exception 'Pessoa de Gestão com este cargo precisa de um núcleo principal. Selecione o núcleo principal de Gestão na solicitação.';
  end if;

  -- Mudança real: cargo diferente, subsistemas e principal
  -- diferentes quando a lista foi enviada, ou núcleo principal novo.
  if v_requested_roles = v_current_roles
     and (
       p_subsystem_ids is null
       or (
         v_requested_subs = v_current_subs
         and p_primary_subsystem_id is not distinct from
             v_target.primary_subsystem_id
       )
     )
     and (p_nucleo_id is null
          or p_nucleo_id is not distinct from v_primary_nucleo_before) then
    raise exception 'A solicitação não muda nada: o cargo pedido já é o cargo atual desta pessoa.';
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
    requested_nucleo_id, justification)
  values (
    p_member_id, v_actor, v_current_roles, v_requested_roles,
    v_requested_subs, p_primary_subsystem_id, p_nucleo_id,
    btrim(p_justification))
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
      'requested_primary_subsystem_id', p_primary_subsystem_id,
      'requested_nucleo_id', p_nucleo_id));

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
  uuid, text[], uuid[], uuid, text, uuid) from public, anon;
grant execute on function public.request_role_change(
  uuid, text[], uuid[], uuid, text, uuid) to authenticated;

comment on function public.request_role_change(
  uuid, text[], uuid[], uuid, text, uuid) is
  'Solicita mudança de cargo (0038): exatamente um cargo; pessoa '
  'ativa pede para si sempre e para outra pessoa só Capitania, Vice, '
  'Gerente ou Líder. Administrador é recusado e orientado a editar '
  'direto. Pedido em Gestão com cargo não isento exige núcleo '
  'principal existente ou p_nucleo_id, guardado em '
  'requested_nucleo_id para a aprovação aplicar. Grava snapshot, uma '
  'pendente por alvo, notifica administradores e audita.';

-- ---------------------------------------------------------------------------
-- 7. Decidir a solicitação: mesma assinatura, reaplica a regra nova
-- ---------------------------------------------------------------------------
-- Corpo da 0037 com o núcleo guardado passado à governance_apply,
-- que reaplica cargo único, núcleo principal, últimos protegidos e
-- selo na mesma transação da decisão. Aprovação recusada por essas
-- validações não muda a solicitação: continua pendente para recusar
-- com nota ou cancelar.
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

    -- Mesmas proteções da edição direta do administrador, incluindo
    -- cargo único e núcleo principal, na mesma transação da decisão.
    perform public.governance_apply_member_roles_subsystems(
      v_actor, v_request.member_id, v_request.requested_role_slugs,
      v_next_subs, v_next_primary, true, null,
      v_request.requested_nucleo_id);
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
      'requested_nucleo_id', v_request.requested_nucleo_id,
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
  'Decide solicitação de cargo (0038): só administrador ativo, nunca '
  'a própria solicitação nem solicitação sobre si. Recusa exige nota. '
  'Aprovação confere o snapshot e reaplica cargo único, núcleo '
  'principal (requested_nucleo_id), últimos protegidos e selo via '
  'governance_apply, notifica solicitante e alvo e audita.';

-- ---------------------------------------------------------------------------
-- 8. Aprovação de cadastro: núcleo principal quando Gestão exige
-- ---------------------------------------------------------------------------
drop function if exists public.approve_registration(uuid, text, uuid);

create or replace function public.approve_registration(
  p_user_id uuid,
  p_role_slug text,
  p_subsystem_id uuid default null,
  p_nucleo_id uuid default null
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
  v_gestao_id uuid;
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
  if p_nucleo_id is not null and not exists (
    select 1 from public.gestao_nucleos
    where id = p_nucleo_id and is_active) then
    raise exception 'Núcleo de Gestão inválido ou inativo. Selecione um dos núcleos de Gestão ativos.';
  end if;

  -- Gestão com cargo não isento nasce com núcleo principal (0038).
  -- Gerente, capitania e vice-capitania são isentos e aprovam sem.
  select id into v_gestao_id from public.subsystems where slug = 'gestao';
  if p_subsystem_id is not null
     and p_subsystem_id = v_gestao_id
     and not public.governance_role_is_nucleo_exempt(v_slug)
     and p_nucleo_id is null then
    raise exception 'Pessoa de Gestão com o cargo % precisa de um núcleo principal. Selecione o núcleo principal de Gestão para aprovar o cadastro.',
      (select label from public.roles where slug = v_slug);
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

  if p_nucleo_id is not null then
    perform public.governance_apply_primary_nucleo(
      p_user_id, p_nucleo_id);
  end if;

  delete from public.pending_registrations where id = p_user_id;

  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (auth.uid(), 'pending_registrations', p_user_id::text,
    'approve_registration',
    jsonb_build_object('role', v_slug, 'subsystem_id', p_subsystem_id,
      'nucleo_id', p_nucleo_id));
end;
$$;

revoke execute on function public.approve_registration(
  uuid, text, uuid, uuid) from public, anon;
grant execute on function public.approve_registration(
  uuid, text, uuid, uuid) to authenticated;

comment on function public.approve_registration(uuid, text, uuid, uuid) is
  'Aprovação de cadastro (0038): exige members.approve '
  '(Capitania/Vice), autoridade sobre o cargo concedido, sem '
  'autoaprovação; cria perfil ativo com um cargo e subsistema numa '
  'transação. Gestão com cargo não isento exige p_nucleo_id e grava '
  'o núcleo principal; gerente, capitania e vice são isentos.';

-- ---------------------------------------------------------------------------
-- 9. Vínculo de núcleo: mesma assinatura, último principal protegido
-- ---------------------------------------------------------------------------
-- Corpo da 0034 com: recusar remover/desmarcar o último principal de
-- quem precisa dele com mensagem própria (o trigger da seção 2 é a
-- rede para escrita direta), recusar núcleo inativo como principal e
-- desmarcar o principal anterior da troca sob a flag interna, para a
-- troca de principal não esbarrar na guarda do estado intermediário.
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
    -- A guarda protege também o último líder do núcleo.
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
    -- Principal único: desmarca o anterior antes de marcar o novo,
    -- sob a flag interna para a guarda não recusar o estado
    -- intermediário da troca. A escrita do vínculo em si continua
    -- guardada (líder, trainee, autonomeação) logo abaixo.
    if p_is_primary then
      perform set_config('app.governance_rpc', 'on', true);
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
  'Vínculo de núcleo (0038): Capitania, Vice ou Gerente de Gestão; '
  'principal único e ativo, liderança com travas da 0033, auditado. '
  'Remover ou desmarcar o último núcleo principal de pessoa de '
  'Gestão com cargo não isento é recusado; trocar o principal é '
  'marcar o núcleo novo como principal nesta RPC.';

-- ---------------------------------------------------------------------------
-- 10. Pendência de núcleo principal para a interface consultar
-- ---------------------------------------------------------------------------
-- Só quem está ativo, em Gestão, com cargo não isento (ou sem cargo)
-- e sem núcleo principal ativo. Acesso não é travado por estar aqui:
-- a view declara a pendência para a interface mostrar e resolver
-- (assign com p_nucleo_id ou set_nucleo_member com principal).
-- Leitura de diretório: própria pessoa, members.view_directory ou
-- administrador ativo. primary_nucleo_id mostra um principal inativo
-- se existir; has_active_primary_nucleo é sempre false nesta view.
create or replace view public.member_nucleo_pendency
with (security_barrier = true) as
select
  p.id as member_id,
  p.full_name,
  r.slug as role_slug,
  r.label as role_label,
  s.id as gestao_subsystem_id,
  (select count(*)::int from public.nucleo_members nm
    where nm.user_id = p.id) as nucleo_count,
  (select nm.nucleo_id from public.nucleo_members nm
    where nm.user_id = p.id and nm.is_primary) as primary_nucleo_id,
  false as has_active_primary_nucleo
from public.profiles p
join public.subsystem_members sm on sm.user_id = p.id
join public.subsystems s on s.id = sm.subsystem_id and s.slug = 'gestao'
left join public.user_roles ur on ur.user_id = p.id
left join public.roles r on r.id = ur.role_id
where p.status = 'ativo'
  and (r.slug is null
       or r.slug not in ('capitania', 'vice-capitania', 'gerente'))
  and not exists (
    select 1
    from public.nucleo_members nm
    join public.gestao_nucleos gn
      on gn.id = nm.nucleo_id and gn.is_active
    where nm.user_id = p.id and nm.is_primary)
  and (p.id = auth.uid()
       or public.has_permission('members.view_directory')
       or public.is_active_system_admin(auth.uid()));

comment on view public.member_nucleo_pendency is
  'Pendência de núcleo principal (0038): pessoa ativa de Gestão com '
  'cargo não isento (gerente, capitania e vice são isentos) e sem '
  'núcleo principal ativo. Estar aqui não trava acesso; novas '
  'gravações pelas RPCs exigem resolver com p_nucleo_id. Colunas: '
  'member_id, full_name, role_slug, role_label, '
  'gestao_subsystem_id, nucleo_count, primary_nucleo_id (inativo, se '
  'houver) e has_active_primary_nucleo (sempre false). Leitura: '
  'própria pessoa, members.view_directory ou administrador ativo.';

revoke all on public.member_nucleo_pendency from public, anon;
grant select on public.member_nucleo_pendency to authenticated;
