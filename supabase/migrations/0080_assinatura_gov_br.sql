-- Calangoverso: 0080, assinatura fora do site, no Gov.br.
--
-- Decisao de Marcelo (2026-12-30): nao ha mais assinatura direto
-- no site. A pessoa preenche os campos, baixa uma copia do
-- arquivo, assina na Assinatura Eletronica gov.br por fora e sobe
-- de volta a versao assinada. O sistema guarda o arquivo final, o
-- resumo SHA-256 dele, o estado e a trilha: quem baixou, quem
-- subiu e quem falta.
--
-- Assinatura interna ja feita (desenhada ou digitada, 0073 e
-- 0074) nao e apagada nem convertida: continua valendo como
-- registro historico daquela coleta, com prova, PDF e
-- verificacao intactos. A RPC antiga de assinar no site passa a
-- recusar assinatura nova e aponta o fluxo novo. Participacao
-- pendente de coleta aberta segue o fluxo novo sem perder
-- rascunho nem respostas ja preenchidas.
--
-- Estado da participacao: aguardando, lido e preenchendo seguem
-- pendentes; downloaded_at marca que a copia foi baixada e
-- uploaded_at, que a versao assinada subiu, junto com
-- status assinado. Editar campo depois de baixar invalida o
-- download registrado, porque a copia baixada nao corresponde
-- mais as respostas: a pessoa baixa de novo antes de subir.
--
-- Aditiva e idempotente: rodar duas vezes nao duplica nada.
-- Aplicar depois da 0079.

-- ---------------------------------------------------------------------
-- 1. Colunas e tipos novos
-- ---------------------------------------------------------------------

alter table public.signature_participants
  add column if not exists downloaded_at timestamptz;
alter table public.signature_participants
  add column if not exists uploaded_at timestamptz;
alter table public.signature_participants
  add column if not exists download_hash text;

alter table public.signature_signatures
  add column if not exists file_id uuid
    references public.signature_files (id) on delete set null;

-- Metodo novo gov_br: arquivo assinado fora e subido pela propria
-- pessoa. Desenhada e digitada ficam so como historico.
alter table public.signature_signatures
  drop constraint if exists signature_signatures_method_check;
alter table public.signature_signatures
  add constraint signature_signatures_method_check
  check (method in ('desenhada', 'digitada', 'gov_br'));

-- Arquivo novo: copia para assinar fora e versao assinada no Gov.
alter table public.signature_files
  drop constraint if exists signature_files_kind_check;
alter table public.signature_files
  add constraint signature_files_kind_check
  check (kind in ('pdf_individual', 'pdf_coletivo', 'externo',
                  'externo_assinado', 'copia_para_assinar',
                  'assinado_gov'));

comment on column public.signature_participants.downloaded_at is
  'Quando a pessoa baixou a copia para assinar fora, no Gov.br '
  '(0080). Editar campo depois limpa a marca: a copia baixada '
  'nao corresponde mais as respostas.';
comment on column public.signature_participants.uploaded_at is
  'Quando a pessoa subiu a versao assinada no Gov.br (0080). '
  'Vem junto com status assinado e o arquivo assinado_gov.';
comment on column public.signature_participants.download_hash is
  'Resumo SHA-256 do conteudo com as respostas no momento do '
  'download da copia (0080). Conferido na subida do assinado.';
comment on table public.signature_signatures is
  'Registro de prova da assinatura (0073, 0080). Desde a 0080 a '
  'assinatura nova e gov_br: arquivo assinado fora, na '
  'Assinatura Eletronica gov.br, e subido pela propria pessoa, '
  'com resumo do arquivo e aceite de entrega. Desenhada e '
  'digitada sao historico da assinatura interna anterior, sem '
  'apagar nem converter. Traco desenhado antigo e dado restrito: '
  'sem uso para treino, comparacao automatica ou CalangoGPT.';

-- ---------------------------------------------------------------------
-- 2. Validacao de campos obrigatorios, uma vez so
-- ---------------------------------------------------------------------

create or replace function public.signature_validate_responses(
  p_campaign_id uuid,
  p_responses jsonb
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_campaign public.signature_campaigns%rowtype;
  v_field jsonb;
  v_key text;
  v_label text;
  v_required boolean;
  v_value jsonb;
begin
  select * into v_campaign
  from public.signature_campaigns c
  where c.id = p_campaign_id;
  if not found then
    raise exception 'Assinaturas: coleta nao encontrada.';
  end if;
  if jsonb_typeof(coalesce(p_responses, '{}'::jsonb)) <> 'object' then
    raise exception 'Assinaturas: respostas devem ser um objeto.';
  end if;
  for v_field in
    select value from jsonb_array_elements(
      coalesce(v_campaign.fields, '[]'::jsonb))
  loop
    v_key := coalesce(v_field ->> 'id', v_field ->> 'key',
                      v_field ->> 'name');
    v_label := coalesce(v_field ->> 'label',
                        v_field ->> 'rotulo', v_key);
    v_required := lower(coalesce(v_field ->> 'required',
                                 v_field ->> 'obrigatorio',
                                 'false'))
                  in ('true', 't', '1', 'sim');
    if v_required and v_key is not null then
      v_value := coalesce(p_responses, '{}'::jsonb) -> v_key;
      if v_value is null or v_value = 'null'::jsonb
         or v_value = '""'::jsonb or v_value = 'false'::jsonb
         or v_value = '[]'::jsonb then
        raise exception 'Assinaturas: campo obrigatorio sem '
          'resposta: %.', v_label;
      end if;
    end if;
  end loop;
end;
$$;

revoke execute on function public.signature_validate_responses(
  uuid, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Baixar a copia: congela respostas e marca quem baixou
-- ---------------------------------------------------------------------
-- A tela gera a copia em PDF (rota do servidor ou arquivo externo
-- base) e chama esta RPC com as respostas finais. Sem campo
-- obrigatorio preenchido nao ha copia valida para assinar.

create or replace function public.signature_participant_download(
  p_participant_id uuid,
  p_responses jsonb
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public, extensions
as $$
declare
  v_actor uuid := public.signature_actor_id();
  v_participant public.signature_participants%rowtype;
  v_campaign public.signature_campaigns%rowtype;
  v_responses jsonb := coalesce(p_responses, '{}'::jsonb);
  v_hash text;
begin
  select * into v_participant
  from public.signature_participants sp
  where sp.id = p_participant_id
  for update;
  if not found or v_actor is null
     or v_participant.member_id <> v_actor then
    raise exception 'Assinaturas: participacao nao encontrada '
      'para a sua conta.';
  end if;
  select * into v_campaign
  from public.signature_campaigns c
  where c.id = v_participant.campaign_id;
  if v_campaign.status <> 'aberta' then
    raise exception 'Assinaturas: coleta nao esta aberta.';
  end if;
  if v_campaign.completion_rule = 'prazo'
     and v_campaign.deadline_at is not null
     and v_campaign.deadline_at <= now() then
    raise exception 'Assinaturas: o prazo desta coleta venceu e '
      'ela fecha automaticamente.';
  end if;
  if v_participant.status not in
       ('aguardando', 'lido', 'preenchendo') then
    raise exception 'Assinaturas: participacao nao esta pendente '
      'neste estado.';
  end if;
  perform public.signature_validate_responses(
    v_participant.campaign_id, v_responses);

  insert into public.signature_participant_responses
    (participant_id, responses, is_draft, updated_at)
  values (p_participant_id, v_responses, false, now())
  on conflict (participant_id) do update
    set responses = excluded.responses, is_draft = false,
        updated_at = now();

  v_hash := encode(digest(
    coalesce(v_campaign.content_hash, '') || chr(10)
    || v_responses::text || chr(10)
    || v_participant.member_id::text, 'sha256'), 'hex');

  update public.signature_participants sp
     set status = 'preenchendo',
         opened_at = coalesce(opened_at, now()),
         downloaded_at = now(),
         download_hash = v_hash,
         updated_at = now()
   where sp.id = p_participant_id;
  perform public.signature_log_event(
    v_participant.campaign_id, p_participant_id, 'copia_baixada',
    'Copia baixada para assinar fora, na Assinatura Eletronica '
    || 'gov.br. Resumo do conteudo com respostas: '
    || left(v_hash, 16) || '.');
  return p_participant_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Subir a versao assinada no Gov
-- ---------------------------------------------------------------------
-- So a propria pessoa sobe a sua versao assinada, em PDF, no
-- prefixo da propria conta no bucket. Precisa ter baixado a
-- copia antes, para a trilha fechar: baixou, assinou fora,
-- subiu. Repetir o clique devolve a prova existente.

create or replace function public.signature_participant_upload_signed(
  p_participant_id uuid,
  p_storage_path text,
  p_sha256 text,
  p_acceptance_text text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public, extensions
as $$
declare
  v_actor uuid := public.signature_actor_id();
  v_participant public.signature_participants%rowtype;
  v_campaign public.signature_campaigns%rowtype;
  v_signature_id uuid;
  v_file_id uuid;
  v_hash text := nullif(btrim(coalesce(p_sha256, '')), '');
begin
  select * into v_participant
  from public.signature_participants sp
  where sp.id = p_participant_id
  for update;
  if not found or v_actor is null
     or v_participant.member_id <> v_actor then
    raise exception 'Assinaturas: participacao nao encontrada '
      'para a sua conta.';
  end if;
  if v_participant.status = 'assinado' then
    select s.id into v_signature_id
    from public.signature_signatures s
    where s.participant_id = p_participant_id;
    if v_signature_id is not null then
      return v_signature_id;
    end if;
  end if;
  select * into v_campaign
  from public.signature_campaigns c
  where c.id = v_participant.campaign_id;
  if v_campaign.status <> 'aberta' then
    raise exception 'Assinaturas: coleta nao esta aberta para '
      'receber o arquivo assinado.';
  end if;
  if v_campaign.completion_rule = 'prazo'
     and v_campaign.deadline_at is not null
     and v_campaign.deadline_at <= now() then
    raise exception 'Assinaturas: o prazo desta coleta venceu e '
      'ela fecha automaticamente. Nada foi registrado.';
  end if;
  if v_participant.status not in
       ('aguardando', 'lido', 'preenchendo') then
    raise exception 'Assinaturas: participacao nao pode ser '
      'concluida neste estado.';
  end if;
  if v_participant.downloaded_at is null then
    raise exception 'Assinaturas: baixe a copia do documento '
      'antes de subir a versao assinada no Gov.br.';
  end if;
  if p_storage_path is null or btrim(p_storage_path) = '' then
    raise exception 'Assinaturas: arquivo assinado e obrigatorio.';
  end if;
  if not starts_with(btrim(p_storage_path), v_actor::text || '/') then
    raise exception 'Assinaturas: arquivo precisa estar no '
      'prefixo da sua conta no bucket.';
  end if;
  if lower(btrim(p_storage_path)) not like '%.pdf' then
    raise exception 'Assinaturas: a versao assinada precisa ser '
      'o PDF baixado do Gov.br.';
  end if;
  if v_hash is null or v_hash !~ '^[0-9a-fA-F]{64}$' then
    raise exception 'Assinaturas: resumo SHA-256 do arquivo '
      'assinado e obrigatorio.';
  end if;
  if p_acceptance_text is null or btrim(p_acceptance_text) = '' then
    raise exception 'Assinaturas: confirme que o arquivo enviado '
      'e a versao assinada no Gov.br.';
  end if;

  insert into public.signature_files
    (campaign_id, participant_id, kind, storage_path, sha256,
     created_by)
  values
    (v_participant.campaign_id, p_participant_id, 'assinado_gov',
     btrim(p_storage_path), lower(v_hash), v_actor)
  returning id into v_file_id;

  insert into public.signature_signatures
    (participant_id, method, strokes, typed_name, acceptance_text,
     content_hash, file_id, signed_at)
  values
    (p_participant_id, 'gov_br', null, null,
     btrim(p_acceptance_text), lower(v_hash), v_file_id, now())
  returning id into v_signature_id;

  update public.signature_participants sp
     set status = 'assinado', signed_at = now(), uploaded_at = now(),
         opened_at = coalesce(opened_at, now()),
         updated_at = now()
   where sp.id = p_participant_id;
  perform public.signature_log_event(
    v_participant.campaign_id, p_participant_id, 'assinado_gov',
    'Versao assinada no Gov.br subida pela propria pessoa. '
    || 'Resumo do arquivo: ' || left(lower(v_hash), 16) || '.');
  perform public.signature_notify(
    v_campaign.responsible_id, 'Documento assinado recebido',
    'Uma pessoa subiu a versao assinada no Gov.br de "'
    || v_campaign.title || '". Confira a coleta.');
  perform public.signature_maybe_auto_close(
    v_participant.campaign_id);
  return v_signature_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Assinar no site sai de cena, sem apagar o historico
-- ---------------------------------------------------------------------
-- A RPC antiga continua existindo para nao quebrar cliente velho,
-- mas recusa assinatura nova e aponta o fluxo do Gov. Quem ja
-- assinou desenhado ou digitado mantem prova e estado.

create or replace function public.signature_participant_sign(
  p_participant_id uuid,
  p_responses jsonb,
  p_method text,
  p_strokes jsonb,
  p_typed_name text,
  p_acceptance_text text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public, extensions
as $$
declare
  v_actor uuid := public.signature_actor_id();
  v_participant public.signature_participants%rowtype;
  v_signature_id uuid;
begin
  select * into v_participant
  from public.signature_participants sp
  where sp.id = p_participant_id;
  if found and v_actor is not null
     and v_participant.member_id = v_actor
     and v_participant.status = 'assinado' then
    select s.id into v_signature_id
    from public.signature_signatures s
    where s.participant_id = p_participant_id;
    if v_signature_id is not null then
      return v_signature_id;
    end if;
  end if;
  raise exception 'Assinaturas: nao ha mais assinatura direto no '
    'site. Baixe a copia, assine na Assinatura Eletronica '
    'gov.br e suba a versao assinada.';
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Rascunho depois do download invalida a copia baixada
-- ---------------------------------------------------------------------

create or replace function public.signature_participant_draft(
  p_participant_id uuid,
  p_responses jsonb
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.signature_actor_id();
  v_participant public.signature_participants%rowtype;
  v_campaign public.signature_campaigns%rowtype;
  v_responses jsonb := coalesce(p_responses, '{}'::jsonb);
  v_previous jsonb;
begin
  select * into v_participant
  from public.signature_participants sp
  where sp.id = p_participant_id
  for update;
  if not found or v_actor is null
     or v_participant.member_id <> v_actor then
    raise exception 'Assinaturas: participacao nao encontrada '
      'para a sua conta.';
  end if;
  select * into v_campaign
  from public.signature_campaigns c
  where c.id = v_participant.campaign_id;
  if v_campaign.status <> 'aberta' then
    raise exception 'Assinaturas: coleta nao esta aberta.';
  end if;
  if v_campaign.completion_rule = 'prazo'
     and v_campaign.deadline_at is not null
     and v_campaign.deadline_at <= now() then
    raise exception 'Assinaturas: o prazo desta coleta venceu e '
      'ela fecha automaticamente.';
  end if;
  if v_participant.status not in
       ('aguardando', 'lido', 'preenchendo') then
    raise exception 'Assinaturas: participacao nao aceita '
      'preenchimento neste estado.';
  end if;
  if jsonb_typeof(v_responses) <> 'object' then
    raise exception 'Assinaturas: respostas devem ser um objeto.';
  end if;
  select r.responses into v_previous
  from public.signature_participant_responses r
  where r.participant_id = p_participant_id;
  insert into public.signature_participant_responses
    (participant_id, responses, is_draft, updated_at)
  values (p_participant_id, v_responses, true, now())
  on conflict (participant_id) do update
    set responses = excluded.responses, is_draft = true,
        updated_at = now();
  if v_participant.downloaded_at is not null
     and coalesce(v_previous, '{}'::jsonb) is distinct from v_responses then
    update public.signature_participants sp
       set downloaded_at = null, download_hash = null,
           status = 'preenchendo', updated_at = now()
     where sp.id = p_participant_id;
    perform public.signature_log_event(
      v_participant.campaign_id, p_participant_id,
      'copia_invalidada',
      'Campo editado depois do download. A copia baixada nao '
      || 'vale mais: baixar de novo antes de assinar no Gov.br.');
  elsif v_participant.status <> 'preenchendo' then
    update public.signature_participants sp
       set status = 'preenchendo',
           opened_at = coalesce(opened_at, now()),
           updated_at = now()
     where sp.id = p_participant_id;
    perform public.signature_log_event(
      v_participant.campaign_id, p_participant_id,
      'preenchimento_iniciado',
      'Preenchimento iniciado. O rascunho e privado de quem '
      || 'preenche.');
  end if;
  return p_participant_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 7. Registro de arquivo aceita copia e assinado do Gov
-- ---------------------------------------------------------------------

create or replace function public.signature_register_file(
  p_campaign_id uuid,
  p_participant_id uuid,
  p_kind text,
  p_storage_path text,
  p_sha256 text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.signature_actor_id();
  v_file_id uuid;
begin
  if v_actor is null then
    raise exception 'Assinaturas: conta nao ativa.';
  end if;
  if p_kind not in ('pdf_individual', 'pdf_coletivo', 'externo',
                    'externo_assinado', 'copia_para_assinar',
                    'assinado_gov') then
    raise exception 'Assinaturas: tipo de arquivo invalido.';
  end if;
  if p_storage_path is null or btrim(p_storage_path) = '' then
    raise exception 'Assinaturas: caminho do arquivo e '
      'obrigatorio.';
  end if;
  if not exists (
    select 1 from public.signature_campaigns c
    where c.id = p_campaign_id
  ) then
    raise exception 'Assinaturas: coleta nao encontrada.';
  end if;
  if p_participant_id is not null and not exists (
    select 1 from public.signature_participants sp
    where sp.id = p_participant_id
      and sp.campaign_id = p_campaign_id
  ) then
    raise exception 'Assinaturas: participacao nao pertence a '
      'esta coleta.';
  end if;
  if not (public.signature_can_manage_campaign(p_campaign_id)
          or public.has_permission('signatures.export')
          or exists (
            select 1 from public.signature_participants sp
            where sp.id = p_participant_id
              and sp.member_id = v_actor)) then
    raise exception 'Assinaturas: sem permissao para registrar '
      'arquivo nesta coleta.';
  end if;
  insert into public.signature_files
    (campaign_id, participant_id, kind, storage_path, sha256,
     created_by)
  values
    (p_campaign_id, p_participant_id, p_kind,
     btrim(p_storage_path), nullif(btrim(p_sha256), ''), v_actor)
  returning id into v_file_id;
  perform public.signature_log_event(
    p_campaign_id, p_participant_id, 'arquivo_registrado',
    'Arquivo ' || p_kind || ' registrado.');
  return v_file_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 8. Textos de aviso no fluxo novo
-- ---------------------------------------------------------------------
-- Coleta nova avisa baixar, assinar no Gov e subir. Lembrete e
-- anulacao seguem o mesmo texto. So o texto muda: permissao,
-- escopo e regra de conclusao ficam como estavam.

comment on function public.signature_participant_download(
  uuid, jsonb) is
  'Baixar a copia para assinar fora (0080): valida campos, '
  'congela respostas, marca downloaded_at e o resumo da copia.';
comment on function public.signature_participant_upload_signed(
  uuid, text, text, text) is
  'Subir a versao assinada no Gov.br (0080): so a propria '
  'pessoa, PDF no prefixo da conta, resumo SHA-256, arquivo '
  'final, prova gov_br, estado assinado e trilha.';
comment on function public.signature_participant_sign(
  uuid, jsonb, text, jsonb, text, text) is
  'Assinatura direto no site encerrada na 0080. Recusa '
  'assinatura nova e aponta baixar, assinar no Gov.br e subir. '
  'Prova desenhada ou digitada antiga continua intacta.';

revoke execute on function public.signature_participant_download(
  uuid, jsonb) from public, anon;
revoke execute on function public.signature_participant_upload_signed(
  uuid, text, text, text) from public, anon;
grant execute on function public.signature_participant_download(
  uuid, jsonb) to authenticated;
grant execute on function public.signature_participant_upload_signed(
  uuid, text, text, text) to authenticated;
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
  ) then
    raise exception 'Assinaturas: participante precisa ser '
      'membro ativo da equipe.';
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
     instruction)
  values
    (v_title, v_category, p_mode, v_privacy, 'aberta',
     p_template_id, v_version.id, v_body, v_fields, v_hash,
     public.signature_new_verification_code(), v_responsible,
     p_substitute_id, v_actor, v_deadline, v_rule,
     case when v_rule = 'minimo' then p_min_signatures end,
     false, -- 0080: senha ao assinar saiu com a assinatura no site
     nullif(btrim(p_external_file_path), ''),
     nullif(btrim(p_external_file_hash), ''), v_retention_until,
     v_show_signers, v_refuse_reason, v_instruction)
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
