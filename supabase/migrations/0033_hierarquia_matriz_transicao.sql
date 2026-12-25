-- Calangoverso: 0033, hierarquia H1+H2 (matriz, cargos, selo técnico,
-- função Piloto, núcleos de Gestão e transição) — 2026-12-25.
-- Aprovada item a item por Marcelo (16 recomendações da proposta de
-- hierarquia). Aplicar 0033 e 0034 em sequência, nesta ordem, antes do
-- deploy do código novo. A cerca de escrita por subsistema/núcleo é a
-- onda H3 e NÃO entra aqui: muda quem tem a permissão, não o escopo.
--
-- Cargos de hierarquia (7): capitania, vice-capitania (novo), gerente,
-- lider_subsistema (slug mantido, rótulo Líder), membro, trainee,
-- orientador. Saem como cargo: administrador (vira selo técnico em
-- system_admins), piloto (vira função profiles.is_pilot) e conselheiro
-- (transição para membro, ver bloco de transição).
--
-- admin.access e settings.manage derivam SÓ do selo técnico, nunca de
-- cargo: nenhum cargo concede os dois (has_permission e
-- lib/permissions.ts fazem a mesma derivação). Aprovação de cadastro e
-- concessão de cargo ganham permissão própria, members.approve, só de
-- Capitania e Vice-capitania; members.manage também fica só com as
-- duas. Gerente perde members.manage/approve e o financeiro global
-- (finance.view/manage) e mantém purchases.approve do fluxo.
--
-- Ordem segura para ninguém perder acesso no meio: estruturas novas e
-- cargo/permissão novos nascem primeiro, a transição concede selo,
-- função e cargo de hierarquia a quem tinha os cargos antigos, a
-- matriz é reescrita, e só então os três cargos antigos são removidos.
-- Transição + matriz + remoção rodam num bloco DO único (transação).

-- ---------------------------------------------------------------------------
-- 1. Função Piloto: atributo da ficha, somado ao cargo
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists is_pilot boolean not null default false;

comment on column public.profiles.is_pilot is
  'Função Piloto (0033): atributo somado ao cargo, não degrau. Libera '
  'ver/editar a própria ficha de piloto; lista completa é drivers.view '
  '(Capitania, Vice-capitania, Orientador). Concede/remove Capitania '
  'ou Vice, auditado (RPC set_member_pilot na 0034).';

-- ---------------------------------------------------------------------------
-- 2. Selo técnico de Administrador (independente de cargo)
-- ---------------------------------------------------------------------------
create table if not exists public.system_admins (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  granted_by uuid references public.profiles (id) on delete set null,
  approved_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

comment on table public.system_admins is
  'Selo técnico de Administrador do sistema (0033): independente de '
  'cargo, qualquer pessoa designada exceto trainee, aprovado por outro '
  'administrador. Única fonte de admin.access/settings.manage. Não dá '
  'comando, não aprova cadastro/cargo e não abre dado sensível. Cai se '
  'a pessoa virar trainee ou for arquivada (0034). granted_by designou, '
  'approved_by aprovou; na transição da 0033 approved_by pode ser null '
  '(selo herdado do cargo Administrador, sem aprovação inventada).';

-- ---------------------------------------------------------------------------
-- 3. Núcleos de Gestão (subdivisão de Gestão, não subsistema novo)
-- ---------------------------------------------------------------------------
create table if not exists public.gestao_nucleos (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  sort_order integer not null default 0,
  is_active boolean not null default true
);

create table if not exists public.nucleo_members (
  user_id uuid not null references public.profiles (id) on delete cascade,
  nucleo_id uuid not null references public.gestao_nucleos (id) on delete cascade,
  is_primary boolean not null default false,
  is_leader boolean not null default false,
  primary key (user_id, nucleo_id)
);

create unique index if not exists nucleo_members_one_primary
  on public.nucleo_members (user_id) where is_primary;
create index if not exists nucleo_members_nucleo_idx
  on public.nucleo_members (nucleo_id);

comment on table public.gestao_nucleos is
  'Núcleos de Gestão (0033): seis núcleos sob o gerente de Gestão, cada '
  'um com seu líder. Subdivisão do subsistema Gestão, não subsistema '
  'novo. Cerca de escrita por núcleo é a onda H3.';
comment on table public.nucleo_members is
  'Vínculo pessoa x núcleo de Gestão (0033): uma pessoa pode estar em '
  'mais de um núcleo, com um principal (índice único parcial) e '
  'liderança marcada. Líder de núcleo é concedido por Capitania, Vice '
  'ou Gerente de Gestão, auditado; núcleo que já teve líder não fica '
  'sem (trigger abaixo e RPCs da 0034).';

insert into public.gestao_nucleos (slug, name, sort_order) values
  ('recursos-humanos', 'Recursos Humanos', 0),
  ('patrocinios-parcerias', 'Patrocínios e Parcerias', 1),
  ('marketing-comunicacao-eventos', 'Marketing, Comunicação e Eventos', 2),
  ('financeiro-compras-logistica', 'Financeiro, Compras e Logística', 3),
  ('planejamento-estrategico-gestao-projetos',
   'Planejamento Estratégico e Gestão de Projetos', 4),
  ('qualidade-processos-gestao-conhecimento',
   'Qualidade, Processos e Gestão do Conhecimento', 5)
on conflict (slug) do update
  set name = excluded.name, sort_order = excluded.sort_order;

-- ---------------------------------------------------------------------------
-- 4. Helpers do selo e dos núcleos (security definer, sessão nula nunca
--    vira acesso). governance_actor_has_role é da 0029 e é reusado.
-- ---------------------------------------------------------------------------

-- A pessoa tem o selo e está ativa, sem ser trainee?
create or replace function public.is_system_admin(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo'
      and exists (select 1 from public.system_admins sa
                   where sa.user_id = p.id)
      and not exists (
        select 1 from public.user_roles ur
        join public.roles r on r.id = ur.role_id
        where ur.user_id = p.id and r.slug = 'trainee')
    from public.profiles p
    where p.id = p_user
  ), false);
$$;

revoke execute on function public.is_system_admin(uuid)
  from public, anon;
grant execute on function public.is_system_admin(uuid) to authenticated;

comment on function public.is_system_admin(uuid) is
  'Selo técnico ativo (0033): perfil ativo, linha em system_admins e '
  'sem cargo trainee.';

-- Quem vincula pessoa a núcleo e nomeia líder: Capitania, Vice ou
-- Gerente do subsistema Gestão (slug gestao).
create or replace function public.actor_can_manage_nucleos()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo' and (
      public.governance_actor_has_role(array['capitania', 'vice-capitania'])
      or (
        public.governance_actor_has_role(array['gerente'])
        and exists (
          select 1
          from public.subsystem_members sm
          join public.subsystems s on s.id = sm.subsystem_id
          where sm.user_id = p.id and s.slug = 'gestao')
      )
    )
    from public.profiles p
    where p.id = auth.uid()
  ), false);
$$;

revoke execute on function public.actor_can_manage_nucleos()
  from public, anon, authenticated;

comment on function public.actor_can_manage_nucleos() is
  'Capitania, Vice-capitania ou Gerente de Gestão ativo (0033). Uso '
  'interno de policies/triggers/RPCs de núcleo.';

-- ---------------------------------------------------------------------------
-- 5. RLS e grants das estruturas novas. Leitura para membro ativo (selo
--    e núcleo são informação institucional, como cargo); escrita só
--    pelos caminhos governados (policy estreita + trigger abaixo, e as
--    RPCs transacionais da 0034). gestao_nucleos não tem escrita pela
--    API: os seis núcleos são semeados aqui e ajustados por SQL.
-- ---------------------------------------------------------------------------
alter table public.system_admins enable row level security;
alter table public.gestao_nucleos enable row level security;
alter table public.nucleo_members enable row level security;

drop policy if exists system_admins_select on public.system_admins;
create policy system_admins_select on public.system_admins
  for select to authenticated
  using (public.is_member() or user_id = auth.uid());
drop policy if exists system_admins_insert on public.system_admins;
create policy system_admins_insert on public.system_admins
  for insert to authenticated
  with check (auth.uid() is not null
    and user_id <> auth.uid()
    and public.is_system_admin(auth.uid()));
drop policy if exists system_admins_delete on public.system_admins;
create policy system_admins_delete on public.system_admins
  for delete to authenticated
  using (auth.uid() is not null
    and user_id <> auth.uid()
    and public.is_system_admin(auth.uid()));

drop policy if exists gestao_nucleos_select on public.gestao_nucleos;
create policy gestao_nucleos_select on public.gestao_nucleos
  for select to authenticated
  using (public.is_member());

drop policy if exists nucleo_members_select on public.nucleo_members;
create policy nucleo_members_select on public.nucleo_members
  for select to authenticated
  using (public.is_member() or user_id = auth.uid());
drop policy if exists nucleo_members_insert on public.nucleo_members;
create policy nucleo_members_insert on public.nucleo_members
  for insert to authenticated
  with check (auth.uid() is not null
    and public.actor_can_manage_nucleos());
drop policy if exists nucleo_members_update on public.nucleo_members;
create policy nucleo_members_update on public.nucleo_members
  for update to authenticated
  using (auth.uid() is not null and public.actor_can_manage_nucleos())
  with check (auth.uid() is not null
    and public.actor_can_manage_nucleos());
drop policy if exists nucleo_members_delete on public.nucleo_members;
create policy nucleo_members_delete on public.nucleo_members
  for delete to authenticated
  using (auth.uid() is not null and public.actor_can_manage_nucleos());

revoke all on public.system_admins from anon;
revoke update on public.system_admins from authenticated;
grant select, insert, delete on public.system_admins to authenticated;
grant all on public.system_admins to service_role;

revoke all on public.gestao_nucleos from anon;
revoke insert, update, delete on public.gestao_nucleos from authenticated;
grant select on public.gestao_nucleos to authenticated;
grant all on public.gestao_nucleos to service_role;

revoke all on public.nucleo_members from anon;
grant select, insert, update, delete on public.nucleo_members
  to authenticated;
grant all on public.nucleo_members to service_role;

-- ---------------------------------------------------------------------------
-- 6. Guardas do selo e do vínculo de núcleo: valem para escrita direta
--    e para as RPCs da 0034. auth.uid() nulo = SQL Editor/service role
--    (dono do banco, como nas guardas da 0012/0018/0029). A flag
--    app.governance_rpc marca a escrita interna de uma RPC que já
--    validou a regra inteira (ex.: selo caindo ao virar trainee numa
--    troca de cargo feita pela Capitania sem selo).
-- ---------------------------------------------------------------------------
create or replace function public.guard_system_admin_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_target public.profiles%rowtype;
  v_others bigint;
begin
  if auth.uid() is null
     or coalesce(current_setting('app.governance_rpc', true), '') = 'on' then
    return coalesce(new, old);
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));
  if not public.is_system_admin(auth.uid()) then
    raise exception 'Selo de Administrador só é concedido ou removido por quem já é administrador ativo.';
  end if;
  if coalesce(new.user_id, old.user_id) = auth.uid() then
    raise exception 'Ninguém concede ou remove o próprio selo de Administrador: outro administrador faz essa troca.';
  end if;
  if tg_op = 'INSERT' then
    select * into v_target from public.profiles where id = new.user_id;
    if not found or v_target.status <> 'ativo' then
      raise exception 'Selo de Administrador só para pessoa ativa na equipe.';
    end if;
    if exists (
      select 1 from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      where ur.user_id = new.user_id and r.slug = 'trainee') then
      raise exception 'Trainee não recebe o selo de Administrador enquanto for trainee.';
    end if;
    -- Quem designou e aprovou é o ator da sessão, nunca o cliente.
    new.granted_by := coalesce(new.granted_by, auth.uid());
    new.approved_by := auth.uid();
    return new;
  end if;
  -- DELETE: último administrador ativo protegido.
  select count(*) into v_others
  from public.system_admins sa
  join public.profiles p on p.id = sa.user_id
  where sa.user_id <> old.user_id and p.status = 'ativo'
    and not exists (
      select 1 from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      where ur.user_id = sa.user_id and r.slug = 'trainee');
  if v_others = 0 then
    raise exception 'A equipe ficaria sem administrador ativo. Aprove o selo de outra pessoa ativa antes de remover este.';
  end if;
  return old;
end;
$$;

revoke execute on function public.guard_system_admin_write()
  from public, anon, authenticated;

drop trigger if exists system_admins_guard on public.system_admins;
create trigger system_admins_guard
  before insert or delete on public.system_admins
  for each row execute function public.guard_system_admin_write();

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

-- Auditoria e histórico institucional do selo, do núcleo e da função
-- piloto (audit_logs pela função genérica da 0004; member_history sem
-- nenhum dado sensível no detalhe).
drop trigger if exists audit_system_admins on public.system_admins;
create trigger audit_system_admins
  after insert or update or delete on public.system_admins
  for each row execute function public.log_audit();
drop trigger if exists audit_nucleo_members on public.nucleo_members;
create trigger audit_nucleo_members
  after insert or update or delete on public.nucleo_members
  for each row execute function public.log_audit();

create or replace function public.log_member_hierarchy_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member uuid := coalesce(new.user_id, old.user_id);
  v_detail text;
  v_name text;
begin
  if not exists (select 1 from public.profiles where id = v_member) then
    return coalesce(new, old); -- exclusão em cascata do perfil
  end if;
  if tg_table_name = 'system_admins' then
    v_detail := case when tg_op = 'INSERT'
      then 'Selo técnico de Administrador concedido.'
      else 'Selo técnico de Administrador removido.' end;
  else
    select name into v_name from public.gestao_nucleos
     where id = coalesce(new.nucleo_id, old.nucleo_id);
    v_detail := case
      when tg_op = 'INSERT' and new.is_leader
        then 'Liderança do núcleo ' || coalesce(v_name, 'de Gestão') || '.'
      when tg_op = 'INSERT'
        then 'Entrou no núcleo ' || coalesce(v_name, 'de Gestão') || '.'
      when tg_op = 'DELETE' and old.is_leader
        then 'Saiu da liderança e do núcleo ' || coalesce(v_name, 'de Gestão') || '.'
      when tg_op = 'DELETE'
        then 'Saiu do núcleo ' || coalesce(v_name, 'de Gestão') || '.'
      when new.is_leader and not old.is_leader
        then 'Liderança do núcleo ' || coalesce(v_name, 'de Gestão') || '.'
      when old.is_leader and not new.is_leader
        then 'Saiu da liderança do núcleo ' || coalesce(v_name, 'de Gestão') || '.'
      when new.is_primary and not old.is_primary
        then 'Núcleo principal: ' || coalesce(v_name, 'de Gestão') || '.'
      else null end;
    if v_detail is null then
      return coalesce(new, old);
    end if;
  end if;
  insert into public.member_history (member_id, event_type, detail, actor_id)
  values (v_member,
    case when tg_table_name = 'system_admins' then 'cargo' else 'subsistema' end,
    v_detail, auth.uid());
  return coalesce(new, old);
end;
$$;

revoke execute on function public.log_member_hierarchy_history()
  from public, anon, authenticated;

drop trigger if exists member_system_admin_history on public.system_admins;
create trigger member_system_admin_history
  after insert or delete on public.system_admins
  for each row execute function public.log_member_hierarchy_history();
drop trigger if exists member_nucleo_history on public.nucleo_members;
create trigger member_nucleo_history
  after insert or update or delete on public.nucleo_members
  for each row execute function public.log_member_hierarchy_history();

create or replace function public.log_member_pilot_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.is_pilot is distinct from old.is_pilot then
    insert into public.member_history (member_id, event_type, detail, actor_id)
    values (new.id, 'cargo',
      case when new.is_pilot
        then 'Função Piloto concedida.'
        else 'Função Piloto removida.' end,
      auth.uid());
  end if;
  return new;
end;
$$;

revoke execute on function public.log_member_pilot_history()
  from public, anon, authenticated;

drop trigger if exists member_pilot_history on public.profiles;
create trigger member_pilot_history
  after update of is_pilot on public.profiles
  for each row execute function public.log_member_pilot_history();

-- ---------------------------------------------------------------------------
-- 7. Cargo e permissão novos; rótulo curto do Líder
-- ---------------------------------------------------------------------------
insert into public.roles (slug, label, description) values
  ('vice-capitania', 'Vice-capitania',
   'Segundo no comando: Capitania no dia a dia, menos conceder '
   'Capitania/Vice/Orientador, exportar dado sensível, editar saúde e '
   'emergência de terceiros e memória institucional.')
on conflict (slug) do update
  set label = excluded.label, description = excluded.description;

update public.roles
   set label = 'Líder',
       description = 'Segundo do subsistema: acompanha o time, move '
         'tarefa e estoque e pede compra, sem aprovar dinheiro nem '
         'mexer em cargo.'
 where slug = 'lider_subsistema';

insert into public.permissions (slug, label) values
  ('members.approve', 'Aprovar cadastros e conceder cargos')
on conflict (slug) do nothing;

-- ---------------------------------------------------------------------------
-- 8. Transição das pessoas + matriz H1 + remoção dos cargos antigos,
--    num bloco transacional só. Idempotente: rodar de novo não duplica
--    selo/função/cargo e a matriz volta ao contrato.
--
--    Transição declarada:
--    * quem tem cargo administrador, está ativo e não é trainee ganha o
--      selo em system_admins (granted_by herdado do cargo, approved_by
--      null: nenhuma aprovação nova é inventada). Administrador
--      arquivado ou trainee não ganha selo: arquivar/trainee derruba o
--      selo pela regra nova, então conceder aqui ressuscitaria acesso
--      sem decisão nomeada. Conferir esses casos em verificacao.sql.
--    * quem tem cargo piloto ganha is_pilot.
--    * quem só tinha administrador/piloto/conselheiro (sem cargo de
--      hierarquia) ganha membro: ninguém fica sem cargo nem perde o
--      nível de execução que tinha. Conselheiro vira membro, NÃO
--      orientador, para não abrir saúde/emergência sem decisão nomeada
--      da Capitania.
--    * depois, os três cargos e suas permissões são removidos.
-- ---------------------------------------------------------------------------
do $$
begin
  -- Selo herdado de quem é administrador hoje.
  insert into public.system_admins (user_id, granted_by, approved_by)
  select ur.user_id, ur.granted_by, null
  from public.user_roles ur
  join public.roles r on r.id = ur.role_id
  join public.profiles p on p.id = ur.user_id
  where r.slug = 'administrador'
    and p.status = 'ativo'
    and not exists (
      select 1 from public.user_roles ur2
      join public.roles r2 on r2.id = ur2.role_id
      where ur2.user_id = ur.user_id and r2.slug = 'trainee')
  on conflict (user_id) do nothing;

  -- Função piloto herdada de quem é piloto hoje.
  update public.profiles p
     set is_pilot = true
   where not p.is_pilot
     and exists (
       select 1 from public.user_roles ur
       join public.roles r on r.id = ur.role_id
       where ur.user_id = p.id and r.slug = 'piloto');

  -- Membro para quem só tinha cargo antigo (administrador, piloto ou
  -- conselheiro) e nenhum cargo de hierarquia.
  insert into public.user_roles (user_id, role_id, granted_by)
  select distinct ur.user_id, membro.id, null::uuid
  from public.user_roles ur
  join public.roles r on r.id = ur.role_id
  cross join (select id from public.roles where slug = 'membro') membro
  where r.slug in ('administrador', 'piloto', 'conselheiro')
    and not exists (
      select 1 from public.user_roles ur2
      join public.roles r2 on r2.id = ur2.role_id
      where ur2.user_id = ur.user_id
        and r2.slug in ('capitania', 'vice-capitania', 'gerente',
                        'lider_subsistema', 'membro', 'trainee',
                        'orientador'))
  on conflict do nothing;

  -- Matriz H1 reescrita por inteiro para os sete cargos (espelho de
  -- lib/permissions.ts). admin.access/settings.manage não entram em
  -- cargo nenhum: derivam do selo em has_permission.
  delete from public.role_permissions
   where role_id in (
     select id from public.roles
      where slug in ('capitania', 'vice-capitania', 'gerente',
                     'lider_subsistema', 'membro', 'trainee',
                     'orientador', 'administrador', 'piloto',
                     'conselheiro'));

  insert into public.role_permissions (role_id, permission_id)
  select r.id, p.id from public.roles r, public.permissions p
  where r.slug = 'capitania' and p.slug in ('dashboard.view', 'announcements.view', 'announcements.manage', 'calendar.view', 'calendar.manage', 'prototypes.view', 'prototypes.manage', 'subsystems.view', 'subsystems.manage', 'projects.view', 'projects.manage', 'tasks.manage', 'engineering.view', 'engineering.manage', 'quality.view', 'quality.manage', 'workshop.view', 'workshop.manage', 'inventory.view', 'inventory.move', 'inventory.manage', 'inventory.adjust', 'tools.view', 'tools.manage', 'purchases.view', 'purchases.request', 'purchases.approve', 'finance.view', 'finance.manage', 'sponsors.view', 'sponsors.manage', 'members.view', 'members.manage', 'members.approve', 'members.view_directory', 'members.view_access_logs', 'members.view_personal_data', 'members.edit_personal_data', 'members.view_health_data', 'members.edit_health_data', 'members.view_emergency_contacts', 'members.edit_emergency_contacts', 'members.export_sensitive_data', 'drivers.view', 'drivers.manage', 'recruitment.view', 'recruitment.manage', 'competitions.view', 'competitions.manage', 'knowledge.view', 'knowledge.manage', 'reports.view', 'ai.use', 'ai.use_internal_tools', 'ai.use_external_search', 'ai.execute_actions', 'ai.manage_knowledge', 'ai.approve_memories', 'ai.manage_models', 'ai.view_usage', 'ai.manage_settings')
  on conflict do nothing;

  insert into public.role_permissions (role_id, permission_id)
  select r.id, p.id from public.roles r, public.permissions p
  where r.slug = 'vice-capitania' and p.slug in ('dashboard.view', 'announcements.view', 'announcements.manage', 'calendar.view', 'calendar.manage', 'prototypes.view', 'prototypes.manage', 'subsystems.view', 'subsystems.manage', 'projects.view', 'projects.manage', 'tasks.manage', 'engineering.view', 'engineering.manage', 'quality.view', 'quality.manage', 'workshop.view', 'workshop.manage', 'inventory.view', 'inventory.move', 'inventory.manage', 'inventory.adjust', 'tools.view', 'tools.manage', 'purchases.view', 'purchases.request', 'purchases.approve', 'finance.view', 'finance.manage', 'sponsors.view', 'sponsors.manage', 'members.view', 'members.manage', 'members.approve', 'members.view_directory', 'members.view_access_logs', 'members.view_personal_data', 'members.edit_personal_data', 'members.view_health_data', 'members.view_emergency_contacts', 'drivers.view', 'drivers.manage', 'recruitment.view', 'recruitment.manage', 'competitions.view', 'competitions.manage', 'knowledge.view', 'knowledge.manage', 'reports.view', 'ai.use', 'ai.use_internal_tools', 'ai.use_external_search', 'ai.execute_actions', 'ai.manage_knowledge', 'ai.approve_memories', 'ai.view_usage')
  on conflict do nothing;

  insert into public.role_permissions (role_id, permission_id)
  select r.id, p.id from public.roles r, public.permissions p
  where r.slug = 'gerente' and p.slug in ('dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view', 'subsystems.view', 'projects.view', 'engineering.view', 'quality.view', 'workshop.view', 'inventory.view', 'tools.view', 'members.view', 'members.view_directory', 'competitions.view', 'knowledge.view', 'ai.use', 'ai.use_internal_tools', 'announcements.manage', 'calendar.manage', 'prototypes.manage', 'subsystems.manage', 'projects.manage', 'tasks.manage', 'engineering.manage', 'quality.manage', 'workshop.manage', 'inventory.move', 'inventory.manage', 'inventory.adjust', 'tools.manage', 'purchases.view', 'purchases.request', 'purchases.approve', 'sponsors.view', 'sponsors.manage', 'members.view_personal_data', 'members.edit_personal_data', 'recruitment.view', 'recruitment.manage', 'competitions.manage', 'knowledge.manage', 'reports.view', 'ai.execute_actions', 'ai.use_external_search', 'ai.manage_knowledge', 'ai.approve_memories', 'ai.view_usage')
  on conflict do nothing;

  insert into public.role_permissions (role_id, permission_id)
  select r.id, p.id from public.roles r, public.permissions p
  where r.slug = 'lider_subsistema' and p.slug in ('dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view', 'subsystems.view', 'projects.view', 'engineering.view', 'quality.view', 'workshop.view', 'inventory.view', 'tools.view', 'members.view', 'members.view_directory', 'competitions.view', 'knowledge.view', 'ai.use', 'ai.use_internal_tools', 'announcements.manage', 'calendar.manage', 'projects.manage', 'tasks.manage', 'engineering.manage', 'quality.manage', 'workshop.manage', 'inventory.move', 'inventory.manage', 'tools.manage', 'purchases.view', 'purchases.request', 'sponsors.view', 'recruitment.view', 'knowledge.manage', 'reports.view', 'ai.execute_actions', 'ai.use_external_search', 'ai.manage_knowledge', 'ai.approve_memories')
  on conflict do nothing;

  insert into public.role_permissions (role_id, permission_id)
  select r.id, p.id from public.roles r, public.permissions p
  where r.slug = 'membro' and p.slug in ('dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view', 'subsystems.view', 'projects.view', 'engineering.view', 'quality.view', 'workshop.view', 'inventory.view', 'tools.view', 'members.view', 'members.view_directory', 'competitions.view', 'knowledge.view', 'ai.use', 'ai.use_internal_tools', 'tasks.manage', 'inventory.move', 'purchases.request', 'knowledge.manage', 'ai.execute_actions')
  on conflict do nothing;

  insert into public.role_permissions (role_id, permission_id)
  select r.id, p.id from public.roles r, public.permissions p
  where r.slug = 'orientador' and p.slug in ('dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view', 'subsystems.view', 'projects.view', 'engineering.view', 'quality.view', 'workshop.view', 'inventory.view', 'tools.view', 'members.view', 'members.view_directory', 'competitions.view', 'knowledge.view', 'ai.use', 'ai.use_internal_tools', 'announcements.manage', 'calendar.manage', 'reports.view', 'finance.view', 'sponsors.view', 'purchases.view', 'recruitment.view', 'drivers.view', 'members.view_health_data', 'members.view_emergency_contacts')
  on conflict do nothing;

  insert into public.role_permissions (role_id, permission_id)
  select r.id, p.id from public.roles r, public.permissions p
  where r.slug = 'trainee' and p.slug in ('dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view', 'subsystems.view', 'projects.view', 'members.view', 'members.view_directory', 'knowledge.view', 'competitions.view', 'ai.use', 'ai.use_internal_tools')
  on conflict do nothing;

  -- Cargos antigos removidos por último, já com selo/função/membro
  -- concedidos acima. O histórico institucional registra a remoção
  -- pelos triggers da 0012.
  delete from public.user_roles
   where role_id in (
     select id from public.roles
      where slug in ('administrador', 'piloto', 'conselheiro'));
  delete from public.role_permissions
   where role_id in (
     select id from public.roles
      where slug in ('administrador', 'piloto', 'conselheiro'));
  delete from public.roles
   where slug in ('administrador', 'piloto', 'conselheiro');
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. has_permission: admin.access/settings.manage só pelo selo; o resto
--    pela matriz de cargos. ai_user_has_permission (ator do servidor,
--    0028) faz a mesma derivação.
-- ---------------------------------------------------------------------------
create or replace function public.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo' and (
      case
        when p_permission in ('admin.access', 'settings.manage')
          then public.is_system_admin(p.id)
        else exists (
          select 1
          from public.user_roles ur
          join public.role_permissions rp on rp.role_id = ur.role_id
          join public.permissions perm on perm.id = rp.permission_id
          where ur.user_id = p.id and perm.slug = p_permission
        )
      end
    )
    from public.profiles p
    where p.id = auth.uid()
  ), false);
$$;

revoke execute on function public.has_permission(text) from anon;
grant execute on function public.has_permission(text) to authenticated;

comment on function public.has_permission(text) is
  'Permissão da sessão (0033): admin.access/settings.manage derivam só '
  'do selo técnico (system_admins), nenhum cargo os concede; as demais '
  'vêm da matriz cargo x permissão. Sem sessão/perfil ativo: false.';

create or replace function public.ai_user_has_permission(
  p_user uuid, p_permission text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo' and (
      case
        when p_permission in ('admin.access', 'settings.manage')
          then public.is_system_admin(p.id)
        else exists (
          select 1
          from public.user_roles ur
          join public.role_permissions rp on rp.role_id = ur.role_id
          join public.permissions perm on perm.id = rp.permission_id
          where ur.user_id = p.id and perm.slug = p_permission
        )
      end
    )
    from public.profiles p
    where p.id = p_user
  ), false);
$$;

revoke execute on function public.ai_user_has_permission(uuid, text)
  from anon, authenticated, public;
grant execute on function public.ai_user_has_permission(uuid, text)
  to service_role;

-- ---------------------------------------------------------------------------
-- 10. Policies e funções que mudam de dono na hierarquia
-- ---------------------------------------------------------------------------

-- Fila de aprovação: members.approve (Capitania/Vice), não mais
-- members.manage genérico nem o selo.
drop policy if exists pending_registrations_select
  on public.pending_registrations;
create policy pending_registrations_select on public.pending_registrations
  for select to authenticated
  using (id = auth.uid() or public.has_permission('members.approve'));

-- Temporadas: comando (members.approve) ou selo (admin.access).
drop policy if exists seasons_insert on public.seasons;
create policy seasons_insert on public.seasons
  for insert to authenticated
  with check (public.has_permission('members.approve')
    or public.has_permission('admin.access'));
drop policy if exists seasons_update on public.seasons;
create policy seasons_update on public.seasons
  for update to authenticated
  using (public.has_permission('members.approve')
    or public.has_permission('admin.access'))
  with check (public.has_permission('members.approve')
    or public.has_permission('admin.access'));
drop policy if exists seasons_delete on public.seasons;
create policy seasons_delete on public.seasons
  for delete to authenticated
  using (public.has_permission('members.approve')
    or public.has_permission('admin.access'));

-- Logs do sistema: selo técnico e comando em leitura
-- (members.view_access_logs é só Capitania/Vice; o selo entra por
-- admin.access). Logs de acesso a dado sensível seguem só
-- Capitania/Vice pela policy da 0012, sem o selo.
drop policy if exists audit_select on public.audit_logs;
create policy audit_select on public.audit_logs
  for select to authenticated
  using (public.has_permission('admin.access')
    or public.has_permission('members.view_access_logs'));

-- Ficha de piloto: lista completa em drivers.view (Capitania, Vice,
-- Orientador em consulta); função Piloto vê e edita só a própria
-- ficha; drivers.manage (Capitania/Vice) edita todas.
drop policy if exists driver_records_select on public.driver_records;
create policy driver_records_select on public.driver_records
  for select to authenticated
  using (public.has_permission('drivers.view')
    or (member_id = auth.uid() and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.status = 'ativo' and p.is_pilot)));
drop policy if exists driver_records_insert on public.driver_records;
create policy driver_records_insert on public.driver_records
  for insert to authenticated
  with check (public.has_permission('drivers.manage')
    or (member_id = auth.uid() and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.status = 'ativo' and p.is_pilot)));
drop policy if exists driver_records_update on public.driver_records;
create policy driver_records_update on public.driver_records
  for update to authenticated
  using (public.has_permission('drivers.manage')
    or (member_id = auth.uid() and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.status = 'ativo' and p.is_pilot)))
  with check (public.has_permission('drivers.manage')
    or (member_id = auth.uid() and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.status = 'ativo' and p.is_pilot)));
drop policy if exists driver_records_delete on public.driver_records;
create policy driver_records_delete on public.driver_records
  for delete to authenticated
  using (public.has_permission('drivers.manage'));

-- Trainee e Orientador não movem tarefa: a escrita de tarefa é de quem
-- tem tasks.manage (Capitania, Vice, Gerente, Líder, Membro). Ser
-- responsável sem tasks.manage não escreve mais (antes a policy da
-- 0004 e can_write_task da 0009 deixavam o responsável atualizar).
-- Comentário de tarefa continua de membro ativo: comunicação, não
-- escrita operacional.
drop policy if exists tasks_update on public.tasks;
create policy tasks_update on public.tasks
  for update to authenticated
  using (public.has_permission('tasks.manage'))
  with check (public.has_permission('tasks.manage'));

create or replace function public.can_write_task(p_task_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
    and public.has_permission('tasks.manage')
    and exists (select 1 from public.tasks t where t.id = p_task_id);
$$;

revoke execute on function public.can_write_task(uuid) from anon;
grant execute on function public.can_write_task(uuid) to authenticated;

comment on function public.can_write_task(uuid) is
  'Escrita de tarefa/checklist/link (0033): só tasks.manage. Trainee e '
  'Orientador acompanham sem mover tarefa, mesmo como responsáveis.';

-- Perfil: dono edita exibição/foto/curso/competências e pode arquivar a
-- própria conta; institucional é de members.manage (Capitania/Vice) e
-- a função Piloto só muda por Capitania/Vice, nunca pela própria
-- pessoa (RPC set_member_pilot na 0034 ou escrita direta do comando,
-- sempre auditada pelo trigger de histórico).
create or replace function public.guard_profile_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Sem bypass de sessão nula, como na guarda vigente da baseline:
  -- campo institucional e função Piloto só mudam pelos caminhos
  -- governados (members.manage, comando ou RPC com a flag).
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
  if not public.has_permission('members.manage') then
    if new.email is distinct from old.email
       or new.id is distinct from old.id
       or new.entry_date is distinct from old.entry_date
       or new.entry_season_id is distinct from old.entry_season_id
       or new.primary_subsystem_id is distinct from old.primary_subsystem_id
       or (new.status is distinct from old.status
           and new.status <> 'arquivado') then
      raise exception 'Sem permissão para alterar dados institucionais do perfil.';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- Exportação sensível: só members.export_sensitive_data (Capitania) ou
-- a própria pessoa. members.manage sozinho não exporta mais: a Vice
-- consulta sensível, mas não exporta.
create or replace function public.log_sensitive_access(
  p_target_member_id uuid,
  p_category text,
  p_action text,
  p_purpose text default null
)
returns public.sensitive_data_access_logs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.sensitive_data_access_logs%rowtype;
  v_allowed boolean := false;
begin
  if auth.uid() is null then
    raise exception 'Sessão necessária.';
  end if;
  if p_action in ('revelacao', 'exportacao', 'modo_emergencia')
     and coalesce(trim(p_purpose), '') = '' then
    raise exception 'Finalidade obrigatória para este acesso.';
  end if;
  v_allowed := case
    when p_category = 'exportacao' then
      public.has_permission('members.export_sensitive_data')
      or p_target_member_id = auth.uid()
    when p_action = 'modo_emergencia' then
      public.has_permission('members.view_health_data')
      and public.has_permission('members.view_emergency_contacts')
    when p_category = 'dados_pessoais' then
      p_target_member_id = auth.uid()
      or public.has_permission('members.view_personal_data')
    when p_category = 'saude' then
      p_target_member_id = auth.uid()
      or public.has_permission('members.view_health_data')
    when p_category = 'emergencia' then
      p_target_member_id = auth.uid()
      or public.has_permission('members.view_emergency_contacts')
    else false
  end;
  if not coalesce(v_allowed, false) then
    raise exception 'Sem permissão para este acesso a dado sensível.';
  end if;
  insert into public.sensitive_data_access_logs
    (actor_id, target_member_id, category, action, purpose)
  values (auth.uid(), p_target_member_id, p_category, p_action, p_purpose)
  returning * into v_row;
  return v_row;
end;
$$;

revoke execute on function public.log_sensitive_access(uuid, text, text, text)
  from anon;
grant execute on function public.log_sensitive_access(uuid, text, text, text)
  to authenticated;

-- Temporada atual: comando (members.approve) ou selo (admin.access),
-- transacional como na 0029.
create or replace function public.set_current_season(p_season_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null
     or not (public.has_permission('members.approve')
             or public.has_permission('admin.access')) then
    raise exception 'Sem permissão para definir a temporada atual. Temporadas são do comando e do selo técnico.';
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
  'Temporada atual (0033): exige members.approve (Capitania/Vice) ou '
  'admin.access (selo técnico) e troca is_current numa transação só.';

-- Memória institucional do CalangoGPT: só a Capitania aprova (Vice e
-- selo não), estendendo a guarda da 0028 sem afrouxar o resto.
create or replace function public.guard_ai_memory()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;
  end if;

  if new.content ~ '\m[0-9]{3}\.[0-9]{3}\.[0-9]{3}-[0-9]{2}\M'
     or new.content ~* '\m[[:alnum:]][[:alnum:]._%+-]*@[[:alnum:].-]+\.[[:alpha:]]{2,}\M' then
    raise exception 'Memória com dado sensível é proibida.';
  end if;

  if tg_op = 'INSERT' then
    if new.owner_id is distinct from auth.uid()
       or new.proposed_by is distinct from auth.uid() then
      raise exception 'Memória só pode ser proposta em nome próprio.';
    end if;
    if new.approved_by is not null or new.status <> 'pendente' then
      raise exception 'Memória nasce pendente e sem aprovador.';
    end if;
    if new.scope in ('individual', 'conversa', 'institucional')
       and new.scope_id is not null then
      raise exception 'Escopo % não aceita scope_id.', new.scope;
    end if;
    if new.scope = 'subsistema' and not exists (
      select 1 from public.subsystem_members sm
       where sm.subsystem_id = new.scope_id and sm.user_id = auth.uid()) then
      raise exception 'Só membro do subsistema propõe memória dele.';
    end if;
    if new.scope = 'projeto' and not exists (
      select 1 from public.projects pr where pr.id = new.scope_id) then
      raise exception 'Projeto da memória não existe.';
    end if;
    if new.scope = 'prototipo' and not exists (
      select 1 from public.prototypes pt where pt.id = new.scope_id) then
      raise exception 'Protótipo da memória não existe.';
    end if;
    return new;
  end if;

  if new.owner_id is distinct from old.owner_id
     or new.proposed_by is distinct from old.proposed_by
     or new.scope is distinct from old.scope
     or new.scope_id is distinct from old.scope_id
     or new.origin is distinct from old.origin then
    raise exception 'Dono, proponente, escopo e origem da memória são imutáveis.';
  end if;

  if old.status = 'aprovada'
     and (new.content is distinct from old.content
          or new.valid_until is distinct from old.valid_until) then
    raise exception 'Memória aprovada não é editável: arquive e proponha uma nova.';
  end if;

  if new.status is distinct from old.status then
    if new.status in ('aprovada', 'rejeitada') then
      if old.status <> 'pendente' then
        raise exception 'Só memória pendente pode ser aprovada/rejeitada.';
      end if;
      if not public.has_permission('ai.approve_memories') then
        raise exception 'Sem ai.approve_memories para aprovar/rejeitar memória.';
      end if;
      if old.proposed_by = auth.uid() then
        raise exception 'Quem propôs não aprova a própria memória.';
      end if;
      if old.scope = 'institucional' and not public.ai_user_has_role(
           auth.uid(), array['capitania']) then
        raise exception 'Memória institucional só a Capitania aprova.';
      end if;
      new.approved_by := case when new.status = 'aprovada'
                              then auth.uid() else null end;
    elsif new.status = 'arquivada' then
      if not ((old.owner_id = auth.uid()
               and (old.scope in ('individual', 'conversa')
                    or old.status = 'pendente'))
              or (old.proposed_by is distinct from auth.uid()
                  and public.has_permission('ai.approve_memories')
                  and (old.status = 'pendente'
                       or (old.status = 'aprovada'
                           and old.scope in ('subsistema', 'projeto',
                                             'prototipo',
                                             'institucional'))))) then
        raise exception 'Sem permissão para arquivar esta memória.';
      end if;
    else
      raise exception 'Transição de status de memória não permitida: % -> %.',
        old.status, new.status;
    end if;
  elsif new.approved_by is distinct from old.approved_by then
    raise exception 'approved_by só muda na aprovação.';
  end if;

  if old.owner_id is distinct from auth.uid()
     and (new.content is distinct from old.content
          or new.valid_until is distinct from old.valid_until) then
    raise exception 'Aprovador não edita o conteúdo da memória alheia.';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists guard_ai_memories on public.ai_memories;
create trigger guard_ai_memories
  before insert or update on public.ai_memories
  for each row execute function public.guard_ai_memory();

comment on table public.ai_memories is
  'Memórias do CalangoGPT (0033): nascem pendentes; aprovar/rejeitar '
  'exige ai.approve_memories de outra pessoa em qualquer escopo '
  '(institucional só a Capitania). Pendente individual é visível para '
  'aprovadores até a decisão. Aprovada não é editável.';
