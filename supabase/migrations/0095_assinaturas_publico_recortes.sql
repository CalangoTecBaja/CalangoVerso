-- Calangoverso: 0095, Assinaturas com uniao de recortes no
-- publico da coleta (onda L4 da revisao
-- REVISAO-FORMULARIOS-PUBLICO-LAYOUT.md, decisao 2 aprovada por
-- Marcelo em 2027-01-01).
--
-- A coleta sempre guardou a lista nominal congelada em
-- signature_participants, resolvida na tela e conferida pessoa
-- a pessoa no servidor; o tipo e o recorte unico de origem
-- nunca foram gravados. Esta migration grava a origem: tipo
-- do publico, recortes do mesmo tipo em uniao (Lider e Gerente
-- juntos, pessoa contada uma vez) e a descricao legivel, para
-- a coleta declarar como o publico nasceu sem mudar quem
-- assina. Coleta antiga le igual: origem nula, recortes
-- vazios e a mesma lista nominal de sempre.
--
-- signature_create_campaign ganha tres parametros no fim e a
-- versao antiga de doze argumentos continua existindo como
-- caminho compativel, delegando com origem nula: cliente
-- antigo nao quebra. A cerca de escopo segue recusando o todo
-- sem gravar parte, equipe toda passa a ser recusada no
-- servidor sem signatures.manage_all e conta oculta ou
-- inativa fica fora do publico tambem no servidor.
--
-- Aditiva e idempotente: rodar duas vezes nao duplica coluna
-- nem apaga nada. Aplicar depois da 0094, antes do deploy do
-- codigo que chama a RPC nova.

alter table public.signature_campaigns
  add column if not exists audience_kind text;
alter table public.signature_campaigns
  add column if not exists audience_refs text[] not null
    default array[]::text[];
alter table public.signature_campaigns
  add column if not exists audience_description text;

comment on column public.signature_campaigns.audience_kind is
  'Tipo de origem do publico da coleta (0095): pessoas, '
  'subsistema, nucleo, cargo, temporada_ingresso, competicao '
  'ou equipe_toda. Nulo em coleta antiga, que le igual pela '
  'lista nominal congelada.';
comment on column public.signature_campaigns.audience_refs is
  'Recortes do mesmo tipo em uniao que geraram o publico '
  '(0095): quem estiver em qualquer um entra, com a pessoa '
  'contada uma vez na lista nominal. Vazio para pessoas '
  'nomeadas, equipe toda e coleta antiga.';
comment on column public.signature_campaigns.audience_description is
  'Descricao legivel da origem do publico (0095), congelada '
  'na abertura, ex.: Cargo Lider de subsistema e Gerente. '
  'Nula em coleta antiga.';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'signature_campaigns_audience_kind_check'
      and conrelid = 'public.signature_campaigns'::regclass
  ) then
    alter table public.signature_campaigns
      add constraint signature_campaigns_audience_kind_check
      check (audience_kind is null or audience_kind in
        ('pessoas', 'subsistema', 'nucleo', 'cargo',
         'temporada_ingresso', 'competicao', 'equipe_toda'));
  end if;
end
$$;

create or replace function public.signature_create_campaign(
  p_template_id uuid,
  p_title text,
  p_mode text,
  p_member_ids uuid[],
  p_deadline_at timestamptz,
  p_completion_rule text,
  p_min_signatures integer,
  p_require_password boolean,
  p_responsible_id uuid,
  p_substitute_id uuid,
  p_external_file_path text,
  p_external_file_hash text,
  p_audience_kind text,
  p_audience_refs text[],
  p_audience_description text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public, extensions
as $$
declare
  v_actor uuid := public.signature_actor_id();
  v_template public.signature_templates%rowtype;
  v_version public.signature_template_versions%rowtype;
  v_members uuid[];
  v_campaign_id uuid;
  v_title text;
  v_category text := 'externo';
  v_privacy text := 'interno';
  v_body text := '';
  v_fields jsonb := '[]'::jsonb;
  v_hash text;
  v_deadline timestamptz := p_deadline_at;
  v_retention_until timestamptz;
  v_rule text := coalesce(p_completion_rule, 'manual');
  v_responsible uuid := coalesce(p_responsible_id, v_actor);
  v_show_signers boolean := false;
  v_refuse_reason boolean := false;
  v_instruction text;
  v_audience_kind text := nullif(btrim(coalesce(p_audience_kind, '')), '');
  v_audience_refs text[];
  v_audience_description text :=
    nullif(btrim(coalesce(p_audience_description, '')), '');
begin
  if v_actor is null or not public.signature_can_create() then
    raise exception 'Assinaturas: sem permissao para criar coleta.';
  end if;
  if p_mode not in ('individual', 'coletivo') then
    raise exception 'Assinaturas: modo de coleta invalido.';
  end if;
  if v_rule not in ('todos', 'minimo', 'manual', 'prazo') then
    raise exception 'Assinaturas: regra de conclusao invalida.';
  end if;
  select array_agg(distinct m) into v_members
  from unnest(coalesce(p_member_ids, array[]::uuid[])) as m
  where m is not null;
  if v_members is null or array_length(v_members, 1) = 0 then
    raise exception 'Assinaturas: coleta precisa de pelo menos '
      'uma pessoa para assinar.';
  end if;
  if exists (
    select 1 from unnest(v_members) as m
    left join public.profiles pr on pr.id = m
    where pr.id is null or pr.status <> 'ativo'
       or coalesce(pr.is_hidden, false)
  ) then
    raise exception 'Assinaturas: participante precisa ser '
      'membro ativo e visivel da equipe. Conta oculta e inativa '
      'ficam fora do publico.';
  end if;
  -- Origem do publico (0095): tipo e recortes em uniao ficam
  -- gravados como declaracao de como a lista nominal congelada
  -- nasceu. A lista nominal continua sendo p_member_ids,
  -- deduplicada acima: pessoa em dois recortes entra uma vez.
  -- Cliente antigo chama a versao de doze argumentos, que
  -- delega com origem nula, como a coleta antiga sempre leu.
  if v_audience_kind is not null and v_audience_kind not in
      ('pessoas', 'subsistema', 'nucleo', 'cargo',
       'temporada_ingresso', 'competicao', 'equipe_toda') then
    raise exception 'Assinaturas: tipo de publico invalido.';
  end if;
  select coalesce(array_agg(distinct r), array[]::text[])
    into v_audience_refs
  from (
    select btrim(ref) as r
    from unnest(coalesce(p_audience_refs, array[]::text[])) as ref
    where btrim(coalesce(ref, '')) <> ''
  ) as limpos;
  if coalesce(array_length(v_audience_refs, 1), 0) > 50
     or exists (select 1 from unnest(v_audience_refs) as r
                 where length(r) > 200) then
    raise exception 'Assinaturas: recortes do publico invalidos.';
  end if;
  if v_audience_kind in ('pessoas', 'equipe_toda')
     and coalesce(array_length(v_audience_refs, 1), 0) > 0 then
    raise exception 'Assinaturas: este tipo de publico nao '
      'guarda recorte.';
  end if;
  if v_audience_kind in ('subsistema', 'nucleo', 'cargo',
        'temporada_ingresso', 'competicao')
     and coalesce(array_length(v_audience_refs, 1), 0) = 0 then
    raise exception 'Assinaturas: escolha pelo menos um '
      'recorte do publico.';
  end if;
  if v_audience_kind = 'equipe_toda'
     and not public.has_permission('signatures.manage_all') then
    raise exception 'Assinaturas: coleta para a equipe toda '
      'e so do comando (signatures.manage_all).';
  end if;
  if v_audience_description is not null
     and length(v_audience_description) > 500 then
    raise exception 'Assinaturas: descricao do publico '
      'longa demais.';
  end if;
  if not public.has_permission('signatures.manage_all')
     and exists (
       select 1 from unnest(v_members) as m
       where not public.signature_shares_scope(v_actor, m)
     ) then
    raise exception 'Assinaturas: participante fora do seu '
      'subsistema ou nucleo. Coleta da equipe toda e do comando.';
  end if;
  if v_rule = 'minimo'
     and (p_min_signatures is null or p_min_signatures < 1
          or p_min_signatures > array_length(v_members, 1)) then
    raise exception 'Assinaturas: numero minimo de assinaturas '
      'invalido para este publico.';
  end if;
  if exists (
    select 1 from public.profiles pr
    where pr.id = v_responsible and pr.status <> 'ativo'
  ) or not exists (
    select 1 from public.profiles pr where pr.id = v_responsible
  ) then
    raise exception 'Assinaturas: responsavel precisa ser '
      'membro ativo da equipe.';
  end if;
  if p_substitute_id is not null
     and (p_substitute_id = v_responsible
          or not exists (
            select 1 from public.profiles pr
            where pr.id = p_substitute_id
              and pr.status = 'ativo')) then
    raise exception 'Assinaturas: substituto invalido.';
  end if;

  if p_template_id is not null then
    select * into v_template
    from public.signature_templates t
    where t.id = p_template_id;
    if not found then
      raise exception 'Assinaturas: modelo nao encontrado.';
    end if;
    if v_template.status <> 'ativo' then
      raise exception 'Assinaturas: coleta so abre a partir de '
        'modelo ativo. Revise e ative o modelo antes.';
    end if;
    if v_template.allowed_mode not in (p_mode, 'ambos') then
      raise exception 'Assinaturas: modelo nao permite coleta '
        'neste modo.';
    end if;
    select * into v_version
    from public.signature_template_versions v
    where v.template_id = p_template_id
    order by v.version desc
    limit 1;
    if not found then
      raise exception 'Assinaturas: modelo sem versao para '
        'congelar.';
    end if;
    v_title := coalesce(nullif(btrim(p_title), ''),
                        v_template.title);
    v_category := v_template.category;
    v_privacy := v_template.privacy_class;
    v_body := v_version.body_text;
    v_fields := v_version.fields;
    v_hash := v_version.content_hash;
    v_show_signers := coalesce(v_template.show_signers, false)
                      and p_mode = 'coletivo';
    v_refuse_reason := coalesce(v_template.refuse_reason_required,
                                false);
    v_instruction := v_template.instruction;
    if v_deadline is null
       and v_template.default_deadline_days is not null then
      v_deadline := now()
        + make_interval(days => v_template.default_deadline_days);
    end if;
    v_retention_until := now() + make_interval(days =>
      coalesce(v_template.retention_days,
               public.signature_retention_default_days(v_category)));
  else
    if p_external_file_path is null
       or btrim(p_external_file_path) = '' then
      raise exception 'Assinaturas: coleta sem modelo precisa do '
        'arquivo externo para baixar e assinar no Gov.br.';
    end if;
    if p_title is null or btrim(p_title) = '' then
      raise exception 'Assinaturas: titulo da coleta e '
        'obrigatorio.';
    end if;
    v_title := btrim(p_title);
    v_hash := coalesce(nullif(btrim(p_external_file_hash), ''),
      public.signature_content_hash(p_external_file_path,
                                    '[]'::jsonb));
    v_retention_until := now() + make_interval(days =>
      public.signature_retention_default_days(v_category));
  end if;

  if v_rule = 'prazo'
     and (v_deadline is null or v_deadline <= now()) then
    raise exception 'Assinaturas: regra por prazo precisa de '
      'prazo futuro para fechar sozinha.';
  end if;

  insert into public.signature_campaigns
    (title, category, mode, privacy_class, status, template_id,
     version_id, body_text, fields, content_hash,
     verification_code, responsible_id, substitute_id, created_by,
     deadline_at, completion_rule, min_signatures,
     require_password, external_file_path, external_file_hash,
     retention_until, show_signers, refuse_reason_required,
     instruction, audience_kind, audience_refs,
     audience_description)
  values
    (v_title, v_category, p_mode, v_privacy, 'aberta',
     p_template_id, v_version.id, v_body, v_fields, v_hash,
     public.signature_new_verification_code(), v_responsible,
     p_substitute_id, v_actor, v_deadline, v_rule,
     case when v_rule = 'minimo' then p_min_signatures end,
     false, -- 0080: senha ao assinar saiu com a assinatura no site
     nullif(btrim(p_external_file_path), ''),
     nullif(btrim(p_external_file_hash), ''), v_retention_until,
     v_show_signers, v_refuse_reason, v_instruction,
     v_audience_kind, v_audience_refs, v_audience_description)
  returning id into v_campaign_id;

  insert into public.signature_participants (campaign_id, member_id)
  select v_campaign_id, m from unnest(v_members) as m;

  insert into public.notifications (user_id, title, body, href)
  select m, 'Documento para assinar',
    '"' || v_title || '" espera voce: baixe a copia, assine no Gov.br e suba a versao assinada'
    || case when v_deadline is not null
         then ' ate ' || to_char(
           v_deadline at time zone 'America/Bahia',
           'DD/MM/YYYY HH24:MI') || '.'
         else '.' end,
    '/documentos-e-assinaturas?aba=para-assinar'
  from unnest(v_members) as m
  where m is distinct from v_actor;

  perform public.signature_log_event(
    v_campaign_id, null, 'coleta_aberta',
    'Coleta "' || v_title || '" aberta no modo ' || p_mode
    || ' para ' || array_length(v_members, 1)
    || ' pessoa(s), regra ' || v_rule || '.');
  return v_campaign_id;
end;
$$;

-- Caminho compativel: a chamada antiga de doze argumentos
-- continua abrindo coleta do mesmo jeito, com origem nula,
-- como toda coleta anterior a 0095. So o cliente novo passa
-- tipo, recortes em uniao e descricao.
create or replace function public.signature_create_campaign(
  p_template_id uuid,
  p_title text,
  p_mode text,
  p_member_ids uuid[],
  p_deadline_at timestamptz,
  p_completion_rule text,
  p_min_signatures integer,
  p_require_password boolean,
  p_responsible_id uuid,
  p_substitute_id uuid,
  p_external_file_path text,
  p_external_file_hash text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public, extensions
as $$
begin
  return public.signature_create_campaign(
    p_template_id, p_title, p_mode, p_member_ids, p_deadline_at,
    p_completion_rule, p_min_signatures, p_require_password,
    p_responsible_id, p_substitute_id, p_external_file_path,
    p_external_file_hash, null::text, array[]::text[],
    null::text);
end;
$$;

comment on function public.signature_create_campaign(
  uuid, text, text, uuid[], timestamptz, text, integer, boolean,
  uuid, uuid, text, text, text, text[], text) is
  'Abrir coleta (0095): lista nominal congelada deduplicada, '
  'origem do publico com recortes em uniao gravada, cerca de '
  'escopo recusando o todo, equipe toda so do comando e conta '
  'oculta ou inativa fora.';
comment on function public.signature_create_campaign(
  uuid, text, text, uuid[], timestamptz, text, integer, boolean,
  uuid, uuid, text, text) is
  'Abrir coleta, chamada antiga compativel (0095): delega com '
  'origem do publico nula, como a coleta anterior a uniao de '
  'recortes.';

revoke execute on function public.signature_create_campaign(
  uuid, text, text, uuid[], timestamptz, text, integer, boolean,
  uuid, uuid, text, text, text, text[], text)
  from public, anon;
grant execute on function public.signature_create_campaign(
  uuid, text, text, uuid[], timestamptz, text, integer, boolean,
  uuid, uuid, text, text, text, text[], text)
  to authenticated;
revoke execute on function public.signature_create_campaign(
  uuid, text, text, uuid[], timestamptz, text, integer, boolean,
  uuid, uuid, text, text)
  from public, anon;
grant execute on function public.signature_create_campaign(
  uuid, text, text, uuid[], timestamptz, text, integer, boolean,
  uuid, uuid, text, text)
  to authenticated;
