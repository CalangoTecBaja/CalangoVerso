-- Calangoverso: 0075, ficha parcial por administrador.
-- Pedido de Marcelo em 2026-12-29: administrador preenche a ficha
-- de outra pessoa com os dados que ja possui e salva como estiver;
-- a pessoa completa depois o que faltar.
--
-- Regra anterior que muda, declarada: documento, saude e
-- emergencia so a propria pessoa preenchia (com edicao de terceiro
-- apenas por permissao da categoria, cobrando todos os
-- obrigatorios). A partir desta migration, quem tem o selo de
-- administrador pode GRAVAR campo a campo na ficha alheia, parcial,
-- sem travar nos obrigatorios.
--
-- O que nao muda: leitura sensivel continua restrita a Capitania,
-- Vice e Orientador pelas permissoes da categoria. O selo sozinho
-- nao ganha leitura nova: a RPC abaixo e so escrita, nao devolve
-- valor sensivel nenhum, e campo nao enviado nao e tocado. Toda
-- escrita em ficha alheia fica auditada com autor e nomes dos
-- campos alterados, nunca com valor sensivel no log.
--
-- Aditiva e idempotente. Aplicar antes do deploy do codigo.

-- ---------------------------------------------------------------------
-- 1. Auditoria com nomes dos campos alterados, sem valor
-- ---------------------------------------------------------------------

alter table public.sensitive_data_access_logs
  add column if not exists changed_fields text[];

comment on column public.sensitive_data_access_logs.changed_fields is
  'Nomes dos campos alterados numa escrita sensivel (0075). '
  'Nunca carrega valor.';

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
  v_fields text[];
begin
  -- Campos alterados por nome, sem valor: compara a linha inteira
  -- fora as colunas de controle. Em criacao, lista o que nasceu
  -- preenchido; em exclusao, o que existia.
  if tg_op = 'INSERT' then
    select coalesce(array_agg(key order by key), '{}')
      into v_fields
      from jsonb_each(to_jsonb(new))
     where value is distinct from 'null'::jsonb
       and key not in ('id', 'member_id', 'created_at', 'updated_at',
                       'updated_by', 'is_primary', 'sort_order');
  elsif tg_op = 'UPDATE' then
    select coalesce(array_agg(n.key order by n.key), '{}')
      into v_fields
      from jsonb_each(to_jsonb(new)) n
      join jsonb_each(to_jsonb(old)) o on o.key = n.key
     where n.value is distinct from o.value
       and n.key not in ('id', 'member_id', 'created_at', 'updated_at',
                         'updated_by', 'is_primary', 'sort_order');
  else
    select coalesce(array_agg(key order by key), '{}')
      into v_fields
      from jsonb_each(to_jsonb(old))
     where value is distinct from 'null'::jsonb
       and key not in ('id', 'member_id', 'created_at', 'updated_at',
                       'updated_by', 'is_primary', 'sort_order');
  end if;
  insert into public.sensitive_data_access_logs
    (actor_id, target_member_id, category, action, purpose,
     changed_fields)
  values (
    auth.uid(),
    case when exists (
      select 1 from public.profiles
       where id = case when tg_op = 'DELETE' then old.member_id
                       else new.member_id end)
      then case when tg_op = 'DELETE' then old.member_id else new.member_id end
    end,
    v_category, v_action, null, v_fields);
  return coalesce(new, old);
end;
$$;

-- ---------------------------------------------------------------------
-- 2. Emergencia e alergia parciais de verdade
-- Contato principal pode nascer so com nome, so com telefone ou so
-- com vinculo; a pessoa completa depois. Descricao de alergia pode
-- faltar com estado possui enquanto a ficha esta parcial.
-- ---------------------------------------------------------------------

alter table public.member_emergency_contacts
  alter column name drop not null,
  alter column phone drop not null,
  alter column relationship drop not null;

do $$
declare
  c record;
begin
  for c in
    select conname
      from pg_constraint
     where conrelid = 'public.member_emergency_contacts'::regclass
       and contype = 'c'
       and conname in (
         'member_emergency_contacts_name_check',
         'member_emergency_contacts_phone_check',
         'member_emergency_contacts_relationship_check')
  loop
    execute format(
      'alter table public.member_emergency_contacts drop constraint %I',
      c.conname);
  end loop;
end;
$$;

alter table public.member_emergency_contacts
  drop constraint if exists member_emergency_name_partial_check,
  drop constraint if exists member_emergency_phone_partial_check,
  drop constraint if exists member_emergency_relationship_partial_check;
alter table public.member_emergency_contacts
  add constraint member_emergency_name_partial_check
    check (name is null or length(trim(name)) > 0),
  add constraint member_emergency_phone_partial_check
    check (phone is null or phone ~ '^\+55[0-9]{10,11}$'),
  add constraint member_emergency_relationship_partial_check
    check (relationship is null or length(trim(relationship)) > 0);

alter table public.member_health_data
  drop constraint if exists member_health_allergy_description;
alter table public.member_health_data
  add constraint member_health_allergy_description check (
    allergy_status = 'possui' or allergy_description is null
  );

-- ---------------------------------------------------------------------
-- 3. RPC de escrita parcial: so selo, so ficha alheia, sem leitura
-- p_patch traz somente os campos que o administrador editou. Chave
-- ausente nao toca no gravado. Valor nulo limpa aquele campo.
-- Formato errado continua recusado: parcial nao e vale tudo.
-- ---------------------------------------------------------------------

create or replace function public.admin_save_member_record_partial(
  p_member uuid,
  p_patch jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_key text;
  v_saved text[] := '{}';
  v_institutional text[] := array[
    'full_name', 'display_name', 'photo_url', 'course', 'skills'];
  v_personal text[] := array[
    'phone', 'cpf', 'rg', 'rg_issuer', 'rg_uf', 'identity_model',
    'birth_date', 'contact_email'];
  v_health text[] := array[
    'blood_type', 'allergy_status', 'allergy_description'];
  v_emergency text[] := array[
    'emergency_name', 'emergency_phone', 'emergency_relationship'];
  v_text text;
begin
  if v_actor is null then
    raise exception 'Sessão necessária.';
  end if;
  if not public.is_system_admin(v_actor) then
    raise exception 'Só administrador preenche ficha alheia parcial.';
  end if;
  if p_member is null or p_member = v_actor then
    raise exception 'Ficha parcial é para outra pessoa.';
  end if;
  if not exists (select 1 from public.profiles where id = p_member) then
    raise exception 'Membro não encontrado.';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'Nada para salvar.';
  end if;
  for v_key in select jsonb_object_keys(p_patch) loop
    if not (v_key = any (v_institutional || v_personal || v_health
                         || v_emergency)) then
      raise exception 'Campo fora da ficha parcial: %.', v_key;
    end if;
  end loop;

  -- Formato do que veio preenchido, antes de gravar qualquer parte.
  v_text := nullif(trim(coalesce(p_patch ->> 'full_name', '')), '');
  if p_patch ? 'full_name' and v_text is null then
    raise exception 'Nome completo não pode ficar vazio.';
  end if;
  if p_patch ? 'course'
     and nullif(trim(coalesce(p_patch ->> 'course', '')), '') is not null
     and trim(p_patch ->> 'course') not in (
       'Arquitetura e Urbanismo', 'Engenharia Civil',
       'Engenharia de Computação',
       'Engenharia de Controle e Automação', 'Engenharia Elétrica',
       'Engenharia Mecânica', 'Engenharia de Produção',
       'Engenharia Química') then
    raise exception 'Curso fora da lista do CIMATEC.';
  end if;
  if p_patch ? 'skills'
     and jsonb_typeof(p_patch -> 'skills') not in ('array', 'null') then
    raise exception 'Competências em formato inválido.';
  end if;
  if nullif(p_patch ->> 'cpf', '') is not null
     and not public.is_valid_cpf(p_patch ->> 'cpf') then
    raise exception 'CPF inválido: confira os dígitos verificadores.';
  end if;
  if nullif(p_patch ->> 'phone', '') is not null
     and p_patch ->> 'phone' !~ '^\+55[0-9]{10,11}$' then
    raise exception 'Telefone inválido.';
  end if;
  if nullif(p_patch ->> 'emergency_phone', '') is not null
     and p_patch ->> 'emergency_phone' !~ '^\+55[0-9]{10,11}$' then
    raise exception 'Telefone de emergência inválido.';
  end if;
  if nullif(p_patch ->> 'contact_email', '') is not null
     and p_patch ->> 'contact_email'
       !~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$' then
    raise exception 'E-mail de contato inválido.';
  end if;
  if nullif(p_patch ->> 'rg_uf', '') is not null
     and upper(trim(p_patch ->> 'rg_uf')) !~ '^[A-Z]{2}$' then
    raise exception 'UF com 2 letras (ex.: BA).';
  end if;
  if nullif(p_patch ->> 'identity_model', '') is not null
     and p_patch ->> 'identity_model' not in ('novo', 'antigo') then
    raise exception 'Modelo de identidade inválido.';
  end if;
  if nullif(p_patch ->> 'birth_date', '') is not null then
    begin
      perform (p_patch ->> 'birth_date')::date;
    exception when others then
      raise exception 'Data de nascimento inválida.';
    end;
  end if;
  if nullif(p_patch ->> 'blood_type', '') is not null
     and p_patch ->> 'blood_type' not in (
       'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'nao_sei') then
    raise exception 'Tipo sanguíneo inválido.';
  end if;
  if nullif(p_patch ->> 'allergy_status', '') is not null
     and p_patch ->> 'allergy_status' not in (
       'possui', 'nao_possui_conhecidas', 'nao_sabe') then
    raise exception 'Estado de alergias inválido.';
  end if;

  -- Institucional: so as chaves enviadas.
  if exists (select 1 from jsonb_object_keys(p_patch) k
              where k = any (v_institutional)) then
    update public.profiles set
      full_name = case when p_patch ? 'full_name'
        then trim(p_patch ->> 'full_name') else full_name end,
      display_name = case when p_patch ? 'display_name'
        then nullif(trim(coalesce(p_patch ->> 'display_name', '')), '')
        else display_name end,
      photo_url = case when p_patch ? 'photo_url'
        then nullif(p_patch ->> 'photo_url', '') else photo_url end,
      course = case when p_patch ? 'course'
        then nullif(trim(coalesce(p_patch ->> 'course', '')), '')
        else course end,
      skills = case when p_patch ? 'skills'
        then coalesce(
          (select array_agg(x) from jsonb_array_elements_text(
             case when jsonb_typeof(p_patch -> 'skills') = 'array'
               then p_patch -> 'skills' else '[]'::jsonb end) x),
          '{}')
        else skills end,
      updated_at = now()
     where id = p_member;
    select array_agg(k order by k) into v_saved
      from jsonb_object_keys(p_patch) k where k = any (v_institutional);
    insert into public.member_history
      (member_id, event_type, detail, actor_id)
    values (p_member, 'cadastro',
      'Ficha parcial por administrador: campos '
        || array_to_string(v_saved, ', ') || '.', v_actor);
  end if;

  -- Documentos e contato pessoal: upsert so com chave enviada.
  if exists (select 1 from jsonb_object_keys(p_patch) k
              where k = any (v_personal)) then
    insert into public.member_personal_data (
      member_id, phone, cpf, rg, rg_issuer, rg_uf, identity_model,
      birth_date, contact_email)
    values (
      p_member,
      case when p_patch ? 'phone'
        then nullif(p_patch ->> 'phone', '') end,
      case when p_patch ? 'cpf'
        then nullif(regexp_replace(p_patch ->> 'cpf', '\D', '', 'g'), '')
      end,
      case when p_patch ? 'rg'
        then nullif(trim(coalesce(p_patch ->> 'rg', '')), '') end,
      case when p_patch ? 'rg_issuer'
        then nullif(trim(coalesce(p_patch ->> 'rg_issuer', '')), '') end,
      case when p_patch ? 'rg_uf'
        then nullif(upper(trim(coalesce(p_patch ->> 'rg_uf', ''))), '')
      end,
      case when p_patch ? 'identity_model'
        then nullif(p_patch ->> 'identity_model', '') end,
      case when p_patch ? 'birth_date'
        then nullif(p_patch ->> 'birth_date', '')::date end,
      case when p_patch ? 'contact_email'
        then nullif(trim(coalesce(p_patch ->> 'contact_email', '')), '')
      end)
    on conflict (member_id) do update set
      phone = case when p_patch ? 'phone'
        then excluded.phone else member_personal_data.phone end,
      cpf = case when p_patch ? 'cpf'
        then excluded.cpf else member_personal_data.cpf end,
      rg = case when p_patch ? 'rg'
        then excluded.rg else member_personal_data.rg end,
      rg_issuer = case when p_patch ? 'rg_issuer'
        then excluded.rg_issuer else member_personal_data.rg_issuer end,
      rg_uf = case when p_patch ? 'rg_uf'
        then excluded.rg_uf else member_personal_data.rg_uf end,
      identity_model = case when p_patch ? 'identity_model'
        then excluded.identity_model
        else member_personal_data.identity_model end,
      birth_date = case when p_patch ? 'birth_date'
        then excluded.birth_date else member_personal_data.birth_date end,
      contact_email = case when p_patch ? 'contact_email'
        then excluded.contact_email
        else member_personal_data.contact_email end;
    select v_saved || coalesce(array_agg(k order by k), '{}')
      into v_saved
      from jsonb_object_keys(p_patch) k where k = any (v_personal);
  end if;

  -- Saude: idem. Descricao so acompanha estado possui; trocar o
  -- estado para outro limpa a descricao gravada, como na ficha.
  if exists (select 1 from jsonb_object_keys(p_patch) k
              where k = any (v_health)) then
    insert into public.member_health_data (
      member_id, blood_type, allergy_status, allergy_description)
    values (
      p_member,
      case when p_patch ? 'blood_type'
        then nullif(p_patch ->> 'blood_type', '') end,
      case when p_patch ? 'allergy_status'
        then nullif(p_patch ->> 'allergy_status', '') end,
      case when p_patch ? 'allergy_description'
        then nullif(trim(coalesce(
          p_patch ->> 'allergy_description', '')), '') end)
    on conflict (member_id) do update set
      blood_type = case when p_patch ? 'blood_type'
        then excluded.blood_type else member_health_data.blood_type end,
      allergy_status = case when p_patch ? 'allergy_status'
        then excluded.allergy_status
        else member_health_data.allergy_status end,
      allergy_description = case
        when p_patch ? 'allergy_status'
             and excluded.allergy_status is distinct from 'possui'
          then null
        when p_patch ? 'allergy_description'
          then excluded.allergy_description
        else member_health_data.allergy_description end;
    select v_saved || coalesce(array_agg(k order by k), '{}')
      into v_saved
      from jsonb_object_keys(p_patch) k where k = any (v_health);
  end if;

  -- Emergencia: contato principal parcial, so campo enviado muda.
  if exists (select 1 from jsonb_object_keys(p_patch) k
              where k = any (v_emergency)) then
    if exists (select 1 from public.member_emergency_contacts
                where member_id = p_member and is_primary) then
      update public.member_emergency_contacts set
        name = case when p_patch ? 'emergency_name'
          then nullif(trim(coalesce(
            p_patch ->> 'emergency_name', '')), '') else name end,
        phone = case when p_patch ? 'emergency_phone'
          then nullif(p_patch ->> 'emergency_phone', '') else phone end,
        relationship = case when p_patch ? 'emergency_relationship'
          then nullif(trim(coalesce(
            p_patch ->> 'emergency_relationship', '')), '')
          else relationship end
       where member_id = p_member and is_primary;
    elsif nullif(trim(coalesce(p_patch ->> 'emergency_name', '')), '')
            is not null
       or nullif(p_patch ->> 'emergency_phone', '') is not null
       or nullif(trim(coalesce(
            p_patch ->> 'emergency_relationship', '')), '') is not null
    then
      insert into public.member_emergency_contacts (
        member_id, name, phone, relationship, is_primary, sort_order)
      values (
        p_member,
        nullif(trim(coalesce(p_patch ->> 'emergency_name', '')), ''),
        nullif(p_patch ->> 'emergency_phone', ''),
        nullif(trim(coalesce(
          p_patch ->> 'emergency_relationship', '')), ''),
        true, 0);
    end if;
    select v_saved || coalesce(array_agg(k order by k), '{}')
      into v_saved
      from jsonb_object_keys(p_patch) k where k = any (v_emergency);
  end if;

  -- Devolve so nomes de campo: nenhum valor sensivel volta.
  return jsonb_build_object('saved_fields', to_jsonb(v_saved));
end;
$$;

revoke execute on function
  public.admin_save_member_record_partial(uuid, jsonb)
  from public, anon;
grant execute on function
  public.admin_save_member_record_partial(uuid, jsonb)
  to authenticated;

comment on function
  public.admin_save_member_record_partial(uuid, jsonb) is
  'Ficha alheia parcial por administrador (0075): so escrita, so '
  'campo enviado, sem devolver valor sensivel. Leitura continua '
  'pelas permissoes da categoria; selo sozinho nao le.';

-- ---------------------------------------------------------------------
-- 4. Completude: parcial continua pendente para a pessoa
-- Contato de emergencia so conta completo com nome, telefone e
-- vinculo; saude com alergia possui so conta com descricao.
-- ---------------------------------------------------------------------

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
    or public.has_permission('members.view_directory'));

revoke all on public.member_directory_completeness from anon;
grant select on public.member_directory_completeness to authenticated;

