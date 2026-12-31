-- Calangoverso: 0084, conta oculta das listas da equipe.
--
-- Pedido de Marcelo (2026-12-31): na Administracao, poder deixar
-- uma conta como oculta, de forma que ela continue acessando
-- normalmente o sistema, mas nenhum usuario consiga visualizar ela
-- no hall da equipe.
--
-- Regra: conta oculta some de Equipe, cards, tabela, organograma,
-- busca e demais listas para os outros. Acesso, cargo e dados nao
-- mudam. Quem continua vendo e a propria pessoa e, na
-- Administracao, Capitania, Vice-capitania (members.approve) e o
-- selo tecnico (admin.access), no bloco Contas ocultas, para poder
-- mostrar de novo. Nem comando nem selo veem a conta oculta no
-- hall: a interface filtra as listas gerais para todos, menos a
-- propria pessoa, e o servidor nem entrega a linha do diretorio
-- para quem nao e a propria pessoa nem abre a Administracao.
--
-- Cerca no servidor, nao so na tela: policy de profiles, view do
-- diretorio, completude, aniversarios, vinculos de cargo,
-- subsistema, nucleo e selo, e historico institucional repetem a
-- mesma fronteira. Registros ja ligados a pessoa, como tarefas,
-- participacoes e autoria, continuam existindo: ocultar nao apaga
-- nem reescreve o passado da equipe.
--
-- Ocultar e mostrar so pela RPC set_member_hidden, com historico.
-- Update direto das colunas novas e recusado por trigger, inclusive
-- na propria ficha. So conta ativa pode ficar oculta: arquivada ja
-- esta fora das listas e cadastro pendente ainda nao tem perfil.
--
-- Aditiva e idempotente. Rodar depois da 0083 e antes do deploy do
-- codigo desta onda, porque o diretorio passa a ler is_hidden.

alter table public.profiles
  add column if not exists is_hidden boolean not null default false,
  add column if not exists hidden_at timestamptz,
  add column if not exists hidden_by uuid
    references public.profiles (id) on delete set null;

comment on column public.profiles.is_hidden is
  'Conta oculta das listas da equipe (0084): a pessoa acessa '
  'normalmente, com cargo e dados intactos, mas some de Equipe, '
  'cards, tabela, organograma, busca e demais listas para os '
  'outros. So a propria pessoa e a Administracao (Capitania, '
  'Vice-capitania ou selo tecnico, bloco Contas ocultas) veem.';
comment on column public.profiles.hidden_at is
  'Quando a conta foi ocultada (0084). Null com a conta visivel.';
comment on column public.profiles.hidden_by is
  'Quem ocultou a conta na Administracao (0084). Null com a conta '
  'visivel. Auditoria, sem dado sensivel.';

-- Quem abre a Administracao: comando ou selo tecnico. Mesma cerca
-- da interface (canOpenAdministracao) e do bloco Acessos da equipe.
create or replace function public.can_see_hidden_accounts()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.has_permission('members.approve')
      or public.has_permission('admin.access');
$$;

comment on function public.can_see_hidden_accounts() is
  'Conta oculta (0084): Capitania, Vice-capitania ou selo tecnico, '
  'quem abre a Administracao e ve o bloco Contas ocultas.';

revoke execute on function public.can_see_hidden_accounts()
  from public, anon;
grant execute on function public.can_see_hidden_accounts()
  to authenticated;

create or replace function public.member_is_hidden(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.is_hidden from public.profiles p where p.id = p_user
  ), false);
$$;

comment on function public.member_is_hidden(uuid) is
  'Conta oculta (0084): a conta esta oculta das listas da equipe. '
  'Usada nas policies de vinculo e historico.';

revoke execute on function public.member_is_hidden(uuid)
  from public, anon;
grant execute on function public.member_is_hidden(uuid)
  to authenticated;

-- Diretorio: a linha oculta so sai para a propria pessoa e para
-- quem abre a Administracao. is_hidden entra no fim da view para a
-- Administracao saber o que esta oculto e poder mostrar de novo.
create or replace view public.member_directory
with (security_barrier = true) as
select
  p.id,
  p.full_name,
  p.display_name,
  p.photo_url,
  p.status,
  p.course,
  p.entry_year,
  p.entry_date,
  p.entry_season_id,
  p.primary_subsystem_id,
  p.skills,
  p.is_pilot,
  p.created_at,
  p.updated_at,
  p.is_hidden
from public.profiles p
where p.id = auth.uid()
   or (public.is_member()
       and (not p.is_hidden or public.can_see_hidden_accounts()));

comment on view public.member_directory is
  'Diretorio institucional (0048, conta oculta na 0084): sem '
  'e-mail de login e sem telefone legado de profiles. Conta oculta '
  'so sai para a propria pessoa e para quem abre a Administracao '
  '(Capitania, Vice-capitania ou selo tecnico).';

revoke all on public.member_directory from public, anon;
grant select on public.member_directory to authenticated;

-- Na tabela, a mesma fronteira da view, e is_hidden entra nas
-- colunas institucionais legiveis. hidden_at e hidden_by nao tem
-- select direto: sao auditoria da Administracao.
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid()
    or (public.is_member()
        and (not is_hidden or public.can_see_hidden_accounts())));

grant select (is_hidden) on public.profiles to authenticated;

-- Vinculos e historico da conta oculta seguem a mesma fronteira:
-- cargo, subsistema, nucleo, selo e historico institucional nao
-- entregam a pessoa para os outros por caminho lateral.
drop policy if exists user_roles_select on public.user_roles;
create policy user_roles_select on public.user_roles
  for select to authenticated
  using (user_id = auth.uid()
    or (public.is_member()
        and (not public.member_is_hidden(user_id)
             or public.can_see_hidden_accounts())));

drop policy if exists subsystem_members_select
  on public.subsystem_members;
create policy subsystem_members_select on public.subsystem_members
  for select to authenticated
  using (user_id = auth.uid()
    or (public.is_member()
        and (not public.member_is_hidden(user_id)
             or public.can_see_hidden_accounts())));

drop policy if exists system_admins_select on public.system_admins;
create policy system_admins_select on public.system_admins
  for select to authenticated
  using (user_id = auth.uid()
    or (public.is_member()
        and (not public.member_is_hidden(user_id)
             or public.can_see_hidden_accounts())));

drop policy if exists nucleo_members_select on public.nucleo_members;
create policy nucleo_members_select on public.nucleo_members
  for select to authenticated
  using (user_id = auth.uid()
    or (public.is_member()
        and (not public.member_is_hidden(user_id)
             or public.can_see_hidden_accounts())));

drop policy if exists member_history_select on public.member_history;
create policy member_history_select on public.member_history
  for select to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid()
    or (public.has_permission('members.view_directory')
        and (not public.member_is_hidden(member_id)
             or public.can_see_hidden_accounts()))));

-- Aniversarios: conta oculta fora da faixa e do calendario para os
-- outros, igual ao hall.
create or replace view public.member_birthdays
with (security_barrier = true) as
select
  pd.member_id,
  extract(day from pd.birth_date)::int as birth_day,
  extract(month from pd.birth_date)::int as birth_month
from public.member_personal_data pd
join public.profiles p on p.id = pd.member_id
where pd.birth_date is not null
  and p.status = 'ativo'
  and (pd.member_id = auth.uid()
    or (public.has_permission('members.view_directory')
        and (not p.is_hidden
             or public.can_see_hidden_accounts())));

comment on view public.member_birthdays is
  'Aniversarios da equipe (0026, conta oculta na 0084): member_id, '
  'dia e mes, nunca o ano. Leitura exige members.view_directory ou '
  'ser a propria pessoa; conta oculta so para a propria pessoa e '
  'para quem abre a Administracao.';

revoke all on public.member_birthdays from anon;
grant select on public.member_birthdays to authenticated;

-- Completude do diretorio: mesma fronteira, definicao da 0075 com
-- a conta oculta fora para os outros.
create or replace view public.member_directory_completeness
with (security_barrier = true) as
with base as (
  select
    p.id as member_id,
    p.status,
    p.is_hidden,
    p.created_at,
    (pd.phone is not null) as has_phone,
    exists (
      select 1 from public.member_emergency_contacts ec
       where ec.member_id = p.id
         and nullif(trim(ec.name), '') is not null
         and ec.phone is not null
         and nullif(trim(ec.relationship), '') is not null)
      as has_emergency,
    exists (
      select 1 from public.user_roles ur where ur.user_id = p.id) as has_role,
    exists (
      select 1 from public.subsystem_members sm where sm.user_id = p.id)
      as has_subsystem,
    (p.entry_date is not null or p.entry_season_id is not null
      or p.entry_year is not null) as has_entry,
    coalesce(p.course in (
      'Arquitetura e Urbanismo',
      'Engenharia Civil',
      'Engenharia de Computação',
      'Engenharia de Controle e Automação',
      'Engenharia Elétrica',
      'Engenharia Mecânica',
      'Engenharia de Produção',
      'Engenharia Química'), false) as has_course,
    -- Booleano agregado: presença/formato já garantidos pelos checks
    -- das colunas (CPF válido, UF, e-mail, nascimento plausível).
    coalesce(pd.cpf is not null
      and nullif(trim(pd.rg), '') is not null
      and nullif(trim(pd.rg_issuer), '') is not null
      and pd.rg_uf is not null
      and pd.birth_date is not null
      and pd.contact_email is not null
      and (pd.identity_model is distinct from 'novo'
        or regexp_replace(pd.rg, '\D', '', 'g') = pd.cpf), false)
      as has_documents,
    coalesce(hd.blood_type in (
        'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'nao_sei')
      and hd.allergy_status in (
        'possui', 'nao_possui_conhecidas', 'nao_sabe')
      and (hd.allergy_status <> 'possui'
        or nullif(trim(hd.allergy_description), '') is not null),
      false)
      as has_health,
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
    (has_phone::int + has_emergency::int + has_role::int
      + has_subsystem::int + has_entry::int + has_course::int
      + has_documents::int + has_health::int) as done_count
  from base
)
select
  member_id as id,
  member_id,
  round(done_count * 100.0 / 8)::int as percent,
  case
    when status = 'pendente' then 'aguardando'
    when done_count = 8
      and last_updated_at >= now() - interval '365 days' then 'completo'
    when last_updated_at < now() - interval '365 days'
      and round(done_count * 100.0 / 8) >= 60 then 'atualizacao_necessaria'
    else 'parcial'
  end as status,
  array_remove(array[
    case when not has_phone then 'contato' end,
    case when not has_emergency then 'contato de emergência' end,
    case when not (has_role and has_subsystem and has_entry and has_course)
      then 'dados da equipe' end,
    case when not has_documents then 'documentos' end,
    case when not has_health then 'saúde' end
  ], null) as missing_categories,
  nullif(last_updated_at, '-infinity'::timestamptz) as last_updated_at,
  created_at
from scored
where auth.uid() is not null
  and (member_id = auth.uid()
    or (public.has_permission('members.view_directory')
        and (not is_hidden
             or public.can_see_hidden_accounts())));

revoke all on public.member_directory_completeness from anon;
grant select on public.member_directory_completeness to authenticated;

-- Acessos da equipe (0083) continua na Administracao e passa a
-- marcar a conta oculta, para o comando nao estranhar a pessoa
-- fora do hall. Retorno muda, entao a funcao cai e nasce de novo.
drop function if exists public.admin_member_logins();

create or replace function public.admin_member_logins()
returns table (
  member_id uuid,
  name text,
  account_state text,
  last_sign_in_at timestamptz,
  must_change_password boolean,
  is_hidden boolean
)
language plpgsql
stable
security definer
set search_path = public, auth
as $$
begin
  if not public.can_see_hidden_accounts() then
    raise exception 'Sem permissao para ver os acessos da equipe.';
  end if;

  return query
  select p.id,
         coalesce(nullif(trim(p.display_name), ''),
                  nullif(trim(p.full_name), ''), 'Sem nome'),
         'ativo'::text,
         u.last_sign_in_at,
         p.must_change_password,
         p.is_hidden
  from public.profiles p
  left join auth.users u on u.id = p.id
  where p.status = 'ativo'
  union all
  select pr.id,
         coalesce(nullif(trim(pr.full_name), ''), 'Sem nome'),
         'aguardando_aprovacao'::text,
         u.last_sign_in_at,
         false,
         false
  from public.pending_registrations pr
  left join auth.users u on u.id = pr.id
  where not exists (
    select 1 from public.profiles p where p.id = pr.id
  )
  order by 4 desc nulls last, 2;
end;
$$;

comment on function public.admin_member_logins() is
  'Acessos da equipe (0083, conta oculta na 0084): nome, situacao '
  'da conta, ultimo login do provedor de autenticacao, troca da '
  'senha inicial pendente e conta oculta, para Capitania, '
  'Vice-capitania ou selo tecnico. Sem e-mail nem dado sensivel. '
  'Conta arquivada fora da lista.';

revoke execute on function public.admin_member_logins()
  from public, anon;
grant execute on function public.admin_member_logins()
  to authenticated;

-- Cerca das colunas: sessao autenticada comum nunca oculta nem
-- mostra conta por update direto, nem a propria. Quem muda e a RPC
-- abaixo, que liga a flag transacional app.hidden_rpc, ou o acesso
-- direto ao banco (auth.uid nulo, dono do banco).
create or replace function public.guard_hidden_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null
     and coalesce(current_setting('app.hidden_rpc', true), '') <> 'on'
     and (new.is_hidden is distinct from old.is_hidden
          or new.hidden_at is distinct from old.hidden_at
          or new.hidden_by is distinct from old.hidden_by) then
    raise exception 'Conta oculta so muda na Administracao, pelo bloco Contas ocultas.';
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_hidden_columns()
  from public, anon, authenticated;

drop trigger if exists profiles_hidden_guard on public.profiles;
create trigger profiles_hidden_guard
  before update on public.profiles
  for each row execute function public.guard_hidden_columns();

-- Ocultar e mostrar, com historico. Acesso, cargo e dados da
-- pessoa nao mudam: so a visibilidade nas listas da equipe.
create or replace function public.set_member_hidden(
  p_user_id uuid,
  p_hidden boolean
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
  v_hidden boolean;
begin
  if not public.can_see_hidden_accounts() then
    raise exception 'Ocultar ou mostrar uma conta e da Capitania, da Vice-capitania ou do selo tecnico, na Administracao.';
  end if;

  select p.status, p.is_hidden into v_status, v_hidden
    from public.profiles p
   where p.id = p_user_id
   for update;
  if not found then
    raise exception 'Pessoa nao encontrada.';
  end if;
  if p_hidden and v_status <> 'ativo' then
    raise exception 'So conta ativa pode ficar oculta.';
  end if;
  if v_hidden = p_hidden then
    return p_hidden;
  end if;

  perform set_config('app.hidden_rpc', 'on', true);
  update public.profiles
     set is_hidden = p_hidden,
         hidden_at = case when p_hidden then now() else null end,
         hidden_by = case when p_hidden then auth.uid() else null end
   where id = p_user_id;

  insert into public.member_history (member_id, event_type, detail, actor_id)
  values (
    p_user_id, 'situacao',
    case when p_hidden
      then 'Conta ocultada das listas da equipe.'
      else 'Conta voltou a aparecer nas listas da equipe.' end,
    auth.uid());

  return p_hidden;
end;
$$;

comment on function public.set_member_hidden(uuid, boolean) is
  'Conta oculta (0084): Capitania, Vice-capitania ou selo tecnico '
  'oculta ou mostra a conta nas listas da equipe, com historico. '
  'Acesso, cargo e dados da pessoa nao mudam.';

revoke execute on function public.set_member_hidden(uuid, boolean)
  from public, anon;
grant execute on function public.set_member_hidden(uuid, boolean)
  to authenticated;
