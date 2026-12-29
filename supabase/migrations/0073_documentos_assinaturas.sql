-- Calangoverso: 0073, documentos e assinaturas (ondas D1 a D5).
--
-- Decisao de Marcelo (2026-12-29), a partir da revisao
-- REVISAO-ASSINATURA-DOCUMENTOS.md: hub proprio com modelo
-- versionado, coleta concreta e participacao por pessoa. Modo
-- individual (cada pessoa assina a propria via) e modo coletivo
-- (um documento comum, varias assinaturas). Assinatura desenhada
-- ou digitada, sempre com aceite explicito, versao congelada,
-- resumo SHA-256 e trilha de eventos. E assinatura eletronica
-- interna: nao e assinatura qualificada com certificado
-- ICP-Brasil, e documento que exigir esse nivel entra pelo
-- registro de arquivo assinado fora (D4).
--
-- Privacidade imposta no servidor:
--   permissoes proprias signatures.create, signatures.manage_all
--   e signatures.export; selo tecnico nao ganha nada e nao le
--   conteudo por selo; signatario le a propria participacao e as
--   proprias respostas, nunca a via de outra pessoa; responsavel
--   e substituto acompanham a coleta e leem respostas de terceiro
--   so pela RPC auditada, sem os campos marcados
--   visible_to_responsible=false; export sozinho le arquivos, nao
--   le conteudo da coleta; escrita direta revogada, tudo por RPC
--   security definer que confere pessoa, estado e escopo.
--   Gerente e lider criam so dentro do proprio subsistema ou
--   nucleo; coleta da equipe toda e do comando (manage_all).
--   Bucket privado proprio 'assinaturas', separado de documentos
--   e de ric-materiais, com leitura por arquivo visivel.
--
-- Aditiva e idempotente: rodar duas vezes nao duplica nada.
-- Aplicar depois da 0072. SCHEMA_MIGRATION e a ultima migration
-- versionada no codigo, nao a versao medida no banco.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 1. Permissoes novas e distribuicao por cargo
-- ---------------------------------------------------------------------
-- Capitania e vice-capitania: criar, acompanhar todas e exportar.
-- Gerente e lider de subsistema: criar no proprio escopo.
-- Membro, trainee e orientador: assinar quando forem signatarios,
-- sem permissao de cargo para isso. Selo nao ganha nada.

insert into public.permissions (slug, label) values
  ('signatures.create', 'Criar modelos e coletas de assinatura'),
  ('signatures.manage_all', 'Acompanhar todas as coletas de assinatura'),
  ('signatures.export', 'Exportar pacote de coleta de assinatura')
on conflict (slug) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p
  on p.slug in ('signatures.create', 'signatures.manage_all',
                'signatures.export')
where r.slug in ('capitania', 'vice-capitania')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.slug = 'signatures.create'
where r.slug in ('gerente', 'lider_subsistema')
on conflict do nothing;

-- ---------------------------------------------------------------------
-- 2. Tabelas: modelo, versao, coleta, participacao, respostas,
--    assinatura, arquivos e eventos
-- ---------------------------------------------------------------------

create table if not exists public.signature_templates (
  id uuid primary key default gen_random_uuid(),
  title text not null check (btrim(title) <> ''),
  category text not null default 'outro',
  allowed_mode text not null default 'ambos'
    check (allowed_mode in ('individual', 'coletivo', 'ambos')),
  privacy_class text not null default 'interno'
    check (privacy_class in ('interno', 'pessoal', 'restrito')),
  status text not null default 'rascunho'
    check (status in ('rascunho', 'ativo', 'arquivado')),
  default_responsible_id uuid references public.profiles (id)
    on delete set null,
  default_deadline_days integer
    check (default_deadline_days is null or default_deadline_days > 0),
  instruction text,
  retention_days integer
    check (retention_days is null or retention_days > 0),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.signature_template_versions (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null
    references public.signature_templates (id) on delete cascade,
  version integer not null check (version > 0),
  body_text text not null default '',
  fields jsonb not null default '[]'::jsonb
    check (jsonb_typeof(fields) = 'array'),
  content_hash text not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (template_id, version)
);

create table if not exists public.signature_campaigns (
  id uuid primary key default gen_random_uuid(),
  title text not null check (btrim(title) <> ''),
  category text not null default 'outro',
  mode text not null check (mode in ('individual', 'coletivo')),
  privacy_class text not null default 'interno'
    check (privacy_class in ('interno', 'pessoal', 'restrito')),
  status text not null default 'aberta'
    check (status in ('aberta', 'encerrada', 'cancelada')),
  template_id uuid references public.signature_templates (id)
    on delete set null,
  version_id uuid references public.signature_template_versions (id)
    on delete set null,
  body_text text not null default '',
  fields jsonb not null default '[]'::jsonb
    check (jsonb_typeof(fields) = 'array'),
  content_hash text,
  verification_code text not null unique,
  responsible_id uuid references public.profiles (id)
    on delete set null,
  substitute_id uuid references public.profiles (id)
    on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  deadline_at timestamptz,
  completion_rule text not null default 'manual'
    check (completion_rule in ('todos', 'minimo', 'manual', 'prazo')),
  min_signatures integer
    check (min_signatures is null or min_signatures > 0),
  require_password boolean not null default false,
  external_file_path text,
  external_file_hash text,
  retention_until timestamptz,
  closed_at timestamptz,
  cancel_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (completion_rule <> 'minimo' or min_signatures is not null)
);

create table if not exists public.signature_participants (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null
    references public.signature_campaigns (id) on delete cascade,
  member_id uuid not null references public.profiles (id)
    on delete cascade,
  status text not null default 'aguardando'
    check (status in ('aguardando', 'lido', 'preenchendo', 'assinado',
                      'recusado', 'dispensado', 'expirado', 'cancelado',
                      'anulado')),
  opened_at timestamptz,
  signed_at timestamptz,
  refused_at timestamptz,
  refusal_reason text,
  dispensed_at timestamptz,
  dispense_reason text,
  annulled_at timestamptz,
  annul_reason text,
  added_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Uma participacao viva por pessoa e coleta: anulacao, recusa,
-- dispensa, expiracao e cancelamento liberam nova participacao
-- sem apagar o historico da anterior.
create unique index if not exists signature_participants_one_live
  on public.signature_participants (campaign_id, member_id)
  where status in ('aguardando', 'lido', 'preenchendo', 'assinado');
create index if not exists signature_participants_campaign_idx
  on public.signature_participants (campaign_id, status);
create index if not exists signature_participants_member_idx
  on public.signature_participants (member_id, status);

create table if not exists public.signature_participant_responses (
  participant_id uuid primary key
    references public.signature_participants (id) on delete cascade,
  responses jsonb not null default '{}'::jsonb
    check (jsonb_typeof(responses) = 'object'),
  is_draft boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.signature_signatures (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null unique
    references public.signature_participants (id) on delete cascade,
  method text not null check (method in ('desenhada', 'digitada')),
  strokes jsonb,
  typed_name text,
  acceptance_text text not null check (btrim(acceptance_text) <> ''),
  content_hash text not null,
  signed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check (method <> 'desenhada' or strokes is not null),
  check (method <> 'digitada'
         or (typed_name is not null and btrim(typed_name) <> ''))
);

create table if not exists public.signature_files (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null
    references public.signature_campaigns (id) on delete cascade,
  participant_id uuid references public.signature_participants (id)
    on delete set null,
  kind text not null
    check (kind in ('pdf_individual', 'pdf_coletivo', 'externo',
                    'externo_assinado')),
  storage_path text not null check (btrim(storage_path) <> ''),
  sha256 text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists signature_files_campaign_idx
  on public.signature_files (campaign_id, kind);
create index if not exists signature_files_path_idx
  on public.signature_files (storage_path);

create table if not exists public.signature_events (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid references public.signature_campaigns (id)
    on delete cascade,
  participant_id uuid references public.signature_participants (id)
    on delete set null,
  actor_id uuid references public.profiles (id) on delete set null,
  event_type text not null,
  detail text,
  created_at timestamptz not null default now()
);
create index if not exists signature_events_campaign_idx
  on public.signature_events (campaign_id, created_at desc);
create index if not exists signature_campaigns_status_idx
  on public.signature_campaigns (status, deadline_at);
create index if not exists signature_templates_status_idx
  on public.signature_templates (status);

comment on table public.signature_templates is
  'Modelo reutilizavel de documento para preencher e assinar '
  '(0073). Nasce rascunho, so coleta a partir de modelo ativo. '
  'Editar texto ou campos cria versao nova e nunca altera coleta '
  'aberta nem documento assinado.';
comment on table public.signature_campaigns is
  'Coleta concreta de assinatura (0073): texto, campos e resumo '
  'congelados na abertura, responsavel nominal, prazo e regra de '
  'conclusao. Correcao de texto e cancelar com motivo e abrir '
  'coleta nova, preservando quem ja assinou como historico.';
comment on table public.signature_participants is
  'Participacao de cada pessoa na coleta (0073), com estado e '
  'horarios proprios. Assinatura anulada continua no historico, '
  'marcada como anulada, e a pessoa ganha participacao nova.';
comment on table public.signature_participant_responses is
  'Respostas dos campos da participacao (0073). Leitura direta '
  'so da propria pessoa; terceiro le so pela RPC auditada '
  'signature_get_responses, sem campo visible_to_responsible '
  'igual a false. Rascunho e privado de quem preenche.';
comment on table public.signature_signatures is
  'Registro de prova da assinatura eletronica interna (0073): '
  'metodo desenhado ou digitado, aceite exibido, horario do '
  'servidor e resumo SHA-256 do conteudo com as respostas. Nao '
  'e assinatura qualificada com certificado ICP-Brasil. Traco '
  'desenhado e dado restrito: sem uso para treino, comparacao '
  'automatica ou CalangoGPT.';
comment on table public.signature_events is
  'Trilha de eventos de modelos e coletas (0073): abertura, '
  'leitura, preenchimento, assinatura, recusa, dispensa, '
  'anulacao, lembrete, exportacao, leitura de respostas por '
  'terceiro e tratativa de retencao. Nao guarda resposta de '
  'campo no log.';

-- ---------------------------------------------------------------------
-- 3. Funcoes de apoio: identidade, escopo, resumo e trilha
-- ---------------------------------------------------------------------
-- Todas security definer para a RLS nao recursar entre coleta e
-- participacao. As usadas em policy tem grant para authenticated;
-- as internas, nao.

create or replace function public.signature_actor_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select p.id
  from public.profiles p
  where p.id = auth.uid()
    and p.status = 'ativo'
    and not p.must_change_password;
$$;

create or replace function public.signature_can_create()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.has_permission('signatures.create')
      or public.has_permission('signatures.manage_all');
$$;

create or replace function public.signature_is_participant(
  p_campaign_id uuid, p_user uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.signature_participants sp
    where sp.campaign_id = p_campaign_id and sp.member_id = p_user
  );
$$;

create or replace function public.signature_is_responsible(
  p_campaign_id uuid, p_user uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.signature_campaigns c
    where c.id = p_campaign_id
      and (c.responsible_id = p_user or c.substitute_id = p_user)
  );
$$;

create or replace function public.signature_can_read_campaign(
  p_campaign_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.signature_actor_id() is not null
     and (public.signature_is_participant(p_campaign_id, auth.uid())
          or public.signature_is_responsible(p_campaign_id, auth.uid())
          or public.has_permission('signatures.manage_all'));
$$;

create or replace function public.signature_can_manage_campaign(
  p_campaign_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.signature_actor_id() is not null
     and (public.signature_is_responsible(p_campaign_id, auth.uid())
          or public.has_permission('signatures.manage_all'));
$$;

-- Cerca de escopo da criacao: sem manage_all, todo participante
-- compartilha subsistema ou nucleo de Gestao com quem cria.
create or replace function public.signature_shares_scope(
  p_actor uuid, p_member uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_actor = p_member
      or exists (
        select 1
        from public.subsystem_members a
        join public.subsystem_members b
          on b.subsystem_id = a.subsystem_id
        where a.user_id = p_actor and b.user_id = p_member
      )
      or exists (
        select 1
        from public.nucleo_members a
        join public.nucleo_members b
          on b.nucleo_id = a.nucleo_id
        where a.user_id = p_actor and b.user_id = p_member
      );
$$;

-- Resumo canonico do conteudo: texto exato, quebra de linha e
-- campos em JSON. O mesmo calculo congela versao, coleta e
-- assinatura, para a verificacao conferir a mesma coisa.
create or replace function public.signature_content_hash(
  p_body_text text, p_fields jsonb
)
returns text
language sql
immutable
security definer
set search_path = public, extensions
as $$
  select encode(
    digest(coalesce(p_body_text, '') || chr(10)
           || coalesce(p_fields, '[]'::jsonb)::text, 'sha256'),
    'hex');
$$;

create or replace function public.signature_new_verification_code()
returns text
language plpgsql
volatile
security definer
set search_path = public, extensions
as $$
declare
  v_code text;
  v_try integer := 0;
begin
  loop
    v_try := v_try + 1;
    v_code := 'CAL-' || upper(substr(
      encode(gen_random_bytes(6), 'hex'), 1, 8));
    exit when not exists (
      select 1 from public.signature_campaigns c
      where c.verification_code = v_code);
    if v_try >= 20 then
      raise exception 'Assinaturas: nao foi possivel gerar codigo '
        'de verificacao unico.';
    end if;
  end loop;
  return v_code;
end;
$$;

create or replace function public.signature_log_event(
  p_campaign_id uuid,
  p_participant_id uuid,
  p_event_type text,
  p_detail text
)
returns void
language sql
volatile
security definer
set search_path = public
as $$
  insert into public.signature_events
    (campaign_id, participant_id, actor_id, event_type, detail)
  values (p_campaign_id, p_participant_id, auth.uid(),
          p_event_type, p_detail);
$$;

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
  select p_user, p_title, p_body, '/documentos-assinaturas'
  where p_user is not null;
$$;

-- Fecha sozinha quando a regra de conclusao e atingida: minimo
-- alcancado, ou todos resolvidos com pelo menos uma assinatura.
-- Quem ainda faltava vira expirado, sem apagar historico.
create or replace function public.signature_maybe_auto_close(
  p_campaign_id uuid
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_campaign public.signature_campaigns%rowtype;
  v_signed integer;
  v_pending integer;
begin
  select * into v_campaign
  from public.signature_campaigns c
  where c.id = p_campaign_id
  for update;
  if not found or v_campaign.status <> 'aberta' then
    return;
  end if;
  select count(*) filter (where sp.status = 'assinado'),
         count(*) filter (where sp.status in
           ('aguardando', 'lido', 'preenchendo'))
    into v_signed, v_pending
  from public.signature_participants sp
  where sp.campaign_id = p_campaign_id;
  if (v_campaign.completion_rule = 'minimo'
        and v_signed >= coalesce(v_campaign.min_signatures, 0))
     or (v_campaign.completion_rule = 'todos'
         and v_pending = 0 and v_signed > 0) then
    update public.signature_participants sp
       set status = 'expirado', updated_at = now()
     where sp.campaign_id = p_campaign_id
       and sp.status in ('aguardando', 'lido', 'preenchendo');
    update public.signature_campaigns c
       set status = 'encerrada', closed_at = now(),
           updated_at = now()
     where c.id = p_campaign_id;
    perform public.signature_log_event(
      p_campaign_id, null, 'encerrada_automatica',
      'Regra de conclusao atingida: ' || v_signed
      || ' assinatura(s).');
    perform public.signature_notify(
      v_campaign.responsible_id, 'Coleta de assinatura encerrada',
      '"' || v_campaign.title || '" atingiu a regra de conclusao '
      || 'e foi encerrada.');
  end if;
end;
$$;

revoke execute on function public.signature_actor_id()
  from public, anon;
revoke execute on function public.signature_can_create()
  from public, anon;
revoke execute on function public.signature_is_participant(uuid, uuid)
  from public, anon;
revoke execute on function public.signature_is_responsible(uuid, uuid)
  from public, anon;
revoke execute on function public.signature_can_read_campaign(uuid)
  from public, anon;
revoke execute on function public.signature_can_manage_campaign(uuid)
  from public, anon;
revoke execute on function public.signature_shares_scope(uuid, uuid)
  from public, anon, authenticated;
revoke execute on function public.signature_content_hash(text, jsonb)
  from public, anon, authenticated;
revoke execute on function public.signature_new_verification_code()
  from public, anon, authenticated;
revoke execute on function public.signature_log_event(
  uuid, uuid, text, text) from public, anon, authenticated;
revoke execute on function public.signature_notify(uuid, text, text)
  from public, anon, authenticated;
revoke execute on function public.signature_maybe_auto_close(uuid)
  from public, anon, authenticated;
grant execute on function public.signature_actor_id() to authenticated;
grant execute on function public.signature_can_create()
  to authenticated;
grant execute on function public.signature_is_participant(uuid, uuid)
  to authenticated;
grant execute on function public.signature_is_responsible(uuid, uuid)
  to authenticated;
grant execute on function public.signature_can_read_campaign(uuid)
  to authenticated;
grant execute on function public.signature_can_manage_campaign(uuid)
  to authenticated;

-- ---------------------------------------------------------------------
-- 4. RLS: leitura estreita, escrita so por RPC
-- ---------------------------------------------------------------------
-- Modelo e versao: quem cria ou acompanha todas. Coleta:
-- participante, responsavel, substituto ou manage_all; export
-- sozinho nao le conteudo. Participacao: a propria linha para o
-- signatario, todas para responsavel, substituto e comando.
-- Respostas: so a propria pessoa direto. Assinatura: dono,
-- responsavel, substituto e comando. Arquivo: dono da
-- participacao, participante no arquivo comum da coleta
-- (coletivo e externo), responsavel, comando e export. Evento:
-- dono da participacao, responsavel, substituto e comando.
-- Selo sozinho nao le nada em nenhuma tabela.

alter table public.signature_templates enable row level security;
alter table public.signature_template_versions
  enable row level security;
alter table public.signature_campaigns enable row level security;
alter table public.signature_participants enable row level security;
alter table public.signature_participant_responses
  enable row level security;
alter table public.signature_signatures enable row level security;
alter table public.signature_files enable row level security;
alter table public.signature_events enable row level security;

revoke all on public.signature_templates from anon, authenticated;
revoke all on public.signature_template_versions
  from anon, authenticated;
revoke all on public.signature_campaigns from anon, authenticated;
revoke all on public.signature_participants from anon, authenticated;
revoke all on public.signature_participant_responses
  from anon, authenticated;
revoke all on public.signature_signatures from anon, authenticated;
revoke all on public.signature_files from anon, authenticated;
revoke all on public.signature_events from anon, authenticated;
grant select on public.signature_templates to authenticated;
grant select on public.signature_template_versions to authenticated;
grant select on public.signature_campaigns to authenticated;
grant select on public.signature_participants to authenticated;
grant select on public.signature_participant_responses
  to authenticated;
grant select on public.signature_signatures to authenticated;
grant select on public.signature_files to authenticated;
grant select on public.signature_events to authenticated;

drop policy if exists signature_templates_select
  on public.signature_templates;
create policy signature_templates_select
  on public.signature_templates
  for select to authenticated
  using (public.signature_can_create());

drop policy if exists signature_template_versions_select
  on public.signature_template_versions;
create policy signature_template_versions_select
  on public.signature_template_versions
  for select to authenticated
  using (public.signature_can_create());

drop policy if exists signature_campaigns_select
  on public.signature_campaigns;
create policy signature_campaigns_select
  on public.signature_campaigns
  for select to authenticated
  using (public.signature_can_read_campaign(id));

drop policy if exists signature_participants_select
  on public.signature_participants;
create policy signature_participants_select
  on public.signature_participants
  for select to authenticated
  using (member_id = auth.uid()
         or public.signature_can_manage_campaign(campaign_id));

drop policy if exists signature_responses_select
  on public.signature_participant_responses;
create policy signature_responses_select
  on public.signature_participant_responses
  for select to authenticated
  using (exists (
    select 1 from public.signature_participants sp
    where sp.id = participant_id and sp.member_id = auth.uid()));

drop policy if exists signature_signatures_select
  on public.signature_signatures;
create policy signature_signatures_select
  on public.signature_signatures
  for select to authenticated
  using (exists (
    select 1 from public.signature_participants sp
    where sp.id = participant_id
      and (sp.member_id = auth.uid()
           or public.signature_can_manage_campaign(sp.campaign_id))));

drop policy if exists signature_files_select
  on public.signature_files;
create policy signature_files_select
  on public.signature_files
  for select to authenticated
  using (public.has_permission('signatures.export')
         or public.signature_can_manage_campaign(campaign_id)
         or exists (
           select 1 from public.signature_participants sp
           where sp.id = participant_id
             and sp.member_id = auth.uid())
         or (kind in ('pdf_coletivo', 'externo', 'externo_assinado')
             and public.signature_is_participant(
                   campaign_id, auth.uid())));

drop policy if exists signature_events_select
  on public.signature_events;
create policy signature_events_select
  on public.signature_events
  for select to authenticated
  using ((campaign_id is not null
          and public.signature_can_manage_campaign(campaign_id))
         or (campaign_id is null
             and (actor_id = auth.uid()
                  or public.has_permission(
                       'signatures.manage_all')))
         or exists (
           select 1 from public.signature_participants sp
           where sp.id = participant_id
             and sp.member_id = auth.uid()));

-- ---------------------------------------------------------------------
-- 5. Bucket privado proprio das assinaturas
-- ---------------------------------------------------------------------
-- Leitura so de arquivo registrado e visivel pela mesma regra da
-- tabela de arquivos, ou do arquivo externo da coleta visivel.
-- Escrita direta so no prefixo da propria conta, para o upload
-- externo; PDF gerado no servidor usa service_role e ignora RLS.
-- Delete nenhum pela aplicacao: prova nao se apaga por botao.

insert into storage.buckets (id, name, public, file_size_limit)
values ('assinaturas', 'assinaturas', false, 52428800)
on conflict (id) do update set public = false;

drop policy if exists "assinaturas_select" on storage.objects;
create policy "assinaturas_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'assinaturas'
         and (exists (
                select 1 from public.signature_files f
                where f.storage_path = name
                  and (public.has_permission('signatures.export')
                       or public.signature_can_manage_campaign(
                            f.campaign_id)
                       or exists (
                         select 1
                         from public.signature_participants sp
                         where sp.id = f.participant_id
                           and sp.member_id = auth.uid())
                       or (f.kind in ('pdf_coletivo', 'externo',
                                      'externo_assinado')
                           and public.signature_is_participant(
                                 f.campaign_id, auth.uid()))))
              or exists (
                select 1 from public.signature_campaigns c
                where c.external_file_path = name
                  and (public.signature_can_read_campaign(c.id)
                       or public.has_permission(
                            'signatures.export')))));

drop policy if exists "assinaturas_insert" on storage.objects;
create policy "assinaturas_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'assinaturas'
              and public.signature_actor_id() is not null
              and starts_with(name, auth.uid()::text || '/'));

drop policy if exists "assinaturas_update" on storage.objects;
create policy "assinaturas_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'assinaturas'
         and starts_with(name, auth.uid()::text || '/'))
  with check (bucket_id = 'assinaturas'
              and starts_with(name, auth.uid()::text || '/'));

-- ---------------------------------------------------------------------
-- 6. RPCs de modelo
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
    (btrim(p_title), coalesce(nullif(btrim(p_category), ''), 'outro'),
     coalesce(p_allowed_mode, 'ambos'),
     coalesce(p_privacy_class, 'interno'), 'rascunho',
     v_actor, p_default_deadline_days, p_instruction,
     p_retention_days, v_actor)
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

create or replace function public.signature_new_template_version(
  p_template_id uuid,
  p_body_text text,
  p_fields jsonb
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
  v_fields jsonb := coalesce(p_fields, '[]'::jsonb);
  v_version_id uuid;
  v_next integer;
begin
  if v_actor is null or not public.signature_can_create() then
    raise exception 'Assinaturas: sem permissao para versionar '
      'modelo.';
  end if;
  select * into v_template
  from public.signature_templates t
  where t.id = p_template_id
  for update;
  if not found then
    raise exception 'Assinaturas: modelo nao encontrado.';
  end if;
  if v_template.status = 'arquivado' then
    raise exception 'Assinaturas: modelo arquivado nao ganha '
      'versao nova.';
  end if;
  if jsonb_typeof(v_fields) <> 'array' then
    raise exception 'Assinaturas: campos do modelo devem ser '
      'uma lista.';
  end if;
  select coalesce(max(v.version), 0) + 1 into v_next
  from public.signature_template_versions v
  where v.template_id = p_template_id;
  insert into public.signature_template_versions
    (template_id, version, body_text, fields, content_hash,
     created_by)
  values
    (p_template_id, v_next, coalesce(p_body_text, ''), v_fields,
     public.signature_content_hash(p_body_text, v_fields), v_actor)
  returning id into v_version_id;
  update public.signature_templates t
     set updated_at = now()
   where t.id = p_template_id;
  perform public.signature_log_event(
    null, null, 'modelo_nova_versao',
    'Modelo "' || v_template.title || '" ganhou a versao '
    || v_next || ' (' || p_template_id || ').');
  return v_version_id;
end;
$$;

create or replace function public.signature_set_template_status(
  p_template_id uuid,
  p_status text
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
    raise exception 'Assinaturas: sem permissao para mudar o '
      'estado do modelo.';
  end if;
  if p_status not in ('rascunho', 'ativo', 'arquivado') then
    raise exception 'Assinaturas: estado de modelo invalido.';
  end if;
  select * into v_template
  from public.signature_templates t
  where t.id = p_template_id
  for update;
  if not found then
    raise exception 'Assinaturas: modelo nao encontrado.';
  end if;
  update public.signature_templates t
     set status = p_status, updated_at = now()
   where t.id = p_template_id;
  perform public.signature_log_event(
    null, null, 'modelo_estado',
    'Modelo "' || v_template.title || '" foi de '
    || v_template.status || ' para ' || p_status || ' ('
    || p_template_id || ').');
  return p_template_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 7. RPCs de abertura de coleta e de documento externo assinado
-- ---------------------------------------------------------------------
-- Publico vira lista nominal congelada na abertura. Quem entra
-- na equipe depois nao entra sozinho em coleta antiga; responsavel
-- adiciona com motivo. Sem manage_all, a cerca de escopo vale
-- para cada participante.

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
    if v_deadline is null
       and v_template.default_deadline_days is not null then
      v_deadline := now()
        + make_interval(days => v_template.default_deadline_days);
    end if;
    if v_template.retention_days is not null then
      v_retention_until := now()
        + make_interval(days => v_template.retention_days);
    end if;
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
  end if;

  insert into public.signature_campaigns
    (title, category, mode, privacy_class, status, template_id,
     version_id, body_text, fields, content_hash,
     verification_code, responsible_id, substitute_id, created_by,
     deadline_at, completion_rule, min_signatures,
     require_password, external_file_path, external_file_hash,
     retention_until)
  values
    (v_title, v_category, p_mode, v_privacy, 'aberta',
     p_template_id, v_version.id, v_body, v_fields, v_hash,
     public.signature_new_verification_code(), v_responsible,
     p_substitute_id, v_actor, v_deadline, v_rule,
     case when v_rule = 'minimo' then p_min_signatures end,
     coalesce(p_require_password, false),
     nullif(btrim(p_external_file_path), ''),
     nullif(btrim(p_external_file_hash), ''), v_retention_until)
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
    '/documentos-assinaturas'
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

-- Documento que exigiu nivel externo (Gov.br, certificado
-- ICP-Brasil ou plataforma indicada): o Calangoverso guarda o
-- arquivo final e o estado de entrega, sem fingir que a
-- assinatura interna substitui a exigencia externa.
create or replace function public.signature_register_external_signed(
  p_title text,
  p_category text,
  p_member_ids uuid[],
  p_storage_path text,
  p_sha256 text,
  p_note text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public, extensions
as $$
declare
  v_actor uuid := public.signature_actor_id();
  v_members uuid[];
  v_campaign_id uuid;
begin
  if v_actor is null or not public.signature_can_create() then
    raise exception 'Assinaturas: sem permissao para registrar '
      'documento externo.';
  end if;
  if p_title is null or btrim(p_title) = '' then
    raise exception 'Assinaturas: titulo do documento e '
      'obrigatorio.';
  end if;
  if p_storage_path is null or btrim(p_storage_path) = '' then
    raise exception 'Assinaturas: arquivo assinado fora e '
      'obrigatorio.';
  end if;
  select array_agg(distinct m) into v_members
  from unnest(coalesce(p_member_ids, array[]::uuid[])) as m
  where m is not null;
  if v_members is null or array_length(v_members, 1) = 0 then
    raise exception 'Assinaturas: registro externo precisa de '
      'pelo menos uma pessoa que assinou.';
  end if;
  if exists (
    select 1 from unnest(v_members) as m
    left join public.profiles pr on pr.id = m
    where pr.id is null
  ) then
    raise exception 'Assinaturas: pessoa que assinou precisa '
      'estar cadastrada na equipe.';
  end if;
  if not public.has_permission('signatures.manage_all')
     and exists (
       select 1 from unnest(v_members) as m
       where not public.signature_shares_scope(v_actor, m)
     ) then
    raise exception 'Assinaturas: participante fora do seu '
      'subsistema ou nucleo. Coleta da equipe toda e do comando.';
  end if;

  insert into public.signature_campaigns
    (title, category, mode, privacy_class, status, body_text,
     fields, content_hash, verification_code, responsible_id,
     created_by, completion_rule, external_file_path,
     external_file_hash, closed_at)
  values
    (btrim(p_title),
     coalesce(nullif(btrim(p_category), ''), 'externo'),
     'coletivo', 'interno', 'encerrada', '', '[]'::jsonb,
     nullif(btrim(p_sha256), ''),
     public.signature_new_verification_code(), v_actor, v_actor,
     'manual', btrim(p_storage_path),
     nullif(btrim(p_sha256), ''), now())
  returning id into v_campaign_id;

  insert into public.signature_participants
    (campaign_id, member_id, status, signed_at, added_reason)
  select v_campaign_id, m, 'assinado', now(),
    'Assinatura registrada fora da plataforma.'
  from unnest(v_members) as m;

  insert into public.signature_files
    (campaign_id, participant_id, kind, storage_path, sha256,
     created_by)
  values
    (v_campaign_id, null, 'externo_assinado',
     btrim(p_storage_path), nullif(btrim(p_sha256), ''), v_actor);

  insert into public.notifications (user_id, title, body, href)
  select m, 'Documento assinado registrado',
    '"' || btrim(p_title) || '" foi registrado como assinado '
    || 'fora da plataforma.',
    '/documentos-assinaturas'
  from unnest(v_members) as m
  where m is distinct from v_actor;

  perform public.signature_log_event(
    v_campaign_id, null, 'externo_registrado',
    coalesce(nullif(btrim(p_note), ''),
      'Documento assinado fora da plataforma registrado com '
      || array_length(v_members, 1) || ' assinatura(s).'));
  return v_campaign_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 8. RPCs da propria participacao: abrir, rascunho, assinar, recusar
-- ---------------------------------------------------------------------
-- Assinar nao e permissao de cargo: e direito da pessoa chamada,
-- imposto pela participacao dela. Responsavel nao assina, nao
-- preenche e nao recusa por outra pessoa. Repetir o clique nao
-- cria segunda assinatura: ja assinado devolve a existente.

create or replace function public.signature_participant_open(
  p_participant_id uuid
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
  if v_campaign.status = 'aberta'
     and v_participant.status = 'aguardando' then
    update public.signature_participants sp
       set status = 'lido', opened_at = coalesce(opened_at, now()),
           updated_at = now()
     where sp.id = p_participant_id;
    perform public.signature_log_event(
      v_participant.campaign_id, p_participant_id, 'aberto',
      'Documento aberto para leitura.');
  elsif v_participant.opened_at is null
        and v_participant.status in ('lido', 'preenchendo') then
    update public.signature_participants sp
       set opened_at = now(), updated_at = now()
     where sp.id = p_participant_id;
  end if;
  return p_participant_id;
end;
$$;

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
  -- Idempotencia: duplo clique ou rede caindo devolve a
  -- assinatura que ja existe, sem criar segunda prova.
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
  if v_participant.status not in
       ('aguardando', 'lido', 'preenchendo') then
    raise exception 'Assinaturas: participacao nao pode ser '
      'recusada neste estado.';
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
-- 9. RPCs do responsavel: lembrar, prorrogar, dispensar, anular,
--    adicionar, encerrar e cancelar
-- ---------------------------------------------------------------------
-- Responsavel, substituto ou comando (manage_all). Lembrete
-- manual tem trava de no maximo um por dia por coleta, so para
-- quem falta. Anular nao apaga prova: a assinatura anulada fica
-- no historico e a pessoa ganha participacao nova aguardando.

create or replace function public.signature_campaign_remind(
  p_campaign_id uuid
)
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_campaign public.signature_campaigns%rowtype;
  v_count integer;
begin
  if not public.signature_can_manage_campaign(p_campaign_id) then
    raise exception 'Assinaturas: sem permissao para lembrar '
      'nesta coleta.';
  end if;
  select * into v_campaign
  from public.signature_campaigns c
  where c.id = p_campaign_id
  for update;
  if not found or v_campaign.status <> 'aberta' then
    raise exception 'Assinaturas: coleta nao esta aberta.';
  end if;
  if exists (
    select 1 from public.signature_events e
    where e.campaign_id = p_campaign_id
      and e.event_type = 'lembrete'
      and e.created_at > now() - interval '1 day'
  ) then
    raise exception 'Assinaturas: lembrete ja enviado nas '
      'ultimas 24 horas. O limite e um por dia por coleta.';
  end if;
  insert into public.notifications (user_id, title, body, href)
  select sp.member_id, 'Lembrete de assinatura',
    '"' || v_campaign.title || '" ainda espera a sua assinatura'
    || case when v_campaign.deadline_at is not null
         then ' ate ' || to_char(
           v_campaign.deadline_at at time zone 'America/Bahia',
           'DD/MM/YYYY HH24:MI') || '.'
         else '.' end,
    '/documentos-assinaturas'
  from public.signature_participants sp
  where sp.campaign_id = p_campaign_id
    and sp.status in ('aguardando', 'lido', 'preenchendo');
  get diagnostics v_count = row_count;
  perform public.signature_log_event(
    p_campaign_id, null, 'lembrete',
    'Lembrete enviado para ' || v_count || ' pessoa(s) que '
    || 'ainda faltam.');
  return v_count;
end;
$$;

create or replace function public.signature_campaign_extend(
  p_campaign_id uuid,
  p_deadline_at timestamptz
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_campaign public.signature_campaigns%rowtype;
begin
  if not public.signature_can_manage_campaign(p_campaign_id) then
    raise exception 'Assinaturas: sem permissao para prorrogar '
      'esta coleta.';
  end if;
  if p_deadline_at is null or p_deadline_at <= now() then
    raise exception 'Assinaturas: novo prazo precisa estar no '
      'futuro.';
  end if;
  select * into v_campaign
  from public.signature_campaigns c
  where c.id = p_campaign_id
  for update;
  if not found or v_campaign.status <> 'aberta' then
    raise exception 'Assinaturas: coleta nao esta aberta.';
  end if;
  update public.signature_campaigns c
     set deadline_at = p_deadline_at, updated_at = now()
   where c.id = p_campaign_id;
  perform public.signature_log_event(
    p_campaign_id, null, 'prazo_prorrogado',
    'Prazo prorrogado de '
    || coalesce(to_char(v_campaign.deadline_at
                 at time zone 'America/Bahia',
                 'DD/MM/YYYY HH24:MI'), 'sem prazo')
    || ' para '
    || to_char(p_deadline_at at time zone 'America/Bahia',
               'DD/MM/YYYY HH24:MI') || '.');
  insert into public.notifications (user_id, title, body, href)
  select sp.member_id, 'Prazo de assinatura prorrogado',
    '"' || v_campaign.title || '" agora pode ser assinado ate '
    || to_char(p_deadline_at at time zone 'America/Bahia',
               'DD/MM/YYYY HH24:MI') || '.',
    '/documentos-assinaturas'
  from public.signature_participants sp
  where sp.campaign_id = p_campaign_id
    and sp.status in ('aguardando', 'lido', 'preenchendo');
  return p_campaign_id;
end;
$$;

create or replace function public.signature_campaign_dispense(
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
  v_participant public.signature_participants%rowtype;
  v_campaign public.signature_campaigns%rowtype;
begin
  select * into v_participant
  from public.signature_participants sp
  where sp.id = p_participant_id
  for update;
  if not found
     or not public.signature_can_manage_campaign(
          v_participant.campaign_id) then
    raise exception 'Assinaturas: sem permissao para dispensar '
      'nesta coleta.';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Assinaturas: dispensa precisa de motivo.';
  end if;
  select * into v_campaign
  from public.signature_campaigns c
  where c.id = v_participant.campaign_id;
  if v_campaign.status <> 'aberta' then
    raise exception 'Assinaturas: coleta nao esta aberta.';
  end if;
  if v_participant.status not in
       ('aguardando', 'lido', 'preenchendo') then
    raise exception 'Assinaturas: participacao nao pode ser '
      'dispensada neste estado.';
  end if;
  update public.signature_participants sp
     set status = 'dispensado', dispensed_at = now(),
         dispense_reason = btrim(p_reason), updated_at = now()
   where sp.id = p_participant_id;
  perform public.signature_log_event(
    v_participant.campaign_id, p_participant_id, 'dispensado',
    btrim(p_reason));
  perform public.signature_notify(
    v_participant.member_id, 'Assinatura dispensada',
    'Voce foi dispensado de assinar "' || v_campaign.title
    || '". Motivo: ' || btrim(p_reason));
  perform public.signature_maybe_auto_close(
    v_participant.campaign_id);
  return p_participant_id;
end;
$$;

create or replace function public.signature_campaign_annul(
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
  v_participant public.signature_participants%rowtype;
  v_campaign public.signature_campaigns%rowtype;
  v_new_id uuid;
begin
  select * into v_participant
  from public.signature_participants sp
  where sp.id = p_participant_id
  for update;
  if not found
     or not public.signature_can_manage_campaign(
          v_participant.campaign_id) then
    raise exception 'Assinaturas: sem permissao para anular '
      'nesta coleta.';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Assinaturas: anulacao precisa de motivo.';
  end if;
  select * into v_campaign
  from public.signature_campaigns c
  where c.id = v_participant.campaign_id;
  if v_campaign.status <> 'aberta' then
    raise exception 'Assinaturas: anulacao so antes do '
      'encerramento da coleta.';
  end if;
  if v_participant.status <> 'assinado' then
    raise exception 'Assinaturas: so participacao assinada pode '
      'ser anulada.';
  end if;
  update public.signature_participants sp
     set status = 'anulado', annulled_at = now(),
         annul_reason = btrim(p_reason), updated_at = now()
   where sp.id = p_participant_id;
  insert into public.signature_participants
    (campaign_id, member_id, status, added_reason)
  values
    (v_participant.campaign_id, v_participant.member_id,
     'aguardando',
     'Nova participacao apos anulacao: ' || btrim(p_reason))
  returning id into v_new_id;
  perform public.signature_log_event(
    v_participant.campaign_id, p_participant_id, 'anulado',
    btrim(p_reason));
  perform public.signature_log_event(
    v_participant.campaign_id, v_new_id, 'participante_adicionado',
    'Nova participacao aberta apos anulacao da anterior.');
  perform public.signature_notify(
    v_participant.member_id, 'Assinatura anulada, assine de novo',
    'A sua assinatura em "' || v_campaign.title || '" foi '
    || 'anulada e uma nova participacao foi aberta. Motivo: '
    || btrim(p_reason));
  return v_new_id;
end;
$$;

create or replace function public.signature_campaign_add_participant(
  p_campaign_id uuid,
  p_member_id uuid,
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
  v_campaign public.signature_campaigns%rowtype;
  v_participant_id uuid;
begin
  if not public.signature_can_manage_campaign(p_campaign_id) then
    raise exception 'Assinaturas: sem permissao para adicionar '
      'pessoa nesta coleta.';
  end if;
  select * into v_campaign
  from public.signature_campaigns c
  where c.id = p_campaign_id
  for update;
  if not found or v_campaign.status <> 'aberta' then
    raise exception 'Assinaturas: coleta nao esta aberta.';
  end if;
  if not exists (
    select 1 from public.profiles pr
    where pr.id = p_member_id and pr.status = 'ativo'
  ) then
    raise exception 'Assinaturas: participante precisa ser '
      'membro ativo da equipe.';
  end if;
  if not public.has_permission('signatures.manage_all')
     and not public.signature_shares_scope(v_actor, p_member_id) then
    raise exception 'Assinaturas: participante fora do seu '
      'subsistema ou nucleo. Coleta da equipe toda e do comando.';
  end if;
  if exists (
    select 1 from public.signature_participants sp
    where sp.campaign_id = p_campaign_id
      and sp.member_id = p_member_id
      and sp.status in ('aguardando', 'lido', 'preenchendo',
                        'assinado')
  ) then
    raise exception 'Assinaturas: pessoa ja participa desta '
      'coleta.';
  end if;
  insert into public.signature_participants
    (campaign_id, member_id, status, added_reason)
  values
    (p_campaign_id, p_member_id, 'aguardando',
     nullif(btrim(p_reason), ''))
  returning id into v_participant_id;
  perform public.signature_log_event(
    p_campaign_id, v_participant_id, 'participante_adicionado',
    coalesce(nullif(btrim(p_reason), ''),
             'Pessoa adicionada a coleta ja aberta.'));
  perform public.signature_notify(
    p_member_id, 'Documento para assinar',
    '"' || v_campaign.title || '" espera a sua assinatura.');
  return v_participant_id;
end;
$$;

create or replace function public.signature_campaign_close(
  p_campaign_id uuid
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_campaign public.signature_campaigns%rowtype;
begin
  if not public.signature_can_manage_campaign(p_campaign_id) then
    raise exception 'Assinaturas: sem permissao para encerrar '
      'esta coleta.';
  end if;
  select * into v_campaign
  from public.signature_campaigns c
  where c.id = p_campaign_id
  for update;
  if not found or v_campaign.status <> 'aberta' then
    raise exception 'Assinaturas: coleta nao esta aberta.';
  end if;
  update public.signature_participants sp
     set status = 'expirado', updated_at = now()
   where sp.campaign_id = p_campaign_id
     and sp.status in ('aguardando', 'lido', 'preenchendo');
  update public.signature_campaigns c
     set status = 'encerrada', closed_at = now(),
         updated_at = now()
   where c.id = p_campaign_id;
  perform public.signature_log_event(
    p_campaign_id, null, 'encerrada',
    'Coleta encerrada pelo responsavel. Quem ainda faltava '
    || 'ficou como expirado.');
  insert into public.notifications (user_id, title, body, href)
  select distinct sp.member_id, 'Coleta de assinatura encerrada',
    '"' || v_campaign.title || '" foi encerrada.',
    '/documentos-assinaturas'
  from public.signature_participants sp
  where sp.campaign_id = p_campaign_id;
  return p_campaign_id;
end;
$$;

create or replace function public.signature_campaign_cancel(
  p_campaign_id uuid,
  p_reason text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_campaign public.signature_campaigns%rowtype;
begin
  if not public.signature_can_manage_campaign(p_campaign_id) then
    raise exception 'Assinaturas: sem permissao para cancelar '
      'esta coleta.';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'Assinaturas: cancelamento precisa de '
      'motivo.';
  end if;
  select * into v_campaign
  from public.signature_campaigns c
  where c.id = p_campaign_id
  for update;
  if not found or v_campaign.status <> 'aberta' then
    raise exception 'Assinaturas: coleta nao esta aberta.';
  end if;
  update public.signature_participants sp
     set status = 'cancelado', updated_at = now()
   where sp.campaign_id = p_campaign_id
     and sp.status in ('aguardando', 'lido', 'preenchendo');
  update public.signature_campaigns c
     set status = 'cancelada', closed_at = now(),
         cancel_reason = btrim(p_reason), updated_at = now()
   where c.id = p_campaign_id;
  perform public.signature_log_event(
    p_campaign_id, null, 'cancelada', btrim(p_reason));
  insert into public.notifications (user_id, title, body, href)
  select distinct sp.member_id, 'Coleta de assinatura cancelada',
    '"' || v_campaign.title || '" foi cancelada. Motivo: '
    || btrim(p_reason),
    '/documentos-assinaturas'
  from public.signature_participants sp
  where sp.campaign_id = p_campaign_id;
  return p_campaign_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 10. Leitura auditada de respostas, arquivos, exportacao,
--     verificacao e retencao
-- ---------------------------------------------------------------------
-- Resposta de terceiro so por aqui: responsavel, substituto ou
-- comando, sem os campos visible_to_responsible igual a false, e
-- com log de leitura quando a classe e pessoal ou restrito.
-- Exportacao em lote exige signatures.export e fica registrada.
-- Verificacao por codigo mostra so o resumo da coleta, sem
-- conteudo, para qualquer membro ativo. Retencao registra a
-- tratativa sem apagar prova por botao comum.

create or replace function public.signature_get_responses(
  p_participant_id uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.signature_actor_id();
  v_participant public.signature_participants%rowtype;
  v_campaign public.signature_campaigns%rowtype;
  v_responses jsonb;
  v_field jsonb;
  v_key text;
begin
  select * into v_participant
  from public.signature_participants sp
  where sp.id = p_participant_id;
  if not found or v_actor is null then
    raise exception 'Assinaturas: participacao nao encontrada.';
  end if;
  select * into v_campaign
  from public.signature_campaigns c
  where c.id = v_participant.campaign_id;
  select coalesce(r.responses, '{}'::jsonb) into v_responses
  from public.signature_participant_responses r
  where r.participant_id = p_participant_id;
  v_responses := coalesce(v_responses, '{}'::jsonb);
  if v_participant.member_id = v_actor then
    return v_responses;
  end if;
  if not public.signature_can_manage_campaign(
       v_participant.campaign_id) then
    raise exception 'Assinaturas: sem permissao para ler as '
      'respostas desta participacao.';
  end if;
  for v_field in
    select value from jsonb_array_elements(v_campaign.fields)
  loop
    if lower(coalesce(v_field ->> 'visible_to_responsible',
                      'true')) in ('false', 'f', '0', 'nao') then
      v_key := coalesce(v_field ->> 'id', v_field ->> 'key',
                        v_field ->> 'name');
      if v_key is not null then
        v_responses := v_responses - v_key;
      end if;
    end if;
  end loop;
  if v_campaign.privacy_class in ('pessoal', 'restrito') then
    perform public.signature_log_event(
      v_participant.campaign_id, p_participant_id,
      'leitura_respostas',
      'Respostas lidas por terceiro autorizado em coleta de '
      || 'classe ' || v_campaign.privacy_class || '.');
  end if;
  return v_responses;
end;
$$;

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
                    'externo_assinado') then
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

create or replace function public.signature_log_export(
  p_campaign_id uuid,
  p_detail text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if public.signature_actor_id() is null
     or not public.has_permission('signatures.export') then
    raise exception 'Assinaturas: sem permissao para exportar '
      'coleta.';
  end if;
  if not exists (
    select 1 from public.signature_campaigns c
    where c.id = p_campaign_id
  ) then
    raise exception 'Assinaturas: coleta nao encontrada.';
  end if;
  perform public.signature_log_event(
    p_campaign_id, null, 'exportacao',
    coalesce(nullif(btrim(p_detail), ''),
             'Pacote da coleta exportado.'));
  return p_campaign_id;
end;
$$;

create or replace function public.signature_verify(p_code text)
returns table (
  title text,
  category text,
  mode text,
  status text,
  closed_at timestamptz,
  content_hash text,
  verification_code text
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
         c.content_hash, c.verification_code
  from public.signature_campaigns c
  where c.verification_code = upper(btrim(coalesce(p_code, '')));
end;
$$;

create or replace function public.signature_retention_review(
  p_campaign_id uuid,
  p_note text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if not public.signature_can_manage_campaign(p_campaign_id) then
    raise exception 'Assinaturas: sem permissao para registrar '
      'tratativa de retencao nesta coleta.';
  end if;
  if p_note is null or btrim(p_note) = '' then
    raise exception 'Assinaturas: tratativa de retencao precisa '
      'de nota.';
  end if;
  perform public.signature_log_event(
    p_campaign_id, null, 'retencao_revisada', btrim(p_note));
  return p_campaign_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 11. Grants das RPCs: authenticated sim, anon e public nao
-- ---------------------------------------------------------------------

revoke execute on function public.signature_create_template(
  text, text, text, text, text, jsonb, text, integer, integer)
  from public, anon;
revoke execute on function public.signature_new_template_version(
  uuid, text, jsonb) from public, anon;
revoke execute on function public.signature_set_template_status(
  uuid, text) from public, anon;
revoke execute on function public.signature_create_campaign(
  uuid, text, text, uuid[], timestamptz, text, integer, boolean,
  uuid, uuid, text, text) from public, anon;
revoke execute on function public.signature_register_external_signed(
  text, text, uuid[], text, text, text) from public, anon;
revoke execute on function public.signature_participant_open(uuid)
  from public, anon;
revoke execute on function public.signature_participant_draft(
  uuid, jsonb) from public, anon;
revoke execute on function public.signature_participant_sign(
  uuid, jsonb, text, jsonb, text, text) from public, anon;
revoke execute on function public.signature_participant_refuse(
  uuid, text) from public, anon;
revoke execute on function public.signature_campaign_remind(uuid)
  from public, anon;
revoke execute on function public.signature_campaign_extend(
  uuid, timestamptz) from public, anon;
revoke execute on function public.signature_campaign_dispense(
  uuid, text) from public, anon;
revoke execute on function public.signature_campaign_annul(
  uuid, text) from public, anon;
revoke execute on function public.signature_campaign_add_participant(
  uuid, uuid, text) from public, anon;
revoke execute on function public.signature_campaign_close(uuid)
  from public, anon;
revoke execute on function public.signature_campaign_cancel(
  uuid, text) from public, anon;
revoke execute on function public.signature_get_responses(uuid)
  from public, anon;
revoke execute on function public.signature_register_file(
  uuid, uuid, text, text, text) from public, anon;
revoke execute on function public.signature_log_export(uuid, text)
  from public, anon;
revoke execute on function public.signature_verify(text)
  from public, anon;
revoke execute on function public.signature_retention_review(
  uuid, text) from public, anon;

grant execute on function public.signature_create_template(
  text, text, text, text, text, jsonb, text, integer, integer)
  to authenticated;
grant execute on function public.signature_new_template_version(
  uuid, text, jsonb) to authenticated;
grant execute on function public.signature_set_template_status(
  uuid, text) to authenticated;
grant execute on function public.signature_create_campaign(
  uuid, text, text, uuid[], timestamptz, text, integer, boolean,
  uuid, uuid, text, text) to authenticated;
grant execute on function public.signature_register_external_signed(
  text, text, uuid[], text, text, text) to authenticated;
grant execute on function public.signature_participant_open(uuid)
  to authenticated;
grant execute on function public.signature_participant_draft(
  uuid, jsonb) to authenticated;
grant execute on function public.signature_participant_sign(
  uuid, jsonb, text, jsonb, text, text) to authenticated;
grant execute on function public.signature_participant_refuse(
  uuid, text) to authenticated;
grant execute on function public.signature_campaign_remind(uuid)
  to authenticated;
grant execute on function public.signature_campaign_extend(
  uuid, timestamptz) to authenticated;
grant execute on function public.signature_campaign_dispense(
  uuid, text) to authenticated;
grant execute on function public.signature_campaign_annul(
  uuid, text) to authenticated;
grant execute on function public.signature_campaign_add_participant(
  uuid, uuid, text) to authenticated;
grant execute on function public.signature_campaign_close(uuid)
  to authenticated;
grant execute on function public.signature_campaign_cancel(
  uuid, text) to authenticated;
grant execute on function public.signature_get_responses(uuid)
  to authenticated;
grant execute on function public.signature_register_file(
  uuid, uuid, text, text, text) to authenticated;
grant execute on function public.signature_log_export(uuid, text)
  to authenticated;
grant execute on function public.signature_verify(text)
  to authenticated;
grant execute on function public.signature_retention_review(
  uuid, text) to authenticated;
