-- Calangoverso: 0074, melhorias de documentos e assinaturas
-- (ondas A1 a A4 da revisao REVISAO-ASSINATURAS-MELHORIAS.md,
-- aprovadas por Marcelo em 2026-12-29).
--
-- O que entra, tudo aditivo:
--   1. Interruptores do modelo que a tela promete e o banco nao
--      tinha: show_signers (mostrar signatarios na lista coletiva,
--      desligado por padrao) e refuse_reason_required (exigir
--      motivo de recusa), no modelo e congelados na coleta, mais
--      instruction congelada na coleta para aparecer ao assinar.
--   2. Retencao padrao por categoria gravada: modelo sem retencao
--      ganha o padrao da categoria, coleta herda como
--      retention_until. Nenhuma coleta real nasce sem regra de
--      guarda declarada.
--   3. Fechamento automatico da regra por prazo, com trilha:
--      signature_close_expired_campaigns fecha coleta aberta com
--      regra prazo e prazo vencido, expira quem faltava, registra
--      evento encerrada_prazo sem ator humano e avisa responsavel
--      e participantes. A tela chama a varredura ao abrir o hub;
--      se o pg_cron estiver disponivel no Supabase, a migration
--      agenda a mesma funcao a cada 15 minutos. Assinar, recusar
--      ou salvar rascunho depois do prazo de coleta com regra
--      prazo e recusado no servidor mesmo antes da varredura.
--   4. Seis modelos de partida em rascunho, marcados is_starter,
--      para revisar e ativar: nenhum nasce ativo e nenhum abre
--      coleta sem revisao do comando.
--   5. Lista de signatarios so quando o modelo liga o
--      interruptor: signature_list_signers devolve pessoa, estado
--      e horario, nunca resposta nem motivo.
--   6. Verificacao por codigo com versao, prazo e contagem, sem
--      conteudo, como ja era.
--   7. E-mail de aviso segue desligado por decisao: o desenho
--      pronto esta declarado em docs/assinaturas.md e o ponto de
--      ligacao e signature_notify, sem anexo com dado pessoal.
--
-- Privacidade, auditoria, permissoes e bucket privado da 0073
-- ficam intactos. Assinatura eletronica interna, nunca
-- qualificada. Aditiva e idempotente: rodar duas vezes nao
-- duplica modelo de partida nem apaga nada. Aplicar depois da
-- 0073, antes do deploy do codigo que depende dela.

-- ---------------------------------------------------------------------
-- 1. Colunas novas: interruptores, instrucao congelada e partida
-- ---------------------------------------------------------------------

alter table public.signature_templates
  add column if not exists show_signers boolean not null default false;
alter table public.signature_templates
  add column if not exists refuse_reason_required boolean not null
    default false;
alter table public.signature_templates
  add column if not exists is_starter boolean not null default false;
alter table public.signature_campaigns
  add column if not exists show_signers boolean not null default false;
alter table public.signature_campaigns
  add column if not exists refuse_reason_required boolean not null
    default false;
alter table public.signature_campaigns
  add column if not exists instruction text;

comment on column public.signature_templates.show_signers is
  'Mostrar signatarios na lista coletiva (0074). Desligado por '
  'padrao; ligar e escolha do modelo, congelada na coleta.';
comment on column public.signature_templates.is_starter is
  'Modelo de partida semeado pela 0074, em rascunho, para revisar '
  'antes de ativar. Nunca nasce ativo.';
comment on column public.signature_campaigns.instruction is
  'Instrucao curta congelada do modelo na abertura da coleta '
  '(0074), exibida no topo do ato de assinar.';

-- ---------------------------------------------------------------------
-- 2. Retencao padrao por categoria, gravada
-- ---------------------------------------------------------------------
-- Termo, autorizacao, ciencia e declaracao: 5 anos. Presenca:
-- 2 anos. Ata: 10 anos. Outro e desconhecida: 3 anos. O modelo
-- pode ajustar o numero; o padrao so preenche o vazio.

create or replace function public.signature_retention_default_days(
  p_category text
)
returns integer
language sql
immutable
as $$
  select case translate(lower(coalesce(p_category, '')),
                        'áàâãéêíóôõúç', 'aaaaeeiooouc')
    when 'termo' then 1825
    when 'autorizacao' then 1825
    when 'ciencia' then 1825
    when 'declaracao' then 1825
    when 'presenca' then 730
    when 'ata' then 3650
    else 1095
  end;
$$;

revoke execute on function
  public.signature_retention_default_days(text)
  from public, anon;
grant execute on function
  public.signature_retention_default_days(text)
  to authenticated;

update public.signature_templates t
   set retention_days =
         public.signature_retention_default_days(t.category)
 where t.retention_days is null;

update public.signature_campaigns c
   set retention_until = c.created_at
         + make_interval(days =>
             public.signature_retention_default_days(c.category))
 where c.retention_until is null;

-- Coleta aberta antes da 0074 ganha a instrucao do modelo, para
-- ela aparecer ao assinar como nas coletas novas.
update public.signature_campaigns c
   set instruction = t.instruction
  from public.signature_templates t
 where c.template_id = t.id
   and c.instruction is null
   and t.instruction is not null;

-- ---------------------------------------------------------------------
-- 3. Aviso interno: ponto unico, e-mail desenhado e desligado
-- ---------------------------------------------------------------------
-- Todo aviso de assinatura passa por signature_notify ou por
-- insert direto em notifications nas RPCs da 0073. E-mail futuro
-- liga aqui: remetente aprovado pela equipe, assunto e corpo so
-- com titulo, prazo e link para a aba Para assinar, sem anexo e
-- sem resposta de campo. Ate la, so notificacao interna.

create or replace function public.signature_notify(
  p_user uuid, p_title text, p_body text
)
returns void
language sql
volatile
security definer
set search_path = public
as $$
  insert into public.notifications (user_id, title, body, href)
  select p_user, p_title, p_body,
         '/documentos-e-assinaturas?aba=para-assinar'
  where p_user is not null;
$$;

revoke execute on function
  public.signature_notify(uuid, text, text)
  from public, anon, authenticated;

comment on function public.signature_notify(uuid, text, text) is
  'Aviso interno de assinatura (0073, href canonico na 0074). '
  'E-mail de aviso esta desenhado e desligado por decisao: quando '
  'a equipe aprovar remetente e custo, o envio liga neste ponto, '
  'so com titulo, prazo e link, sem anexo com dado pessoal.';

-- ---------------------------------------------------------------------
-- 4. Fechamento automatico por prazo, com trilha
-- ---------------------------------------------------------------------

create or replace function public.signature_close_expired_campaigns()
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_campaign public.signature_campaigns%rowtype;
  v_closed integer := 0;
  v_signed integer;
  v_expired integer;
begin
  if public.signature_actor_id() is null
     and current_user not in ('postgres', 'service_role',
                              'supabase_admin') then
    raise exception 'Assinaturas: varredura de prazo e so para '
      'membro ativo ou servico agendado.';
  end if;
  for v_campaign in
    select * from public.signature_campaigns c
    where c.status = 'aberta'
      and c.completion_rule = 'prazo'
      and c.deadline_at is not null
      and c.deadline_at <= now()
    order by c.deadline_at
    for update skip locked
  loop
    select count(*) filter (where sp.status = 'assinado'),
           count(*) filter (where sp.status in
             ('aguardando', 'lido', 'preenchendo'))
      into v_signed, v_expired
    from public.signature_participants sp
    where sp.campaign_id = v_campaign.id;
    update public.signature_participants sp
       set status = 'expirado', updated_at = now()
     where sp.campaign_id = v_campaign.id
       and sp.status in ('aguardando', 'lido', 'preenchendo');
    update public.signature_campaigns c
       set status = 'encerrada', closed_at = now(),
           updated_at = now()
     where c.id = v_campaign.id;
    insert into public.signature_events
      (campaign_id, participant_id, actor_id, event_type, detail)
    values
      (v_campaign.id, null, null, 'encerrada_prazo',
       'Fechamento automatico por prazo vencido em '
       || to_char(v_campaign.deadline_at
                    at time zone 'America/Bahia',
                  'DD/MM/YYYY HH24:MI')
       || ': ' || v_signed || ' assinatura(s), ' || v_expired
       || ' participacao(oes) expirada(s).');
    perform public.signature_notify(
      v_campaign.responsible_id, 'Coleta encerrada pelo prazo',
      '"' || v_campaign.title || '" fechou automaticamente no '
      || 'prazo, com ' || v_signed || ' assinatura(s).');
    insert into public.notifications (user_id, title, body, href)
    select distinct sp.member_id,
      'Coleta de assinatura encerrada',
      '"' || v_campaign.title || '" fechou no prazo.',
      '/documentos-e-assinaturas?aba=meus-documentos'
    from public.signature_participants sp
    where sp.campaign_id = v_campaign.id
      and sp.member_id is distinct from v_campaign.responsible_id;
    v_closed := v_closed + 1;
  end loop;
  return v_closed;
end;
$$;

revoke execute on function
  public.signature_close_expired_campaigns() from public, anon;
grant execute on function
  public.signature_close_expired_campaigns() to authenticated;

-- Agenda no pg_cron quando ele existe no ambiente. Sem pg_cron,
-- a varredura da tela ao abrir o hub fecha o que venceu; a
-- migration nao falha por isso e nao finge cron onde nao ha.
do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron indisponivel: fechamento por prazo '
      'roda na abertura do hub.';
    return;
  end;
  begin
    perform cron.schedule(
      'assinaturas-fechamento-prazo', '*/15 * * * *',
      'select public.signature_close_expired_campaigns()');
  exception when others then
    raise notice 'pg_cron sem agendamento: fechamento por prazo '
      'roda na abertura do hub.';
  end;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Opcoes do modelo: interruptores, instrucao, prazo e retencao
-- ---------------------------------------------------------------------
-- A tela chama depois de criar o modelo ou a versao nova, porque
-- as RPCs da 0073 nao recebiam esses campos e a edicao de
-- instrucao, prazo padrao e retencao era descartada em silencio.

create or replace function public.signature_set_template_options(
  p_template_id uuid,
  p_show_signers boolean,
  p_refuse_reason_required boolean,
  p_instruction text,
  p_default_deadline_days integer,
  p_retention_days integer
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.signature_actor_id();
  v_template public.signature_templates%rowtype;
begin
  if v_actor is null or not public.signature_can_create() then
    raise exception 'Assinaturas: sem permissao para ajustar '
      'modelo.';
  end if;
  if p_default_deadline_days is not null
     and (p_default_deadline_days < 1
          or p_default_deadline_days > 365) then
    raise exception 'Assinaturas: prazo padrao deve ser de 1 a '
      '365 dias.';
  end if;
  if p_retention_days is not null and p_retention_days <= 0 then
    raise exception 'Assinaturas: retencao deve ser positiva.';
  end if;
  select * into v_template
  from public.signature_templates t
  where t.id = p_template_id
  for update;
  if not found then
    raise exception 'Assinaturas: modelo nao encontrado.';
  end if;
  update public.signature_templates t
     set show_signers = coalesce(p_show_signers, false),
         refuse_reason_required =
           coalesce(p_refuse_reason_required, false),
         instruction = nullif(btrim(p_instruction), ''),
         default_deadline_days = p_default_deadline_days,
         retention_days = coalesce(
           p_retention_days,
           public.signature_retention_default_days(t.category)),
         updated_at = now()
   where t.id = p_template_id;
  perform public.signature_log_event(
    null, null, 'modelo_opcoes',
    'Modelo "' || v_template.title || '" ajustado (' || p_template_id
    || '): mostrar signatarios '
    || case when coalesce(p_show_signers, false)
         then 'ligado' else 'desligado' end
    || ', motivo de recusa '
    || case when coalesce(p_refuse_reason_required, false)
         then 'obrigatorio' else 'opcional' end || '.');
  return p_template_id;
end;
$$;

revoke execute on function public.signature_set_template_options(
  uuid, boolean, boolean, text, integer, integer)
  from public, anon;
grant execute on function public.signature_set_template_options(
  uuid, boolean, boolean, text, integer, integer)
  to authenticated;

-- ---------------------------------------------------------------------
-- 6. Lista de signatarios so com o interruptor ligado
-- ---------------------------------------------------------------------

create or replace function public.signature_list_signers(
  p_campaign_id uuid
)
returns table (
  member_id uuid,
  status text,
  signed_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_campaign public.signature_campaigns%rowtype;
begin
  select * into v_campaign
  from public.signature_campaigns c
  where c.id = p_campaign_id;
  if not found then
    raise exception 'Assinaturas: coleta nao encontrada.';
  end if;
  if not (public.signature_can_manage_campaign(p_campaign_id)
          or (v_campaign.show_signers
              and v_campaign.mode = 'coletivo'
              and public.signature_is_participant(
                    p_campaign_id, auth.uid()))) then
    raise exception 'Assinaturas: lista de signatarios nao esta '
      'aberta nesta coleta.';
  end if;
  return query
  select sp.member_id, sp.status, sp.signed_at
  from public.signature_participants sp
  where sp.campaign_id = p_campaign_id
    and sp.status <> 'anulado'
  order by case when sp.status = 'assinado' then 0 else 1 end,
           sp.signed_at nulls last, sp.created_at;
end;
$$;

revoke execute on function public.signature_list_signers(uuid)
  from public, anon;
grant execute on function public.signature_list_signers(uuid)
  to authenticated;

-- ---------------------------------------------------------------------
-- 7. Modelo nasce com retencao padrao da categoria
-- ---------------------------------------------------------------------

create or replace function public.signature_create_template(
  p_title text,
  p_category text,
  p_allowed_mode text,
  p_privacy_class text,
  p_body_text text,
  p_fields jsonb,
  p_instruction text,
  p_default_deadline_days integer,
  p_retention_days integer
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public, extensions
as $$
declare
  v_actor uuid := public.signature_actor_id();
  v_template_id uuid;
  v_fields jsonb := coalesce(p_fields, '[]'::jsonb);
  v_category text := coalesce(nullif(btrim(p_category), ''), 'outro');
begin
  if v_actor is null or not public.signature_can_create() then
    raise exception 'Assinaturas: sem permissao para criar modelo.';
  end if;
  if p_title is null or btrim(p_title) = '' then
    raise exception 'Assinaturas: titulo do modelo e obrigatorio.';
  end if;
  if coalesce(p_allowed_mode, 'ambos')
       not in ('individual', 'coletivo', 'ambos') then
    raise exception 'Assinaturas: modo permitido invalido.';
  end if;
  if coalesce(p_privacy_class, 'interno')
       not in ('interno', 'pessoal', 'restrito') then
    raise exception 'Assinaturas: classe de privacidade invalida.';
  end if;
  if jsonb_typeof(v_fields) <> 'array' then
    raise exception 'Assinaturas: campos do modelo devem ser '
      'uma lista.';
  end if;
  insert into public.signature_templates
    (title, category, allowed_mode, privacy_class, status,
     default_responsible_id, default_deadline_days, instruction,
     retention_days, created_by)
  values
    (btrim(p_title), v_category,
     coalesce(p_allowed_mode, 'ambos'),
     coalesce(p_privacy_class, 'interno'), 'rascunho',
     v_actor, p_default_deadline_days, p_instruction,
     coalesce(p_retention_days,
              public.signature_retention_default_days(v_category)),
     v_actor)
  returning id into v_template_id;
  insert into public.signature_template_versions
    (template_id, version, body_text, fields, content_hash,
     created_by)
  values
    (v_template_id, 1, coalesce(p_body_text, ''), v_fields,
     public.signature_content_hash(p_body_text, v_fields), v_actor);
  perform public.signature_log_event(
    null, null, 'modelo_criado',
    'Modelo "' || btrim(p_title) || '" criado como rascunho ('
    || v_template_id || ').');
  return v_template_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 8. Coleta congela interruptores, instrucao e retencao do modelo
-- ---------------------------------------------------------------------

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
        'arquivo externo para leitura e assinatura.';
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
     coalesce(p_require_password, false),
     nullif(btrim(p_external_file_path), ''),
     nullif(btrim(p_external_file_hash), ''), v_retention_until,
     v_show_signers, v_refuse_reason, v_instruction)
  returning id into v_campaign_id;

  insert into public.signature_participants (campaign_id, member_id)
  select v_campaign_id, m from unnest(v_members) as m;

  insert into public.notifications (user_id, title, body, href)
  select m, 'Documento para assinar',
    '"' || v_title || '" espera a sua assinatura'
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

-- ---------------------------------------------------------------------
-- 9. Prazo vencido recusa rascunho, assinatura e recusa tardia;
--    motivo de recusa obrigatorio quando o modelo declara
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
  insert into public.signature_participant_responses
    (participant_id, responses, is_draft, updated_at)
  values (p_participant_id, v_responses, true, now())
  on conflict (participant_id) do update
    set responses = excluded.responses, is_draft = true,
        updated_at = now();
  if v_participant.status <> 'preenchendo' then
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
  v_campaign public.signature_campaigns%rowtype;
  v_responses jsonb := coalesce(p_responses, '{}'::jsonb);
  v_signature_id uuid;
  v_field jsonb;
  v_key text;
  v_label text;
  v_required boolean;
  v_value jsonb;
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
      'assinatura.';
  end if;
  if v_campaign.completion_rule = 'prazo'
     and v_campaign.deadline_at is not null
     and v_campaign.deadline_at <= now() then
    raise exception 'Assinaturas: o prazo desta coleta venceu e '
      'ela fecha automaticamente. Nada foi assinado.';
  end if;
  if v_participant.status not in
       ('aguardando', 'lido', 'preenchendo') then
    raise exception 'Assinaturas: participacao nao pode ser '
      'assinada neste estado.';
  end if;
  if p_method not in ('desenhada', 'digitada') then
    raise exception 'Assinaturas: forma de assinatura invalida.';
  end if;
  if p_method = 'desenhada'
     and (p_strokes is null or p_strokes = 'null'::jsonb
          or p_strokes = '[]'::jsonb or p_strokes = '{}'::jsonb) then
    raise exception 'Assinaturas: desenhe a assinatura antes de '
      'confirmar.';
  end if;
  if p_method = 'digitada'
     and (p_typed_name is null or btrim(p_typed_name) = '') then
    raise exception 'Assinaturas: digite o nome completo para '
      'assinar.';
  end if;
  if p_acceptance_text is null or btrim(p_acceptance_text) = '' then
    raise exception 'Assinaturas: aceite explicito e obrigatorio '
      'para assinar.';
  end if;
  if jsonb_typeof(v_responses) <> 'object' then
    raise exception 'Assinaturas: respostas devem ser um objeto.';
  end if;
  for v_field in
    select value from jsonb_array_elements(v_campaign.fields)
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
      v_value := v_responses -> v_key;
      if v_value is null or v_value = 'null'::jsonb
         or v_value = '""'::jsonb or v_value = 'false'::jsonb
         or v_value = '[]'::jsonb then
        raise exception 'Assinaturas: campo obrigatorio sem '
          'resposta: %.', v_label;
      end if;
    end if;
  end loop;

  insert into public.signature_participant_responses
    (participant_id, responses, is_draft, updated_at)
  values (p_participant_id, v_responses, false, now())
  on conflict (participant_id) do update
    set responses = excluded.responses, is_draft = false,
        updated_at = now();

  insert into public.signature_signatures
    (participant_id, method, strokes, typed_name, acceptance_text,
     content_hash, signed_at)
  values
    (p_participant_id, p_method,
     case when p_method = 'desenhada' then p_strokes end,
     case when p_method = 'digitada'
       then btrim(p_typed_name) end,
     btrim(p_acceptance_text),
     encode(digest(
       coalesce(v_campaign.content_hash, '') || chr(10)
       || v_responses::text || chr(10)
       || v_participant.member_id::text || chr(10) || p_method,
       'sha256'), 'hex'),
     now())
  returning id into v_signature_id;

  update public.signature_participants sp
     set status = 'assinado', signed_at = now(),
         opened_at = coalesce(opened_at, now()),
         updated_at = now()
   where sp.id = p_participant_id;
  perform public.signature_log_event(
    v_participant.campaign_id, p_participant_id, 'assinado',
    'Assinatura ' || p_method || ' registrada com aceite '
    || 'explicito.');
  perform public.signature_maybe_auto_close(
    v_participant.campaign_id);
  return v_signature_id;
end;
$$;

create or replace function public.signature_participant_refuse(
  p_participant_id uuid,
  p_reason text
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
    raise exception 'Assinaturas: participacao nao pode ser '
      'recusada neste estado.';
  end if;
  if coalesce(v_campaign.refuse_reason_required, false)
     and (p_reason is null or btrim(p_reason) = '') then
    raise exception 'Assinaturas: este modelo exige o motivo da '
      'recusa.';
  end if;
  update public.signature_participants sp
     set status = 'recusado', refused_at = now(),
         refusal_reason = nullif(btrim(p_reason), ''),
         updated_at = now()
   where sp.id = p_participant_id;
  perform public.signature_log_event(
    v_participant.campaign_id, p_participant_id, 'recusado',
    coalesce(nullif(btrim(p_reason), ''),
             'Recusa registrada sem motivo declarado.'));
  perform public.signature_notify(
    v_campaign.responsible_id, 'Recusa de assinatura registrada',
    'Uma pessoa recusou assinar "' || v_campaign.title || '". '
    || 'Confira a coleta.');
  perform public.signature_maybe_auto_close(
    v_participant.campaign_id);
  return p_participant_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 10. Verificacao curta: versao, prazo e contagem, sem conteudo
-- ---------------------------------------------------------------------

drop function if exists public.signature_verify(text);
create function public.signature_verify(p_code text)
returns table (
  title text,
  category text,
  mode text,
  status text,
  closed_at timestamptz,
  content_hash text,
  verification_code text,
  version_number integer,
  deadline_at timestamptz,
  signed_count integer,
  total_count integer
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if public.signature_actor_id() is null then
    raise exception 'Assinaturas: verificacao e so para membro '
      'ativo.';
  end if;
  return query
  select c.title, c.category, c.mode, c.status, c.closed_at,
         c.content_hash, c.verification_code, v.version,
         c.deadline_at,
         (select count(*)::integer
          from public.signature_participants sp
          where sp.campaign_id = c.id
            and sp.status = 'assinado'),
         (select count(*)::integer
          from public.signature_participants sp
          where sp.campaign_id = c.id
            and sp.status <> 'anulado')
  from public.signature_campaigns c
  left join public.signature_template_versions v
    on v.id = c.version_id
  where c.verification_code = upper(btrim(coalesce(p_code, '')));
end;
$$;

revoke execute on function public.signature_verify(text)
  from public, anon;
grant execute on function public.signature_verify(text)
  to authenticated;

-- ---------------------------------------------------------------------
-- 11. Seis modelos de partida em rascunho
-- ---------------------------------------------------------------------
-- Ponto de partida para revisar, nenhum ativo. Mostrar
-- signatarios desligado nos seis. Rodar de novo nao duplica nem
-- sobrescreve revisao feita pela equipe.

with starters (
  title, category, allowed_mode, privacy_class, instruction,
  default_deadline_days, refuse_reason_required, body_text, fields
) as (values
  (
    'Ciência do Regulamento da competição', 'Ciência', 'coletivo',
    'interno',
    'Modelo de partida: revise o texto, os campos e os trechos '
    || 'entre colchetes com o comando antes de ativar. Leia o '
    || 'Regulamento vigente na aba Regulamento antes de assinar a '
    || 'ciência.',
    14, false,
    'Declaro que li o Regulamento da competição vigente para a '
    || 'temporada [ano da temporada], na versão indicada pelo '
    || 'comando da equipe, e que conheço as regras que valem para '
    || 'o meu subsistema e para a equipe toda.' || chr(10) || chr(10)
    || 'Comprometo-me a cumprir o Regulamento nas atividades da '
    || 'equipe e a procurar o comando quando tiver dúvida sobre '
    || 'uma regra, em vez de decidir sozinho em prova ou em '
    || 'inspeção.',
    '[{"key":"nome_completo","label":"Nome completo","type":"texto_curto","required":true,"source":"nome","personal":true,"visible_to_responsible":true},{"key":"subsistema","label":"Subsistema","type":"texto_curto","required":true,"source":"subsistema","personal":false,"visible_to_responsible":true},{"key":"ciencia","label":"Li o Regulamento vigente e declaro ciência das regras","type":"aceite","required":true,"personal":false,"visible_to_responsible":true}]'::jsonb
  ),
  (
    'Termo de uso da oficina e EPI', 'Termo', 'individual',
    'pessoal',
    'Modelo de partida: revise o texto, os campos e os trechos '
    || 'entre colchetes com o comando antes de ativar. Confira a '
    || 'lista de EPI exigido por atividade antes de ativar.',
    7, true,
    'Declaro que conheço as regras de uso da oficina da equipe e '
    || 'que só uso máquina, ferramenta e equipamento para os '
    || 'quais fui orientado.' || chr(10) || chr(10)
    || 'Comprometo-me a usar o equipamento de proteção individual '
    || 'exigido para cada atividade [listar o EPI por atividade], '
    || 'a manter a bancada organizada, a registrar a retirada de '
    || 'ferramentas e peças e a comunicar ao responsável qualquer '
    || 'dano, defeito ou risco que eu perceber.',
    '[{"key":"nome_completo","label":"Nome completo","type":"texto_curto","required":true,"source":"nome","personal":true,"visible_to_responsible":true},{"key":"curso","label":"Curso","type":"texto_curto","required":false,"source":"curso","personal":false,"visible_to_responsible":true},{"key":"ciencia","label":"Declaro ciência das regras da oficina e do uso de EPI","type":"aceite","required":true,"personal":false,"visible_to_responsible":true}]'::jsonb
  ),
  (
    'Lista de presença de reunião', 'Presença', 'coletivo',
    'interno',
    'Modelo de partida: revise o texto, os campos e os trechos '
    || 'entre colchetes com o comando antes de ativar. Ajuste o '
    || 'título da coleta com a data e a pauta da reunião ao abrir.',
    3, false,
    'Registro a minha presença na reunião da equipe realizada em '
    || '[data da reunião], com a pauta indicada no título desta '
    || 'coleta.' || chr(10) || chr(10)
    || 'As decisões e os encaminhamentos ficam registrados na ata '
    || 'ou no canal oficial da equipe.',
    '[{"key":"nome_completo","label":"Nome completo","type":"texto_curto","required":true,"source":"nome","personal":true,"visible_to_responsible":true},{"key":"subsistema","label":"Subsistema ou núcleo","type":"texto_curto","required":true,"source":"subsistema","personal":false,"visible_to_responsible":true},{"key":"ciencia","label":"Confirmo a minha presença nesta reunião","type":"aceite","required":true,"personal":false,"visible_to_responsible":true}]'::jsonb
  ),
  (
    'Autorização de uso de imagem', 'Autorização', 'individual',
    'pessoal',
    'Modelo de partida: revise o texto, os campos e os trechos '
    || 'entre colchetes com o comando antes de ativar. Confirme '
    || 'com o comando os canais e o prazo de uso antes de ativar.',
    14, false,
    'Autorizo a equipe CalangoTec a usar a minha imagem, captada '
    || 'em atividades da equipe, nos canais oficiais da equipe '
    || '[listar os canais] e em material de divulgação do '
    || 'projeto, sem finalidade comercial.' || chr(10) || chr(10)
    || 'Esta autorização vale para a temporada [ano da temporada] '
    || 'e pode ser revogada por escrito ao comando, com efeito '
    || 'para usos futuros.',
    '[{"key":"nome_completo","label":"Nome completo","type":"texto_curto","required":true,"source":"nome","personal":true,"visible_to_responsible":true},{"key":"autoriza","label":"Autorizo o uso da minha imagem nos termos acima","type":"sim_nao","required":true,"personal":false,"visible_to_responsible":true},{"key":"ciencia","label":"Li os termos e registro a minha decisão acima","type":"aceite","required":true,"personal":false,"visible_to_responsible":true}]'::jsonb
  ),
  (
    'Termo de viagem para competição', 'Termo', 'individual',
    'pessoal',
    'Modelo de partida: revise o texto, os campos e os trechos '
    || 'entre colchetes com o comando antes de ativar. Preencha '
    || 'competição, cidade e datas antes de ativar e confira o '
    || 'contato de emergência na ficha.',
    10, true,
    'Declaro ciência da viagem da equipe para a competição [nome '
    || 'da competição], em [cidade], de [data de ida] a [data de '
    || 'volta], e das regras de conduta, horários e '
    || 'responsabilidades definidos pelo comando para o período.'
    || chr(10) || chr(10)
    || 'Comprometo-me a portar documento de identificação, a '
    || 'seguir as orientações do responsável pela delegação e a '
    || 'comunicar qualquer problema de saúde ou imprevisto assim '
    || 'que ele acontecer. Meu contato de emergência é o que está '
    || 'na minha ficha da equipe.',
    '[{"key":"nome_completo","label":"Nome completo","type":"texto_curto","required":true,"source":"nome","personal":true,"visible_to_responsible":true},{"key":"telefone_viagem","label":"Telefone para contato na viagem","type":"texto_curto","required":true,"personal":true,"visible_to_responsible":true},{"key":"ciencia","label":"Declaro ciência das regras da viagem e da delegação","type":"aceite","required":true,"personal":false,"visible_to_responsible":true}]'::jsonb
  ),
  (
    'Entrega e devolução de ferramenta ou peça', 'Declaração',
    'individual', 'interno',
    'Modelo de partida: revise o texto, os campos e os trechos '
    || 'entre colchetes com o comando antes de ativar. Use uma '
    || 'coleta por entrega, com o item nomeado no título.',
    7, false,
    'Registro a entrega ou a devolução do item indicado abaixo, '
    || 'no estado descrito neste documento, entre mim e a equipe.'
    || chr(10) || chr(10)
    || 'Quem recebe fica responsável pela guarda e pelo uso '
    || 'correto do item até a devolução registrada.',
    '[{"key":"nome_completo","label":"Nome completo","type":"texto_curto","required":true,"source":"nome","personal":true,"visible_to_responsible":true},{"key":"item","label":"Ferramenta ou peça","type":"texto_curto","required":true,"personal":false,"visible_to_responsible":true},{"key":"movimento","label":"Entrega ou devolução","type":"escolha","required":true,"options":["Recebi da equipe","Devolvi para a equipe"],"personal":false,"visible_to_responsible":true},{"key":"estado_item","label":"Estado do item","type":"texto_longo","required":false,"personal":false,"visible_to_responsible":true},{"key":"ciencia","label":"Confirmo o registro acima","type":"aceite","required":true,"personal":false,"visible_to_responsible":true}]'::jsonb
  )
)
insert into public.signature_templates
  (title, category, allowed_mode, privacy_class, status,
   default_deadline_days, instruction, retention_days,
   show_signers, refuse_reason_required, is_starter, created_by)
select s.title, s.category, s.allowed_mode, s.privacy_class,
       'rascunho', s.default_deadline_days, s.instruction,
       public.signature_retention_default_days(s.category),
       false, s.refuse_reason_required, true, null
from starters s
where not exists (
  select 1 from public.signature_templates t
  where t.is_starter and t.title = s.title);

with starters (title, body_text, fields) as (values
  ('Ciência do Regulamento da competição',
   'Declaro que li o Regulamento da competição vigente para a '
   || 'temporada [ano da temporada], na versão indicada pelo '
   || 'comando da equipe, e que conheço as regras que valem para '
   || 'o meu subsistema e para a equipe toda.' || chr(10) || chr(10)
   || 'Comprometo-me a cumprir o Regulamento nas atividades da '
   || 'equipe e a procurar o comando quando tiver dúvida sobre '
   || 'uma regra, em vez de decidir sozinho em prova ou em '
   || 'inspeção.',
   '[{"key":"nome_completo","label":"Nome completo","type":"texto_curto","required":true,"source":"nome","personal":true,"visible_to_responsible":true},{"key":"subsistema","label":"Subsistema","type":"texto_curto","required":true,"source":"subsistema","personal":false,"visible_to_responsible":true},{"key":"ciencia","label":"Li o Regulamento vigente e declaro ciência das regras","type":"aceite","required":true,"personal":false,"visible_to_responsible":true}]'::jsonb),
  ('Termo de uso da oficina e EPI',
   'Declaro que conheço as regras de uso da oficina da equipe e '
   || 'que só uso máquina, ferramenta e equipamento para os '
   || 'quais fui orientado.' || chr(10) || chr(10)
   || 'Comprometo-me a usar o equipamento de proteção individual '
   || 'exigido para cada atividade [listar o EPI por atividade], '
   || 'a manter a bancada organizada, a registrar a retirada de '
   || 'ferramentas e peças e a comunicar ao responsável qualquer '
   || 'dano, defeito ou risco que eu perceber.',
   '[{"key":"nome_completo","label":"Nome completo","type":"texto_curto","required":true,"source":"nome","personal":true,"visible_to_responsible":true},{"key":"curso","label":"Curso","type":"texto_curto","required":false,"source":"curso","personal":false,"visible_to_responsible":true},{"key":"ciencia","label":"Declaro ciência das regras da oficina e do uso de EPI","type":"aceite","required":true,"personal":false,"visible_to_responsible":true}]'::jsonb),
  ('Lista de presença de reunião',
   'Registro a minha presença na reunião da equipe realizada em '
   || '[data da reunião], com a pauta indicada no título desta '
   || 'coleta.' || chr(10) || chr(10)
   || 'As decisões e os encaminhamentos ficam registrados na ata '
   || 'ou no canal oficial da equipe.',
   '[{"key":"nome_completo","label":"Nome completo","type":"texto_curto","required":true,"source":"nome","personal":true,"visible_to_responsible":true},{"key":"subsistema","label":"Subsistema ou núcleo","type":"texto_curto","required":true,"source":"subsistema","personal":false,"visible_to_responsible":true},{"key":"ciencia","label":"Confirmo a minha presença nesta reunião","type":"aceite","required":true,"personal":false,"visible_to_responsible":true}]'::jsonb),
  ('Autorização de uso de imagem',
   'Autorizo a equipe CalangoTec a usar a minha imagem, captada '
   || 'em atividades da equipe, nos canais oficiais da equipe '
   || '[listar os canais] e em material de divulgação do '
   || 'projeto, sem finalidade comercial.' || chr(10) || chr(10)
   || 'Esta autorização vale para a temporada [ano da temporada] '
   || 'e pode ser revogada por escrito ao comando, com efeito '
   || 'para usos futuros.',
   '[{"key":"nome_completo","label":"Nome completo","type":"texto_curto","required":true,"source":"nome","personal":true,"visible_to_responsible":true},{"key":"autoriza","label":"Autorizo o uso da minha imagem nos termos acima","type":"sim_nao","required":true,"personal":false,"visible_to_responsible":true},{"key":"ciencia","label":"Li os termos e registro a minha decisão acima","type":"aceite","required":true,"personal":false,"visible_to_responsible":true}]'::jsonb),
  ('Termo de viagem para competição',
   'Declaro ciência da viagem da equipe para a competição [nome '
   || 'da competição], em [cidade], de [data de ida] a [data de '
   || 'volta], e das regras de conduta, horários e '
   || 'responsabilidades definidos pelo comando para o período.'
   || chr(10) || chr(10)
   || 'Comprometo-me a portar documento de identificação, a '
   || 'seguir as orientações do responsável pela delegação e a '
   || 'comunicar qualquer problema de saúde ou imprevisto assim '
   || 'que ele acontecer. Meu contato de emergência é o que está '
   || 'na minha ficha da equipe.',
   '[{"key":"nome_completo","label":"Nome completo","type":"texto_curto","required":true,"source":"nome","personal":true,"visible_to_responsible":true},{"key":"telefone_viagem","label":"Telefone para contato na viagem","type":"texto_curto","required":true,"personal":true,"visible_to_responsible":true},{"key":"ciencia","label":"Declaro ciência das regras da viagem e da delegação","type":"aceite","required":true,"personal":false,"visible_to_responsible":true}]'::jsonb),
  ('Entrega e devolução de ferramenta ou peça',
   'Registro a entrega ou a devolução do item indicado abaixo, '
   || 'no estado descrito neste documento, entre mim e a equipe.'
   || chr(10) || chr(10)
   || 'Quem recebe fica responsável pela guarda e pelo uso '
   || 'correto do item até a devolução registrada.',
   '[{"key":"nome_completo","label":"Nome completo","type":"texto_curto","required":true,"source":"nome","personal":true,"visible_to_responsible":true},{"key":"item","label":"Ferramenta ou peça","type":"texto_curto","required":true,"personal":false,"visible_to_responsible":true},{"key":"movimento","label":"Entrega ou devolução","type":"escolha","required":true,"options":["Recebi da equipe","Devolvi para a equipe"],"personal":false,"visible_to_responsible":true},{"key":"estado_item","label":"Estado do item","type":"texto_longo","required":false,"personal":false,"visible_to_responsible":true},{"key":"ciencia","label":"Confirmo o registro acima","type":"aceite","required":true,"personal":false,"visible_to_responsible":true}]'::jsonb)
)
insert into public.signature_template_versions
  (template_id, version, body_text, fields, content_hash,
   created_by)
select t.id, 1, s.body_text, s.fields,
       public.signature_content_hash(s.body_text, s.fields), null
from starters s
join public.signature_templates t
  on t.is_starter and t.title = s.title
where not exists (
  select 1 from public.signature_template_versions v
  where v.template_id = t.id);
