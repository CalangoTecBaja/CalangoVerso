-- Calangoverso: 0048, leitura sensivel auditada (Operacao Refinamento
-- OR2). Aditiva e idempotente. SCHEMA_MIGRATION continua 0047 ate
-- Marcelo aplicar esta migration em producao e confirmar.
--
-- O que muda:
-- 1. get_member_sensitive vira o unico caminho de leitura do conteudo
--    sensivel (documentos, saude, emergencia): confere a permissao da
--    categoria, grava o log ANTES de devolver e so entao retorna.
--    Consulta da propria pessoa nao grava log (a carga inicial le a
--    propria linha a cada recarga); terceiro sempre grava, com
--    finalidade obrigatoria. dados_pessoais inclui login_email, para
--    a exportacao sensivel nao depender do diretorio.
-- 2. get_members_sensitive_for_export: exportacao com campo sensivel
--    em lote, so com members.export_sensitive_data (Capitania na
--    matriz vigente) ou ficha da propria pessoa. Grava um log de
--    exportacao na mesma transacao da leitura.
-- 3. log_sensitive_access ganha p_sensitive: exportacao institucional
--    (sem campo sensivel) e permitida a quem tem members.manage
--    (Capitania e Vice-capitania), exportacao sensivel continua so
--    com members.export_sensitive_data ou alvo proprio. O servidor
--    carimba no log qual das duas foi. A assinatura antiga de 4
--    argumentos continua existindo e trata exportacao como sensivel,
--    que e a regra anterior a esta migration: nenhum caminho antigo
--    ganha acesso novo.
-- 4. Select direto nas tabelas sensiveis revogado para authenticated
--    e anon. Resta select (id, member_id), o minimo para o cliente
--    confirmar escrita com returning id sem ler conteudo. Escrita
--    (insert, update, delete) continua com a RLS e os triggers de
--    auditoria de escrita da 0012.
-- 5. Diretorio sem e-mail de login e sem telefone legado: view
--    member_directory so com dado institucional e, na tabela
--    profiles, select de email e phone revogado para authenticated
--    e anon (colunas institucionais continuam legiveis). O proprio
--    e-mail a pessoa ve pela sessao de autenticacao, nao pelo
--    diretorio.
-- 6. Colunas legadas de patrocinador (contact_name, contact_email,
--    estimated_value em sponsors): o que ainda existir e migrado
--    para as tabelas restritas da 0046 e depois anulado; trigger
--    anula em qualquer escrita futura. sponsors.notes NAO entra: e
--    a observacao visivel para a equipe, lida e gravada pela tela
--    de Patrocinios. Nada no cliente le as tres colunas legadas
--    (conferido em lib, components e app); contato e valor vivem em
--    sponsor_contacts, sponsorship_contributions e
--    sponsorship_financial_amounts.
-- 7. check_member_import_duplicates: a importacao confere e-mail e
--    CPF ja cadastrados sem baixar e-mail nem CPF de ninguem. So
--    devolve, dos valores enviados por quem gerencia membros, quais
--    ja existem.
--
-- Pendencia registrada, sem mudanca nesta migration: o Gerente le
-- documentos (members.view_personal_data) de toda a equipe, sem
-- recorte pelo subsistema dele. A matriz fala em documentos do time
-- dele, mas recortar ou manter e decisao de Marcelo, ainda pendente.
-- Esta migration nao amplia nem reduz esse acesso: a RPC confere a
-- mesma permissao que a RLS conferia.
--
-- Ordem: rodar esta migration ANTES do deploy do codigo OR1 e OR2.
-- O codigo novo le sensivel so pelas RPCs e o diretorio pela view.

-- ---------------------------------------------------------------------------
-- 1. get_member_sensitive com acao (consulta ou modo emergencia)
-- ---------------------------------------------------------------------------

drop function if exists public.get_member_sensitive(uuid, text, text);

create or replace function public.get_member_sensitive(
  p_member uuid,
  p_category text,
  p_purpose text default null,
  p_action text default 'consulta'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_allowed boolean := false;
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'Sessão necessária.';
  end if;
  if p_member is null then
    raise exception 'Membro não informado.';
  end if;
  if p_category not in ('dados_pessoais', 'saude', 'emergencia') then
    raise exception 'Categoria sensível inválida: %.', p_category;
  end if;
  if p_action not in ('consulta', 'modo_emergencia') then
    raise exception 'Ação de leitura sensível inválida: %.', p_action;
  end if;
  if p_member <> auth.uid()
     and coalesce(trim(p_purpose), '') = '' then
    raise exception 'Finalidade obrigatória para consultar dado de outra pessoa.';
  end if;

  v_allowed := p_member = auth.uid() or case p_category
    when 'dados_pessoais'
      then public.has_permission('members.view_personal_data')
    when 'saude'
      then public.has_permission('members.view_health_data')
    when 'emergencia'
      then public.has_permission('members.view_emergency_contacts')
    else false
  end;
  if p_action = 'modo_emergencia' and p_member <> auth.uid() then
    -- Modo emergencia revela saude e emergencia juntas: exige as duas
    -- permissoes, como o log de modo emergencia sempre exigiu.
    v_allowed := v_allowed
      and public.has_permission('members.view_health_data')
      and public.has_permission('members.view_emergency_contacts');
  end if;
  if not coalesce(v_allowed, false) then
    raise exception 'Sem permissão para esta categoria de dados deste membro.';
  end if;

  -- Log ANTES de devolver: se o log falhar, nada e revelado. A
  -- propria pessoa consultando a si nao gera log.
  if p_member <> auth.uid() then
    insert into public.sensitive_data_access_logs
      (actor_id, target_member_id, category, action, purpose)
    values (
      auth.uid(), p_member, p_category, p_action,
      left(trim(p_purpose), 300));
  end if;

  if p_category = 'dados_pessoais' then
    select to_jsonb(pd) || jsonb_build_object(
             'login_email', (select p.email from public.profiles p
                              where p.id = p_member))
      into v_result
      from public.member_personal_data pd
     where pd.member_id = p_member;
    if v_result is null then
      -- Sem linha de dados pessoais ainda: o e-mail de login continua
      -- exportavel e visivel para quem tem a categoria.
      select jsonb_build_object('member_id', p_member,
                                'login_email', p.email)
        into v_result
        from public.profiles p
       where p.id = p_member;
    end if;
  elsif p_category = 'saude' then
    select to_jsonb(hd) into v_result
      from public.member_health_data hd
     where hd.member_id = p_member;
  else
    select coalesce(jsonb_agg(to_jsonb(ec) order by ec.sort_order), '[]'::jsonb)
      into v_result
      from public.member_emergency_contacts ec
     where ec.member_id = p_member;
  end if;

  return v_result; -- null = sem cadastro na categoria (nao e erro)
end;
$$;

revoke execute on function public.get_member_sensitive(uuid, text, text, text)
  from public, anon;
grant execute on function public.get_member_sensitive(uuid, text, text, text)
  to authenticated;

comment on function public.get_member_sensitive(uuid, text, text, text) is
  'Leitura sensivel auditada por alvo e categoria (0048): log antes de '
  'devolver para terceiro, finalidade obrigatoria, propria pessoa sem '
  'log. Select direto nas tabelas sensiveis revogado nesta migration.';

-- ---------------------------------------------------------------------------
-- 2. Exportacao sensivel em lote, auditada na mesma transacao
-- ---------------------------------------------------------------------------

create or replace function public.get_members_sensitive_for_export(
  p_member_ids uuid[],
  p_categories text[],
  p_purpose text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result jsonb := '{}'::jsonb;
  v_member uuid;
  v_entry jsonb;
begin
  if auth.uid() is null then
    raise exception 'Sessão necessária.';
  end if;
  if coalesce(trim(p_purpose), '') = '' then
    raise exception 'Finalidade obrigatória para exportar dado sensível.';
  end if;
  if p_member_ids is null or cardinality(p_member_ids) = 0 then
    raise exception 'Nenhum membro informado para a exportação.';
  end if;
  if p_categories is null or cardinality(p_categories) = 0
     or exists (select 1 from unnest(p_categories) as c
                 where c not in ('dados_pessoais', 'saude', 'emergencia')) then
    raise exception 'Categoria sensível inválida para a exportação.';
  end if;
  -- Sensivel em lote: so members.export_sensitive_data (Capitania) ou
  -- a ficha da propria pessoa, sozinha. Vice, Orientador e Gerente
  -- nao exportam sensivel de terceiros por nenhum caminho.
  if not public.has_permission('members.export_sensitive_data')
     and not (cardinality(p_member_ids) = 1
              and p_member_ids[1] = auth.uid()) then
    raise exception 'Exportação com campo sensível exige a permissão de exportação sensível.';
  end if;

  insert into public.sensitive_data_access_logs
    (actor_id, target_member_id, category, action, purpose)
  values (
    auth.uid(),
    case when cardinality(p_member_ids) = 1 then p_member_ids[1] end,
    'exportacao', 'exportacao',
    left(trim(p_purpose) || ' [exportacao_sensivel]', 300));

  foreach v_member in array p_member_ids loop
    v_entry := '{}'::jsonb;
    if 'dados_pessoais' = any (p_categories) then
      v_entry := v_entry || jsonb_build_object('dados_pessoais', (
        select to_jsonb(pd) || jsonb_build_object(
                 'login_email', (select p.email from public.profiles p
                                  where p.id = v_member))
          from public.member_personal_data pd
         where pd.member_id = v_member));
      if v_entry -> 'dados_pessoais' is null
         or v_entry -> 'dados_pessoais' = 'null'::jsonb then
        v_entry := v_entry || jsonb_build_object('dados_pessoais', (
          select jsonb_build_object('member_id', v_member,
                                    'login_email', p.email)
            from public.profiles p
           where p.id = v_member));
      end if;
    end if;
    if 'saude' = any (p_categories) then
      v_entry := v_entry || jsonb_build_object('saude', (
        select to_jsonb(hd)
          from public.member_health_data hd
         where hd.member_id = v_member));
    end if;
    if 'emergencia' = any (p_categories) then
      v_entry := v_entry || jsonb_build_object('emergencia', (
        select coalesce(
                 jsonb_agg(to_jsonb(ec) order by ec.sort_order),
                 '[]'::jsonb)
          from public.member_emergency_contacts ec
         where ec.member_id = v_member));
    end if;
    v_result := v_result || jsonb_build_object(v_member::text, v_entry);
  end loop;

  return v_result;
end;
$$;

revoke execute on function
  public.get_members_sensitive_for_export(uuid[], text[], text)
  from public, anon;
grant execute on function
  public.get_members_sensitive_for_export(uuid[], text[], text)
  to authenticated;

comment on function
  public.get_members_sensitive_for_export(uuid[], text[], text) is
  'Exportacao com campo sensivel (0048): so Capitania '
  '(members.export_sensitive_data) ou a propria ficha; log de '
  'exportacao gravado na mesma transacao da leitura.';

-- ---------------------------------------------------------------------------
-- 3. log_sensitive_access distinguindo exportacao com e sem sensivel
-- ---------------------------------------------------------------------------

create or replace function public.log_sensitive_access(
  p_target_member_id uuid,
  p_category text,
  p_action text,
  p_purpose text,
  p_sensitive boolean
)
returns public.sensitive_data_access_logs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.sensitive_data_access_logs%rowtype;
  v_allowed boolean := false;
  v_purpose text := p_purpose;
begin
  if auth.uid() is null then
    raise exception 'Sessão necessária.';
  end if;
  if p_action in ('revelacao', 'exportacao', 'modo_emergencia')
     and coalesce(trim(p_purpose), '') = '' then
    raise exception 'Finalidade obrigatória para este acesso.';
  end if;
  v_allowed := case
    when p_category = 'exportacao' and coalesce(p_sensitive, true) then
      -- Com campo sensivel: Capitania ou a propria ficha.
      public.has_permission('members.export_sensitive_data')
      or p_target_member_id = auth.uid()
    when p_category = 'exportacao' then
      -- Institucional, sem campo sensivel: quem gerencia membros
      -- (Capitania e Vice-capitania) ou a propria ficha.
      public.has_permission('members.manage')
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
  if p_category = 'exportacao' then
    -- Carimbo do servidor: o log distingue exportacao com e sem
    -- campo sensivel mesmo se o texto do cliente mudar.
    v_purpose := left(trim(p_purpose)
      || case when coalesce(p_sensitive, true)
              then ' [exportacao_sensivel]'
              else ' [exportacao_institucional]' end, 300);
  end if;
  insert into public.sensitive_data_access_logs
    (actor_id, target_member_id, category, action, purpose)
  values (auth.uid(), p_target_member_id, p_category, p_action, v_purpose)
  returning * into v_row;
  return v_row;
end;
$$;

revoke execute on function
  public.log_sensitive_access(uuid, text, text, text, boolean)
  from public, anon;
grant execute on function
  public.log_sensitive_access(uuid, text, text, text, boolean)
  to authenticated;

-- Assinatura antiga: exportacao continua tratada como sensivel, que
-- era a regra da 0033. Cliente novo chama a de 5 argumentos.
create or replace function public.log_sensitive_access(
  p_target_member_id uuid,
  p_category text,
  p_action text,
  p_purpose text default null
)
returns public.sensitive_data_access_logs
language sql
security definer
set search_path = public
as $$
  select public.log_sensitive_access(
    p_target_member_id, p_category, p_action, p_purpose, true);
$$;

revoke execute on function
  public.log_sensitive_access(uuid, text, text, text)
  from public, anon;
grant execute on function
  public.log_sensitive_access(uuid, text, text, text)
  to authenticated;

comment on function
  public.log_sensitive_access(uuid, text, text, text, boolean) is
  'Auditoria de acesso sensivel (0048): exportacao institucional sem '
  'campo sensivel permitida a members.manage (Capitania e Vice); com '
  'campo sensivel, so members.export_sensitive_data ou alvo proprio.';

-- ---------------------------------------------------------------------------
-- 4. Select direto sensivel revogado; escrita e auditoria intactas
-- ---------------------------------------------------------------------------

revoke select on public.member_personal_data from authenticated, anon;
revoke select on public.member_health_data from authenticated, anon;
revoke select on public.member_emergency_contacts from authenticated, anon;
-- Minimo para confirmar escrita (returning id) sem ler conteudo: a
-- existencia da linha continua sob a RLS de select das tabelas.
grant select (id, member_id) on public.member_personal_data to authenticated;
grant select (id, member_id) on public.member_health_data to authenticated;
grant select (id, member_id) on public.member_emergency_contacts to authenticated;

comment on table public.member_personal_data is
  'Documentos e contato (0012). Leitura de conteudo so pela RPC '
  'auditada get_member_sensitive (0048); select direto revogado, '
  'restando id e member_id para confirmar escrita.';
comment on table public.member_health_data is
  'Saude autodeclarada obrigatoria (0012). Leitura de conteudo so '
  'pela RPC auditada get_member_sensitive (0048); select direto '
  'revogado, restando id e member_id para confirmar escrita.';
comment on table public.member_emergency_contacts is
  'Contatos de emergencia (0012). Leitura de conteudo so pela RPC '
  'auditada get_member_sensitive (0048); select direto revogado, '
  'restando id e member_id para confirmar escrita.';

-- ---------------------------------------------------------------------------
-- 5. Diretorio sem e-mail de login e sem telefone legado
-- ---------------------------------------------------------------------------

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
  p.updated_at
from public.profiles p
where public.is_member() or p.id = auth.uid();

comment on view public.member_directory is
  'Diretorio institucional (0048): sem e-mail de login e sem '
  'telefone legado de profiles. Mesma fronteira da policy '
  'profiles_select: membro ativo ou a propria pessoa.';

revoke all on public.member_directory from public, anon;
grant select on public.member_directory to authenticated;

-- Na tabela, e-mail e telefone legado tambem saem da leitura direta:
-- revoga o select da tabela e devolve so as colunas institucionais.
revoke select on public.profiles from authenticated, anon;
grant select (
  id, full_name, display_name, photo_url, status, course, entry_year,
  entry_date, entry_season_id, primary_subsystem_id, skills, is_pilot,
  created_at, updated_at
) on public.profiles to authenticated;

comment on column public.profiles.email is
  'E-mail de login. Sem select direto para authenticated desde a '
  '0048: a propria pessoa ve pela sessao; terceiro, so pela leitura '
  'sensivel auditada (login_email em dados_pessoais).';
comment on column public.profiles.phone is
  'Telefone legado de profiles. Sem select direto desde a 0048; o '
  'telefone de contato vive em member_personal_data.';

-- ---------------------------------------------------------------------------
-- 6. Patrocinador: colunas legadas de contato e valor forcadas a nulo
-- ---------------------------------------------------------------------------

-- O que tiver sido gravado nas colunas legadas depois da 0046 migra
-- para as tabelas restritas antes de anular, sem duplicar.
insert into public.sponsor_contacts (
  sponsor_id, contact_name, contact_email)
select id, contact_name, contact_email
  from public.sponsors
 where contact_name is not null or contact_email is not null
on conflict (sponsor_id) do nothing;

insert into public.sponsorship_contributions (
  sponsor_id, kind, description, status, created_at)
select s.id, 'financeiro',
       'Valor estimado migrado do funil de patrocínios.',
       case when s.stage in ('fechado', 'encerrado')
         then 'entregue' else 'previsto' end,
       s.created_at
  from public.sponsors s
 where coalesce(s.estimated_value, 0) > 0
   and not exists (
     select 1 from public.sponsorship_contributions c
      where c.sponsor_id = s.id
        and c.description =
          'Valor estimado migrado do funil de patrocínios.');

insert into public.sponsorship_financial_amounts (contribution_id, amount)
select c.id, s.estimated_value
  from public.sponsorship_contributions c
  join public.sponsors s on s.id = c.sponsor_id
 where c.description = 'Valor estimado migrado do funil de patrocínios.'
   and coalesce(s.estimated_value, 0) > 0
on conflict (contribution_id) do nothing;

update public.sponsors
   set contact_name = null,
       contact_email = null,
       estimated_value = null
 where contact_name is not null
    or contact_email is not null
    or estimated_value is not null;

create or replace function public.nullify_legacy_sponsor_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Contato e valor do patrocinador vivem nas tabelas restritas da
  -- 0046. A linha publica, que a equipe toda le, nao guarda mais
  -- contato nem valor, nem via API direta.
  new.contact_name := null;
  new.contact_email := null;
  new.estimated_value := null;
  return new;
end;
$$;

drop trigger if exists nullify_legacy_sponsor_columns on public.sponsors;
create trigger nullify_legacy_sponsor_columns
  before insert or update on public.sponsors
  for each row execute function public.nullify_legacy_sponsor_columns();

comment on column public.sponsors.contact_name is
  'Legado (0046): forcado a nulo pela 0048. Contato vive em '
  'sponsor_contacts, com leitura restrita.';
comment on column public.sponsors.contact_email is
  'Legado (0046): forcado a nulo pela 0048. Contato vive em '
  'sponsor_contacts, com leitura restrita.';
comment on column public.sponsors.estimated_value is
  'Legado (0046): forcado a nulo pela 0048. Valor vive em '
  'sponsorship_contributions e sponsorship_financial_amounts.';

-- ---------------------------------------------------------------------------
-- 7. Duplicidade da importacao sem baixar e-mail nem CPF
-- ---------------------------------------------------------------------------

create or replace function public.check_member_import_duplicates(
  p_emails text[],
  p_cpfs text[]
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Sessão necessária.';
  end if;
  if not public.has_permission('members.manage') then
    raise exception 'Conferir duplicidade de importação é de quem gerencia membros.';
  end if;
  return jsonb_build_object(
    'emails', coalesce((
      select jsonb_agg(distinct lower(trim(e)))
        from unnest(coalesce(p_emails, '{}'::text[])) as e
       where trim(e) <> ''
         and (exists (select 1 from public.profiles p
                       where lower(p.email) = lower(trim(e)))
              or exists (select 1 from public.pending_registrations pr
                          where lower(pr.email) = lower(trim(e))))),
      '[]'::jsonb),
    'cpfs', coalesce((
      select jsonb_agg(distinct regexp_replace(c, '\D', '', 'g'))
        from unnest(coalesce(p_cpfs, '{}'::text[])) as c
       where regexp_replace(c, '\D', '', 'g') <> ''
         and exists (select 1 from public.member_personal_data pd
                      where pd.cpf = regexp_replace(c, '\D', '', 'g'))),
      '[]'::jsonb));
end;
$$;

revoke execute on function
  public.check_member_import_duplicates(text[], text[])
  from public, anon;
grant execute on function
  public.check_member_import_duplicates(text[], text[])
  to authenticated;

comment on function
  public.check_member_import_duplicates(text[], text[]) is
  'Duplicidade da importacao (0048): devolve so, dos e-mails e CPFs '
  'enviados por quem tem members.manage, quais ja existem. Nenhum '
  'e-mail ou CPF cadastrado sai daqui.';
