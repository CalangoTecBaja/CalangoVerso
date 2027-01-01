-- Calangoverso: 0085, formularios e pesquisas (ondas 1 a 3).
--
-- Decisoes da revisao REVISAO-FORMULARIOS.md (2026-12-31): hub
-- proprio depois de Documentos e assinaturas; criar so comando,
-- gerente e lider no proprio escopo; anonima ja na onda 1 com
-- resumo minimo de 5 respostas; editar resposta desligado por
-- padrao; resumo liberavel para quem respondeu so depois do
-- fechamento; sem envio de arquivo. Fronteiras: formulario nao
-- substitui RIC, documento assinado, NAAB, seletivo nem
-- comunicado, e o CalangoGPT fica fora por desenho.
--
-- Privacidade imposta no servidor:
--   permissoes proprias forms.create, forms.manage_all e
--   forms.export; selo tecnico nao ganha nada e nao le resposta
--   por selo. Escrita direta revogada, tudo por RPC security
--   definer que confere pessoa, estado e escopo. Publico fora do
--   escopo de quem abre e recusado sem manage_all, pela cerca
--   signature_shares_scope que ja existe; equipe toda e do
--   comando. Conta oculta nunca entra no publico.
--   Anonima: a resposta grava com member_id NULL e a marca de ja
--   respondeu fica em tabela separada, sem ligacao com a
--   resposta. Ninguem le linha anonima direto (a RLS nega
--   member_id null para todos); so a RPC
--   form_get_anonymous_responses devolve as respostas, sem
--   pessoa e sem horario exato, em ordem embaralhada, com pelo
--   menos 5 respostas. Mesmo assim, em grupo pequeno, horario e
--   ordem podem sugerir quem respondeu: a tela declara isso.
--   Identificada: a propria pessoa le a sua; criador, responsavel
--   e manage_all leem todas. Criador que indicou outro
--   responsavel le e exporta, sem comandar (abrir, fechar,
--   lembrar e adicionar publico sao do responsavel ou de
--   manage_all; editar rascunho e do criador ou do responsavel).
--
-- Perguntas em jsonb: {id, key, label, type, required, options,
-- help, archived, scale_min, scale_max, scale_min_label,
-- scale_max_label, min, max}. Tipos: texto_curto, texto_longo,
-- escolha_unica, lista_suspensa, caixas_selecao, sim_nao, escala,
-- numero, data, aceite, secao e texto_apoio. Respostas em jsonb
-- chaveadas pela key da pergunta. Validacao de pergunta e de
-- resposta no servidor.
--
-- Aditiva e idempotente: rodar duas vezes nao duplica nada.
-- Aplicar depois da 0084. SCHEMA_MIGRATION e a ultima migration
-- versionada no codigo, nao a versao medida no banco.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 1. Permissoes novas e distribuicao por cargo
-- ---------------------------------------------------------------------
-- Capitania e vice-capitania: criar, acompanhar todos e exportar.
-- Gerente e lider de subsistema: criar no proprio escopo.
-- Responder nao e permissao de cargo: quem esta no publico
-- responde. Selo nao ganha nada.

insert into public.permissions (slug, label) values
  ('forms.create', 'Criar formularios e pesquisas'),
  ('forms.manage_all', 'Acompanhar todos os formularios'),
  ('forms.export', 'Exportar respostas de formulario')
on conflict (slug) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p
  on p.slug in ('forms.create', 'forms.manage_all', 'forms.export')
where r.slug in ('capitania', 'vice-capitania')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.slug = 'forms.create'
where r.slug in ('gerente', 'lider_subsistema')
on conflict do nothing;

-- ---------------------------------------------------------------------
-- 2. Tabelas: modelo, formulario, publico, respostas, marcas,
--    rascunhos e eventos
-- ---------------------------------------------------------------------

create table if not exists public.form_templates (
  id uuid primary key default gen_random_uuid(),
  title text not null check (btrim(title) <> ''),
  description text,
  status text not null default 'rascunho'
    check (status in ('rascunho', 'ativo', 'arquivado')),
  questions jsonb not null default '[]'::jsonb
    check (jsonb_typeof(questions) = 'array'),
  anonymous boolean not null default false,
  allow_edit boolean not null default false,
  release_summary boolean not null default false,
  retention_days integer
    check (retention_days is null or retention_days > 0),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.form_surveys (
  id uuid primary key default gen_random_uuid(),
  title text not null check (btrim(title) <> ''),
  description text,
  status text not null default 'rascunho'
    check (status in ('rascunho', 'aberto', 'fechado', 'arquivado')),
  questions jsonb not null default '[]'::jsonb
    check (jsonb_typeof(questions) = 'array'),
  anonymous boolean not null default false,
  allow_edit boolean not null default false,
  release_summary boolean not null default false,
  retention_days integer
    check (retention_days is null or retention_days > 0),
  responsible_id uuid references public.profiles (id)
    on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  template_id uuid references public.form_templates (id)
    on delete set null,
  deadline_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.form_audience (
  form_id uuid not null
    references public.form_surveys (id) on delete cascade,
  member_id uuid not null references public.profiles (id)
    on delete cascade,
  added_reason text,
  last_reminded_on date,
  created_at timestamptz not null default now(),
  primary key (form_id, member_id)
);

-- Resposta: identificada grava member_id; anonima grava sempre
-- NULL, sem vinculo com a pessoa. Uma resposta identificada por
-- pessoa e formulario.
create table if not exists public.form_responses (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null
    references public.form_surveys (id) on delete cascade,
  member_id uuid references public.profiles (id) on delete set null,
  answers jsonb not null default '{}'::jsonb
    check (jsonb_typeof(answers) = 'object'),
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists form_responses_one_identified
  on public.form_responses (form_id, member_id)
  where member_id is not null;
create index if not exists form_responses_form_idx
  on public.form_responses (form_id);

-- Marca de ja respondeu, separada da resposta: e ela que sustenta
-- faltantes, progresso e a regra de uma resposta por pessoa na
-- anonima, sem ligar pessoa e conteudo.
create table if not exists public.form_response_marks (
  form_id uuid not null
    references public.form_surveys (id) on delete cascade,
  member_id uuid not null references public.profiles (id)
    on delete cascade,
  responded_at timestamptz not null default now(),
  primary key (form_id, member_id)
);

create table if not exists public.form_drafts (
  form_id uuid not null
    references public.form_surveys (id) on delete cascade,
  member_id uuid not null references public.profiles (id)
    on delete cascade,
  answers jsonb not null default '{}'::jsonb
    check (jsonb_typeof(answers) = 'object'),
  updated_at timestamptz not null default now(),
  primary key (form_id, member_id)
);

-- Trilha: form_id null e evento de modelo. Nao guarda resposta.
create table if not exists public.form_events (
  id uuid primary key default gen_random_uuid(),
  form_id uuid references public.form_surveys (id)
    on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  event_type text not null,
  detail text,
  created_at timestamptz not null default now()
);
create index if not exists form_events_form_idx
  on public.form_events (form_id, created_at desc);
create index if not exists form_surveys_status_idx
  on public.form_surveys (status, deadline_at);
create index if not exists form_templates_status_idx
  on public.form_templates (status);
create index if not exists form_audience_member_idx
  on public.form_audience (member_id);

comment on table public.form_templates is
  'Modelo reutilizavel de formulario (0085). Nasce rascunho; '
  'modelo de partida semeado entra rascunho, com created_by '
  'null, para revisar antes de ativar.';
comment on table public.form_surveys is
  'Formulario ou pesquisa concreto (0085): rascunho, aberto, '
  'fechado, arquivado. A lista nominal do publico congela na '
  'abertura; quem entra depois entra adicionado e declarado. '
  'Arquivar nao apaga resposta; retencao e declarada por '
  'formulario e exclusao so por decisao registrada.';
comment on table public.form_responses is
  'Respostas (0085), jsonb chaveado pela key da pergunta. '
  'Identificada grava member_id; anonima grava sempre NULL e '
  'ninguem le a linha direto: so a RPC '
  'form_get_anonymous_responses, com minimo de 5 respostas, '
  'sem pessoa, sem horario exato e em ordem embaralhada.';
comment on table public.form_response_marks is
  'Marca de ja respondeu (0085), separada da resposta e sem '
  'ligacao com o conteudo. Sustenta faltantes, progresso e uma '
  'resposta por pessoa tambem na anonima.';
comment on table public.form_drafts is
  'Rascunho de resposta (0085), privado da propria pessoa.';
comment on table public.form_events is
  'Trilha de formularios e modelos (0085): criacao, abertura, '
  'publico adicionado, lembrete, fechamento, perguntas '
  'editadas, exportacao e leitura de resumo anonimo. Nao guarda '
  'resposta no log.';

-- ---------------------------------------------------------------------
-- 3. Funcoes de apoio: identidade, leitura, comando e trilha
-- ---------------------------------------------------------------------
-- Todas security definer para a RLS nao recursar entre formulario,
-- publico e resposta. As usadas em policy tem grant para
-- authenticated; as internas, nao.

create or replace function public.form_actor_id()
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

create or replace function public.form_can_create()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.has_permission('forms.create')
      or public.has_permission('forms.manage_all');
$$;

create or replace function public.form_is_audience(
  p_form_id uuid, p_user uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.form_audience a
    where a.form_id = p_form_id and a.member_id = p_user
  );
$$;

-- Le o formulario: criador, responsavel, manage_all e quem esta no
-- publico depois da abertura. Rascunho so de quem cria, do
-- responsavel indicado e do comando. Selo sozinho nao le.
create or replace function public.form_can_read_form(p_form_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.form_actor_id() is not null
     and exists (
       select 1 from public.form_surveys f
       where f.id = p_form_id
         and (f.created_by = auth.uid()
              or f.responsible_id = auth.uid()
              or public.has_permission('forms.manage_all')
              or (f.status in ('aberto', 'fechado', 'arquivado')
                  and public.form_is_audience(f.id, auth.uid())))
     );
$$;

-- Comanda: responsavel ou manage_all. Criador que indicou outro
-- responsavel nao comanda.
create or replace function public.form_can_command(p_form_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.form_actor_id() is not null
     and exists (
       select 1 from public.form_surveys f
       where f.id = p_form_id
         and (f.responsible_id = auth.uid()
              or public.has_permission('forms.manage_all'))
     );
$$;

-- Le respostas identificadas de todo mundo e o resumo anonimo:
-- criador, responsavel ou manage_all.
create or replace function public.form_can_read_responses(
  p_form_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.form_actor_id() is not null
     and exists (
       select 1 from public.form_surveys f
       where f.id = p_form_id
         and (f.created_by = auth.uid()
              or f.responsible_id = auth.uid()
              or public.has_permission('forms.manage_all'))
     );
$$;

create or replace function public.form_log_event(
  p_form_id uuid,
  p_actor_id uuid,
  p_event_type text,
  p_detail text
)
returns void
language sql
volatile
security definer
set search_path = public
as $$
  insert into public.form_events
    (form_id, actor_id, event_type, detail)
  values (p_form_id, p_actor_id, p_event_type, p_detail);
$$;

create or replace function public.form_notify(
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
         '/formularios-e-pesquisas?aba=para-responder'
  where p_user is not null;
$$;

revoke execute on function public.form_actor_id()
  from public, anon;
revoke execute on function public.form_can_create()
  from public, anon;
revoke execute on function public.form_is_audience(uuid, uuid)
  from public, anon;
revoke execute on function public.form_can_read_form(uuid)
  from public, anon;
revoke execute on function public.form_can_command(uuid)
  from public, anon;
revoke execute on function public.form_can_read_responses(uuid)
  from public, anon;
revoke execute on function public.form_log_event(
  uuid, uuid, text, text) from public, anon, authenticated;
revoke execute on function public.form_notify(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.form_actor_id() to authenticated;
grant execute on function public.form_can_create()
  to authenticated;
grant execute on function public.form_is_audience(uuid, uuid)
  to authenticated;
grant execute on function public.form_can_read_form(uuid)
  to authenticated;
grant execute on function public.form_can_command(uuid)
  to authenticated;
grant execute on function public.form_can_read_responses(uuid)
  to authenticated;

-- ---------------------------------------------------------------------
-- 4. Validacao de perguntas e de respostas no servidor
-- ---------------------------------------------------------------------
-- Opcao pode vir como texto ou como objeto com value, label ou id;
-- o valor aceito na resposta e esse texto. A validacao devolve as
-- perguntas normalizadas, com os campos do contrato presentes.

create or replace function public.form_option_values(p_options jsonb)
returns text[]
language sql
immutable
security definer
set search_path = public
as $$
  select coalesce(array_agg(v order by ord), array[]::text[])
  from (
    select case
             when jsonb_typeof(elem) = 'string' then elem #>> '{}'
             when jsonb_typeof(elem) = 'object'
               then coalesce(elem ->> 'value', elem ->> 'label',
                             elem ->> 'id')
           end as v,
           ord
    from jsonb_array_elements(
           case when jsonb_typeof(p_options) = 'array'
                then p_options else '[]'::jsonb end)
         with ordinality as t (elem, ord)
  ) s
  where v is not null and btrim(v) <> '';
$$;

create or replace function public.form_validate_questions(
  p_questions jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_q jsonb;
  v_out jsonb := '[]'::jsonb;
  v_ids text[] := array[]::text[];
  v_keys text[] := array[]::text[];
  v_type text;
  v_options text[];
begin
  if p_questions is null or jsonb_typeof(p_questions) <> 'array' then
    raise exception 'Formularios: perguntas devem ser uma lista.';
  end if;
  for v_q in select value from jsonb_array_elements(p_questions)
  loop
    if jsonb_typeof(v_q) <> 'object'
       or coalesce(btrim(v_q ->> 'id'), '') = ''
       or coalesce(btrim(v_q ->> 'key'), '') = ''
       or coalesce(btrim(v_q ->> 'label'), '') = '' then
      raise exception 'Formularios: pergunta sem id, key ou '
        'rotulo.';
    end if;
    if v_q ->> 'id' = any (v_ids) or v_q ->> 'key' = any (v_keys) then
      raise exception 'Formularios: pergunta repetida (id ou key '
        'duplicado).';
    end if;
    v_ids := v_ids || (v_q ->> 'id');
    v_keys := v_keys || (v_q ->> 'key');
    v_type := v_q ->> 'type';
    if v_type not in ('texto_curto', 'texto_longo', 'escolha_unica',
                      'lista_suspensa', 'caixas_selecao', 'sim_nao',
                      'escala', 'numero', 'data', 'aceite', 'secao',
                      'texto_apoio') then
      raise exception 'Formularios: tipo de pergunta nao '
        'suportado: %.', coalesce(v_type, '(vazio)');
    end if;
    if v_type in ('escolha_unica', 'lista_suspensa',
                  'caixas_selecao') then
      v_options := public.form_option_values(v_q -> 'options');
      if coalesce(array_length(v_options, 1), 0) < 1 then
        raise exception 'Formularios: pergunta de escolha sem '
          'opcoes: %.', v_q ->> 'label';
      end if;
      if (select count(*) from unnest(v_options)) <>
         (select count(distinct o) from unnest(v_options) as o) then
        raise exception 'Formularios: opcao repetida na pergunta: '
          '%.', v_q ->> 'label';
      end if;
    end if;
    if v_type = 'escala'
       and coalesce((v_q ->> 'scale_min')::integer, 1) >=
           coalesce((v_q ->> 'scale_max')::integer, 5) then
      raise exception 'Formularios: escala com faixa invalida: %.',
        v_q ->> 'label';
    end if;
    if v_type = 'numero'
       and v_q ->> 'min' is not null and v_q ->> 'max' is not null
       and (v_q ->> 'min')::numeric > (v_q ->> 'max')::numeric then
      raise exception 'Formularios: numero com minimo maior que '
        'o maximo: %.', v_q ->> 'label';
    end if;
    v_out := v_out || jsonb_build_object(
      'id', v_q ->> 'id',
      'key', v_q ->> 'key',
      'label', v_q ->> 'label',
      'type', v_type,
      'required', case when v_type in ('secao', 'texto_apoio')
                       then false
                       else coalesce(
                         (v_q ->> 'required')::boolean, false) end,
      'options', case when jsonb_typeof(v_q -> 'options') = 'array'
                      then v_q -> 'options' else '[]'::jsonb end,
      'help', v_q -> 'help',
      'archived', coalesce((v_q ->> 'archived')::boolean, false),
      'added_after_open', coalesce(
        (v_q ->> 'added_after_open')::boolean, false),
      'scale_min', case when v_type = 'escala'
                        then coalesce(
                          (v_q ->> 'scale_min')::integer, 1)
                        else (v_q ->> 'scale_min')::integer end,
      'scale_max', case when v_type = 'escala'
                        then coalesce(
                          (v_q ->> 'scale_max')::integer, 5)
                        else (v_q ->> 'scale_max')::integer end,
      'scale_min_label', v_q -> 'scale_min_label',
      'scale_max_label', v_q -> 'scale_max_label',
      'min', (v_q ->> 'min')::numeric,
      'max', (v_q ->> 'max')::numeric);
  end loop;
  return v_out;
end;
$$;

create or replace function public.form_validate_answers(
  p_questions jsonb, p_answers jsonb
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_q jsonb;
  v_a jsonb;
  v_key text;
  v_type text;
  v_options text[];
  v_elem jsonb;
begin
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then
    raise exception 'Formularios: respostas devem ser um objeto.';
  end if;
  -- Chave desconhecida nao entra; chave de pergunta arquivada fica
  -- como estava, para editar resposta antiga nao apagar historico.
  for v_key in select jsonb_object_keys(p_answers)
  loop
    if not exists (
      select 1 from jsonb_array_elements(p_questions) q
      where q ->> 'key' = v_key
    ) then
      raise exception 'Formularios: resposta para pergunta que nao '
        'existe: %.', v_key;
    end if;
  end loop;
  for v_q in select value from jsonb_array_elements(p_questions)
  loop
    v_type := v_q ->> 'type';
    if v_type in ('secao', 'texto_apoio')
       or coalesce((v_q ->> 'archived')::boolean, false) then
      continue;
    end if;
    v_a := p_answers -> (v_q ->> 'key');
    if v_a is null or v_a = 'null'::jsonb
       or (jsonb_typeof(v_a) = 'string' and btrim(v_a #>> '{}') = '')
       or (jsonb_typeof(v_a) = 'array'
           and jsonb_array_length(v_a) = 0) then
      if coalesce((v_q ->> 'required')::boolean, false) then
        raise exception 'Formularios: pergunta obrigatoria sem '
          'resposta: %.', v_q ->> 'label';
      end if;
      continue;
    end if;
    if v_type in ('texto_curto', 'texto_longo') then
      if jsonb_typeof(v_a) <> 'string' then
        raise exception 'Formularios: resposta de texto invalida: '
          '%.', v_q ->> 'label';
      end if;
    elsif v_type in ('escolha_unica', 'lista_suspensa') then
      v_options := public.form_option_values(v_q -> 'options');
      if jsonb_typeof(v_a) <> 'string'
         or not ((v_a #>> '{}') = any (v_options)) then
        raise exception 'Formularios: opcao fora da lista: %.',
          v_q ->> 'label';
      end if;
    elsif v_type = 'caixas_selecao' then
      v_options := public.form_option_values(v_q -> 'options');
      if jsonb_typeof(v_a) <> 'array' then
        raise exception 'Formularios: caixas de selecao devem ser '
          'uma lista: %.', v_q ->> 'label';
      end if;
      for v_elem in select value from jsonb_array_elements(v_a)
      loop
        if jsonb_typeof(v_elem) <> 'string'
           or not ((v_elem #>> '{}') = any (v_options)) then
          raise exception 'Formularios: opcao fora da lista: %.',
            v_q ->> 'label';
        end if;
      end loop;
      if (select count(*) from jsonb_array_elements_text(v_a)) <>
         (select count(distinct e)
          from jsonb_array_elements_text(v_a) as e) then
        raise exception 'Formularios: opcao repetida na resposta: '
          '%.', v_q ->> 'label';
      end if;
    elsif v_type = 'sim_nao' then
      if jsonb_typeof(v_a) <> 'boolean' then
        raise exception 'Formularios: resposta sim ou nao '
          'invalida: %.', v_q ->> 'label';
      end if;
    elsif v_type = 'escala' then
      if jsonb_typeof(v_a) <> 'number'
         or (v_a #>> '{}')::numeric <>
            trunc((v_a #>> '{}')::numeric)
         or (v_a #>> '{}')::numeric <
            coalesce((v_q ->> 'scale_min')::numeric, 1)
         or (v_a #>> '{}')::numeric >
            coalesce((v_q ->> 'scale_max')::numeric, 5) then
        raise exception 'Formularios: escala fora da faixa: %.',
          v_q ->> 'label';
      end if;
    elsif v_type = 'numero' then
      if jsonb_typeof(v_a) <> 'number'
         or ((v_q ->> 'min') is not null
             and (v_a #>> '{}')::numeric <
                 (v_q ->> 'min')::numeric)
         or ((v_q ->> 'max') is not null
             and (v_a #>> '{}')::numeric >
                 (v_q ->> 'max')::numeric) then
        raise exception 'Formularios: numero fora do limite: %.',
          v_q ->> 'label';
      end if;
    elsif v_type = 'data' then
      if jsonb_typeof(v_a) <> 'string' then
        raise exception 'Formularios: data invalida: %.',
          v_q ->> 'label';
      end if;
      begin
        perform (v_a #>> '{}')::date;
      exception when others then
        raise exception 'Formularios: data invalida: %.',
          v_q ->> 'label';
      end;
    elsif v_type = 'aceite' then
      if jsonb_typeof(v_a) <> 'boolean'
         or (coalesce((v_q ->> 'required')::boolean, false)
             and v_a <> 'true'::jsonb) then
        raise exception 'Formularios: aceite obrigatorio nao '
          'marcado: %.', v_q ->> 'label';
      end if;
    end if;
  end loop;
end;
$$;

revoke execute on function public.form_option_values(jsonb)
  from public, anon, authenticated;
revoke execute on function public.form_validate_questions(jsonb)
  from public, anon, authenticated;
revoke execute on function public.form_validate_answers(jsonb, jsonb)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. RLS: leitura estreita, escrita so por RPC
-- ---------------------------------------------------------------------
-- Modelo: quem cria, com rascunho alheio escondido; modelo de
-- partida e modelo ativo aparecem para quem cria. Formulario:
-- criador, responsavel, manage_all e publico apos a abertura.
-- Publico e marcas: a propria linha, criador, responsavel e
-- comando. Resposta identificada: a propria pessoa, criador,
-- responsavel e comando. Resposta anonima (member_id null):
-- ninguem direto, nem comando; so a RPC do resumo. Rascunho: so
-- a dona. Evento: criador, responsavel e comando; evento de
-- modelo, o ator e o comando. Selo sozinho nao le nada.

alter table public.form_templates enable row level security;
alter table public.form_surveys enable row level security;
alter table public.form_audience enable row level security;
alter table public.form_responses enable row level security;
alter table public.form_response_marks enable row level security;
alter table public.form_drafts enable row level security;
alter table public.form_events enable row level security;

revoke all on public.form_templates from anon, authenticated;
revoke all on public.form_surveys from anon, authenticated;
revoke all on public.form_audience from anon, authenticated;
revoke all on public.form_responses from anon, authenticated;
revoke all on public.form_response_marks from anon, authenticated;
revoke all on public.form_drafts from anon, authenticated;
revoke all on public.form_events from anon, authenticated;
grant select on public.form_templates to authenticated;
grant select on public.form_surveys to authenticated;
grant select on public.form_audience to authenticated;
grant select on public.form_responses to authenticated;
grant select on public.form_response_marks to authenticated;
grant select on public.form_drafts to authenticated;
grant select on public.form_events to authenticated;

drop policy if exists form_templates_select on public.form_templates;
create policy form_templates_select
  on public.form_templates
  for select to authenticated
  using (public.form_actor_id() is not null
         and public.form_can_create()
         and (created_by = auth.uid()
              or created_by is null
              or status = 'ativo'
              or public.has_permission('forms.manage_all')));

drop policy if exists form_surveys_select on public.form_surveys;
create policy form_surveys_select
  on public.form_surveys
  for select to authenticated
  using (public.form_can_read_form(id));

drop policy if exists form_audience_select on public.form_audience;
create policy form_audience_select
  on public.form_audience
  for select to authenticated
  using (member_id = auth.uid()
         or public.form_can_read_responses(form_id));

drop policy if exists form_responses_select on public.form_responses;
create policy form_responses_select
  on public.form_responses
  for select to authenticated
  using (member_id is not null
         and (member_id = auth.uid()
              or public.form_can_read_responses(form_id)));

drop policy if exists form_response_marks_select
  on public.form_response_marks;
create policy form_response_marks_select
  on public.form_response_marks
  for select to authenticated
  using (member_id = auth.uid()
         or public.form_can_read_responses(form_id));

drop policy if exists form_drafts_select on public.form_drafts;
create policy form_drafts_select
  on public.form_drafts
  for select to authenticated
  using (member_id = auth.uid());

drop policy if exists form_events_select on public.form_events;
create policy form_events_select
  on public.form_events
  for select to authenticated
  using ((form_id is not null
          and public.form_can_read_responses(form_id))
         or (form_id is null
             and (actor_id = auth.uid()
                  or public.has_permission('forms.manage_all'))));

-- ---------------------------------------------------------------------
-- 6. RPCs de modelo
-- ---------------------------------------------------------------------

create or replace function public.form_create_template(
  p_title text,
  p_description text,
  p_questions jsonb,
  p_anonymous boolean,
  p_allow_edit boolean,
  p_release_summary boolean,
  p_retention_days integer
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_id uuid;
begin
  if v_actor is null or not public.form_can_create() then
    raise exception 'Formularios: sem permissao para criar modelo.';
  end if;
  if coalesce(btrim(p_title), '') = '' then
    raise exception 'Formularios: modelo sem titulo.';
  end if;
  insert into public.form_templates
    (title, description, questions, anonymous, allow_edit,
     release_summary, retention_days, created_by)
  values
    (btrim(p_title), nullif(btrim(coalesce(p_description, '')), ''),
     public.form_validate_questions(coalesce(p_questions,
                                            '[]'::jsonb)),
     coalesce(p_anonymous, false), coalesce(p_allow_edit, false),
     coalesce(p_release_summary, false), p_retention_days, v_actor)
  returning id into v_id;
  perform public.form_log_event(
    null, v_actor, 'modelo_criado', btrim(p_title));
  return v_id;
end;
$$;

create or replace function public.form_update_template(
  p_template_id uuid,
  p_title text,
  p_description text,
  p_questions jsonb,
  p_anonymous boolean,
  p_allow_edit boolean,
  p_release_summary boolean,
  p_retention_days integer
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_template public.form_templates%rowtype;
begin
  select * into v_template from public.form_templates
   where id = p_template_id for update;
  if not found then
    raise exception 'Formularios: modelo nao encontrado.';
  end if;
  if v_actor is null
     or not (v_template.created_by = v_actor
             or public.has_permission('forms.manage_all')) then
    raise exception 'Formularios: sem permissao para editar este '
      'modelo.';
  end if;
  if v_template.status = 'arquivado' then
    raise exception 'Formularios: modelo arquivado nao edita; '
      'volte para rascunho antes.';
  end if;
  if coalesce(btrim(p_title), '') = '' then
    raise exception 'Formularios: modelo sem titulo.';
  end if;
  update public.form_templates
     set title = btrim(p_title),
         description = nullif(btrim(coalesce(p_description, '')),
                              ''),
         questions = public.form_validate_questions(
           coalesce(p_questions, '[]'::jsonb)),
         anonymous = coalesce(p_anonymous, false),
         allow_edit = coalesce(p_allow_edit, false),
         release_summary = coalesce(p_release_summary, false),
         retention_days = p_retention_days,
         updated_at = now()
   where id = p_template_id;
  perform public.form_log_event(
    null, v_actor, 'modelo_editado', btrim(p_title));
end;
$$;

create or replace function public.form_set_template_status(
  p_template_id uuid, p_status text
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_template public.form_templates%rowtype;
begin
  if p_status not in ('rascunho', 'ativo', 'arquivado') then
    raise exception 'Formularios: estado de modelo invalido.';
  end if;
  select * into v_template from public.form_templates
   where id = p_template_id for update;
  if not found then
    raise exception 'Formularios: modelo nao encontrado.';
  end if;
  if v_actor is null
     or not (v_template.created_by = v_actor
             or public.has_permission('forms.manage_all')) then
    raise exception 'Formularios: sem permissao para mudar o '
      'estado deste modelo.';
  end if;
  update public.form_templates
     set status = p_status, updated_at = now()
   where id = p_template_id;
  perform public.form_log_event(
    null, v_actor, 'modelo_estado',
    v_template.title || ': ' || v_template.status || ' para '
    || p_status);
end;
$$;

-- ---------------------------------------------------------------------
-- 7. RPCs de formulario: criar, editar, perguntas
-- ---------------------------------------------------------------------
-- Responsavel indicado precisa estar ativo, visivel e, sem
-- manage_all, dentro do escopo de quem cria.

create or replace function public.form_check_responsible(
  p_actor uuid, p_responsible_id uuid
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.profiles p
    where p.id = p_responsible_id
      and p.status = 'ativo' and not p.is_hidden
  ) then
    raise exception 'Formularios: responsavel precisa ser pessoa '
      'ativa da equipe.';
  end if;
  if not public.has_permission('forms.manage_all')
     and not public.signature_shares_scope(p_actor,
                                           p_responsible_id) then
    raise exception 'Formularios: responsavel fora do seu escopo.';
  end if;
end;
$$;

revoke execute on function public.form_check_responsible(uuid, uuid)
  from public, anon, authenticated;

create or replace function public.form_create(
  p_title text,
  p_description text,
  p_questions jsonb,
  p_anonymous boolean,
  p_allow_edit boolean,
  p_release_summary boolean,
  p_retention_days integer,
  p_responsible_id uuid,
  p_deadline_at timestamptz,
  p_template_id uuid
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_responsible uuid := coalesce(p_responsible_id, v_actor);
  v_id uuid;
begin
  if v_actor is null or not public.form_can_create() then
    raise exception 'Formularios: sem permissao para criar '
      'formulario.';
  end if;
  if coalesce(btrim(p_title), '') = '' then
    raise exception 'Formularios: formulario sem titulo.';
  end if;
  perform public.form_check_responsible(v_actor, v_responsible);
  if p_template_id is not null and not exists (
    select 1 from public.form_templates t
    where t.id = p_template_id and t.status <> 'arquivado'
  ) then
    raise exception 'Formularios: modelo nao encontrado ou '
      'arquivado.';
  end if;
  insert into public.form_surveys
    (title, description, questions, anonymous, allow_edit,
     release_summary, retention_days, responsible_id, created_by,
     template_id, deadline_at)
  values
    (btrim(p_title), nullif(btrim(coalesce(p_description, '')), ''),
     public.form_validate_questions(coalesce(p_questions,
                                            '[]'::jsonb)),
     coalesce(p_anonymous, false), coalesce(p_allow_edit, false),
     coalesce(p_release_summary, false), p_retention_days,
     v_responsible, v_actor, p_template_id, p_deadline_at)
  returning id into v_id;
  perform public.form_log_event(
    v_id, v_actor, 'criado', btrim(p_title));
  return v_id;
end;
$$;

-- Rascunho: criador, responsavel ou manage_all editam tudo.
-- Aberto: so o comando, e so prazo, liberar resumo e permitir
-- editar resposta; titulo, configuracao e responsavel nao mudam,
-- perguntas vao por form_save_questions. Fechado e arquivado nao
-- editam aqui.
create or replace function public.form_update(
  p_form_id uuid,
  p_title text,
  p_description text,
  p_questions jsonb,
  p_anonymous boolean,
  p_allow_edit boolean,
  p_release_summary boolean,
  p_retention_days integer,
  p_responsible_id uuid,
  p_deadline_at timestamptz
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if v_form.status = 'rascunho' then
    if v_actor is null
       or not (v_form.created_by = v_actor
               or v_form.responsible_id = v_actor
               or public.has_permission('forms.manage_all')) then
      raise exception 'Formularios: sem permissao para editar '
        'este rascunho.';
    end if;
    if coalesce(btrim(p_title), '') = '' then
      raise exception 'Formularios: formulario sem titulo.';
    end if;
    perform public.form_check_responsible(
      v_actor, coalesce(p_responsible_id, v_form.responsible_id));
    update public.form_surveys
       set title = btrim(p_title),
           description = nullif(btrim(coalesce(p_description, '')),
                                ''),
           questions = public.form_validate_questions(
             coalesce(p_questions, '[]'::jsonb)),
           anonymous = coalesce(p_anonymous, false),
           allow_edit = coalesce(p_allow_edit, false),
           release_summary = coalesce(p_release_summary, false),
           retention_days = p_retention_days,
           responsible_id = coalesce(p_responsible_id,
                                     v_form.responsible_id),
           deadline_at = p_deadline_at,
           updated_at = now()
     where id = p_form_id;
  elsif v_form.status = 'aberto' then
    if not public.form_can_command(p_form_id) then
      raise exception 'Formularios: formulario aberto so o '
        'responsavel ou o comando ajusta.';
    end if;
    update public.form_surveys
       set deadline_at = p_deadline_at,
           release_summary = coalesce(p_release_summary,
                                      v_form.release_summary),
           allow_edit = coalesce(p_allow_edit, v_form.allow_edit),
           updated_at = now()
     where id = p_form_id;
  elsif v_form.status = 'fechado' then
    -- Fechado so muda a liberacao do resumo, pelo criador,
    -- responsavel ou comando: liberar depois do fechamento e o
    -- desenho da revisao, sem reabrir para ajustar.
    if v_actor is null
       or not (v_form.created_by = v_actor
               or v_form.responsible_id = v_actor
               or public.has_permission('forms.manage_all')) then
      raise exception 'Formularios: sem permissao para liberar o '
        'resumo deste formulario.';
    end if;
    update public.form_surveys
       set release_summary = coalesce(p_release_summary,
                                      v_form.release_summary),
           updated_at = now()
     where id = p_form_id;
  else
    raise exception 'Formularios: formulario arquivado nao edita '
      'configuracao.';
  end if;
  perform public.form_log_event(
    p_form_id, v_actor, 'editado', v_form.title);
end;
$$;

-- Perguntas depois de abrir: pergunta nova entra como acrescimo;
-- pergunta com resposta nao e apagada, arquiva via archived=true;
-- trocar rotulo, tipo ou opcoes de pergunta respondida mantem a
-- antiga arquivada e cria versao nova com id e key novos, para a
-- resposta antiga nao mudar de sentido em silencio.
create or replace function public.form_save_questions(
  p_form_id uuid, p_questions jsonb
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_new jsonb;
  v_old_q jsonb;
  v_new_q jsonb;
  v_answered text[];
  v_out jsonb := '[]'::jsonb;
  v_splits text := '';
  v_version jsonb;
  v_suffix text;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if v_form.status = 'arquivado' then
    raise exception 'Formularios: formulario arquivado nao edita '
      'perguntas.';
  end if;
  if v_form.status = 'rascunho' then
    if v_actor is null
       or not (v_form.created_by = v_actor
               or v_form.responsible_id = v_actor
               or public.has_permission('forms.manage_all')) then
      raise exception 'Formularios: sem permissao para editar as '
        'perguntas deste rascunho.';
    end if;
    update public.form_surveys
       set questions = public.form_validate_questions(
             coalesce(p_questions, '[]'::jsonb)),
           updated_at = now()
     where id = p_form_id;
    perform public.form_log_event(
      p_form_id, v_actor, 'perguntas_editadas',
      'Rascunho: perguntas substituidas.');
    return;
  end if;
  if not public.form_can_command(p_form_id) then
    raise exception 'Formularios: pergunta de formulario aberto '
      'so o responsavel ou o comando edita.';
  end if;
  v_new := public.form_validate_questions(
    coalesce(p_questions, '[]'::jsonb));
  select coalesce(array_agg(distinct k), array[]::text[])
    into v_answered
    from public.form_responses r,
         lateral jsonb_object_keys(r.answers) as k
   where r.form_id = p_form_id;
  -- Remocao de pergunta respondida e recusada.
  for v_old_q in
    select value from jsonb_array_elements(v_form.questions)
  loop
    if (v_old_q ->> 'key') = any (v_answered)
       and not exists (
         select 1 from jsonb_array_elements(v_new) q
         where q ->> 'id' = v_old_q ->> 'id'
       ) then
      raise exception 'Formularios: pergunta com resposta nao e '
        'apagada; arquive a pergunta: %.', v_old_q ->> 'label';
    end if;
  end loop;
  for v_new_q in select value from jsonb_array_elements(v_new)
  loop
    select value into v_old_q
      from jsonb_array_elements(v_form.questions)
     where value ->> 'id' = v_new_q ->> 'id';
    if v_old_q is not null
       and (v_old_q ->> 'key') = any (v_answered)
       and (v_new_q ->> 'label' <> v_old_q ->> 'label'
            or v_new_q ->> 'type' <> v_old_q ->> 'type'
            or coalesce(v_new_q -> 'options', '[]'::jsonb) <>
               coalesce(v_old_q -> 'options', '[]'::jsonb)) then
      v_suffix := substr(replace(gen_random_uuid()::text, '-', ''),
                         1, 8);
      v_out := v_out || jsonb_set(v_old_q, '{archived}',
                                  'true'::jsonb);
      v_version := v_new_q
        || jsonb_build_object(
             'id', gen_random_uuid()::text,
             'key', (v_old_q ->> 'key') || '_' || v_suffix,
             'archived', false);
      v_out := v_out || v_version;
      v_splits := v_splits || ' Pergunta respondida ganhou versao '
        || 'nova: "' || (v_old_q ->> 'label') || '" arquivada, "'
        || (v_new_q ->> 'label') || '" no lugar.';
    else
      v_out := v_out || v_new_q;
    end if;
    v_old_q := null;
  end loop;
  update public.form_surveys
     set questions = public.form_validate_questions(v_out),
         updated_at = now()
   where id = p_form_id;
  perform public.form_log_event(
    p_form_id, v_actor, 'perguntas_editadas',
    'Formulario ' || v_form.status || ': '
    || jsonb_array_length(v_out) || ' pergunta(s).' || v_splits);
end;
$$;

-- ---------------------------------------------------------------------
-- 8. Publico: abrir, adicionar, fechar, reabrir, arquivar, duplicar
-- ---------------------------------------------------------------------
-- Conta oculta fora do publico, pessoa inativa fora, e sem
-- manage_all todo mundo dentro do escopo de quem comanda: e isso
-- que recusa equipe toda para gerente e lider. Responsavel
-- indicado sem cargo de criacao comanda dentro do escopo de quem
-- criou, porque a cerca atual so reconhece gerente e lider.

create or replace function public.form_check_audience(
  p_form_id uuid, p_actor uuid, p_audience uuid[]
)
returns uuid[]
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_form public.form_surveys%rowtype;
  v_members uuid[];
  v_member uuid;
begin
  select * into v_form from public.form_surveys where id = p_form_id;
  select coalesce(array_agg(distinct m), array[]::uuid[])
    into v_members
    from unnest(coalesce(p_audience, array[]::uuid[])) as m
   where m is not null;
  if coalesce(array_length(v_members, 1), 0) = 0 then
    raise exception 'Formularios: publico vazio.';
  end if;
  foreach v_member in array v_members
  loop
    if not exists (
      select 1 from public.profiles p
      where p.id = v_member and p.status = 'ativo'
    ) then
      raise exception 'Formularios: pessoa do publico nao esta '
        'ativa na equipe.';
    end if;
    if public.member_is_hidden(v_member) then
      raise exception 'Formularios: conta oculta nao entra no '
        'publico.';
    end if;
    if not public.has_permission('forms.manage_all')
       and not public.signature_shares_scope(p_actor, v_member)
       and not (p_actor = v_form.responsible_id
                and (public.signature_shares_scope(
                       v_form.created_by, v_member)
                     or public.ai_user_has_permission(
                          v_form.created_by,
                          'forms.manage_all'))) then
      raise exception 'Formularios: pessoa do publico fora do seu '
        'escopo.';
    end if;
  end loop;
  return v_members;
end;
$$;

revoke execute on function public.form_check_audience(
  uuid, uuid, uuid[])
  from public, anon, authenticated;

create or replace function public.form_open(
  p_form_id uuid, p_audience uuid[]
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_members uuid[];
  v_member uuid;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if not public.form_can_command(p_form_id) then
    raise exception 'Formularios: so o responsavel ou o comando '
      'abre o formulario.';
  end if;
  if v_form.status <> 'rascunho' then
    raise exception 'Formularios: so rascunho abre; formulario '
      'fechado reabre por form_reopen.';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(v_form.questions) q
    where q ->> 'type' not in ('secao', 'texto_apoio')
      and not coalesce((q ->> 'archived')::boolean, false)
  ) then
    raise exception 'Formularios: formulario sem pergunta para '
      'responder nao abre.';
  end if;
  if v_form.deadline_at is not null
     and v_form.deadline_at <= now() then
    raise exception 'Formularios: prazo ja vencido; ajuste o '
      'prazo antes de abrir.';
  end if;
  v_members := public.form_check_audience(p_form_id, v_actor, p_audience);
  insert into public.form_audience (form_id, member_id)
  select p_form_id, m from unnest(v_members) as m
  on conflict (form_id, member_id) do nothing;
  update public.form_surveys
     set status = 'aberto', closed_at = null, updated_at = now()
   where id = p_form_id;
  foreach v_member in array v_members
  loop
    perform public.form_notify(
      v_member, 'Novo formulário para responder',
      '"' || v_form.title || '" está aberto para a sua resposta.');
  end loop;
  perform public.form_log_event(
    p_form_id, v_actor, 'aberto',
    array_length(v_members, 1) || ' pessoa(s) no publico.');
end;
$$;

create or replace function public.form_add_audience(
  p_form_id uuid, p_audience uuid[], p_reason text
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_members uuid[];
  v_added uuid[];
  v_member uuid;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if not public.form_can_command(p_form_id) then
    raise exception 'Formularios: so o responsavel ou o comando '
      'adiciona publico.';
  end if;
  if v_form.status <> 'aberto' then
    raise exception 'Formularios: publico so entra com o '
      'formulario aberto.';
  end if;
  v_members := public.form_check_audience(p_form_id, v_actor, p_audience);
  with inserted as (
    insert into public.form_audience
      (form_id, member_id, added_reason)
    select p_form_id, m,
           nullif(btrim(coalesce(p_reason, '')), '')
      from unnest(v_members) as m
    on conflict (form_id, member_id) do nothing
    returning member_id
  )
  select coalesce(array_agg(member_id), array[]::uuid[])
    into v_added from inserted;
  foreach v_member in array v_added
  loop
    perform public.form_notify(
      v_member, 'Novo formulário para responder',
      '"' || v_form.title || '" está aberto para a sua resposta.');
  end loop;
  perform public.form_log_event(
    p_form_id, v_actor, 'publico_adicionado',
    coalesce(array_length(v_added, 1), 0) || ' pessoa(s) '
    || 'adicionada(s).'
    || case when coalesce(btrim(p_reason), '') <> ''
            then ' Motivo: ' || btrim(p_reason) else '' end);
end;
$$;

create or replace function public.form_close(p_form_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if not public.form_can_command(p_form_id) then
    raise exception 'Formularios: so o responsavel ou o comando '
      'fecha o formulario.';
  end if;
  if v_form.status <> 'aberto' then
    raise exception 'Formularios: so formulario aberto fecha.';
  end if;
  update public.form_surveys
     set status = 'fechado', closed_at = now(), updated_at = now()
   where id = p_form_id;
  perform public.form_log_event(
    p_form_id, v_actor, 'fechado', v_form.title);
end;
$$;

create or replace function public.form_reopen(
  p_form_id uuid, p_deadline_at timestamptz
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if not public.form_can_command(p_form_id) then
    raise exception 'Formularios: so o responsavel ou o comando '
      'reabre o formulario.';
  end if;
  if v_form.status <> 'fechado' then
    raise exception 'Formularios: so formulario fechado reabre.';
  end if;
  if p_deadline_at is not null and p_deadline_at <= now() then
    raise exception 'Formularios: prazo de reabertura ja vencido.';
  end if;
  update public.form_surveys
     set status = 'aberto', deadline_at = p_deadline_at,
         closed_at = null, updated_at = now()
   where id = p_form_id;
  perform public.form_log_event(
    p_form_id, v_actor, 'reaberto', v_form.title);
end;
$$;

-- Arquivar nao apaga resposta. Rascunho o criador arquiva; aberto
-- e fechado, o comando.
create or replace function public.form_archive(p_form_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if v_form.status = 'arquivado' then
    raise exception 'Formularios: formulario ja arquivado.';
  end if;
  if not (public.form_can_command(p_form_id)
          or (v_form.status = 'rascunho'
              and v_form.created_by = v_actor)) then
    raise exception 'Formularios: sem permissao para arquivar '
      'este formulario.';
  end if;
  update public.form_surveys
     set status = 'arquivado', updated_at = now()
   where id = p_form_id;
  perform public.form_log_event(
    p_form_id, v_actor, 'arquivado',
    v_form.title || ' (respostas preservadas).');
end;
$$;

create or replace function public.form_duplicate(p_form_id uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_id uuid;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if v_actor is null or not public.form_can_create()
     or not public.form_can_read_responses(p_form_id) then
    raise exception 'Formularios: sem permissao para duplicar '
      'este formulario.';
  end if;
  insert into public.form_surveys
    (title, description, questions, anonymous, allow_edit,
     release_summary, retention_days, responsible_id, created_by,
     template_id)
  values
    (v_form.title || ' (cópia)', v_form.description,
     v_form.questions, v_form.anonymous, v_form.allow_edit,
     v_form.release_summary, v_form.retention_days, v_actor,
     v_actor, v_form.template_id)
  returning id into v_id;
  perform public.form_log_event(
    v_id, v_actor, 'criado',
    'Duplicado de "' || v_form.title || '".');
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- 9. Responder: rascunho privado e envio
-- ---------------------------------------------------------------------
-- Uma resposta por pessoa. Editar so com allow_edit e dentro do
-- prazo. Anonima nunca edita: sem vinculo nao ha como saber qual
-- resposta e a da pessoa, e a tela declara isso antes do envio.

create or replace function public.form_check_can_answer(
  p_actor uuid, p_form public.form_surveys
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if p_actor is null then
    raise exception 'Formularios: sessao sem acesso ao sistema.';
  end if;
  if p_form.status <> 'aberto' then
    raise exception 'Formularios: formulario nao esta aberto '
      'para resposta.';
  end if;
  if p_form.deadline_at is not null
     and p_form.deadline_at <= now() then
    raise exception 'Formularios: prazo de resposta encerrado.';
  end if;
  if not public.form_is_audience(p_form.id, p_actor) then
    raise exception 'Formularios: voce nao esta no publico deste '
      'formulario.';
  end if;
end;
$$;

revoke execute on function public.form_check_can_answer(
  uuid, public.form_surveys) from public, anon, authenticated;

create or replace function public.form_save_draft(
  p_form_id uuid, p_answers jsonb
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  perform public.form_check_can_answer(v_actor, v_form);
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then
    raise exception 'Formularios: rascunho deve ser um objeto.';
  end if;
  insert into public.form_drafts (form_id, member_id, answers)
  values (p_form_id, v_actor, p_answers)
  on conflict (form_id, member_id) do update
    set answers = excluded.answers, updated_at = now();
end;
$$;

create or replace function public.form_submit(
  p_form_id uuid, p_answers jsonb
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_existing uuid;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  perform public.form_check_can_answer(v_actor, v_form);
  perform public.form_validate_answers(v_form.questions, p_answers);
  if v_form.anonymous then
    if exists (
      select 1 from public.form_response_marks m
      where m.form_id = p_form_id and m.member_id = v_actor
    ) then
      raise exception 'Formularios: resposta anonima ja enviada '
        'e nao pode ser editada, porque ela nao tem vinculo com '
        'voce.';
    end if;
    insert into public.form_responses (form_id, member_id, answers)
    values (p_form_id, null, p_answers);
    insert into public.form_response_marks (form_id, member_id)
    values (p_form_id, v_actor);
    perform public.form_log_event(
      p_form_id, null, 'resposta_recebida',
      'Resposta anonima recebida, sem vinculo com a pessoa.');
  else
    select id into v_existing from public.form_responses
     where form_id = p_form_id and member_id = v_actor;
    if v_existing is not null then
      if not v_form.allow_edit then
        raise exception 'Formularios: resposta ja enviada e este '
          'formulario nao permite editar.';
      end if;
      update public.form_responses
         set answers = p_answers, updated_at = now()
       where id = v_existing;
      update public.form_response_marks
         set responded_at = now()
       where form_id = p_form_id and member_id = v_actor;
      perform public.form_log_event(
        p_form_id, v_actor, 'resposta_editada', v_form.title);
    else
      insert into public.form_responses
        (form_id, member_id, answers)
      values (p_form_id, v_actor, p_answers);
      insert into public.form_response_marks (form_id, member_id)
      values (p_form_id, v_actor)
      on conflict (form_id, member_id) do update
        set responded_at = now();
      perform public.form_log_event(
        p_form_id, v_actor, 'resposta_recebida', v_form.title);
    end if;
  end if;
  delete from public.form_drafts
   where form_id = p_form_id and member_id = v_actor;
end;
$$;

-- ---------------------------------------------------------------------
-- 10. Lembrar faltantes e fechamento automatico no prazo
-- ---------------------------------------------------------------------
-- Lembrete manual travado uma vez por dia por pessoa faltante,
-- notificacao interna sem e-mail. O sweep e chamado pela tela ao
-- abrir o hub, no padrao das assinaturas.

create or replace function public.form_remind(p_form_id uuid)
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_today date := (now() at time zone 'America/Bahia')::date;
  v_targets uuid[];
  v_member uuid;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if not public.form_can_command(p_form_id) then
    raise exception 'Formularios: so o responsavel ou o comando '
      'lembra os faltantes.';
  end if;
  if v_form.status <> 'aberto' then
    raise exception 'Formularios: lembrete so com o formulario '
      'aberto.';
  end if;
  select coalesce(array_agg(a.member_id), array[]::uuid[])
    into v_targets
    from public.form_audience a
   where a.form_id = p_form_id
     and not exists (
       select 1 from public.form_response_marks m
       where m.form_id = a.form_id and m.member_id = a.member_id)
     and (a.last_reminded_on is null
          or a.last_reminded_on < v_today);
  foreach v_member in array v_targets
  loop
    perform public.form_notify(
      v_member, 'Formulário aguardando a sua resposta',
      '"' || v_form.title || '" ainda espera a sua resposta.');
  end loop;
  update public.form_audience
     set last_reminded_on = v_today
   where form_id = p_form_id and member_id = any (v_targets);
  if coalesce(array_length(v_targets, 1), 0) > 0 then
    perform public.form_log_event(
      p_form_id, v_actor, 'lembrete',
      array_length(v_targets, 1) || ' faltante(s) lembrado(s).');
  end if;
  return coalesce(array_length(v_targets, 1), 0);
end;
$$;

create or replace function public.form_sweep_deadlines()
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_closed integer;
begin
  if public.form_actor_id() is null then
    raise exception 'Formularios: sessao sem acesso ao sistema.';
  end if;
  with due as (
    update public.form_surveys
       set status = 'fechado', closed_at = now(),
           updated_at = now()
     where status = 'aberto'
       and deadline_at is not null and deadline_at <= now()
    returning id, title
  ), logged as (
    insert into public.form_events
      (form_id, actor_id, event_type, detail)
    select id, null, 'fechado_prazo',
           'Prazo encerrado: fechamento automatico.'
      from due
    returning form_id
  )
  select count(*) into v_closed from logged;
  return v_closed;
end;
$$;

-- ---------------------------------------------------------------------
-- 11. Resumo anonimo e exportacao registrada
-- ---------------------------------------------------------------------
-- Resumo anonimo so com 5 respostas ou mais, para criador,
-- responsavel e manage_all, ou para quem respondeu quando o
-- resumo foi liberado e o formulario ja fechou. Devolve so as
-- respostas, sem pessoa, sem horario e em ordem embaralhada.

create or replace function public.form_get_anonymous_responses(
  p_form_id uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_count integer;
  v_result jsonb;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if v_actor is null then
    raise exception 'Formularios: sessao sem acesso ao sistema.';
  end if;
  if not v_form.anonymous then
    raise exception 'Formularios: formulario identificado nao '
      'usa o resumo anonimo.';
  end if;
  if not (public.form_can_read_responses(p_form_id)
          or (v_form.release_summary
              and v_form.status = 'fechado'
              and public.form_is_audience(p_form_id, v_actor)
              and exists (
                select 1 from public.form_response_marks m
                where m.form_id = p_form_id
                  and m.member_id = v_actor))) then
    raise exception 'Formularios: sem permissao para o resumo '
      'anonimo deste formulario.';
  end if;
  select count(*) into v_count from public.form_responses
   where form_id = p_form_id;
  if v_count < 5 then
    raise exception 'Formularios: resumo anonimo so abre com 5 '
      'respostas ou mais; agora sao %.', v_count;
  end if;
  select coalesce(jsonb_agg(answers order by random()),
                  '[]'::jsonb)
    into v_result
    from public.form_responses
   where form_id = p_form_id;
  perform public.form_log_event(
    p_form_id, v_actor, 'resumo_anonimo_lido',
    v_count || ' resposta(s), sem vinculo com pessoa.');
  return v_result;
end;
$$;

-- Resumo liberado de formulario identificado: quem respondeu le
-- so as respostas, sem pessoa e sem horario, depois do fechamento
-- e com a liberacao do criador. Individual alheio nunca aparece.
create or replace function public.form_get_released_responses(
  p_form_id uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_count integer;
  v_result jsonb;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if v_actor is null then
    raise exception 'Formularios: sessao sem acesso ao sistema.';
  end if;
  if v_form.anonymous then
    raise exception 'Formularios: formulario anonimo usa o '
      'resumo anonimo, com minimo de 5 respostas.';
  end if;
  if not (public.form_can_read_responses(p_form_id)
          or (v_form.release_summary
              and v_form.status = 'fechado'
              and public.form_is_audience(p_form_id, v_actor)
              and exists (
                select 1 from public.form_response_marks m
                where m.form_id = p_form_id
                  and m.member_id = v_actor))) then
    raise exception 'Formularios: sem permissao para o resumo '
      'liberado deste formulario.';
  end if;
  select count(*) into v_count from public.form_responses
   where form_id = p_form_id;
  select coalesce(jsonb_agg(answers order by random()),
                  '[]'::jsonb)
    into v_result
    from public.form_responses
   where form_id = p_form_id;
  perform public.form_log_event(
    p_form_id, v_actor, 'resumo_liberado_lido',
    v_count || ' resposta(s), sem vinculo com pessoa.');
  return v_result;
end;
$$;

-- Exportar e registrado, sem conteudo no log. Criador, responsavel
-- e manage_all exportam o proprio formulario; forms.export tambem
-- libera. Anonima so exporta com o minimo do resumo.
create or replace function public.form_log_export(
  p_form_id uuid, p_kind text
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_count integer;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if v_actor is null
     or not (public.form_can_read_responses(p_form_id)
             or public.has_permission('forms.export')) then
    raise exception 'Formularios: sem permissao para exportar '
      'este formulario.';
  end if;
  if coalesce(btrim(p_kind), '') = ''
     or length(btrim(p_kind)) > 40 then
    raise exception 'Formularios: tipo de exportacao invalido.';
  end if;
  if v_form.anonymous then
    select count(*) into v_count from public.form_responses
     where form_id = p_form_id;
    if v_count < 5 then
      raise exception 'Formularios: exportacao anonima so com 5 '
        'respostas ou mais; agora sao %.', v_count;
    end if;
  end if;
  perform public.form_log_event(
    p_form_id, v_actor, 'exportacao', btrim(p_kind));
end;
$$;

-- ---------------------------------------------------------------------
-- 12. Grants das RPCs
-- ---------------------------------------------------------------------

revoke execute on function public.form_create_template(
  text, text, jsonb, boolean, boolean, boolean, integer)
  from public, anon;
revoke execute on function public.form_update_template(
  uuid, text, text, jsonb, boolean, boolean, boolean, integer)
  from public, anon;
revoke execute on function public.form_set_template_status(
  uuid, text) from public, anon;
revoke execute on function public.form_create(
  text, text, jsonb, boolean, boolean, boolean, integer, uuid,
  timestamptz, uuid) from public, anon;
revoke execute on function public.form_update(
  uuid, text, text, jsonb, boolean, boolean, boolean, integer,
  uuid, timestamptz) from public, anon;
revoke execute on function public.form_save_questions(uuid, jsonb)
  from public, anon;
revoke execute on function public.form_open(uuid, uuid[])
  from public, anon;
revoke execute on function public.form_add_audience(
  uuid, uuid[], text) from public, anon;
revoke execute on function public.form_close(uuid)
  from public, anon;
revoke execute on function public.form_reopen(uuid, timestamptz)
  from public, anon;
revoke execute on function public.form_archive(uuid)
  from public, anon;
revoke execute on function public.form_duplicate(uuid)
  from public, anon;
revoke execute on function public.form_save_draft(uuid, jsonb)
  from public, anon;
revoke execute on function public.form_submit(uuid, jsonb)
  from public, anon;
revoke execute on function public.form_remind(uuid)
  from public, anon;
revoke execute on function public.form_sweep_deadlines()
  from public, anon;
revoke execute on function public.form_get_released_responses(uuid)
  from public, anon;
revoke execute on function public.form_get_anonymous_responses(uuid)
  from public, anon;
revoke execute on function public.form_log_export(uuid, text)
  from public, anon;

grant execute on function public.form_create_template(
  text, text, jsonb, boolean, boolean, boolean, integer)
  to authenticated;
grant execute on function public.form_update_template(
  uuid, text, text, jsonb, boolean, boolean, boolean, integer)
  to authenticated;
grant execute on function public.form_set_template_status(
  uuid, text) to authenticated;
grant execute on function public.form_create(
  text, text, jsonb, boolean, boolean, boolean, integer, uuid,
  timestamptz, uuid) to authenticated;
grant execute on function public.form_update(
  uuid, text, text, jsonb, boolean, boolean, boolean, integer,
  uuid, timestamptz) to authenticated;
grant execute on function public.form_save_questions(uuid, jsonb)
  to authenticated;
grant execute on function public.form_open(uuid, uuid[])
  to authenticated;
grant execute on function public.form_add_audience(
  uuid, uuid[], text) to authenticated;
grant execute on function public.form_close(uuid) to authenticated;
grant execute on function public.form_reopen(uuid, timestamptz)
  to authenticated;
grant execute on function public.form_archive(uuid)
  to authenticated;
grant execute on function public.form_duplicate(uuid)
  to authenticated;
grant execute on function public.form_save_draft(uuid, jsonb)
  to authenticated;
grant execute on function public.form_submit(uuid, jsonb)
  to authenticated;
grant execute on function public.form_remind(uuid)
  to authenticated;
grant execute on function public.form_sweep_deadlines()
  to authenticated;
grant execute on function public.form_get_anonymous_responses(uuid)
  to authenticated;
grant execute on function public.form_get_released_responses(uuid)
  to authenticated;
grant execute on function public.form_log_export(uuid, text)
  to authenticated;

-- ---------------------------------------------------------------------
-- 13. Modelos de partida, em rascunho, sem dado inventado
-- ---------------------------------------------------------------------
-- Quatro modelos para revisar antes de ativar. Pesquisa de clima
-- nao entra: encosta no NAAB e pede decisao propria. Idempotente
-- pelo titulo com created_by null.

insert into public.form_templates
  (title, description, status, questions, anonymous, allow_edit,
   release_summary, created_by)
select 'Disponibilidade de horários',
       'Levantamento de dias e turnos em que a pessoa consegue '
       || 'participar das atividades da equipe.',
       'rascunho',
       public.form_validate_questions('[
         {"id":"q1","key":"dias","label":"Dias da semana em que você consegue participar","type":"caixas_selecao","required":true,"options":["Segunda","Terça","Quarta","Quinta","Sexta","Sábado","Domingo"]},
         {"id":"q2","key":"turnos","label":"Turnos em que você consegue participar","type":"caixas_selecao","required":true,"options":["Manhã","Tarde","Noite"]},
         {"id":"q3","key":"observacoes","label":"Observações sobre a sua disponibilidade","type":"texto_longo","required":false}
       ]'::jsonb),
       false, true, false, null
where not exists (
  select 1 from public.form_templates t
  where t.title = 'Disponibilidade de horários'
    and t.created_by is null);

insert into public.form_templates
  (title, description, status, questions, anonymous, allow_edit,
   release_summary, created_by)
select 'Tamanho de camisa e uniforme',
       'Levantamento de tamanhos para pedido de camisa e uniforme '
       || 'da equipe.',
       'rascunho',
       public.form_validate_questions('[
         {"id":"q1","key":"camisa","label":"Tamanho da camisa","type":"escolha_unica","required":true,"options":["PP","P","M","G","GG","XG"]},
         {"id":"q2","key":"observacoes","label":"Observações sobre tamanho ou modelagem","type":"texto_curto","required":false}
       ]'::jsonb),
       false, true, false, null
where not exists (
  select 1 from public.form_templates t
  where t.title = 'Tamanho de camisa e uniforme'
    and t.created_by is null);

insert into public.form_templates
  (title, description, status, questions, anonymous, allow_edit,
   release_summary, created_by)
select 'Avaliação de treinamento',
       'Avaliação anônima de um treinamento interno, para '
       || 'melhorar os próximos.',
       'rascunho',
       public.form_validate_questions('[
         {"id":"q1","key":"clareza","label":"O conteúdo foi apresentado com clareza","type":"escala","required":true,"scale_min":1,"scale_max":5,"scale_min_label":"Discordo totalmente","scale_max_label":"Concordo totalmente"},
         {"id":"q2","key":"aplicabilidade","label":"Consigo aplicar o que foi treinado","type":"escala","required":true,"scale_min":1,"scale_max":5,"scale_min_label":"Discordo totalmente","scale_max_label":"Concordo totalmente"},
         {"id":"q3","key":"pontos_fortes","label":"O que funcionou bem no treinamento","type":"texto_longo","required":false},
         {"id":"q4","key":"melhorias","label":"O que pode melhorar no próximo treinamento","type":"texto_longo","required":false}
       ]'::jsonb),
       true, false, false, null
where not exists (
  select 1 from public.form_templates t
  where t.title = 'Avaliação de treinamento'
    and t.created_by is null);

insert into public.form_templates
  (title, description, status, questions, anonymous, allow_edit,
   release_summary, created_by)
select 'Feedback de competição',
       'Feedback anônimo depois de uma competição, sobre o que '
       || 'funcionou e o que melhorar.',
       'rascunho',
       public.form_validate_questions('[
         {"id":"q1","key":"experiencia_geral","label":"Como foi a sua experiência geral na competição","type":"escala","required":true,"scale_min":1,"scale_max":5,"scale_min_label":"Muito ruim","scale_max_label":"Muito boa"},
         {"id":"q2","key":"o_que_funcionou","label":"O que funcionou bem","type":"texto_longo","required":false},
         {"id":"q3","key":"o_que_melhorar","label":"O que precisa melhorar para a próxima","type":"texto_longo","required":false},
         {"id":"q4","key":"participaria_de_novo","label":"Você participaria de novo","type":"sim_nao","required":false}
       ]'::jsonb),
       true, false, false, null
where not exists (
  select 1 from public.form_templates t
  where t.title = 'Feedback de competição'
    and t.created_by is null);
