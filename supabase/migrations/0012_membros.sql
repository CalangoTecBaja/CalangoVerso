-- Calangoverso — 0012: Membros ("Nossa equipe"), cadastro ampliado com
-- categorias sensíveis separadas e permissões granulares.
-- ADITIVA: preserva profiles/user_roles/subsystem_members e todos os
-- registros existentes; nada é apagado nem recriado.
--
-- PRIVACIDADE (regra central desta migration):
-- * CPF/RG (member_personal_data), saúde (member_health_data) e emergência
--   (member_emergency_contacts) vivem FORA de profiles, em tabelas próprias
--   com RLS por categoria. Diretório/cards/tabela/busca/notificações só leem
--   profiles + cargos/subsistemas — nunca estas tabelas.
-- * Administrador geral NÃO recebe saúde/emergência/dados pessoais/
--   exportação sensível por ser administrador. Mapeamento de cargos:
--     view_directory          todos os cargos
--     manage                  administrador, capitania, gerente (existente)
--     view/edit_personal_data capitania, gerente
--     view_health_data        capitania, orientador (designados)
--     edit_health_data        capitania
--     view_emergency_contacts capitania, orientador
--     edit_emergency_contacts capitania
--     export_sensitive_data   capitania
--     view_access_logs        administrador, capitania
--   A Capitania é a guardiã designada (responsável pela equipe em viagem/
--   competição); o Orientador acompanha saúde/emergência só em consulta.
-- * A própria pessoa sempre vê/edita os próprios dados (member_id =
--   auth.uid()), sem que isso conceda cargo/subsistema/permissão.
-- * Sessão nula é negada explicitamente (auth.uid() is not null) além do
--   coalesce de has_permission/is_member — null nunca vira acesso.
-- * Auditoria (sensitive_data_access_logs) guarda ator/alvo/categoria/ação/
--   finalidade — NUNCA o valor acessado.
-- * LGPD: finalidade = gestão interna e segurança em oficina/viagem/
--   competição. Base legal e prazo de retenção precisam ser definidos pela
--   equipe ANTES de cadastrar dado real (ver README).

-- ---------------------------------------------------------------------------
-- 1. Campos institucionais novos em profiles + subsistema principal
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists display_name text,
  add column if not exists photo_url text,
  add column if not exists primary_subsystem_id uuid
    references public.subsystems (id) on delete set null,
  add column if not exists entry_date date,
  add column if not exists entry_season_id uuid
    references public.seasons (id) on delete set null,
  add column if not exists skills text[] not null default '{}';

alter table public.subsystem_members
  add column if not exists is_primary boolean not null default false;

-- No máximo um subsistema principal por pessoa.
create unique index if not exists subsystem_members_one_primary
  on public.subsystem_members (user_id) where is_primary;

-- Backfill do principal a partir de profiles (se já preenchido) e vice-versa.
update public.subsystem_members sm
   set is_primary = true
  from public.profiles p
 where p.id = sm.user_id and p.primary_subsystem_id = sm.subsystem_id
   and not exists (
     select 1 from public.subsystem_members x
      where x.user_id = sm.user_id and x.is_primary);

-- ---------------------------------------------------------------------------
-- 2. Validação de CPF no banco (dígitos verificadores, só dígitos gravados)
-- ---------------------------------------------------------------------------
create or replace function public.is_valid_cpf(p_cpf text)
returns boolean
language plpgsql
immutable
as $$
declare
  d int[];
  s int;
  r int;
  i int;
begin
  if p_cpf is null or p_cpf !~ '^[0-9]{11}$' then
    return false;
  end if;
  if p_cpf ~ '^([0-9])\1{10}$' then
    return false;
  end if;
  d := array(select substr(p_cpf, g, 1)::int from generate_series(1, 11) g);
  s := 0;
  for i in 1..9 loop s := s + d[i] * (11 - i); end loop;
  r := (s * 10) % 11;
  if r = 10 then r := 0; end if;
  if r <> d[10] then return false; end if;
  s := 0;
  for i in 1..10 loop s := s + d[i] * (12 - i); end loop;
  r := (s * 10) % 11;
  if r = 10 then r := 0; end if;
  return r = d[11];
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Tabelas por categoria
-- ---------------------------------------------------------------------------
create table if not exists public.member_personal_data (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null unique references public.profiles (id) on delete cascade,
  rg text,
  rg_issuer text,
  rg_uf text check (rg_uf is null or rg_uf ~ '^[A-Z]{2}$'),
  -- CPF normalizado: somente os 11 dígitos (máscara é só exibição).
  cpf text unique check (cpf is null or public.is_valid_cpf(cpf)),
  phone text check (phone is null or phone ~ '^\+55[0-9]{10,11}$'),
  contact_email text check (
    contact_email is null or contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);

create table if not exists public.member_health_data (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null unique references public.profiles (id) on delete cascade,
  -- Autodeclarado, NÃO validado clinicamente.
  blood_type text check (blood_type is null or blood_type in (
    'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-',
    'nao_sei', 'prefiro_nao_informar')),
  -- 'nao_sabe' nunca vira 'nao_possui_conhecidas': estados distintos.
  allergy_status text check (allergy_status is null or allergy_status in (
    'possui', 'nao_possui_conhecidas', 'nao_sabe', 'prefere_nao_informar')),
  allergy_description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  -- Descrição obrigatória só com 'possui' e proibida nos demais estados.
  constraint member_health_allergy_description check (
    (allergy_status = 'possui' and allergy_description is not null
      and length(trim(allergy_description)) > 0)
    or (allergy_status is distinct from 'possui' and allergy_description is null)
  )
);

-- Arquitetura para contatos adicionais: várias linhas por membro, um
-- principal (índice parcial único).
create table if not exists public.member_emergency_contacts (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  phone text not null check (phone ~ '^\+55[0-9]{10,11}$'),
  relationship text not null check (length(trim(relationship)) > 0),
  is_primary boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
create unique index if not exists member_emergency_one_primary
  on public.member_emergency_contacts (member_id) where is_primary;
create index if not exists member_emergency_member_idx
  on public.member_emergency_contacts (member_id, sort_order);

-- Histórico institucional (ingresso/cargo/subsistema/situação...). O detail
-- NUNCA carrega dado sensível. Escrita só por trigger (sem insert do cliente).
create table if not exists public.member_history (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles (id) on delete cascade,
  event_type text not null check (event_type in (
    'ingresso', 'cargo', 'subsistema', 'situacao', 'cadastro', 'projeto',
    'competicao', 'treinamento', 'contribuicao')),
  detail text not null,
  actor_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists member_history_member_idx
  on public.member_history (member_id, created_at desc);

-- Auditoria de acesso sensível: categoria/ação/finalidade, NUNCA o valor.
create table if not exists public.sensitive_data_access_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  target_member_id uuid references public.profiles (id) on delete set null,
  category text not null check (category in (
    'dados_pessoais', 'saude', 'emergencia', 'exportacao')),
  action text not null check (action in (
    'consulta', 'revelacao', 'criacao', 'alteracao', 'exclusao',
    'exportacao', 'modo_emergencia')),
  purpose text,
  created_at timestamptz not null default now()
);
create index if not exists sensitive_logs_target_idx
  on public.sensitive_data_access_logs (target_member_id, created_at desc);
create index if not exists sensitive_logs_actor_idx
  on public.sensitive_data_access_logs (actor_id, created_at desc);

-- Solicitações de atualização/correção/exclusão (LGPD).
create table if not exists public.member_data_requests (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles (id) on delete cascade,
  requested_by uuid references public.profiles (id) on delete set null,
  kind text not null check (kind in ('atualizacao', 'correcao', 'exclusao')),
  message text,
  status text not null default 'aberta'
    check (status in ('aberta', 'atendida', 'recusada')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists member_data_requests_member_idx
  on public.member_data_requests (member_id, status);

-- ---------------------------------------------------------------------------
-- 4. Permissões granulares + mapeamento de cargos (espelho de
--    lib/permissions.ts). O delete do administrador é explícito: mesmo que
--    uma concessão manual antiga exista, admin geral não fica com sensível.
-- ---------------------------------------------------------------------------
insert into public.permissions (slug, label) values
  ('members.view_directory', 'Ver diretório de membros'),
  ('members.view_personal_data', 'Ver dados pessoais de membros'),
  ('members.edit_personal_data', 'Editar dados pessoais de membros'),
  ('members.view_health_data', 'Ver dados de saúde de membros'),
  ('members.edit_health_data', 'Editar dados de saúde de membros'),
  ('members.view_emergency_contacts', 'Ver contatos de emergência'),
  ('members.edit_emergency_contacts', 'Editar contatos de emergência'),
  ('members.export_sensitive_data', 'Exportar dados sensíveis de membros'),
  ('members.view_access_logs', 'Ver logs de acesso a dados sensíveis')
on conflict (slug) do nothing;

-- Diretório: todos os cargos.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where p.slug = 'members.view_directory'
on conflict do nothing;

-- Capitania: guardiã designada de todas as categorias + logs.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'capitania' and p.slug in (
  'members.view_personal_data', 'members.edit_personal_data',
  'members.view_health_data', 'members.edit_health_data',
  'members.view_emergency_contacts', 'members.edit_emergency_contacts',
  'members.export_sensitive_data', 'members.view_access_logs')
on conflict do nothing;

-- Gerente: documentos/contato (cadastro operacional), sem saúde/emergência.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'gerente' and p.slug in (
  'members.view_personal_data', 'members.edit_personal_data')
on conflict do nothing;

-- Orientador: consulta designada de saúde/emergência, sem edição.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'orientador' and p.slug in (
  'members.view_health_data', 'members.view_emergency_contacts')
on conflict do nothing;

-- Administrador: só logs de acesso (supervisão), NUNCA as categorias.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'administrador' and p.slug = 'members.view_access_logs'
on conflict do nothing;

delete from public.role_permissions rp
using public.roles r, public.permissions p
where rp.role_id = r.id and rp.permission_id = p.id
  and r.slug = 'administrador'
  and p.slug in (
    'members.view_personal_data', 'members.edit_personal_data',
    'members.view_health_data', 'members.edit_health_data',
    'members.view_emergency_contacts', 'members.edit_emergency_contacts',
    'members.export_sensitive_data');

-- ---------------------------------------------------------------------------
-- 5. Triggers: updated_at/by, auditoria de escrita sensível, histórico
--    institucional automático e proteção do autocadastro.
-- ---------------------------------------------------------------------------
create or replace function public.touch_member_sensitive()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  if tg_op = 'UPDATE' and new.member_id is distinct from old.member_id then
    raise exception 'member_id não pode ser alterado.';
  end if;
  return new;
end;
$$;

create or replace function public.log_sensitive_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_category text := case tg_table_name
    when 'member_personal_data' then 'dados_pessoais'
    when 'member_health_data' then 'saude'
    when 'member_emergency_contacts' then 'emergencia'
  end;
  v_action text := case tg_op
    when 'INSERT' then 'criacao'
    when 'UPDATE' then 'alteracao'
    when 'DELETE' then 'exclusao'
  end;
begin
  -- Só categoria/ação/ator/alvo. O valor NUNCA entra no log.
  insert into public.sensitive_data_access_logs
    (actor_id, target_member_id, category, action, purpose)
  values (
    auth.uid(),
    -- Em exclusão em cascata do perfil, o alvo já não existe: loga sem alvo
    -- em vez de quebrar a FK.
    case when exists (
      select 1 from public.profiles
       where id = case when tg_op = 'DELETE' then old.member_id
                       else new.member_id end)
      then case when tg_op = 'DELETE' then old.member_id else new.member_id end
    end,
    v_category, v_action, null);
  return coalesce(new, old);
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'member_personal_data', 'member_health_data', 'member_emergency_contacts']
  loop
    execute format('drop trigger if exists touch_%I on public.%I', t, t);
    execute format(
      'create trigger touch_%I before insert or update on public.%I '
      'for each row execute function public.touch_member_sensitive()', t, t);
    execute format('drop trigger if exists audit_%I on public.%I', t, t);
    execute format(
      'create trigger audit_%I after insert or update or delete on public.%I '
      'for each row execute function public.log_sensitive_write()', t, t);
  end loop;
end;
$$;

-- Histórico: ingresso e mudança de situação a partir de profiles.
create or replace function public.log_member_profile_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.member_history (member_id, event_type, detail, actor_id)
    values (new.id, 'ingresso', 'Ingresso na equipe.', auth.uid());
  elsif new.status is distinct from old.status then
    insert into public.member_history (member_id, event_type, detail, actor_id)
    values (new.id, 'situacao',
      'Situação alterada para ' || case new.status
        when 'ativo' then 'Ativo'
        when 'pendente' then 'Pendente'
        else 'Inativo (arquivado)' end || '.',
      auth.uid());
  end if;
  return new;
end;
$$;

drop trigger if exists member_profile_history on public.profiles;
create trigger member_profile_history
  after insert or update of status on public.profiles
  for each row execute function public.log_member_profile_history();

-- Histórico: cargo atribuído/removido.
create or replace function public.log_member_role_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_label text;
begin
  select label into v_label from public.roles
   where id = coalesce(new.role_id, old.role_id);
  if not exists (select 1 from public.profiles
                  where id = coalesce(new.user_id, old.user_id)) then
    return coalesce(new, old); -- exclusão em cascata do perfil
  end if;
  insert into public.member_history (member_id, event_type, detail, actor_id)
  values (
    coalesce(new.user_id, old.user_id), 'cargo',
    case when tg_op = 'INSERT' then 'Cargo atribuído: '
         else 'Cargo removido: ' end || coalesce(v_label, 'cargo') || '.',
    auth.uid());
  return coalesce(new, old);
end;
$$;

drop trigger if exists member_role_history on public.user_roles;
create trigger member_role_history
  after insert or delete on public.user_roles
  for each row execute function public.log_member_role_history();

-- Histórico: entrada/saída de subsistema e troca do principal.
create or replace function public.log_member_subsystem_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
begin
  select name into v_name from public.subsystems
   where id = coalesce(new.subsystem_id, old.subsystem_id);
  if not exists (select 1 from public.profiles
                  where id = coalesce(new.user_id, old.user_id)) then
    return coalesce(new, old); -- exclusão em cascata do perfil
  end if;
  if tg_op = 'INSERT' then
    insert into public.member_history (member_id, event_type, detail, actor_id)
    values (new.user_id, 'subsistema',
      'Entrou no subsistema ' || coalesce(v_name, 'subsistema') || '.',
      auth.uid());
  elsif tg_op = 'DELETE' then
    insert into public.member_history (member_id, event_type, detail, actor_id)
    values (old.user_id, 'subsistema',
      'Saiu do subsistema ' || coalesce(v_name, 'subsistema') || '.',
      auth.uid());
  elsif new.is_primary and not old.is_primary then
    insert into public.member_history (member_id, event_type, detail, actor_id)
    values (new.user_id, 'subsistema',
      'Subsistema principal: ' || coalesce(v_name, 'subsistema') || '.',
      auth.uid());
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists member_subsystem_history on public.subsystem_members;
create trigger member_subsystem_history
  after insert or update or delete on public.subsystem_members
  for each row execute function public.log_member_subsystem_history();

-- Perfil: dono edita exibição/foto/curso/competências e pode desativar a
-- própria conta (arquivar), mas NÃO muda status para ativo/pendente,
-- e-mail de autenticação, ingresso ou subsistema principal sozinho —
-- institucional é de quem tem members.manage (autocadastro sem privilégio).
create or replace function public.guard_profile_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- auth.uid() nulo = acesso direto ao banco (SQL Editor/service role),
  -- que já é o dono do banco; a trava vale para sessões de usuário.
  if auth.uid() is not null and not public.has_permission('members.manage') then
    if new.email is distinct from old.email
       or new.id is distinct from old.id
       or new.entry_date is distinct from old.entry_date
       or new.entry_season_id is distinct from old.entry_season_id
       or new.primary_subsystem_id is distinct from old.primary_subsystem_id
       or (new.status is distinct from old.status and new.status <> 'arquivado') then
      raise exception 'Sem permissão para alterar dados institucionais do perfil.';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. RPC de auditoria de leitura/revelação/exportação/emergência.
--    Confere sessão + permissão da categoria/ação no servidor e grava só
--    categoria/ação/finalidade. Finalidade obrigatória para revelação,
--    exportação e modo emergência.
-- ---------------------------------------------------------------------------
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
      public.has_permission('members.manage')
      or public.has_permission('members.export_sensitive_data')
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

revoke execute on function public.log_sensitive_access(uuid, text, text, text) from anon;
grant execute on function public.log_sensitive_access(uuid, text, text, text) to authenticated;
revoke execute on function public.is_valid_cpf(text) from anon;

-- ---------------------------------------------------------------------------
-- 7. RLS por categoria. Sessão nula negada explicitamente em toda política.
-- ---------------------------------------------------------------------------
alter table public.member_personal_data enable row level security;
alter table public.member_health_data enable row level security;
alter table public.member_emergency_contacts enable row level security;
alter table public.member_history enable row level security;
alter table public.sensitive_data_access_logs enable row level security;
alter table public.member_data_requests enable row level security;

-- Dados pessoais: própria pessoa ou permissão da categoria.
drop policy if exists member_personal_select on public.member_personal_data;
create policy member_personal_select on public.member_personal_data
  for select to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.view_personal_data')));
drop policy if exists member_personal_insert on public.member_personal_data;
create policy member_personal_insert on public.member_personal_data
  for insert to authenticated
  with check (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.edit_personal_data')));
drop policy if exists member_personal_update on public.member_personal_data;
create policy member_personal_update on public.member_personal_data
  for update to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.edit_personal_data')))
  with check (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.edit_personal_data')));
drop policy if exists member_personal_delete on public.member_personal_data;
create policy member_personal_delete on public.member_personal_data
  for delete to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.edit_personal_data')));

-- Saúde: idem, com as permissões de saúde (admin NÃO tem).
drop policy if exists member_health_select on public.member_health_data;
create policy member_health_select on public.member_health_data
  for select to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.view_health_data')));
drop policy if exists member_health_insert on public.member_health_data;
create policy member_health_insert on public.member_health_data
  for insert to authenticated
  with check (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.edit_health_data')));
drop policy if exists member_health_update on public.member_health_data;
create policy member_health_update on public.member_health_data
  for update to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.edit_health_data')))
  with check (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.edit_health_data')));
drop policy if exists member_health_delete on public.member_health_data;
create policy member_health_delete on public.member_health_data
  for delete to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.edit_health_data')));

-- Emergência: idem, com as permissões de emergência.
drop policy if exists member_emergency_select on public.member_emergency_contacts;
create policy member_emergency_select on public.member_emergency_contacts
  for select to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.view_emergency_contacts')));
drop policy if exists member_emergency_insert on public.member_emergency_contacts;
create policy member_emergency_insert on public.member_emergency_contacts
  for insert to authenticated
  with check (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.edit_emergency_contacts')));
drop policy if exists member_emergency_update on public.member_emergency_contacts;
create policy member_emergency_update on public.member_emergency_contacts
  for update to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.edit_emergency_contacts')))
  with check (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.edit_emergency_contacts')));
drop policy if exists member_emergency_delete on public.member_emergency_contacts;
create policy member_emergency_delete on public.member_emergency_contacts
  for delete to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.edit_emergency_contacts')));

-- Histórico institucional: diretório ou própria pessoa. Sem escrita direta
-- do cliente (só triggers) — nenhuma policy de insert/update/delete.
drop policy if exists member_history_select on public.member_history;
create policy member_history_select on public.member_history
  for select to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.view_directory')));

-- Logs: supervisão (view_access_logs), o ator ou a pessoa alvo. Escrita só
-- por RPC/trigger — nenhuma policy de insert do cliente.
drop policy if exists sensitive_logs_select on public.sensitive_data_access_logs;
create policy sensitive_logs_select on public.sensitive_data_access_logs
  for select to authenticated
  using (auth.uid() is not null and (
    actor_id = auth.uid()
    or target_member_id = auth.uid()
    or public.has_permission('members.view_access_logs')));

-- Solicitações: própria pessoa, solicitante ou quem gerencia membros.
drop policy if exists member_requests_select on public.member_data_requests;
create policy member_requests_select on public.member_data_requests
  for select to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid() or requested_by = auth.uid()
    or public.has_permission('members.manage')));
drop policy if exists member_requests_insert on public.member_data_requests;
create policy member_requests_insert on public.member_data_requests
  for insert to authenticated
  with check (auth.uid() is not null and requested_by = auth.uid() and (
    member_id = auth.uid()
    or public.has_permission('members.manage')));
drop policy if exists member_requests_update on public.member_data_requests;
create policy member_requests_update on public.member_data_requests
  for update to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.manage')))
  with check (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.manage')));

-- ---------------------------------------------------------------------------
-- 8. Completude derivada para o diretório: SÓ percentual/status/categorias
--    genéricas — nunca o conteúdo sensível. A view roda como dona (ignora a
--    RLS das categorias de propósito, para o percentual ser correto para
--    quem não acessa a categoria) e por isso filtra o chamador aqui dentro:
--    membro ativo com view_directory ou a própria pessoa; sessão nula não
--    recebe linha alguma. "Prefiro não informar"/"não sei" contam como
--    respondido. Espelho de computeCompleteness (lib/members.ts).
-- ---------------------------------------------------------------------------
create or replace view public.member_directory_completeness as
with base as (
  select
    p.id as member_id,
    p.status,
    p.created_at,
    (p.display_name is not null and length(trim(p.display_name)) > 0) as has_display,
    (pd.phone is not null) as has_phone,
    (pd.contact_email is not null) as has_contact_email,
    (pd.cpf is not null) as has_cpf,
    (pd.rg is not null) as has_rg,
    (hd.blood_type is not null) as has_blood,
    (hd.allergy_status is not null) as has_allergy,
    exists (
      select 1 from public.member_emergency_contacts ec
       where ec.member_id = p.id) as has_emergency,
    exists (
      select 1 from public.user_roles ur where ur.user_id = p.id) as has_role,
    exists (
      select 1 from public.subsystem_members sm where sm.user_id = p.id)
      as has_subsystem,
    (p.entry_date is not null or p.entry_season_id is not null
      or p.entry_year is not null) as has_entry,
    greatest(
      coalesce(pd.updated_at, '-infinity'::timestamptz),
      coalesce(hd.updated_at, '-infinity'::timestamptz),
      coalesce(p.updated_at, '-infinity'::timestamptz)) as last_updated_at
  from public.profiles p
  left join public.member_personal_data pd on pd.member_id = p.id
  left join public.member_health_data hd on hd.member_id = p.id
),
scored as (
  select
    *,
    (has_display::int + has_phone::int + has_contact_email::int
      + has_cpf::int + has_rg::int + has_blood::int + has_allergy::int
      + has_emergency::int + has_role::int + has_subsystem::int
      + has_entry::int) as done_count
  from base
)
select
  member_id as id,
  member_id,
  round(done_count * 100.0 / 11)::int as percent,
  case
    when status = 'pendente' then 'aguardando'
    when done_count = 11
      and last_updated_at >= now() - interval '365 days' then 'completo'
    when last_updated_at < now() - interval '365 days'
      and round(done_count * 100.0 / 11) >= 60 then 'atualizacao_necessaria'
    else 'parcial'
  end as status,
  array_remove(array[
    case when not has_display then 'identificação' end,
    case when not (has_phone and has_contact_email) then 'contato' end,
    case when not (has_cpf and has_rg) then 'documentos' end,
    case when not (has_blood and has_allergy) then 'dados complementares' end,
    case when not has_emergency then 'contato de emergência' end,
    case when not (has_role and has_subsystem and has_entry)
      then 'dados da equipe' end
  ], null) as missing_categories,
  nullif(last_updated_at, '-infinity'::timestamptz) as last_updated_at,
  created_at
from scored
where auth.uid() is not null
  and (member_id = auth.uid()
    or public.has_permission('members.view_directory'));

revoke all on public.member_directory_completeness from anon;
grant select on public.member_directory_completeness to authenticated;

comment on table public.member_health_data is
  'Saúde autodeclarada (não validada clinicamente). RLS: própria pessoa ou '
  'members.view/edit_health_data (Capitania/Orientador). Admin geral NÃO '
  'acessa por ser administrador. LGPD: retenção/base legal a definir antes '
  'de dado real.';
comment on table public.sensitive_data_access_logs is
  'Auditoria de acesso sensível: categoria/ação/finalidade, nunca o valor.';
