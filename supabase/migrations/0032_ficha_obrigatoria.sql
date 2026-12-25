-- Calangoverso: 0032, ficha obrigatória (curso, documentos, saúde).
-- Aditiva: nenhuma coluna vira NOT NULL e nenhum dado é apagado ou
-- reescrito, para ficha existente continuar válida. A obrigatoriedade
-- é cobrada na ficha (lib/members.ts) e refletida na completude; o
-- banco só ganha o modelo de identidade e a view nova.
--
-- 1) member_personal_data.identity_model: 'novo' (CIN, RG igual ao
--    CPF) ou 'antigo' (RG com número próprio). Nullable de propósito:
--    ficha anterior à coluna fica sem declaração e o cliente só infere
--    'novo' quando o RG gravado é igual ao CPF, sem presumir 'antigo'.
--    Sem backfill: inferência é leitura, não reescrita de dado.
-- 2) View de completude passa a contar 8 itens: telefone, emergência,
--    cargo, subsistema, ingresso, curso (um dos 8 nomes exatos do
--    CIMATEC), documentos completos e saúde respondida. Da tabela de
--    dados pessoais/saúde saem SOMENTE booleanos agregados
--    (has_documents/has_health) e categorias genéricas faltantes
--    ('documentos'/'saúde'): nenhum valor sensível, nenhum campo
--    nomeado. O filtro do chamador (própria pessoa ou
--    members.view_directory) e os grants são os mesmos da 0031.
--    'prefiro_nao_informar'/'prefere_nao_informar' legados não contam
--    como saúde respondida; 'nao_sei'/'nao_sabe' contam.
-- Curso sem check constraint de propósito: texto livre legado em
-- profiles.course quebraria qualquer update do perfil se a constraint
-- fosse criada agora; a lista é imposta no select, no CSV e na
-- completude (curso fora da lista = pendência, não erro de banco).

alter table public.member_personal_data
  add column if not exists identity_model text
    check (identity_model is null
      or identity_model in ('novo', 'antigo'));

comment on column public.member_personal_data.identity_model is
  'Modelo de identidade declarado: novo (CIN, RG igual ao CPF) ou '
  'antigo (RG com número próprio). Nulo = não declarado; inferir novo '
  'só quando RG gravado é igual ao CPF.';

create or replace view public.member_directory_completeness
with (security_barrier = true) as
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
        'possui', 'nao_possui_conhecidas', 'nao_sabe'), false)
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
    or public.has_permission('members.view_directory'));

revoke all on public.member_directory_completeness from anon;
grant select on public.member_directory_completeness to authenticated;

-- Reversão manual (se precisar): recriar a view da 0031 e, só depois,
-- alter table public.member_personal_data drop column identity_model;
-- (apaga o modelo declarado; por isso não é automática).
