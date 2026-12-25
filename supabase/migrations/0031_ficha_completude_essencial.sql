-- Calangoverso: 0031, completude da ficha só do essencial operacional.
-- Percentual e categorias faltantes passam a contar apenas telefone,
-- contato de emergência, cargo, subsistema e ingresso. CPF, RG, saúde,
-- e-mail de contato e nome de exibição saem da conta: são opcionais e
-- não pressionam quem preenche. Espelho de computeCompleteness
-- (lib/members.ts). A view continua sem revelar conteúdo sensível e
-- filtrando o chamador (própria pessoa ou members.view_directory).

create or replace view public.member_directory_completeness as
with base as (
  select
    p.id as member_id,
    p.status,
    p.created_at,
    (pd.phone is not null) as has_phone,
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
      coalesce(p.updated_at, '-infinity'::timestamptz)) as last_updated_at
  from public.profiles p
  left join public.member_personal_data pd on pd.member_id = p.id
),
scored as (
  select
    *,
    (has_phone::int + has_emergency::int + has_role::int
      + has_subsystem::int + has_entry::int) as done_count
  from base
)
select
  member_id as id,
  member_id,
  round(done_count * 100.0 / 5)::int as percent,
  case
    when status = 'pendente' then 'aguardando'
    when done_count = 5
      and last_updated_at >= now() - interval '365 days' then 'completo'
    when last_updated_at < now() - interval '365 days'
      and round(done_count * 100.0 / 5) >= 60 then 'atualizacao_necessaria'
    else 'parcial'
  end as status,
  array_remove(array[
    case when not has_phone then 'contato' end,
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
