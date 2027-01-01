-- Calangoverso: 0091, formularios onda M5, conferencia e
-- trabalho a duas maos (revisao REVISAO-FORMULARIOS-MELHORIAS,
-- decisao 5: resultado escolha do responsavel, padrao liberado
-- depois do fechamento).
--
-- Modo conferencia: gabarito e ponto por pergunta de escolha
-- unica, lista suspensa, caixas de selecao e texto curto, com
-- explicacao por pergunta. Resultado imediato, depois do
-- fechamento (padrao) ou liberado pelo responsavel. Resumo de
-- quem le respostas tem media e perguntas mais erradas, sem
-- nota oficial e sem ranking publico. Embaralhar opcoes so
-- dentro da conferencia, na exibicao de quem responde.
-- Banco de perguntas reutilizaveis do escopo, com gabarito,
-- para montar conferencia de treinamento sem redigitar.
-- Coeditor e leitor convidados dentro do escopo de quem criou,
-- com a mesma cerca de criacao: coeditor edita e le, leitor so
-- le, leitura e edicao registradas em evento. Selo tecnico
-- sozinho continua sem acesso nenhum.
--
-- Gabarito nunca vaza para quem responde antes da liberacao:
-- ele mora em form_quiz_keys, fora do jsonb das perguntas que
-- quem responde le, sem leitura direta de respondente nem de
-- leitor. A pontuacao e gravada pelo servidor no envio, em
-- form_quiz_scores, tambem sem leitura direta de quem
-- respondeu: o resultado sai so pela RPC form_quiz_my_result,
-- que confere a regra de liberacao antes de entregar ponto,
-- gabarito e explicacao. Editar ou desistir depois que o
-- resultado liberou e recusado, para ninguem refazer a
-- conferencia depois de ver o gabarito.
--
-- Combinacoes recusadas e declaradas: conferencia com resposta
-- anonima nao combina, porque resultado por pessoa e liberacao
-- posterior pedem vinculo com quem respondeu e a anonima nao
-- tem vinculo; conferencia com vaga por opcao nao combina,
-- porque conferencia confere entendimento, nao reserva lugar;
-- embaralhar fora da conferencia nao combina; resumo liberado
-- para quem respondeu com resultado manual nao combina, porque
-- a distribuicao abriria antes da liberacao do responsavel.
-- Pergunta com gabarito nao usa opcao do cadastro vivo nem
-- Outro livre, que nao tem resposta certa estavel. Caixas
-- pontuam pelo conjunto exato, sem ponto parcial. Texto curto
-- compara sem caixa, sem acento e com espaco aparado, aceitando
-- qualquer resposta aceita do gabarito.
--
-- Aditiva e idempotente: rodar duas vezes nao duplica nada.
-- Aplicar depois da 0090. SCHEMA_MIGRATION e a ultima migration
-- versionada no codigo, nao a versao medida no banco.

-- ---------------------------------------------------------------------
-- 1. Configuracao da conferencia no formulario e no modelo
-- ---------------------------------------------------------------------
-- So a configuracao publica mora aqui. Gabarito e explicacao
-- ficam na tabela propria da secao 2.

alter table public.form_surveys
  add column if not exists quiz_mode boolean not null default false;
alter table public.form_surveys
  add column if not exists quiz_release text not null
    default 'apos_fechamento';
alter table public.form_surveys
  add column if not exists quiz_shuffle_options boolean not null
    default false;
alter table public.form_surveys
  add column if not exists quiz_released_at timestamptz;
alter table public.form_templates
  add column if not exists quiz_mode boolean not null default false;
alter table public.form_templates
  add column if not exists quiz_release text not null
    default 'apos_fechamento';
alter table public.form_templates
  add column if not exists quiz_shuffle_options boolean not null
    default false;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'form_surveys_quiz_release_check'
       and conrelid = 'public.form_surveys'::regclass
  ) then
    alter table public.form_surveys
      add constraint form_surveys_quiz_release_check
      check (quiz_release in
        ('imediato', 'apos_fechamento', 'manual'));
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'form_templates_quiz_release_check'
       and conrelid = 'public.form_templates'::regclass
  ) then
    alter table public.form_templates
      add constraint form_templates_quiz_release_check
      check (quiz_release in
        ('imediato', 'apos_fechamento', 'manual'));
  end if;
  -- Conferencia nao combina com anonima, nem embaralhar fora
  -- dela, nem resumo liberado com resultado manual. A trava
  -- vale para qualquer caminho de escrita, nao so para a RPC
  -- de configurar.
  if not exists (
    select 1 from pg_constraint
     where conname = 'form_surveys_quiz_combo_check'
       and conrelid = 'public.form_surveys'::regclass
  ) then
    alter table public.form_surveys
      add constraint form_surveys_quiz_combo_check
      check (
        (not quiz_mode or not anonymous)
        and (not quiz_shuffle_options or quiz_mode)
        and (not quiz_mode or quiz_release <> 'manual'
             or not release_summary)
      );
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'form_templates_quiz_combo_check'
       and conrelid = 'public.form_templates'::regclass
  ) then
    alter table public.form_templates
      add constraint form_templates_quiz_combo_check
      check (
        (not quiz_mode or not anonymous)
        and (not quiz_shuffle_options or quiz_mode)
        and (not quiz_mode or quiz_release <> 'manual'
             or not release_summary)
      );
  end if;
end;
$$;

comment on column public.form_surveys.quiz_mode is
  'M5 (0091): modo conferencia. Gabarito fora das perguntas, em '
  'form_quiz_keys, sem leitura de quem responde.';
comment on column public.form_surveys.quiz_release is
  'M5 (0091): quando o resultado abre para quem respondeu: '
  'imediato, apos_fechamento (padrao) ou manual, liberado '
  'pelo responsavel.';
comment on column public.form_surveys.quiz_shuffle_options is
  'M5 (0091): embaralhar opcoes na exibicao, so na conferencia.';
comment on column public.form_surveys.quiz_released_at is
  'M5 (0091): quando o responsavel liberou o resultado no '
  'modo manual. Nulo e ainda nao liberado.';
comment on column public.form_templates.quiz_mode is
  'M5 (0091): modelo de conferencia. Repetir ou criar a partir '
  'dele copia configuracao e gabarito no servidor.';

-- ---------------------------------------------------------------------
-- 2. Tabelas: gabarito, colaboradores, banco e pontuacao
-- ---------------------------------------------------------------------

create table if not exists public.form_quiz_keys (
  id uuid primary key default gen_random_uuid(),
  form_id uuid references public.form_surveys (id)
    on delete cascade,
  template_id uuid references public.form_templates (id)
    on delete cascade,
  question_key text not null check (btrim(question_key) <> ''),
  -- Opcao certa em escolha e lista, conjunto certo em caixas,
  -- respostas aceitas em texto curto.
  answer jsonb not null,
  points numeric not null default 1
    check (points > 0 and points <= 1000),
  explanation text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((form_id is null) <> (template_id is null))
);
create unique index if not exists form_quiz_keys_form_question
  on public.form_quiz_keys (form_id, question_key)
  where form_id is not null;
create unique index if not exists form_quiz_keys_template_question
  on public.form_quiz_keys (template_id, question_key)
  where template_id is not null;

create table if not exists public.form_collaborators (
  form_id uuid not null
    references public.form_surveys (id) on delete cascade,
  member_id uuid not null references public.profiles (id)
    on delete cascade,
  role text not null check (role in ('coeditor', 'leitor')),
  invited_by uuid references public.profiles (id)
    on delete set null,
  created_at timestamptz not null default now(),
  primary key (form_id, member_id)
);
create index if not exists form_collaborators_member_idx
  on public.form_collaborators (member_id);

create table if not exists public.form_question_bank (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references public.profiles (id) on delete set null,
  question jsonb not null check (jsonb_typeof(question) = 'object'),
  -- Gabarito da pergunta do banco, quando ela e de conferencia.
  answer jsonb,
  points numeric not null default 1
    check (points > 0 and points <= 1000),
  explanation text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists form_question_bank_owner_idx
  on public.form_question_bank (owner_id, archived);

create table if not exists public.form_quiz_scores (
  form_id uuid not null
    references public.form_surveys (id) on delete cascade,
  response_id uuid not null
    references public.form_responses (id) on delete cascade,
  member_id uuid not null references public.profiles (id)
    on delete cascade,
  score numeric not null default 0,
  max_score numeric not null default 0,
  -- Por pergunta: acerto e ponto ganho. Sem resposta certa aqui.
  detail jsonb not null default '{}'::jsonb
    check (jsonb_typeof(detail) = 'object'),
  updated_at timestamptz not null default now(),
  primary key (response_id)
);
create index if not exists form_quiz_scores_form_idx
  on public.form_quiz_scores (form_id);

comment on table public.form_quiz_keys is
  'M5 (0091): gabarito e explicacao da conferencia, fora do '
  'jsonb das perguntas. Quem responde e o leitor nao leem '
  'direto; so quem edita, pela RPC que registra a leitura do '
  'colaborador, e quem respondeu depois da liberacao, pelo '
  'resultado.';
comment on table public.form_collaborators is
  'M5 (0091): coeditor e leitor convidados dentro do escopo '
  'de quem criou, com a mesma cerca de criacao. Leitura de '
  'resposta do colaborador sai por RPC registrada em evento, '
  'sem select direto; edicao tambem fica em evento.';
comment on table public.form_question_bank is
  'M5 (0091): banco de perguntas reutilizaveis do escopo, com '
  'gabarito quando de conferencia. Usar importa copia '
  'editavel, sem vinculo com o banco.';
comment on table public.form_quiz_scores is
  'M5 (0091): pontuacao gravada pelo servidor no envio da '
  'conferencia. Quem respondeu nao le direto: o resultado sai '
  'pela regra de liberacao. Sem nota oficial, sem ranking.';

-- ---------------------------------------------------------------------
-- 3. Funcoes de apoio: colaborador, leitura e edicao
-- ---------------------------------------------------------------------

-- Permissao de outra pessoa, para a cerca de criacao do convite:
-- coeditor e leitor tem a mesma cerca de quem cria.
create or replace function public.form_user_has_permission(
  p_user uuid, p_permission text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo' and exists (
      select 1
      from public.user_roles ur
      join public.role_permissions rp on rp.role_id = ur.role_id
      join public.permissions perm on perm.id = rp.permission_id
      where ur.user_id = p.id and perm.slug = p_permission
    )
    from public.profiles p
    where p.id = p_user
  ), false);
$$;

create or replace function public.form_is_collaborator(
  p_form_id uuid, p_user uuid, p_role text default null
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.form_collaborators c
    where c.form_id = p_form_id
      and c.member_id = p_user
      and (p_role is null or c.role = p_role)
  );
$$;

-- Le respostas direto por select: criador, responsavel ou
-- manage_all, como antes da M5. Colaborador nao entra aqui de
-- proposito: a leitura dele sai por RPC registrada em evento.
create or replace function public.form_can_read_responses_direct(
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

-- Le respostas de todo mundo e o resumo: quem lia antes, mais
-- coeditor e leitor convidados. E esta cerca que as RPCs de
-- cruzamento, funil, acao e exportacao ja usam.
create or replace function public.form_can_read_responses(
  p_form_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.form_can_read_responses_direct(p_form_id)
      or (public.form_actor_id() is not null
          and public.form_is_collaborator(p_form_id, auth.uid()));
$$;

-- Le o formulario: como antes, mais o colaborador convidado,
-- que precisa ver o formulario para trabalhar nele. Gabarito
-- continua fora daqui: leitor le a pergunta, nao a resposta
-- certa.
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
              or public.form_is_collaborator(f.id, auth.uid())
              or (f.status in ('aberto', 'fechado', 'arquivado')
                  and public.form_is_audience(f.id, auth.uid())))
     );
$$;

-- Edita perguntas e configuracao: criador, responsavel,
-- manage_all e coeditor. Leitor nao edita nada. Comandar
-- (abrir, fechar, lembrar, publico) continua do responsavel
-- ou de manage_all, sem colaborador.
create or replace function public.form_can_edit_form(p_form_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.form_can_read_responses_direct(p_form_id)
      or (public.form_actor_id() is not null
          and public.form_is_collaborator(
                p_form_id, auth.uid(), 'coeditor'));
$$;

revoke execute on function public.form_user_has_permission(uuid, text)
  from public, anon, authenticated;
revoke execute on function public.form_is_collaborator(uuid, uuid, text)
  from public, anon;
revoke execute on function public.form_can_read_responses_direct(uuid)
  from public, anon;
revoke execute on function public.form_can_edit_form(uuid)
  from public, anon;
grant execute on function public.form_is_collaborator(uuid, uuid, text)
  to authenticated;
grant execute on function public.form_can_read_responses_direct(uuid)
  to authenticated;
grant execute on function public.form_can_edit_form(uuid)
  to authenticated;

-- ---------------------------------------------------------------------
-- 4. RLS das tabelas novas e leitura direta de resposta
-- ---------------------------------------------------------------------

alter table public.form_quiz_keys enable row level security;
alter table public.form_collaborators enable row level security;
alter table public.form_question_bank enable row level security;
alter table public.form_quiz_scores enable row level security;

revoke all on public.form_quiz_keys from anon, authenticated;
revoke all on public.form_collaborators from anon, authenticated;
revoke all on public.form_question_bank from anon, authenticated;
revoke all on public.form_quiz_scores from anon, authenticated;
grant select on public.form_collaborators to authenticated;
grant select on public.form_question_bank to authenticated;
grant select on public.form_quiz_scores to authenticated;
-- form_quiz_keys sem grant de select: gabarito so sai por RPC
-- de quem edita ou pelo resultado liberado.

drop policy if exists form_collaborators_select
  on public.form_collaborators;
create policy form_collaborators_select
  on public.form_collaborators
  for select to authenticated
  using (member_id = auth.uid()
         or public.form_can_read_responses(form_id));

-- Banco do escopo: dona le tudo dela; quem cria e compartilha
-- escopo com a dona le o nao arquivado; manage_all le tudo.
-- Selo sozinho nao le, porque nao cria.
drop policy if exists form_question_bank_select
  on public.form_question_bank;
create policy form_question_bank_select
  on public.form_question_bank
  for select to authenticated
  using (public.form_actor_id() is not null
         and (owner_id = auth.uid()
              or public.has_permission('forms.manage_all')
              or (not archived
                  and public.form_can_create()
                  and owner_id is not null
                  and public.signature_shares_scope(
                        owner_id, auth.uid()))));

-- Pontuacao direto so para quem ja lia respostas sem ser
-- colaborador. Quem respondeu nao le a propria linha: o
-- resultado sai pela liberacao. Colaborador recebe pela RPC
-- registrada.
drop policy if exists form_quiz_scores_select
  on public.form_quiz_scores;
create policy form_quiz_scores_select
  on public.form_quiz_scores
  for select to authenticated
  using (public.form_can_read_responses_direct(form_id));

-- Resposta direta continua de quem lia antes. Colaborador le
-- pela RPC form_get_form_responses, registrada em evento: sem
-- isso, a leitura dele nao teria registro nenhum.
drop policy if exists form_responses_select on public.form_responses;
create policy form_responses_select
  on public.form_responses
  for select to authenticated
  using (member_id is not null
         and (member_id = auth.uid()
              or public.form_can_read_responses_direct(form_id)));

-- ---------------------------------------------------------------------
-- 5. Gabarito: validacao, acerto e pontuacao no servidor
-- ---------------------------------------------------------------------

-- Texto curto sem caixa, sem acento e com espaco aparado. A
-- mesma normalizacao da tela.
create or replace function public.form_quiz_normalize_text(
  p_text text
)
returns text
language sql
immutable
security definer
set search_path = public
as $$
  select btrim(regexp_replace(
    lower(translate(coalesce(p_text, ''),
      'áàâãäéèêëíìîïóòôõöúùûüçñ'
      || 'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
      'aaaaaeeeeiiiiooooouuuucn'
      || 'AAAAAEEEEIIIIOOOOOUUUUCN')),
    '\s+', ' ', 'g'));
$$;

-- Gabarito valido para as perguntas: tipo de conferencia,
-- opcoes digitadas, sem Outro, resposta certa dentro das
-- opcoes. Pergunta sem gabarito nao pontua e pode existir
-- como apoio.
create or replace function public.form_quiz_validate_keys(
  p_questions jsonb, p_keys jsonb
)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_key jsonb;
  v_q jsonb;
  v_seen text[] := array[]::text[];
  v_options text[];
  v_answer text[];
begin
  if jsonb_typeof(coalesce(p_keys, '[]'::jsonb)) <> 'array' then
    raise exception 'Formularios: gabarito precisa ser lista.';
  end if;
  for v_key in
    select value from jsonb_array_elements(
      coalesce(p_keys, '[]'::jsonb))
  loop
    select value into v_q
      from jsonb_array_elements(
             coalesce(p_questions, '[]'::jsonb)) q
     where q ->> 'key' = v_key ->> 'question_key';
    if v_q is null
       or coalesce((v_q ->> 'archived')::boolean, false) then
      raise exception 'Formularios: gabarito aponta para '
        'pergunta que nao esta ativa neste formulario.';
    end if;
    if (v_key ->> 'question_key') = any (v_seen) then
      raise exception 'Formularios: a pergunta "%" tem '
        'gabarito repetido.', v_q ->> 'label';
    end if;
    v_seen := v_seen || (v_key ->> 'question_key');
    if (v_q ->> 'type') not in ('escolha_unica', 'lista_suspensa',
                                'caixas_selecao', 'texto_curto') then
      raise exception 'Formularios: a pergunta "%" nao aceita '
        'gabarito: conferencia pontua escolha unica, lista '
        'suspensa, caixas de selecao e texto curto.',
        v_q ->> 'label';
    end if;
    if coalesce(v_q ->> 'dynamic_source', '') <> '' then
      raise exception 'Formularios: a pergunta "%" usa opcoes '
        'do cadastro vivo, que muda com o cadastro. Gabarito '
        'pede opcoes digitadas e estaveis.', v_q ->> 'label';
    end if;
    if coalesce((v_q ->> 'allow_other')::boolean, false) then
      raise exception 'Formularios: a pergunta "%" tem Outro '
        'com texto livre, que nao tem resposta certa '
        'conferivel. Desligue o Outro ou tire o gabarito dela.',
        v_q ->> 'label';
    end if;
    if coalesce((v_key ->> 'points')::numeric, 0) <= 0
       or coalesce((v_key ->> 'points')::numeric, 0) > 1000 then
      raise exception 'Formularios: o ponto da pergunta "%" '
        'precisa ser maior que zero.', v_q ->> 'label';
    end if;
    if length(coalesce(v_key ->> 'explanation', '')) > 2000 then
      raise exception 'Formularios: a explicacao da pergunta '
        '"%" passou de 2000 caracteres.', v_q ->> 'label';
    end if;
    v_options := public.form_option_values(v_q -> 'options');
    if (v_q ->> 'type') = 'texto_curto' then
      select coalesce(array_agg(btrim(item)), array[]::text[])
        into v_answer
        from jsonb_array_elements_text(
               case when jsonb_typeof(v_key -> 'answer') = 'array'
                    then v_key -> 'answer'
                    else jsonb_build_array(v_key ->> 'answer')
               end) item
       where btrim(item) <> '';
      if coalesce(array_length(v_answer, 1), 0) = 0 then
        raise exception 'Formularios: a pergunta "%" precisa '
          'de pelo menos uma resposta aceita no gabarito.',
          v_q ->> 'label';
      end if;
    elsif (v_q ->> 'type') = 'caixas_selecao' then
      select coalesce(array_agg(item), array[]::text[])
        into v_answer
        from jsonb_array_elements_text(
               case when jsonb_typeof(v_key -> 'answer') = 'array'
                    then v_key -> 'answer'
                    else jsonb_build_array(v_key ->> 'answer')
               end) item;
      if coalesce(array_length(v_answer, 1), 0) = 0
         or exists (
           select 1 from unnest(v_answer) item
            where not (item = any (v_options)))
         or (select count(*) from unnest(v_answer))
            <> (select count(distinct item)
                  from unnest(v_answer) item) then
        raise exception 'Formularios: o gabarito da pergunta '
          '"%" precisa marcar pelo menos uma opcao existente, '
          'sem repetir.', v_q ->> 'label';
      end if;
    else
      if jsonb_typeof(v_key -> 'answer') <> 'string'
         or not ((v_key ->> 'answer') = any (v_options)) then
        raise exception 'Formularios: o gabarito da pergunta '
          '"%" precisa ser uma das opcoes dela.',
          v_q ->> 'label';
      end if;
    end if;
    v_q := null;
  end loop;
end;
$$;

-- Acerto de uma resposta contra o gabarito. Caixas pelo
-- conjunto exato, sem ponto parcial. Texto curto por qualquer
-- resposta aceita normalizada.
create or replace function public.form_quiz_answer_correct(
  p_question jsonb, p_answer jsonb, p_value jsonb
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_correct text[];
  v_picked text[];
begin
  if (p_question ->> 'type') = 'texto_curto' then
    if jsonb_typeof(p_value) <> 'string'
       or btrim(p_value #>> '{}') = '' then
      return false;
    end if;
    return exists (
      select 1
        from jsonb_array_elements_text(
               case when jsonb_typeof(p_answer) = 'array'
                    then p_answer
                    else jsonb_build_array(p_answer #>> '{}')
               end) item
       where public.form_quiz_normalize_text(item)
             = public.form_quiz_normalize_text(p_value #>> '{}')
    );
  end if;
  if (p_question ->> 'type') = 'caixas_selecao' then
    if jsonb_typeof(p_value) <> 'array' then
      return false;
    end if;
    select coalesce(array_agg(item order by item),
                    array[]::text[])
      into v_correct
      from jsonb_array_elements_text(
             case when jsonb_typeof(p_answer) = 'array'
                  then p_answer
                  else jsonb_build_array(p_answer #>> '{}')
             end) item;
    select coalesce(array_agg(distinct item order by item),
                    array[]::text[])
      into v_picked
      from jsonb_array_elements_text(p_value) item;
    return v_picked = v_correct;
  end if;
  return jsonb_typeof(p_value) = 'string'
     and (p_value #>> '{}') = (p_answer #>> '{}');
end;
$$;

-- Pontua uma resposta gravada: so pergunta com gabarito no
-- caminho percorrido conta, no ponto e no maximo.
create or replace function public.form_quiz_score_response(
  p_response_id uuid
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_response public.form_responses%rowtype;
  v_form public.form_surveys%rowtype;
  v_path text[];
  v_key record;
  v_q jsonb;
  v_correct boolean;
  v_score numeric := 0;
  v_max numeric := 0;
  v_detail jsonb := '{}'::jsonb;
begin
  select * into v_response from public.form_responses
   where id = p_response_id;
  if not found or v_response.member_id is null then
    return;
  end if;
  select * into v_form from public.form_surveys
   where id = v_response.form_id;
  if not found or not v_form.quiz_mode then
    delete from public.form_quiz_scores
     where response_id = p_response_id;
    return;
  end if;
  v_path := public.form_path_keys(v_form.questions,
                                  v_response.answers);
  for v_key in
    select * from public.form_quiz_keys
     where form_id = v_form.id
  loop
    select value into v_q
      from jsonb_array_elements(v_form.questions) q
     where q ->> 'key' = v_key.question_key;
    if v_q is null
       or coalesce((v_q ->> 'archived')::boolean, false)
       or not (v_key.question_key = any (v_path)) then
      continue;
    end if;
    v_correct := public.form_quiz_answer_correct(
      v_q, v_key.answer,
      v_response.answers -> v_key.question_key);
    v_max := v_max + v_key.points;
    if v_correct then
      v_score := v_score + v_key.points;
    end if;
    v_detail := v_detail || jsonb_build_object(
      v_key.question_key,
      jsonb_build_object(
        'correct', v_correct,
        'points', case when v_correct then v_key.points
                       else 0 end));
    v_q := null;
  end loop;
  insert into public.form_quiz_scores
    (form_id, response_id, member_id, score, max_score, detail,
     updated_at)
  values
    (v_form.id, v_response.id, v_response.member_id, v_score,
     v_max, v_detail, now())
  on conflict (response_id) do update
    set score = excluded.score,
        max_score = excluded.max_score,
        detail = excluded.detail,
        updated_at = now();
end;
$$;

create or replace function public.form_quiz_recompute(
  p_form_id uuid
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  for v_id in
    select id from public.form_responses where form_id = p_form_id
  loop
    perform public.form_quiz_score_response(v_id);
  end loop;
end;
$$;

-- Resultado liberado para quem respondeu, pela regra do
-- formulario. E esta funcao que segura gabarito e explicacao
-- antes da hora, nao a tela.
create or replace function public.form_quiz_is_released(
  p_form_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select f.quiz_mode and (
      f.quiz_release = 'imediato'
      or (f.quiz_release = 'manual'
          and f.quiz_released_at is not null)
      or (f.quiz_release = 'apos_fechamento'
          and f.status in ('fechado', 'arquivado'))
    )
    from public.form_surveys f
    where f.id = p_form_id
  ), false);
$$;

revoke execute on function public.form_quiz_normalize_text(text)
  from public, anon, authenticated;
revoke execute on function public.form_quiz_validate_keys(jsonb, jsonb)
  from public, anon, authenticated;
revoke execute on function public.form_quiz_answer_correct(
  jsonb, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.form_quiz_score_response(uuid)
  from public, anon, authenticated;
revoke execute on function public.form_quiz_recompute(uuid)
  from public, anon, authenticated;
revoke execute on function public.form_quiz_is_released(uuid)
  from public, anon;
grant execute on function public.form_quiz_is_released(uuid)
  to authenticated;

-- ---------------------------------------------------------------------
-- 6. Triggers: pontuar no envio, travar depois da liberacao,
--    abrir so com gabarito e copiar do modelo
-- ---------------------------------------------------------------------

-- Conferencia com vaga recusada em qualquer escrita das
-- perguntas, nao so na RPC de configurar. Abrir conferencia
-- sem gabarito tambem nao: abriria pergunta sem conferir nada.
create or replace function public.form_quiz_guard_survey()
returns trigger
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if new.quiz_mode and exists (
    select 1 from jsonb_array_elements(new.questions) q
     where not coalesce((q ->> 'archived')::boolean, false)
       and jsonb_typeof(q -> 'slot_limits') = 'object'
       and q -> 'slot_limits' <> '{}'::jsonb
  ) then
    raise exception 'Formularios: conferencia nao combina com '
      'vaga por opcao: a conferencia confere entendimento, nao '
      'reserva lugar. Tire o limite de vagas ou desligue a '
      'conferencia.';
  end if;
  if tg_op = 'UPDATE'
     and old.status = 'rascunho' and new.status = 'aberto'
     and new.quiz_mode
     and not exists (
       select 1 from public.form_quiz_keys k
        where k.form_id = new.id
     ) then
    raise exception 'Formularios: conferencia abre so com '
      'gabarito gravado em pelo menos uma pergunta. Configure '
      'o gabarito antes de abrir.';
  end if;
  return new;
end;
$$;

drop trigger if exists form_quiz_guard_survey
  on public.form_surveys;
create trigger form_quiz_guard_survey
  before insert or update of questions, quiz_mode, status
  on public.form_surveys
  for each row execute function public.form_quiz_guard_survey();

create or replace function public.form_quiz_guard_template()
returns trigger
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if new.quiz_mode and exists (
    select 1 from jsonb_array_elements(new.questions) q
     where not coalesce((q ->> 'archived')::boolean, false)
       and jsonb_typeof(q -> 'slot_limits') = 'object'
       and q -> 'slot_limits' <> '{}'::jsonb
  ) then
    raise exception 'Formularios: conferencia nao combina com '
      'vaga por opcao: a conferencia confere entendimento, nao '
      'reserva lugar. Tire o limite de vagas ou desligue a '
      'conferencia.';
  end if;
  return new;
end;
$$;

drop trigger if exists form_quiz_guard_template
  on public.form_templates;
create trigger form_quiz_guard_template
  before insert or update of questions, quiz_mode
  on public.form_templates
  for each row execute function public.form_quiz_guard_template();

-- Criar a partir de modelo de conferencia copia configuracao e
-- gabarito no servidor, na mesma transacao do insert: repetir
-- do modelo e criar a partir dele nascem conferindo, sem o
-- gabarito passar pela tela de quem responde. So copia chave
-- de pergunta que existe no formulario novo; sem nenhuma chave
-- copiada, nao liga a conferencia.
create or replace function public.form_quiz_copy_from_template()
returns trigger
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_template public.form_templates%rowtype;
  v_copied integer;
begin
  if new.template_id is null or new.quiz_mode then
    return new;
  end if;
  select * into v_template from public.form_templates
   where id = new.template_id;
  if not found or not v_template.quiz_mode then
    return new;
  end if;
  insert into public.form_quiz_keys
    (form_id, question_key, answer, points, explanation)
  select new.id, k.question_key, k.answer, k.points,
         k.explanation
    from public.form_quiz_keys k
   where k.template_id = v_template.id
     and exists (
       select 1 from jsonb_array_elements(new.questions) q
        where q ->> 'key' = k.question_key
          and not coalesce((q ->> 'archived')::boolean, false));
  get diagnostics v_copied = row_count;
  if v_copied > 0 then
    update public.form_surveys
       set quiz_mode = true,
           quiz_release = v_template.quiz_release,
           quiz_shuffle_options = v_template.quiz_shuffle_options,
           updated_at = now()
     where id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists form_quiz_copy_from_template
  on public.form_surveys;
create trigger form_quiz_copy_from_template
  after insert on public.form_surveys
  for each row execute function public.form_quiz_copy_from_template();

-- Pontuacao gravada pelo servidor em todo envio e edicao de
-- resposta da conferencia. Resposta anonima nao pontua: nao
-- combina com conferencia e nao tem vinculo.
create or replace function public.form_quiz_score_trigger()
returns trigger
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  perform public.form_quiz_score_response(new.id);
  return new;
end;
$$;

drop trigger if exists form_quiz_score_trigger
  on public.form_responses;
create trigger form_quiz_score_trigger
  after insert or update of answers on public.form_responses
  for each row execute function public.form_quiz_score_trigger();

-- Depois que o resultado liberou, quem respondeu nao edita nem
-- desiste para refazer: ja viu gabarito e explicacao. A trava
-- e so da propria pessoa; limpeza de quem comanda nao passa
-- por aqui como respondente.
create or replace function public.form_quiz_lock_trigger()
returns trigger
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_form_id uuid := coalesce(old.form_id, new.form_id);
  v_member uuid := coalesce(old.member_id, new.member_id);
begin
  if v_member is not null
     and auth.uid() = v_member
     and public.form_quiz_is_released(v_form_id) then
    raise exception 'Formularios: o resultado desta '
      'conferencia ja foi liberado, entao a resposta nao edita '
      'nem desiste: o gabarito ja foi mostrado.';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists form_quiz_lock_update
  on public.form_responses;
create trigger form_quiz_lock_update
  before update of answers on public.form_responses
  for each row execute function public.form_quiz_lock_trigger();
drop trigger if exists form_quiz_lock_delete
  on public.form_responses;
create trigger form_quiz_lock_delete
  before delete on public.form_responses
  for each row execute function public.form_quiz_lock_trigger();

revoke execute on function public.form_quiz_guard_survey()
  from public, anon, authenticated;
revoke execute on function public.form_quiz_guard_template()
  from public, anon, authenticated;
revoke execute on function public.form_quiz_copy_from_template()
  from public, anon, authenticated;
revoke execute on function public.form_quiz_score_trigger()
  from public, anon, authenticated;
revoke execute on function public.form_quiz_lock_trigger()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 7. RPCs da conferencia
-- ---------------------------------------------------------------------

-- Configurar a conferencia do formulario: liga, desliga, troca
-- a regra de liberacao e grava o gabarito inteiro, validado
-- contra as perguntas atuais. Quem edita e criador,
-- responsavel, manage_all ou coeditor; leitor nao configura.
-- Desligar guarda o gabarito para religar sem redigitar, mas
-- embaralhar desliga junto e o resumo da conferencia sai da
-- tela. Mudar gabarito com resposta gravada repontua todo
-- mundo na mesma transacao, declarado no evento.
create or replace function public.form_quiz_configure(
  p_form_id uuid,
  p_quiz_mode boolean,
  p_quiz_release text,
  p_quiz_shuffle_options boolean,
  p_keys jsonb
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
  v_release text := coalesce(p_quiz_release, 'apos_fechamento');
  v_key jsonb;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if v_actor is null or not public.form_can_edit_form(p_form_id) then
    raise exception 'Formularios: sem permissao para configurar '
      'a conferencia deste formulario.';
  end if;
  if v_form.status = 'arquivado' then
    raise exception 'Formularios: formulario arquivado nao '
      'configura conferencia.';
  end if;
  if v_release not in ('imediato', 'apos_fechamento', 'manual') then
    raise exception 'Formularios: regra de liberacao do '
      'resultado desconhecida.';
  end if;
  if coalesce(p_quiz_mode, false) then
    if v_form.anonymous then
      raise exception 'Formularios: conferencia nao combina com '
        'resposta anonima: o resultado de cada pessoa e a '
        'liberacao depois do fechamento pedem vinculo com quem '
        'respondeu. Desligue o anonimato ou a conferencia.';
    end if;
    if v_release = 'manual' and v_form.release_summary then
      raise exception 'Formularios: resumo liberado para quem '
        'respondeu nao combina com resultado liberado pelo '
        'responsavel: a distribuicao abriria antes da '
        'liberacao. Desligue o resumo ou troque a regra.';
    end if;
    if coalesce(jsonb_array_length(
         coalesce(p_keys, '[]'::jsonb)), 0) = 0 then
      raise exception 'Formularios: conferencia pede gabarito '
        'em pelo menos uma pergunta.';
    end if;
    perform public.form_quiz_validate_keys(
      v_form.questions, coalesce(p_keys, '[]'::jsonb));
    delete from public.form_quiz_keys where form_id = p_form_id;
    for v_key in
      select value from jsonb_array_elements(p_keys)
    loop
      insert into public.form_quiz_keys
        (form_id, question_key, answer, points, explanation)
      values
        (p_form_id, v_key ->> 'question_key', v_key -> 'answer',
         (v_key ->> 'points')::numeric,
         nullif(btrim(coalesce(v_key ->> 'explanation', '')), ''));
    end loop;
  end if;
  update public.form_surveys
     set quiz_mode = coalesce(p_quiz_mode, false),
         quiz_release = v_release,
         quiz_shuffle_options = coalesce(p_quiz_mode, false)
           and coalesce(p_quiz_shuffle_options, false),
         updated_at = now()
   where id = p_form_id;
  if coalesce(p_quiz_mode, false) then
    perform public.form_quiz_recompute(p_form_id);
  end if;
  perform public.form_log_event(
    p_form_id, v_actor, 'conferencia_configurada',
    case when coalesce(p_quiz_mode, false)
      then 'Conferencia ligada, resultado ' || v_release
           || ', gabarito em '
           || jsonb_array_length(coalesce(p_keys, '[]'::jsonb))
           || ' pergunta(s).'
      else 'Conferencia desligada. Gabarito guardado para '
           || 'religar sem redigitar.'
    end);
end;
$$;

create or replace function public.form_template_quiz_configure(
  p_template_id uuid,
  p_quiz_mode boolean,
  p_quiz_release text,
  p_quiz_shuffle_options boolean,
  p_keys jsonb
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
  v_release text := coalesce(p_quiz_release, 'apos_fechamento');
  v_key jsonb;
begin
  select * into v_template from public.form_templates
   where id = p_template_id for update;
  if not found then
    raise exception 'Formularios: modelo nao encontrado.';
  end if;
  if v_actor is null
     or not (v_template.created_by = v_actor
             or public.has_permission('forms.manage_all')) then
    raise exception 'Formularios: sem permissao para configurar '
      'a conferencia deste modelo.';
  end if;
  if v_template.status = 'arquivado' then
    raise exception 'Formularios: modelo arquivado nao '
      'configura conferencia; volte para rascunho antes.';
  end if;
  if v_release not in ('imediato', 'apos_fechamento', 'manual') then
    raise exception 'Formularios: regra de liberacao do '
      'resultado desconhecida.';
  end if;
  if coalesce(p_quiz_mode, false) then
    if v_template.anonymous then
      raise exception 'Formularios: conferencia nao combina com '
        'resposta anonima: o resultado de cada pessoa e a '
        'liberacao depois do fechamento pedem vinculo com quem '
        'respondeu. Desligue o anonimato ou a conferencia.';
    end if;
    if v_release = 'manual' and v_template.release_summary then
      raise exception 'Formularios: resumo liberado para quem '
        'respondeu nao combina com resultado liberado pelo '
        'responsavel. Desligue o resumo ou troque a regra.';
    end if;
    if coalesce(jsonb_array_length(
         coalesce(p_keys, '[]'::jsonb)), 0) = 0 then
      raise exception 'Formularios: conferencia pede gabarito '
        'em pelo menos uma pergunta.';
    end if;
    perform public.form_quiz_validate_keys(
      v_template.questions, coalesce(p_keys, '[]'::jsonb));
    delete from public.form_quiz_keys
     where template_id = p_template_id;
    for v_key in
      select value from jsonb_array_elements(p_keys)
    loop
      insert into public.form_quiz_keys
        (template_id, question_key, answer, points, explanation)
      values
        (p_template_id, v_key ->> 'question_key',
         v_key -> 'answer', (v_key ->> 'points')::numeric,
         nullif(btrim(coalesce(v_key ->> 'explanation', '')), ''));
    end loop;
  end if;
  update public.form_templates
     set quiz_mode = coalesce(p_quiz_mode, false),
         quiz_release = v_release,
         quiz_shuffle_options = coalesce(p_quiz_mode, false)
           and coalesce(p_quiz_shuffle_options, false),
         updated_at = now()
   where id = p_template_id;
  perform public.form_log_event(
    null, v_actor, 'modelo_conferencia_configurada',
    v_template.title);
end;
$$;

-- Gabarito para o editor: so quem edita. Leitura do coeditor
-- fica registrada em evento, como toda leitura de colaborador.
-- Leitor e respondente nao passam daqui.
create or replace function public.form_quiz_get_keys(
  p_form_id uuid default null,
  p_template_id uuid default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_template public.form_templates%rowtype;
begin
  if (p_form_id is null) = (p_template_id is null) then
    raise exception 'Formularios: informe o formulario ou o '
      'modelo do gabarito, um dos dois.';
  end if;
  if p_form_id is not null then
    if v_actor is null
       or not public.form_can_edit_form(p_form_id) then
      raise exception 'Formularios: gabarito so para quem edita '
        'o formulario.';
    end if;
    if public.form_is_collaborator(p_form_id, v_actor)
       and not public.form_can_read_responses_direct(p_form_id) then
      perform public.form_log_event(
        p_form_id, v_actor, 'leitura_colaborador',
        'Coeditor leu o gabarito no editor.');
    end if;
    return coalesce((
      select jsonb_agg(jsonb_build_object(
               'form_id', k.form_id,
               'template_id', k.template_id,
               'question_key', k.question_key,
               'answer', k.answer,
               'points', k.points,
               'explanation', coalesce(k.explanation, ''))
             order by k.question_key)
        from public.form_quiz_keys k
       where k.form_id = p_form_id
    ), '[]'::jsonb);
  end if;
  select * into v_template from public.form_templates
   where id = p_template_id;
  if not found then
    raise exception 'Formularios: modelo nao encontrado.';
  end if;
  if v_actor is null
     or not (v_template.created_by = v_actor
             or public.has_permission('forms.manage_all')) then
    raise exception 'Formularios: gabarito do modelo so para '
      'quem criou o modelo ou para o comando.';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'form_id', k.form_id,
             'template_id', k.template_id,
             'question_key', k.question_key,
             'answer', k.answer,
             'points', k.points,
             'explanation', coalesce(k.explanation, ''))
           order by k.question_key)
      from public.form_quiz_keys k
     where k.template_id = p_template_id
  ), '[]'::jsonb);
end;
$$;

-- Liberar o resultado no modo manual: ato de quem comanda,
-- com aviso interno para quem ja respondeu.
create or replace function public.form_quiz_release_result(
  p_form_id uuid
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
  v_member uuid;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if v_actor is null or not public.form_can_command(p_form_id) then
    raise exception 'Formularios: liberar o resultado da '
      'conferencia e de quem comanda o formulario.';
  end if;
  if not v_form.quiz_mode then
    raise exception 'Formularios: este formulario nao esta em '
      'modo conferencia.';
  end if;
  if v_form.quiz_release <> 'manual' then
    raise exception 'Formularios: o resultado desta '
      'conferencia nao e de liberacao manual.';
  end if;
  if v_form.quiz_released_at is not null then
    raise exception 'Formularios: o resultado ja foi liberado '
      'em %.', to_char(v_form.quiz_released_at,
                       'DD/MM/YYYY HH24:MI');
  end if;
  update public.form_surveys
     set quiz_released_at = now(), updated_at = now()
   where id = p_form_id;
  for v_member in
    select member_id from public.form_response_marks
     where form_id = p_form_id
  loop
    perform public.form_notify(
      v_member, 'Resultado da conferência liberado',
      '"' || v_form.title || '": o resultado da conferência '
      || 'foi liberado pelo responsável.');
  end loop;
  perform public.form_log_event(
    p_form_id, v_actor, 'conferencia_resultado_liberado',
    v_form.title);
end;
$$;

-- Meu resultado: antes da liberacao devolve so a regra, sem
-- ponto, sem gabarito e sem explicacao. Depois, ponto, acerto
-- por pergunta, resposta certa e explicacao, so da propria
-- pessoa. Sem media da turma aqui e sem ranking em lugar
-- nenhum.
create or replace function public.form_quiz_my_result(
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
  v_response public.form_responses%rowtype;
  v_score public.form_quiz_scores%rowtype;
  v_questions jsonb;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if v_actor is null then
    raise exception 'Formularios: sessao sem acesso ao sistema.';
  end if;
  if not v_form.quiz_mode then
    raise exception 'Formularios: este formulario nao esta em '
      'modo conferencia.';
  end if;
  select * into v_response from public.form_responses
   where form_id = p_form_id and member_id = v_actor;
  if not found then
    raise exception 'Formularios: voce ainda nao respondeu esta '
      'conferencia.';
  end if;
  if not public.form_quiz_is_released(p_form_id) then
    return jsonb_build_object(
      'released', false,
      'release', v_form.quiz_release,
      'status', v_form.status);
  end if;
  select * into v_score from public.form_quiz_scores
   where response_id = v_response.id;
  if not found then
    perform public.form_quiz_score_response(v_response.id);
    select * into v_score from public.form_quiz_scores
     where response_id = v_response.id;
  end if;
  select coalesce(jsonb_agg(item order by ord), '[]'::jsonb)
    into v_questions
    from (
      select q.ord,
             jsonb_build_object(
               'question_key', k.question_key,
               'label', q.value ->> 'label',
               'correct', coalesce(
                 (v_score.detail -> k.question_key
                   ->> 'correct')::boolean, false),
               'points', coalesce(
                 (v_score.detail -> k.question_key
                   ->> 'points')::numeric, 0),
               'max_points', k.points,
               'explanation', coalesce(k.explanation, ''),
               'correct_answer', case
                 when jsonb_typeof(k.answer) = 'array' then
                   (select string_agg(item, ', ')
                      from jsonb_array_elements_text(k.answer)
                        item)
                 else k.answer #>> '{}' end,
               'own_answer', case
                 when jsonb_typeof(
                        v_response.answers -> k.question_key)
                      = 'array' then
                   (select string_agg(item, ', ')
                      from jsonb_array_elements_text(
                        v_response.answers -> k.question_key)
                        item)
                 else coalesce(
                   v_response.answers ->> k.question_key, '')
               end) as item
        from public.form_quiz_keys k
        join jsonb_array_elements(v_form.questions)
             with ordinality as q(value, ord)
          on q.value ->> 'key' = k.question_key
       where k.form_id = p_form_id
         and not coalesce(
               (q.value ->> 'archived')::boolean, false)
         and v_score.detail ? k.question_key
    ) items;
  return jsonb_build_object(
    'released', true,
    'release', v_form.quiz_release,
    'score', coalesce(v_score.score, 0),
    'max_score', coalesce(v_score.max_score, 0),
    'percent', case when coalesce(v_score.max_score, 0) > 0
      then round(v_score.score / v_score.max_score * 100, 1)
      else null end,
    'questions', v_questions);
end;
$$;

-- Resumo da conferencia para quem le respostas: media e
-- perguntas mais erradas. Nao devolve pessoa ordenada nem
-- gabarito: leitor ve onde a turma tropecou, nao a resposta
-- certa. Leitura do colaborador registrada.
create or replace function public.form_quiz_summary(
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
  v_result jsonb;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if v_actor is null
     or not public.form_can_read_responses(p_form_id) then
    raise exception 'Formularios: sem permissao para o resumo '
      'da conferencia.';
  end if;
  if not v_form.quiz_mode then
    raise exception 'Formularios: este formulario nao esta em '
      'modo conferencia.';
  end if;
  if public.form_is_collaborator(p_form_id, v_actor)
     and not public.form_can_read_responses_direct(p_form_id) then
    perform public.form_log_event(
      p_form_id, v_actor, 'leitura_colaborador',
      'Colaborador leu o resumo da conferencia.');
  end if;
  with per_question as (
    select k.question_key,
           q.value ->> 'label' as label,
           k.points,
           count(s.response_id) filter (
             where s.detail ? k.question_key)::integer
             as answered,
           count(s.response_id) filter (
             where coalesce((s.detail -> k.question_key
                              ->> 'correct')::boolean, false))
             ::integer as correct
      from public.form_quiz_keys k
      join jsonb_array_elements(v_form.questions) q
        on q.value ->> 'key' = k.question_key
      left join public.form_quiz_scores s
        on s.form_id = p_form_id
     where k.form_id = p_form_id
       and not coalesce((q.value ->> 'archived')::boolean, false)
     group by k.question_key, q.value ->> 'label', k.points
  )
  select jsonb_build_object(
    'respondents', (select count(*)::integer
                      from public.form_quiz_scores
                     where form_id = p_form_id),
    'average_score', (select round(avg(score), 1)
                        from public.form_quiz_scores
                       where form_id = p_form_id),
    'average_percent', (select round(
                          avg(score / nullif(max_score, 0)
                              * 100), 1)
                          from public.form_quiz_scores
                         where form_id = p_form_id
                           and max_score > 0),
    'max_score', (select coalesce(sum(points), 0)
                    from per_question),
    'released', public.form_quiz_is_released(p_form_id),
    'release', v_form.quiz_release,
    'questions', coalesce((
      select jsonb_agg(jsonb_build_object(
               'question_key', question_key,
               'label', label,
               'answered', answered,
               'correct', correct,
               'wrong', answered - correct,
               'percent_correct', case when answered > 0
                 then round(correct::numeric / answered * 100, 1)
                 else null end,
               'points', points)
             order by (answered - correct) desc,
                      case when answered > 0
                        then correct::numeric / answered
                        else 1 end,
                      label)
        from per_question
    ), '[]'::jsonb))
  into v_result;
  return v_result;
end;
$$;

-- Respostas pela porta registrada: colaborador le por aqui e
-- a leitura fica em evento, com pontuacao junto quando e
-- conferencia. Quem ja lia direto tambem pode usar, sem
-- evento de colaborador.
create or replace function public.form_get_form_responses(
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
begin
  if not exists (
    select 1 from public.form_surveys where id = p_form_id
  ) then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if v_actor is null
     or not public.form_can_read_responses(p_form_id) then
    raise exception 'Formularios: sem permissao para ler as '
      'respostas deste formulario.';
  end if;
  if public.form_is_collaborator(p_form_id, v_actor)
     and not public.form_can_read_responses_direct(p_form_id) then
    perform public.form_log_event(
      p_form_id, v_actor, 'leitura_colaborador',
      'Colaborador leu as respostas.');
  end if;
  return jsonb_build_object(
    'responses', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.submitted_at)
        from public.form_responses r
       where r.form_id = p_form_id
         and r.member_id is not null
    ), '[]'::jsonb),
    'scores', coalesce((
      select jsonb_agg(to_jsonb(s))
        from public.form_quiz_scores s
       where s.form_id = p_form_id
    ), '[]'::jsonb));
end;
$$;

revoke execute on function public.form_quiz_configure(
  uuid, boolean, text, boolean, jsonb) from public, anon;
revoke execute on function public.form_template_quiz_configure(
  uuid, boolean, text, boolean, jsonb) from public, anon;
revoke execute on function public.form_quiz_get_keys(uuid, uuid)
  from public, anon;
revoke execute on function public.form_quiz_release_result(uuid)
  from public, anon;
revoke execute on function public.form_quiz_my_result(uuid)
  from public, anon;
revoke execute on function public.form_quiz_summary(uuid)
  from public, anon;
revoke execute on function public.form_get_form_responses(uuid)
  from public, anon;
grant execute on function public.form_quiz_configure(
  uuid, boolean, text, boolean, jsonb) to authenticated;
grant execute on function public.form_template_quiz_configure(
  uuid, boolean, text, boolean, jsonb) to authenticated;
grant execute on function public.form_quiz_get_keys(uuid, uuid)
  to authenticated;
grant execute on function public.form_quiz_release_result(uuid)
  to authenticated;
grant execute on function public.form_quiz_my_result(uuid)
  to authenticated;
grant execute on function public.form_quiz_summary(uuid)
  to authenticated;
grant execute on function public.form_get_form_responses(uuid)
  to authenticated;

-- ---------------------------------------------------------------------
-- 8. RPCs de colaborador e do banco de perguntas
-- ---------------------------------------------------------------------

-- Convidar coeditor ou leitor: ato de quem criou ou de quem
-- comanda, convidado dentro do escopo de quem criou e com a
-- mesma cerca de criacao (forms.create). Conta oculta e pessoa
-- inativa fora. Quem ja e criador ou responsavel nao precisa
-- de convite. Trocar o papel de quem ja colabora e o mesmo ato.
create or replace function public.form_collaborator_invite(
  p_form_id uuid, p_member_id uuid, p_role text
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
  v_member public.profiles%rowtype;
  v_scope_owner uuid;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if v_actor is null
     or not (v_form.created_by = v_actor
             or public.form_can_command(p_form_id)) then
    raise exception 'Formularios: convidar colaborador e de '
      'quem criou ou de quem comanda o formulario.';
  end if;
  if p_role not in ('coeditor', 'leitor') then
    raise exception 'Formularios: colaborador e coeditor ou '
      'leitor.';
  end if;
  select * into v_member from public.profiles
   where id = p_member_id;
  if not found or v_member.status <> 'ativo' then
    raise exception 'Formularios: colaborador precisa ser '
      'pessoa ativa da equipe.';
  end if;
  if public.member_is_hidden(p_member_id) then
    raise exception 'Formularios: conta oculta nao entra como '
      'colaborador.';
  end if;
  if p_member_id = v_form.created_by
     or p_member_id = v_form.responsible_id then
    raise exception 'Formularios: criador e responsavel ja '
      'trabalham neste formulario, sem convite.';
  end if;
  if not public.form_user_has_permission(
       p_member_id, 'forms.create')
     and not public.form_user_has_permission(
       p_member_id, 'forms.manage_all') then
    raise exception 'Formularios: colaborador tem a mesma '
      'cerca de quem cria: comando, gerente e lider no '
      'escopo. Esta pessoa nao cria formulario, entao nao '
      'entra como coeditor nem leitor.';
  end if;
  v_scope_owner := coalesce(v_form.created_by,
                            v_form.responsible_id);
  if not public.has_permission('forms.manage_all')
     and v_scope_owner is not null
     and not public.signature_shares_scope(
           v_scope_owner, p_member_id) then
    raise exception 'Formularios: colaborador fora do escopo '
      'de quem criou o formulario. Sem forms.manage_all, o '
      'convite so alcanca quem tem o mesmo subsistema '
      'principal ou participa do nucleo liderado.';
  end if;
  insert into public.form_collaborators
    (form_id, member_id, role, invited_by)
  values (p_form_id, p_member_id, p_role, v_actor)
  on conflict (form_id, member_id) do update
    set role = excluded.role, invited_by = excluded.invited_by;
  perform public.form_notify(
    p_member_id, 'Você entrou em um formulário',
    'Você foi convidado como '
    || case when p_role = 'coeditor' then 'coeditor'
            else 'leitor' end
    || ' de "' || v_form.title || '".');
  perform public.form_log_event(
    p_form_id, v_actor, 'colaborador_convidado',
    coalesce(v_member.full_name, 'Pessoa da equipe')
    || ' como ' || p_role || '.');
end;
$$;

create or replace function public.form_collaborator_remove(
  p_form_id uuid, p_member_id uuid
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
  v_name text;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if v_actor is null
     or not (v_actor = p_member_id
             or v_form.created_by = v_actor
             or public.form_can_command(p_form_id)) then
    raise exception 'Formularios: remover colaborador e de '
      'quem criou, de quem comanda ou da propria pessoa.';
  end if;
  select full_name into v_name from public.profiles
   where id = p_member_id;
  delete from public.form_collaborators
   where form_id = p_form_id and member_id = p_member_id;
  if not found then
    raise exception 'Formularios: esta pessoa nao colabora '
      'neste formulario.';
  end if;
  if v_actor <> p_member_id then
    perform public.form_notify(
      p_member_id, 'Colaboração encerrada',
      'Sua colaboração em "' || v_form.title
      || '" foi encerrada.');
  end if;
  perform public.form_log_event(
    p_form_id, v_actor, 'colaborador_removido',
    coalesce(v_name, 'Pessoa da equipe') || '.');
end;
$$;

-- Banco de perguntas: guardar e atualizar a propria pergunta,
-- com gabarito validado quando houver. A pergunta entra como
-- copia editavel em quem usar, sem vinculo com o banco.
create or replace function public.form_question_bank_save(
  p_id uuid,
  p_question jsonb,
  p_answer jsonb,
  p_points numeric,
  p_explanation text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_question jsonb;
  v_id uuid := p_id;
begin
  if v_actor is null or not public.form_can_create() then
    raise exception 'Formularios: banco de perguntas e de '
      'quem cria formulario.';
  end if;
  v_question := public.form_validate_questions(
    jsonb_build_array(coalesce(p_question, '{}'::jsonb))) -> 0;
  if p_answer is not null and p_answer <> 'null'::jsonb then
    perform public.form_quiz_validate_keys(
      jsonb_build_array(v_question),
      jsonb_build_array(jsonb_build_object(
        'question_key', v_question ->> 'key',
        'answer', p_answer,
        'points', coalesce(p_points, 1),
        'explanation', coalesce(p_explanation, ''))));
  end if;
  if v_id is null then
    insert into public.form_question_bank
      (owner_id, question, answer, points, explanation)
    values
      (v_actor, v_question,
       case when p_answer = 'null'::jsonb then null
            else p_answer end,
       coalesce(p_points, 1),
       nullif(btrim(coalesce(p_explanation, '')), ''))
    returning id into v_id;
  else
    update public.form_question_bank
       set question = v_question,
           answer = case when p_answer = 'null'::jsonb
                         then null else p_answer end,
           points = coalesce(p_points, 1),
           explanation = nullif(
             btrim(coalesce(p_explanation, '')), ''),
           updated_at = now()
     where id = v_id
       and (owner_id = v_actor
            or public.has_permission('forms.manage_all'));
    if not found then
      raise exception 'Formularios: pergunta do banco nao '
        'encontrada ou de outra pessoa.';
    end if;
  end if;
  perform public.form_log_event(
    null, v_actor, 'banco_pergunta_salva',
    v_question ->> 'label');
  return v_id;
end;
$$;

create or replace function public.form_question_bank_archive(
  p_id uuid, p_archived boolean
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
begin
  if v_actor is null then
    raise exception 'Formularios: sessao sem acesso ao sistema.';
  end if;
  update public.form_question_bank
     set archived = coalesce(p_archived, true),
         updated_at = now()
   where id = p_id
     and (owner_id = v_actor
          or public.has_permission('forms.manage_all'));
  if not found then
    raise exception 'Formularios: pergunta do banco nao '
      'encontrada ou de outra pessoa.';
  end if;
  perform public.form_log_event(
    null, v_actor, 'banco_pergunta_arquivada', p_id::text);
end;
$$;

revoke execute on function public.form_collaborator_invite(
  uuid, uuid, text) from public, anon;
revoke execute on function public.form_collaborator_remove(uuid, uuid)
  from public, anon;
revoke execute on function public.form_question_bank_save(
  uuid, jsonb, jsonb, numeric, text) from public, anon;
revoke execute on function public.form_question_bank_archive(
  uuid, boolean) from public, anon;
grant execute on function public.form_collaborator_invite(
  uuid, uuid, text) to authenticated;
grant execute on function public.form_collaborator_remove(uuid, uuid)
  to authenticated;
grant execute on function public.form_question_bank_save(
  uuid, jsonb, jsonb, numeric, text) to authenticated;
grant execute on function public.form_question_bank_archive(
  uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------
-- 9. Edicao a duas maos e duplicar com gabarito
-- ---------------------------------------------------------------------
-- form_update e form_save_questions iguais as da 0088, com o
-- coeditor editando rascunho e formulario aberto, sem trocar
-- responsavel e sem comandar. Edicao do colaborador fica em
-- evento proprio. Gabarito de pergunta que saiu nao fica
-- pendurado.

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
       or not public.form_can_edit_form(p_form_id) then
      raise exception 'Formularios: sem permissao para editar '
        'este rascunho.';
    end if;
    if coalesce(btrim(p_title), '') = '' then
      raise exception 'Formularios: formulario sem titulo.';
    end if;
    if public.form_is_collaborator(p_form_id, v_actor, 'coeditor')
       and not public.form_can_read_responses_direct(p_form_id)
       and coalesce(p_responsible_id, v_form.responsible_id)
           <> v_form.responsible_id then
      raise exception 'Formularios: coeditor edita o '
        'formulario, mas trocar o responsavel e de quem criou '
        'ou de quem comanda.';
    end if;
    perform public.form_check_responsible(
      coalesce(v_form.created_by, v_actor),
      coalesce(p_responsible_id, v_form.responsible_id));
    perform public.form_check_combo(
      coalesce(p_anonymous, false),
      public.form_validate_questions(
        coalesce(p_questions, '[]'::jsonb)));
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
    if not (public.form_can_command(p_form_id)
            or public.form_is_collaborator(
                 p_form_id, v_actor, 'coeditor')) then
      raise exception 'Formularios: formulario aberto so o '
        'responsavel, o comando ou o coeditor ajusta.';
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
    p_form_id, v_actor,
    case when public.form_is_collaborator(p_form_id, v_actor)
              and not public.form_can_read_responses_direct(
                    p_form_id)
         then 'edicao_colaborador' else 'editado' end,
    v_form.title);
end;
$$;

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
       or not public.form_can_edit_form(p_form_id) then
      raise exception 'Formularios: sem permissao para editar as '
        'perguntas deste rascunho.';
    end if;
    perform public.form_check_combo(
      v_form.anonymous,
      public.form_validate_questions(
        coalesce(p_questions, '[]'::jsonb)));
    update public.form_surveys
       set questions = public.form_validate_questions(
             coalesce(p_questions, '[]'::jsonb)),
           updated_at = now()
     where id = p_form_id;
    delete from public.form_quiz_keys k
     where k.form_id = p_form_id
       and not exists (
         select 1 from jsonb_array_elements(
                  public.form_validate_questions(
                    coalesce(p_questions, '[]'::jsonb))) q
          where q ->> 'key' = k.question_key
            and not coalesce((q ->> 'archived')::boolean, false));
    perform public.form_log_event(
      p_form_id, v_actor,
      case when public.form_is_collaborator(p_form_id, v_actor)
                and not public.form_can_read_responses_direct(
                      p_form_id)
           then 'edicao_colaborador' else 'perguntas_editadas'
      end,
      'Rascunho: perguntas substituidas.');
    return;
  end if;
  if not (public.form_can_command(p_form_id)
          or public.form_is_collaborator(
               p_form_id, v_actor, 'coeditor')) then
    raise exception 'Formularios: pergunta de formulario aberto '
      'so o responsavel, o comando ou o coeditor edita.';
  end if;
  v_new := public.form_validate_questions(
    coalesce(p_questions, '[]'::jsonb));
  perform public.form_check_combo(v_form.anonymous, v_new);
  select coalesce(array_agg(distinct k), array[]::text[])
    into v_answered
    from public.form_responses r,
         lateral jsonb_object_keys(r.answers) as k
   where r.form_id = p_form_id;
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
               coalesce(v_old_q -> 'options', '[]'::jsonb)
            or coalesce(v_new_q -> 'rows', '[]'::jsonb) <>
               coalesce(v_old_q -> 'rows', '[]'::jsonb)
            or coalesce(v_new_q -> 'columns', '[]'::jsonb) <>
               coalesce(v_old_q -> 'columns', '[]'::jsonb)
            or coalesce(v_new_q ->> 'dynamic_source', '') <>
               coalesce(v_old_q ->> 'dynamic_source', '')
            or coalesce((v_new_q ->> 'allow_other')::boolean,
                        false) <>
               coalesce((v_old_q ->> 'allow_other')::boolean,
                        false)
            or coalesce(v_new_q ->> 'min_selections', '') <>
               coalesce(v_old_q ->> 'min_selections', '')
            or coalesce(v_new_q ->> 'max_selections', '') <>
               coalesce(v_old_q ->> 'max_selections', '')
            or coalesce(v_new_q ->> 'max_chars', '') <>
               coalesce(v_old_q ->> 'max_chars', '')
            or coalesce(v_new_q ->> 'number_kind', 'decimal') <>
               coalesce(v_old_q ->> 'number_kind', 'decimal')
            or coalesce(v_new_q ->> 'scale_min', '') <>
               coalesce(v_old_q ->> 'scale_min', '')
            or coalesce(v_new_q ->> 'scale_max', '') <>
               coalesce(v_old_q ->> 'scale_max', '')
            or coalesce(v_new_q ->> 'min', '') <>
               coalesce(v_old_q ->> 'min', '')
            or coalesce(v_new_q ->> 'max', '') <>
               coalesce(v_old_q ->> 'max', '')
            or coalesce(v_new_q -> 'branch_rules', '[]'::jsonb) <>
               coalesce(v_old_q -> 'branch_rules', '[]'::jsonb))
       -- Limite de vagas nao versiona: e capacidade, nao
       -- sentido da resposta. Aumentar promove a espera abaixo.
       then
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
  v_out := public.form_validate_questions(v_out);
  update public.form_surveys
     set questions = v_out, updated_at = now()
   where id = p_form_id;
  -- Vaga de pergunta arquivada, versionada ou opcao que saiu do
  -- limite nao fica pendurada; limite maior promove a espera.
  delete from public.form_slot_claims c
   where c.form_id = p_form_id
     and not exists (
       select 1 from jsonb_array_elements(v_out) q
        where q ->> 'key' = c.question_key
          and not coalesce((q ->> 'archived')::boolean, false)
          and jsonb_typeof(q -> 'slot_limits') = 'object'
          and q -> 'slot_limits' ? c.option_value);
  perform public.form_slot_promote(p_form_id, v_out, null);
  -- Gabarito de pergunta arquivada, versionada ou apagada nao
  -- fica pendurado conferindo pergunta que saiu.
  delete from public.form_quiz_keys k
   where k.form_id = p_form_id
     and not exists (
       select 1 from jsonb_array_elements(v_out) q
        where q ->> 'key' = k.question_key
          and not coalesce((q ->> 'archived')::boolean, false));
  if v_form.quiz_mode then
    perform public.form_quiz_recompute(p_form_id);
  end if;
  perform public.form_log_event(
    p_form_id, v_actor,
    case when public.form_is_collaborator(p_form_id, v_actor)
              and not public.form_can_read_responses_direct(
                    p_form_id)
         then 'edicao_colaborador' else 'perguntas_editadas' end,
    'Formulario ' || v_form.status || ': '
    || jsonb_array_length(v_out) || ' pergunta(s).' || v_splits);
end;
$$;

revoke execute on function public.form_update(
  uuid, text, text, jsonb, boolean, boolean, boolean, integer,
  uuid, timestamptz) from public, anon;
grant execute on function public.form_update(
  uuid, text, text, jsonb, boolean, boolean, boolean, integer,
  uuid, timestamptz) to authenticated;
revoke execute on function public.form_save_questions(uuid, jsonb)
  from public, anon;
grant execute on function public.form_save_questions(uuid, jsonb)
  to authenticated;

-- Duplicar copia configuracao e gabarito da conferencia no
-- servidor. Leitor nao duplica: duplicar entregaria o gabarito
-- da copia a quem so le respostas. Coeditor duplica, porque ja
-- le o gabarito no editor.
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
     or not (public.form_can_read_responses_direct(p_form_id)
             or public.form_is_collaborator(
                  p_form_id, v_actor, 'coeditor')) then
    raise exception 'Formularios: sem permissao para duplicar '
      'este formulario.';
  end if;
  insert into public.form_surveys
    (title, description, questions, anonymous, allow_edit,
     release_summary, retention_days, responsible_id, created_by,
     template_id, confirmation_message, remind_3d, remind_1d,
     quiz_mode, quiz_release, quiz_shuffle_options)
  values
    (v_form.title || ' (cópia)', v_form.description,
     v_form.questions, v_form.anonymous, v_form.allow_edit,
     v_form.release_summary, v_form.retention_days, v_actor,
     v_actor, v_form.template_id, v_form.confirmation_message,
     v_form.remind_3d, v_form.remind_1d,
     v_form.quiz_mode, v_form.quiz_release,
     v_form.quiz_shuffle_options)
  returning id into v_id;
  insert into public.form_quiz_keys
    (form_id, question_key, answer, points, explanation)
  select v_id, question_key, answer, points, explanation
    from public.form_quiz_keys
   where form_id = p_form_id;
  perform public.form_log_event(
    v_id, v_actor, 'criado',
    'Duplicado de "' || v_form.title || '".');
  return v_id;
end;
$$;

revoke execute on function public.form_duplicate(uuid)
  from public, anon;
grant execute on function public.form_duplicate(uuid)
  to authenticated;

-- ---------------------------------------------------------------------
-- 10. Modelo de partida de conferencia, em rascunho
-- ---------------------------------------------------------------------
-- Sexto modelo de partida, identificado, resultado depois do
-- fechamento e opcoes embaralhadas. Nasce rascunho para
-- revisar pergunta e gabarito antes de ativar, sem dado real.

insert into public.form_templates
  (title, description, status, questions, anonymous, allow_edit,
   release_summary, retention_days, created_by, quiz_mode,
   quiz_release, quiz_shuffle_options)
select 'Conferência de treinamento',
       'Modo conferência identificado, para conferir '
       || 'entendimento depois de treinamento de oficina, '
       || 'regulamento ou segurança. Modelo de partida: revise '
       || 'as perguntas com o comando e confira o gabarito '
       || 'antes de ativar. Resultado depois do fechamento, '
       || 'sem nota oficial e sem ranking.',
       'rascunho',
       public.form_validate_questions('[
         {"id":"partida-conferencia_seguranca","key":"conferencia_seguranca","label":"Antes de ligar uma máquina da oficina, o que vem primeiro?","type":"escolha_unica","required":true,"options":["Conferir proteção, área livre e EPI","Ligar para aquecer enquanto se prepara","Pedir para outra pessoa segurar a peça"]},
         {"id":"partida-conferencia_registro","key":"conferencia_registro","label":"Onde fica registrado o que foi feito na oficina?","type":"lista_suspensa","required":true,"options":["No registro da atividade da equipe","Na memória de quem fez","Em conversa solta depois"]},
         {"id":"partida-conferencia_duvida","key":"conferencia_duvida","label":"O que você faz ao encontrar uma situação que não sabe resolver na oficina?","type":"texto_curto","required":true,"help":"Resposta curta, com as suas palavras."}
       ]'::jsonb),
       false, false, false, 730, null, true,
       'apos_fechamento', true
where not exists (
  select 1 from public.form_templates t
  where t.title = 'Conferência de treinamento'
    and t.created_by is null);

insert into public.form_quiz_keys
  (template_id, question_key, answer, points, explanation)
select t.id, k.question_key, k.answer, 1, k.explanation
  from public.form_templates t
  cross join (values
    ('conferencia_seguranca',
     '"Conferir proteção, área livre e EPI"'::jsonb,
     'Proteção, área livre e EPI vêm antes de ligar qualquer máquina.'),
    ('conferencia_registro',
     '"No registro da atividade da equipe"'::jsonb,
     'O registro da atividade é a memória da equipe sobre o que foi feito.'),
    ('conferencia_duvida',
     '["parar e pedir ajuda", "pedir ajuda", "chamar o responsável", "parar e chamar ajuda"]'::jsonb,
     'Na dúvida, pare e peça ajuda antes de continuar.')
  ) as k(question_key, answer, explanation)
 where t.title = 'Conferência de treinamento'
   and t.created_by is null
on conflict do nothing;
