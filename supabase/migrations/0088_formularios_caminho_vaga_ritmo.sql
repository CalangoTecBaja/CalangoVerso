-- Calangoverso: 0088, formularios onda M2, caminho, vaga e ritmo.
--
-- Revisao REVISAO-FORMULARIOS-MELHORIAS.md (2026-12-31), onda M2
-- somente: logica condicional de escolha unica e lista para
-- secao, pular secao ou encerrar, com o servidor recusando
-- resposta fora do caminho percorrido; vaga por opcao em escolha
-- unica e caixas, com limite, lista de espera ordenada, promocao
-- declarada com aviso interno e trava contra corrida pela ultima
-- vaga; abertura agendada e lembrete programado 3 dias e 1 dia
-- antes do prazo respeitando o teto de um lembrete por dia
-- somado ao manual; repetir a partir do modelo com titulo e
-- datas novos mantendo o vinculo; mensagem de confirmacao
-- propria e copia da propria resposta na confirmacao (tela).
-- M3 a M5 nao entram: sem resposta virando acao, sem cruzamento,
-- sem quiz nem coeditor.
--
-- Caminho: o formulario e uma sequencia de trechos, o inicio
-- antes da primeira secao e um trecho por secao. Ao fim de cada
-- trecho, a primeira regra que casa com a resposta decide ir
-- para uma secao a frente, pular a proxima secao ou encerrar.
-- Destino sempre a frente, sem giro. Pergunta fora do caminho
-- nao exige resposta e resposta nela e recusada no servidor.
--
-- Vaga: limite por opcao em branch_rules e slot_limits da
-- pergunta (jsonb). A ocupacao mora em form_slot_claims, uma
-- linha por pessoa, pergunta e opcao, confirmada ou em espera
-- na ordem de chegada. O envio trava a linha do formulario
-- (for update) antes de reconciliar vagas: dois envios pela
-- ultima vaga serializam, um confirma e o outro espera, sem
-- passar do limite. Desistir ou editar para fora libera a vaga
-- e promove o primeiro da espera, com aviso interno e evento.
-- Limite menor que o ocupado nao expulsa ninguem: ninguem novo
-- confirma ate cair abaixo do limite. Vaga em pesquisa anonima
-- e recusada na criacao, na edicao e na abertura: lista de
-- espera e promocao precisam da pessoa, e isso ligaria a
-- resposta anonima a ela. Caminho em anonima pode, sem vinculo.
-- Outro com texto livre nao tem vaga, opcao dinamica nao tem
-- vaga nem caminho: o cadastro vivo muda e a regra e por opcao
-- digitada.
--
-- Ritmo: opens_at com publico ja definido abre sozinho na
-- varredura form_sweep_deadlines que a tela chama ao abrir o
-- hub, no padrao do fechamento por prazo; conta que ficou oculta
-- ou inativa depois de agendar sai do publico na abertura.
-- Lembrete programado usa a mesma coluna last_reminded_on do
-- manual: um por dia por pessoa, somando os dois. Marco de 3 e
-- de 1 dia por pessoa em form_audience, para nao repetir.
-- Repetir do modelo copia perguntas e padroes do modelo ativo,
-- mantem template_id, e em um ato cria rascunho, agenda com
-- publico e data, ou abre agora com publico sem data.
--
-- Permissoes, selo sem leitura, conta oculta fora do publico e
-- CalangoGPT fora seguem como na 0085, sem mudanca. Assinaturas
-- antigas das RPCs de criar e editar continuam valendo sem
-- tocar nos campos novos; as assinaturas novas recebem mensagem
-- de confirmacao e lembretes programados.
--
-- Aditiva e idempotente: rodar duas vezes nao duplica nada.
-- Aplicar depois da 0087. SCHEMA_MIGRATION e a ultima migration
-- versionada no codigo, nao a versao medida no banco.

-- ---------------------------------------------------------------------
-- 1. Colunas novas: confirmacao, lembrete programado, abertura
-- ---------------------------------------------------------------------

alter table public.form_templates
  add column if not exists confirmation_message text
    check (confirmation_message is null
           or char_length(confirmation_message) <= 1000);
alter table public.form_templates
  add column if not exists remind_3d boolean not null default false;
alter table public.form_templates
  add column if not exists remind_1d boolean not null default false;
alter table public.form_surveys
  add column if not exists confirmation_message text
    check (confirmation_message is null
           or char_length(confirmation_message) <= 1000);
alter table public.form_surveys
  add column if not exists remind_3d boolean not null default false;
alter table public.form_surveys
  add column if not exists remind_1d boolean not null default false;
alter table public.form_surveys
  add column if not exists opens_at timestamptz;
alter table public.form_surveys
  add column if not exists opened_at timestamptz;
alter table public.form_audience
  add column if not exists reminded_3d_on date;
alter table public.form_audience
  add column if not exists reminded_1d_on date;

comment on column public.form_surveys.opens_at is
  'Abertura agendada (0088): rascunho com opens_at e publico '
  'definido abre sozinho na varredura, com aviso interno.';
comment on column public.form_surveys.confirmation_message is
  'Mensagem propria da tela de confirmacao (0088), ao lado da '
  'copia da propria resposta.';
comment on column public.form_audience.reminded_3d_on is
  'Lembrete programado de 3 dias ja enviado (0088). O teto de '
  'um por dia soma manual e programado em last_reminded_on.';

-- ---------------------------------------------------------------------
-- 2. Vaga por opcao: ocupacao e lista de espera
-- ---------------------------------------------------------------------
-- Uma linha por pessoa, pergunta e opcao. seq e a ordem de
-- chegada da espera. Quem mantem a opcao ao editar mantem a
-- linha e o lugar; quem sai apaga a linha e promove a espera.

create table if not exists public.form_slot_claims (
  id bigint generated always as identity primary key,
  form_id uuid not null
    references public.form_surveys (id) on delete cascade,
  question_key text not null,
  option_value text not null,
  member_id uuid not null references public.profiles (id)
    on delete cascade,
  status text not null default 'espera'
    check (status in ('confirmada', 'espera')),
  created_at timestamptz not null default now(),
  promoted_at timestamptz,
  unique (form_id, question_key, option_value, member_id)
);
create index if not exists form_slot_claims_form_idx
  on public.form_slot_claims (form_id, question_key, option_value,
                             status, id);

comment on table public.form_slot_claims is
  'Vaga por opcao (0088): confirmada ou lista de espera ordenada '
  'por chegada. So formulario identificado; anonima com vaga e '
  'recusada porque a promocao ligaria a resposta a pessoa. '
  'Escrita so por RPC, com a linha do formulario travada.';

alter table public.form_slot_claims enable row level security;
revoke all on public.form_slot_claims from anon, authenticated;
grant select on public.form_slot_claims to authenticated;
drop policy if exists form_slot_claims_select
  on public.form_slot_claims;
create policy form_slot_claims_select
  on public.form_slot_claims
  for select to authenticated
  using (member_id = auth.uid()
         or public.form_can_read_responses(form_id));


-- ---------------------------------------------------------------------
-- 3. Validacao de perguntas com caminho e vaga
-- ---------------------------------------------------------------------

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
  v_dynamic text;
  v_options text[];
  v_rows text[];
  v_columns text[];
  v_min_sel integer;
  v_max_sel integer;
  v_capacity integer;
  v_index integer := 0;
  v_rule jsonb;
  v_slot_key text;
  v_slot_value text;
  v_seen_options text[];
  v_section_keys text[] := array[]::text[];
  v_section_at integer[] := array[]::integer[];
begin
  if p_questions is null or jsonb_typeof(p_questions) <> 'array' then
    raise exception 'Formularios: perguntas devem ser uma lista.';
  end if;
  select coalesce(array_agg(q ->> 'key' order by ord),
                  array[]::text[]),
         coalesce(array_agg(ord::integer order by ord),
                  array[]::integer[])
    into v_section_keys, v_section_at
    from jsonb_array_elements(p_questions)
         with ordinality as t(q, ord)
   where q ->> 'type' = 'secao'
     and not coalesce((q ->> 'archived')::boolean, false);
  for v_q in select value from jsonb_array_elements(p_questions)
  loop
    v_index := v_index + 1;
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
                      'escala', 'numero', 'data', 'hora',
                      'data_hora', 'grade', 'matriz_escala',
                      'ordenacao', 'aceite', 'secao',
                      'texto_apoio') then
      raise exception 'Formularios: tipo de pergunta nao '
        'suportado: %.', coalesce(v_type, '(vazio)');
    end if;
    v_dynamic := nullif(btrim(coalesce(
      v_q ->> 'dynamic_source', '')), '');
    if v_dynamic is not null
       and (v_dynamic not in ('subsistema', 'nucleo', 'prototipo',
                              'pessoa')
            or v_type not in ('escolha_unica', 'lista_suspensa',
                              'caixas_selecao', 'ordenacao')) then
      raise exception 'Formularios: fonte dinamica invalida para '
        'o tipo da pergunta: %.', v_q ->> 'label';
    end if;
    if coalesce((v_q ->> 'allow_other')::boolean, false)
       and v_type not in ('escolha_unica', 'caixas_selecao') then
      raise exception 'Formularios: Outro com texto livre so em '
        'escolha unica e caixas: %.', v_q ->> 'label';
    end if;
    if v_type in ('escolha_unica', 'lista_suspensa',
                  'caixas_selecao', 'ordenacao')
       and v_dynamic is null then
      v_options := public.form_option_values(v_q -> 'options');
      if coalesce(array_length(v_options, 1), 0) < 2 then
        raise exception 'Formularios: pergunta de escolha precisa '
          'de pelo menos duas opcoes: %.', v_q ->> 'label';
      end if;
      if (select count(*) from unnest(v_options)) <>
         (select count(distinct o) from unnest(v_options) as o) then
        raise exception 'Formularios: opcao repetida na pergunta: '
          '%.', v_q ->> 'label';
      end if;
      if coalesce((v_q ->> 'allow_other')::boolean, false)
         and exists (select 1 from unnest(v_options) as o
                      where o = 'Outro' or o like 'Outro: %') then
        raise exception 'Formularios: pergunta com Outro livre '
          'nao tem opcao Outro digitada: %.', v_q ->> 'label';
      end if;
    end if;
    v_rows := public.form_option_values(v_q -> 'rows');
    v_columns := public.form_option_values(v_q -> 'columns');
    if v_type = 'grade' then
      if coalesce(array_length(v_rows, 1), 0) < 1
         or coalesce(array_length(v_columns, 1), 0) < 2 then
        raise exception 'Formularios: grade precisa de pelo menos '
          'uma linha e duas colunas: %.', v_q ->> 'label';
      end if;
      if (select count(*) from unnest(v_rows)) <>
           (select count(distinct o) from unnest(v_rows) as o)
         or (select count(*) from unnest(v_columns)) <>
           (select count(distinct o) from unnest(v_columns) as o) then
        raise exception 'Formularios: grade com linha ou coluna '
          'repetida: %.', v_q ->> 'label';
      end if;
    end if;
    if v_type = 'matriz_escala' then
      if coalesce(array_length(v_rows, 1), 0) < 2 then
        raise exception 'Formularios: matriz de escala precisa de '
          'pelo menos dois itens: %.', v_q ->> 'label';
      end if;
      if (select count(*) from unnest(v_rows)) <>
         (select count(distinct o) from unnest(v_rows) as o) then
        raise exception 'Formularios: matriz com item repetido: '
          '%.', v_q ->> 'label';
      end if;
    end if;
    if v_type in ('escala', 'matriz_escala') then
      if coalesce(v_q ->> 'scale_min', '1') !~ '^-?[0-9]+$'
         or coalesce(v_q ->> 'scale_max', '5') !~ '^-?[0-9]+$'
         or coalesce((v_q ->> 'scale_min')::integer, 1) >=
            coalesce((v_q ->> 'scale_max')::integer, 5)
         or coalesce((v_q ->> 'scale_max')::integer, 5)
            - coalesce((v_q ->> 'scale_min')::integer, 1) > 20 then
        raise exception 'Formularios: escala com faixa invalida: '
          '%.', v_q ->> 'label';
      end if;
    end if;
    if v_type = 'numero' then
      if coalesce(v_q ->> 'number_kind', 'decimal')
         not in ('inteiro', 'decimal') then
        raise exception 'Formularios: numero precisa ser inteiro '
          'ou decimal: %.', v_q ->> 'label';
      end if;
      if v_q ->> 'min' is not null and v_q ->> 'max' is not null
         and (v_q ->> 'min')::numeric > (v_q ->> 'max')::numeric then
        raise exception 'Formularios: numero com minimo maior que '
          'o maximo: %.', v_q ->> 'label';
      end if;
    end if;
    v_min_sel := null;
    v_max_sel := null;
    if v_q ->> 'min_selections' is not null
       or v_q ->> 'max_selections' is not null then
      if v_type not in ('caixas_selecao', 'grade') then
        raise exception 'Formularios: limite de selecoes so em '
          'caixas e grade: %.', v_q ->> 'label';
      end if;
      if coalesce(v_q ->> 'min_selections', '0') !~ '^[0-9]+$'
         or coalesce(v_q ->> 'max_selections', '0') !~ '^[0-9]+$' then
        raise exception 'Formularios: limite de selecoes precisa '
          'ser inteiro a partir de zero: %.', v_q ->> 'label';
      end if;
      v_min_sel := (v_q ->> 'min_selections')::integer;
      v_max_sel := (v_q ->> 'max_selections')::integer;
      if v_min_sel is not null and v_max_sel is not null
         and v_min_sel > v_max_sel then
        raise exception 'Formularios: minimo de selecoes maior '
          'que o maximo: %.', v_q ->> 'label';
      end if;
      v_capacity := case
        when v_type = 'grade' then
          coalesce(array_length(v_rows, 1), 0)
          * coalesce(array_length(v_columns, 1), 0)
        when v_dynamic is not null then null
        else coalesce(array_length(
               public.form_option_values(v_q -> 'options'), 1), 0)
             + case when coalesce(
                      (v_q ->> 'allow_other')::boolean, false)
                    then 1 else 0 end
      end;
      if v_capacity is not null
         and ((v_min_sel is not null and v_min_sel > v_capacity)
              or (v_max_sel is not null
                  and v_max_sel > v_capacity)) then
        raise exception 'Formularios: limite de selecoes passa do '
          'que da para marcar: %.', v_q ->> 'label';
      end if;
    end if;
    if jsonb_typeof(v_q -> 'branch_rules') = 'array'
       and jsonb_array_length(v_q -> 'branch_rules') > 0 then
      if v_type not in ('escolha_unica', 'lista_suspensa')
         or v_dynamic is not null then
        raise exception 'Formularios: caminho condicional so em '
          'escolha unica e lista com opcoes digitadas: %.',
          v_q ->> 'label';
      end if;
      v_options := public.form_option_values(v_q -> 'options');
      v_seen_options := array[]::text[];
      for v_rule in
        select value from jsonb_array_elements(v_q -> 'branch_rules')
      loop
        if jsonb_typeof(v_rule) <> 'object'
           or not ((v_rule ->> 'option') = any (v_options))
           or (v_rule ->> 'option') = any (v_seen_options) then
          raise exception 'Formularios: regra de caminho com '
            'opcao que nao existe ou repetida: %.',
            v_q ->> 'label';
        end if;
        v_seen_options := v_seen_options || (v_rule ->> 'option');
        if v_rule ->> 'action' = 'secao' then
          if not exists (
            select 1
              from unnest(v_section_keys, v_section_at)
                   as s(k, at)
             where s.k = v_rule ->> 'target' and s.at > v_index
          ) then
            raise exception 'Formularios: caminho precisa ir '
              'para uma secao depois da pergunta: %.',
              v_q ->> 'label';
          end if;
        elsif v_rule ->> 'action' = 'pular' then
          if not exists (
            select 1 from unnest(v_section_at) as at
             where at > v_index
          ) then
            raise exception 'Formularios: pular secao pede uma '
              'secao depois da pergunta: %.', v_q ->> 'label';
          end if;
        elsif v_rule ->> 'action' is distinct from 'encerrar' then
          raise exception 'Formularios: destino de caminho '
            'invalido: %.', v_q ->> 'label';
        end if;
      end loop;
    end if;
    if jsonb_typeof(v_q -> 'slot_limits') = 'object'
       and v_q -> 'slot_limits' <> '{}'::jsonb then
      if v_type not in ('escolha_unica', 'caixas_selecao')
         or v_dynamic is not null then
        raise exception 'Formularios: vaga por opcao so em '
          'escolha unica e caixas com opcoes digitadas: %.',
          v_q ->> 'label';
      end if;
      v_options := public.form_option_values(v_q -> 'options');
      for v_slot_key, v_slot_value in
        select key, value #>> '{}'
          from jsonb_each(v_q -> 'slot_limits')
      loop
        if not (v_slot_key = any (v_options)) then
          raise exception 'Formularios: vaga para opcao que nao '
            'existe: % em %.', v_slot_key, v_q ->> 'label';
        end if;
        if coalesce(v_slot_value, '') !~ '^[0-9]+$'
           or v_slot_value::integer > 10000 then
          raise exception 'Formularios: limite de vagas inteiro '
            'entre 0 e 10000: %.', v_q ->> 'label';
        end if;
      end loop;
    end if;
    if v_q ->> 'max_chars' is not null then
      if v_type not in ('texto_curto', 'texto_longo') then
        raise exception 'Formularios: limite de caracteres so em '
          'texto: %.', v_q ->> 'label';
      end if;
      if (v_q ->> 'max_chars') !~ '^[0-9]+$'
         or (v_q ->> 'max_chars')::integer < 1
         or (v_q ->> 'max_chars')::integer > 10000 then
        raise exception 'Formularios: limite de caracteres entre '
          '1 e 10000: %.', v_q ->> 'label';
      end if;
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
      'options', case when v_dynamic is not null then '[]'::jsonb
                      when jsonb_typeof(v_q -> 'options') = 'array'
                      then v_q -> 'options' else '[]'::jsonb end,
      'help', v_q -> 'help',
      'archived', coalesce((v_q ->> 'archived')::boolean, false),
      'added_after_open', coalesce(
        (v_q ->> 'added_after_open')::boolean, false),
      'scale_min', case when v_type in ('escala', 'matriz_escala')
                        then coalesce(
                          (v_q ->> 'scale_min')::integer, 1)
                        else (v_q ->> 'scale_min')::integer end,
      'scale_max', case when v_type in ('escala', 'matriz_escala')
                        then coalesce(
                          (v_q ->> 'scale_max')::integer, 5)
                        else (v_q ->> 'scale_max')::integer end,
      'scale_min_label', v_q -> 'scale_min_label',
      'scale_max_label', v_q -> 'scale_max_label',
      'min', (v_q ->> 'min')::numeric,
      'max', (v_q ->> 'max')::numeric,
      'allow_other', coalesce(
        (v_q ->> 'allow_other')::boolean, false),
      'min_selections', v_min_sel,
      'max_selections', v_max_sel,
      'max_chars', (v_q ->> 'max_chars')::integer,
      'number_kind', case when v_type = 'numero'
                          then coalesce(v_q ->> 'number_kind',
                                        'decimal')
                          else null end,
      'rows', case when jsonb_typeof(v_q -> 'rows') = 'array'
                   then v_q -> 'rows' else '[]'::jsonb end,
      'columns', case when jsonb_typeof(v_q -> 'columns') = 'array'
                      then v_q -> 'columns' else '[]'::jsonb end,
      'dynamic_source', v_dynamic,
      'branch_rules', case
        when jsonb_typeof(v_q -> 'branch_rules') = 'array'
        then v_q -> 'branch_rules' else '[]'::jsonb end,
      'slot_limits', case
        when jsonb_typeof(v_q -> 'slot_limits') = 'object'
        then v_q -> 'slot_limits' else '{}'::jsonb end);
  end loop;
  return v_out;
end;
$$;


-- Combinacao recusada: vaga em anonima. Chamada em criar,
-- editar, salvar perguntas, abrir, agendar e repetir.
create or replace function public.form_check_combo(
  p_anonymous boolean, p_questions jsonb
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if coalesce(p_anonymous, false) and exists (
    select 1 from jsonb_array_elements(
             coalesce(p_questions, '[]'::jsonb)) q
     where not coalesce((q ->> 'archived')::boolean, false)
       and jsonb_typeof(q -> 'slot_limits') = 'object'
       and q -> 'slot_limits' <> '{}'::jsonb
  ) then
    raise exception 'Formularios: vaga por opcao nao combina com '
      'resposta anonima, porque a lista de espera e a promocao '
      'precisam saber quem e a pessoa. Tire o limite de vagas '
      'ou desligue o anonimato.';
  end if;
end;
$$;

revoke execute on function public.form_check_combo(boolean, jsonb)
  from public, anon, authenticated;

-- Caminho percorrido: chaves das perguntas dos trechos
-- visitados, secao e apoio incluidos. Mesma regra da tela.
create or replace function public.form_path_keys(
  p_questions jsonb, p_answers jsonb
)
returns text[]
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_segments jsonb := '[]'::jsonb;
  v_segment jsonb;
  v_q jsonb;
  v_rule jsonb;
  v_keys text[] := array[]::text[];
  v_index integer;
  v_next integer;
  v_target integer;
  v_value text;
  v_decided boolean;
begin
  -- Trechos: inicio e um por secao ativa, na ordem.
  v_segment := '[]'::jsonb;
  for v_q in select value from jsonb_array_elements(p_questions)
  loop
    if coalesce((v_q ->> 'archived')::boolean, false) then
      continue;
    end if;
    if v_q ->> 'type' = 'secao' then
      v_segments := v_segments || jsonb_build_array(v_segment);
      v_segment := jsonb_build_array(v_q);
    else
      v_segment := v_segment || jsonb_build_array(v_q);
    end if;
  end loop;
  v_segments := v_segments || jsonb_build_array(v_segment);
  v_index := 0;
  while v_index < jsonb_array_length(v_segments) loop
    v_segment := v_segments -> v_index;
    for v_q in select value from jsonb_array_elements(v_segment)
    loop
      v_keys := v_keys || (v_q ->> 'key');
    end loop;
    v_next := v_index + 1;
    v_decided := false;
    for v_q in select value from jsonb_array_elements(v_segment)
    loop
      exit when v_decided;
      if v_q ->> 'type' not in ('escolha_unica', 'lista_suspensa')
         or jsonb_typeof(v_q -> 'branch_rules') <> 'array' then
        continue;
      end if;
      if jsonb_typeof(p_answers -> (v_q ->> 'key')) <> 'string' then
        continue;
      end if;
      v_value := p_answers ->> (v_q ->> 'key');
      for v_rule in
        select value from jsonb_array_elements(v_q -> 'branch_rules')
      loop
        if v_rule ->> 'option' = v_value then
          if v_rule ->> 'action' = 'encerrar' then
            return v_keys;
          elsif v_rule ->> 'action' = 'pular' then
            v_next := v_index + 2;
          elsif v_rule ->> 'action' = 'secao' then
            select min(ord)::integer - 1 into v_target
              from jsonb_array_elements(v_segments)
                   with ordinality as t(seg, ord)
             where seg -> 0 ->> 'type' = 'secao'
               and seg -> 0 ->> 'key' = v_rule ->> 'target';
            if v_target is not null and v_target > v_index then
              v_next := v_target;
            end if;
          end if;
          v_decided := true;
          exit;
        end if;
      end loop;
    end loop;
    v_index := v_next;
  end loop;
  return v_keys;
end;
$$;

revoke execute on function public.form_path_keys(jsonb, jsonb)
  from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 4. Validacao de respostas recusando fora do caminho
-- ---------------------------------------------------------------------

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
  v_dynamic text;
  v_options text[];
  v_rows text[];
  v_columns text[];
  v_elem jsonb;
  v_text text;
  v_count integer;
  v_others integer;
  v_visited text[];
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
  v_visited := public.form_path_keys(p_questions, p_answers);
  for v_q in select value from jsonb_array_elements(p_questions)
  loop
    v_type := v_q ->> 'type';
    if v_type in ('secao', 'texto_apoio')
       or coalesce((v_q ->> 'archived')::boolean, false) then
      continue;
    end if;
    if not ((v_q ->> 'key') = any (v_visited)) then
      -- Fora do caminho: nao exige e nao aceita resposta.
      v_a := p_answers -> (v_q ->> 'key');
      if v_a is not null and v_a <> 'null'::jsonb
         and not (jsonb_typeof(v_a) = 'string'
                  and btrim(v_a #>> '{}') = '')
         and not (jsonb_typeof(v_a) = 'array'
                  and jsonb_array_length(v_a) = 0)
         and not (jsonb_typeof(v_a) = 'object'
                  and v_a = '{}'::jsonb)
         and v_a <> 'false'::jsonb then
        raise exception 'Formularios: resposta fora do caminho '
          'percorrido: %.', v_q ->> 'label';
      end if;
      continue;
    end if;
    v_dynamic := nullif(btrim(coalesce(
      v_q ->> 'dynamic_source', '')), '');
    v_a := p_answers -> (v_q ->> 'key');
    if v_a is null or v_a = 'null'::jsonb
       or (jsonb_typeof(v_a) = 'string' and btrim(v_a #>> '{}') = '')
       or (jsonb_typeof(v_a) = 'array'
           and jsonb_array_length(v_a) = 0)
       or (jsonb_typeof(v_a) = 'object' and v_a = '{}'::jsonb) then
      if coalesce((v_q ->> 'required')::boolean, false) then
        raise exception 'Formularios: pergunta obrigatoria sem '
          'resposta: %.', v_q ->> 'label';
      end if;
      if coalesce((v_q ->> 'min_selections')::integer, 0) > 0
         and v_type in ('caixas_selecao', 'grade') then
        raise exception 'Formularios: marque pelo menos % em %.',
          v_q ->> 'min_selections', v_q ->> 'label';
      end if;
      continue;
    end if;
    if v_type in ('texto_curto', 'texto_longo') then
      if jsonb_typeof(v_a) <> 'string' then
        raise exception 'Formularios: resposta de texto invalida: '
          '%.', v_q ->> 'label';
      end if;
      if v_q ->> 'max_chars' is not null
         and char_length(v_a #>> '{}')
             > (v_q ->> 'max_chars')::integer then
        raise exception 'Formularios: texto passa do limite de '
          'caracteres: %.', v_q ->> 'label';
      end if;
    elsif v_type in ('escolha_unica', 'lista_suspensa') then
      if jsonb_typeof(v_a) <> 'string' then
        raise exception 'Formularios: opcao fora da lista: %.',
          v_q ->> 'label';
      end if;
      v_text := v_a #>> '{}';
      if v_text like 'Outro: %' then
        if not coalesce((v_q ->> 'allow_other')::boolean, false)
           or btrim(substr(v_text, 8)) = ''
           or char_length(btrim(substr(v_text, 8))) > 200 then
          raise exception 'Formularios: Outro sem texto valido: '
            '%.', v_q ->> 'label';
        end if;
      elsif v_dynamic is not null then
        if not public.form_dynamic_option_exists(
             v_dynamic, v_text) then
          raise exception 'Formularios: opcao fora do cadastro '
            'atual: %.', v_q ->> 'label';
        end if;
      else
        v_options := public.form_option_values(v_q -> 'options');
        if not (v_text = any (v_options)) then
          raise exception 'Formularios: opcao fora da lista: %.',
            v_q ->> 'label';
        end if;
      end if;
    elsif v_type = 'caixas_selecao' then
      if jsonb_typeof(v_a) <> 'array' then
        raise exception 'Formularios: caixas de selecao devem ser '
          'uma lista: %.', v_q ->> 'label';
      end if;
      v_options := public.form_option_values(v_q -> 'options');
      v_others := 0;
      for v_elem in select value from jsonb_array_elements(v_a)
      loop
        if jsonb_typeof(v_elem) <> 'string' then
          raise exception 'Formularios: opcao fora da lista: %.',
            v_q ->> 'label';
        end if;
        v_text := v_elem #>> '{}';
        if v_text like 'Outro: %' then
          v_others := v_others + 1;
          if not coalesce((v_q ->> 'allow_other')::boolean, false)
             or btrim(substr(v_text, 8)) = ''
             or char_length(btrim(substr(v_text, 8))) > 200 then
            raise exception 'Formularios: Outro sem texto valido: '
              '%.', v_q ->> 'label';
          end if;
        elsif v_dynamic is not null then
          if not public.form_dynamic_option_exists(
               v_dynamic, v_text) then
            raise exception 'Formularios: opcao fora do cadastro '
              'atual: %.', v_q ->> 'label';
          end if;
        elsif not (v_text = any (v_options)) then
          raise exception 'Formularios: opcao fora da lista: %.',
            v_q ->> 'label';
        end if;
      end loop;
      if v_others > 1 then
        raise exception 'Formularios: mais de um Outro na '
          'resposta: %.', v_q ->> 'label';
      end if;
      if (select count(*) from jsonb_array_elements_text(v_a)) <>
         (select count(distinct e)
          from jsonb_array_elements_text(v_a) as e) then
        raise exception 'Formularios: opcao repetida na resposta: '
          '%.', v_q ->> 'label';
      end if;
      v_count := jsonb_array_length(v_a);
      if (v_q ->> 'min_selections') is not null
         and v_count < (v_q ->> 'min_selections')::integer then
        raise exception 'Formularios: marque pelo menos % em %.',
          v_q ->> 'min_selections', v_q ->> 'label';
      end if;
      if (v_q ->> 'max_selections') is not null
         and v_count > (v_q ->> 'max_selections')::integer then
        raise exception 'Formularios: marque no maximo % em %.',
          v_q ->> 'max_selections', v_q ->> 'label';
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
         or (coalesce(v_q ->> 'number_kind', 'decimal') = 'inteiro'
             and (v_a #>> '{}')::numeric <>
                 trunc((v_a #>> '{}')::numeric))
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
      if jsonb_typeof(v_a) <> 'string'
         or (v_a #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$' then
        raise exception 'Formularios: data invalida: %.',
          v_q ->> 'label';
      end if;
      begin
        perform (v_a #>> '{}')::date;
      exception when others then
        raise exception 'Formularios: data invalida: %.',
          v_q ->> 'label';
      end;
    elsif v_type = 'hora' then
      if jsonb_typeof(v_a) <> 'string'
         or (v_a #>> '{}') !~
            '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
        raise exception 'Formularios: hora invalida: %.',
          v_q ->> 'label';
      end if;
    elsif v_type = 'data_hora' then
      if jsonb_typeof(v_a) <> 'string'
         or (v_a #>> '{}') !~
            '^\d{4}-\d{2}-\d{2}T([01][0-9]|2[0-3]):[0-5][0-9]$' then
        raise exception 'Formularios: data com hora invalida: %.',
          v_q ->> 'label';
      end if;
      begin
        perform substr(v_a #>> '{}', 1, 10)::date;
      exception when others then
        raise exception 'Formularios: data com hora invalida: %.',
          v_q ->> 'label';
      end;
    elsif v_type = 'grade' then
      if jsonb_typeof(v_a) <> 'object' then
        raise exception 'Formularios: grade deve ser um objeto: '
          '%.', v_q ->> 'label';
      end if;
      v_rows := public.form_option_values(v_q -> 'rows');
      v_columns := public.form_option_values(v_q -> 'columns');
      v_count := 0;
      for v_key in select jsonb_object_keys(v_a)
      loop
        if not (v_key = any (v_rows))
           or jsonb_typeof(v_a -> v_key) <> 'array' then
          raise exception 'Formularios: linha fora da grade: %.',
            v_q ->> 'label';
        end if;
        for v_elem in
          select value from jsonb_array_elements(v_a -> v_key)
        loop
          if jsonb_typeof(v_elem) <> 'string'
             or not ((v_elem #>> '{}') = any (v_columns)) then
            raise exception 'Formularios: coluna fora da grade: '
              '%.', v_q ->> 'label';
          end if;
        end loop;
        if (select count(*)
              from jsonb_array_elements_text(v_a -> v_key)) <>
           (select count(distinct e)
              from jsonb_array_elements_text(v_a -> v_key) as e) then
          raise exception 'Formularios: celula repetida na grade: '
            '%.', v_q ->> 'label';
        end if;
        v_count := v_count + jsonb_array_length(v_a -> v_key);
      end loop;
      if coalesce((v_q ->> 'required')::boolean, false)
         and v_count = 0 then
        raise exception 'Formularios: pergunta obrigatoria sem '
          'resposta: %.', v_q ->> 'label';
      end if;
      if (v_q ->> 'min_selections') is not null
         and v_count < (v_q ->> 'min_selections')::integer then
        raise exception 'Formularios: marque pelo menos % celulas '
          'em %.', v_q ->> 'min_selections', v_q ->> 'label';
      end if;
      if (v_q ->> 'max_selections') is not null
         and v_count > (v_q ->> 'max_selections')::integer then
        raise exception 'Formularios: marque no maximo % celulas '
          'em %.', v_q ->> 'max_selections', v_q ->> 'label';
      end if;
    elsif v_type = 'matriz_escala' then
      if jsonb_typeof(v_a) <> 'object' then
        raise exception 'Formularios: matriz deve ser um objeto: '
          '%.', v_q ->> 'label';
      end if;
      v_rows := public.form_option_values(v_q -> 'rows');
      for v_key in select jsonb_object_keys(v_a)
      loop
        if not (v_key = any (v_rows))
           or jsonb_typeof(v_a -> v_key) <> 'number'
           or (v_a ->> v_key)::numeric <>
              trunc((v_a ->> v_key)::numeric)
           or (v_a ->> v_key)::numeric <
              coalesce((v_q ->> 'scale_min')::numeric, 1)
           or (v_a ->> v_key)::numeric >
              coalesce((v_q ->> 'scale_max')::numeric, 5) then
          raise exception 'Formularios: matriz fora da escala: '
            '%.', v_q ->> 'label';
        end if;
      end loop;
      if coalesce((v_q ->> 'required')::boolean, false)
         and exists (select 1 from unnest(v_rows) as r
                      where not (v_a ? r)) then
        raise exception 'Formularios: avalie todos os itens em '
          '%.', v_q ->> 'label';
      end if;
    elsif v_type = 'ordenacao' then
      if jsonb_typeof(v_a) <> 'array' then
        raise exception 'Formularios: ordenacao deve ser uma '
          'lista: %.', v_q ->> 'label';
      end if;
      if (select count(*) from jsonb_array_elements_text(v_a)) <>
         (select count(distinct e)
          from jsonb_array_elements_text(v_a) as e) then
        raise exception 'Formularios: opcao repetida na '
          'ordenacao: %.', v_q ->> 'label';
      end if;
      if v_dynamic is not null then
        -- Permutacao do cadastro vivo: cada item existe e a
        -- quantidade fecha com o cadastro atual.
        v_count := case v_dynamic
          when 'subsistema' then (
            select count(distinct name)::integer
              from public.subsystems where is_active)
          when 'nucleo' then (
            select count(distinct name)::integer
              from public.gestao_nucleos where is_active)
          when 'prototipo' then (
            select count(distinct name)::integer
              from public.prototypes)
          when 'pessoa' then (
            select count(distinct coalesce(
                     nullif(btrim(display_name), ''), full_name)
                   )::integer
              from public.profiles
             where status = 'ativo'
               and not coalesce(is_hidden, false))
          else 0
        end;
        if jsonb_array_length(v_a) <> v_count then
          raise exception 'Formularios: ordene todas as opcoes '
            'em %, sem deixar de fora.', v_q ->> 'label';
        end if;
        for v_elem in select value from jsonb_array_elements(v_a)
        loop
          if jsonb_typeof(v_elem) <> 'string'
             or not public.form_dynamic_option_exists(
                  v_dynamic, v_elem #>> '{}') then
            raise exception 'Formularios: opcao fora do cadastro '
              'atual: %.', v_q ->> 'label';
          end if;
        end loop;
      else
        v_options := public.form_option_values(v_q -> 'options');
        if jsonb_array_length(v_a) <>
             coalesce(array_length(v_options, 1), 0)
           or exists (
             select 1 from jsonb_array_elements_text(v_a) as e
              where not (e = any (v_options))) then
          raise exception 'Formularios: ordene todas as opcoes '
            'em %, sem deixar de fora.', v_q ->> 'label';
        end if;
      end if;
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

revoke execute on function public.form_validate_questions(jsonb)
  from public, anon, authenticated;
revoke execute on function public.form_validate_answers(jsonb, jsonb)
  from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 5. Motor de vagas: reconciliar, promover, desistir, contar
-- ---------------------------------------------------------------------
-- Quem chama ja travou a linha do formulario: e essa trava que
-- serializa a corrida pela ultima vaga. Promocao avisa a pessoa
-- promovida e grava evento, declarado na tela.

create or replace function public.form_slot_promote(
  p_form_id uuid, p_questions jsonb, p_except uuid
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_q jsonb;
  v_option text;
  v_limit integer;
  v_confirmed integer;
  v_claim public.form_slot_claims%rowtype;
  v_title text;
begin
  select title into v_title from public.form_surveys
   where id = p_form_id;
  for v_q in select value from jsonb_array_elements(p_questions)
  loop
    if coalesce((v_q ->> 'archived')::boolean, false)
       or jsonb_typeof(v_q -> 'slot_limits') <> 'object' then
      continue;
    end if;
    for v_option, v_limit in
      select key, (value #>> '{}')::integer
        from jsonb_each(v_q -> 'slot_limits')
    loop
      loop
        select count(*) into v_confirmed
          from public.form_slot_claims c
         where c.form_id = p_form_id
           and c.question_key = v_q ->> 'key'
           and c.option_value = v_option
           and c.status = 'confirmada';
        exit when v_confirmed >= v_limit;
        select * into v_claim from public.form_slot_claims c
         where c.form_id = p_form_id
           and c.question_key = v_q ->> 'key'
           and c.option_value = v_option
           and c.status = 'espera'
         order by c.id
         limit 1;
        exit when not found;
        update public.form_slot_claims
           set status = 'confirmada', promoted_at = now()
         where id = v_claim.id;
        if p_except is null or v_claim.member_id <> p_except then
          perform public.form_notify(
            v_claim.member_id, 'Vaga confirmada',
            'Uma vaga abriu em "' || coalesce(v_title, '')
            || '" e a sua espera em "' || v_option
            || '" virou vaga confirmada.');
          perform public.form_log_event(
            p_form_id, v_claim.member_id, 'vaga_promovida',
            'Lista de espera promovida: "' || (v_q ->> 'label')
            || '", opcao "' || v_option || '".');
        end if;
      end loop;
    end loop;
  end loop;
end;
$$;

revoke execute on function public.form_slot_promote(uuid, jsonb, uuid)
  from public, anon, authenticated;

-- Reconcilia as vagas de uma pessoa com a resposta nova. Nulo
-- em p_answers e desistir: libera tudo e promove a espera.
create or replace function public.form_slot_reconcile(
  p_form_id uuid, p_questions jsonb, p_member_id uuid,
  p_answers jsonb
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_desired jsonb := '[]'::jsonb;
  v_q jsonb;
  v_option text;
begin
  if p_answers is not null then
    for v_q in select value from jsonb_array_elements(p_questions)
    loop
      if coalesce((v_q ->> 'archived')::boolean, false)
         or jsonb_typeof(v_q -> 'slot_limits') <> 'object'
         or v_q -> 'slot_limits' = '{}'::jsonb then
        continue;
      end if;
      if v_q ->> 'type' = 'caixas_selecao' then
        for v_option in
          select e from jsonb_array_elements_text(
            case when jsonb_typeof(p_answers -> (v_q ->> 'key'))
                      = 'array'
                 then p_answers -> (v_q ->> 'key')
                 else '[]'::jsonb end) as e
        loop
          if v_q -> 'slot_limits' ? v_option then
            v_desired := v_desired || jsonb_build_object(
              'question_key', v_q ->> 'key',
              'option_value', v_option);
          end if;
        end loop;
      elsif v_q ->> 'type' = 'escolha_unica' then
        v_option := p_answers ->> (v_q ->> 'key');
        if v_option is not null
           and v_q -> 'slot_limits' ? v_option then
          v_desired := v_desired || jsonb_build_object(
            'question_key', v_q ->> 'key',
            'option_value', v_option);
        end if;
      end if;
    end loop;
  end if;
  delete from public.form_slot_claims c
   where c.form_id = p_form_id and c.member_id = p_member_id
     and not exists (
       select 1 from jsonb_array_elements(v_desired) d
        where d ->> 'question_key' = c.question_key
          and d ->> 'option_value' = c.option_value);
  insert into public.form_slot_claims
    (form_id, question_key, option_value, member_id, status)
  select p_form_id, d ->> 'question_key', d ->> 'option_value',
         p_member_id, 'espera'
    from jsonb_array_elements(v_desired) d
  on conflict (form_id, question_key, option_value, member_id)
    do nothing;
  perform public.form_slot_promote(
    p_form_id, p_questions, p_member_id);
end;
$$;

revoke execute on function public.form_slot_reconcile(
  uuid, jsonb, uuid, jsonb) from public, anon, authenticated;

-- Contagem ao vivo para quem responde: limite, confirmadas,
-- espera e a propria situacao, sem nome de ninguem.
create or replace function public.form_slot_counts(p_form_id uuid)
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
  if v_actor is null or not public.form_can_read_form(p_form_id) then
    raise exception 'Formularios: sem permissao para ver as '
      'vagas deste formulario.';
  end if;
  select coalesce(jsonb_agg(item order by item ->> 'question_key',
                            item ->> 'option_value'), '[]'::jsonb)
    into v_result
    from (
      select jsonb_build_object(
        'question_key', q ->> 'key',
        'option_value', opt.key,
        'limit', (opt.value #>> '{}')::integer,
        'confirmed', (
          select count(*) from public.form_slot_claims c
           where c.form_id = p_form_id
             and c.question_key = q ->> 'key'
             and c.option_value = opt.key
             and c.status = 'confirmada'),
        'waiting', (
          select count(*) from public.form_slot_claims c
           where c.form_id = p_form_id
             and c.question_key = q ->> 'key'
             and c.option_value = opt.key
             and c.status = 'espera'),
        'own_status', (
          select c.status from public.form_slot_claims c
           where c.form_id = p_form_id
             and c.question_key = q ->> 'key'
             and c.option_value = opt.key
             and c.member_id = v_actor),
        'own_position', (
          select count(*) + 1 from public.form_slot_claims c
           where c.form_id = p_form_id
             and c.question_key = q ->> 'key'
             and c.option_value = opt.key
             and c.status = 'espera'
             and c.id < (
               select mine.id from public.form_slot_claims mine
                where mine.form_id = p_form_id
                  and mine.question_key = q ->> 'key'
                  and mine.option_value = opt.key
                  and mine.member_id = v_actor
                  and mine.status = 'espera'))
      ) as item
      from jsonb_array_elements(v_form.questions) q,
           lateral jsonb_each(
             case when jsonb_typeof(q -> 'slot_limits') = 'object'
                  then q -> 'slot_limits' else '{}'::jsonb end) opt
      where not coalesce((q ->> 'archived')::boolean, false)
    ) items;
  return v_result;
end;
$$;

revoke execute on function public.form_slot_counts(uuid)
  from public, anon;
grant execute on function public.form_slot_counts(uuid)
  to authenticated;

-- Desistir da resposta identificada: apaga resposta, marca e
-- rascunho, libera as vagas e promove a espera com aviso. A
-- pessoa volta a poder responder enquanto estiver aberto.
-- Anonima nao desiste: sem vinculo nao ha o que apagar.
create or replace function public.form_withdraw(p_form_id uuid)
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
  if v_actor is null then
    raise exception 'Formularios: sessao sem acesso ao sistema.';
  end if;
  if v_form.anonymous then
    raise exception 'Formularios: resposta anonima nao tem '
      'vinculo com voce, entao nao ha como desistir dela.';
  end if;
  if v_form.status <> 'aberto'
     or (v_form.deadline_at is not null
         and v_form.deadline_at <= now()) then
    raise exception 'Formularios: desistir so com o formulario '
      'aberto e dentro do prazo.';
  end if;
  if not exists (
    select 1 from public.form_responses r
     where r.form_id = p_form_id and r.member_id = v_actor
  ) then
    raise exception 'Formularios: voce ainda nao respondeu '
      'este formulario.';
  end if;
  delete from public.form_responses
   where form_id = p_form_id and member_id = v_actor;
  delete from public.form_response_marks
   where form_id = p_form_id and member_id = v_actor;
  delete from public.form_drafts
   where form_id = p_form_id and member_id = v_actor;
  perform public.form_slot_reconcile(
    p_form_id, v_form.questions, v_actor, null);
  perform public.form_log_event(
    p_form_id, v_actor, 'resposta_desistida',
    'Resposta retirada pela propria pessoa; vagas liberadas '
    || 'e lista de espera promovida.');
end;
$$;

revoke execute on function public.form_withdraw(uuid)
  from public, anon;
grant execute on function public.form_withdraw(uuid)
  to authenticated;


-- Envio com vaga reconciliada na mesma trava do formulario.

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
  perform public.form_check_combo(
    v_form.anonymous, v_form.questions);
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
  if not v_form.anonymous then
    -- A linha do formulario esta travada desde o inicio: e a
    -- trava que serializa a corrida pela ultima vaga.
    perform public.form_slot_reconcile(
      p_form_id, v_form.questions, v_actor, p_answers);
  end if;
  delete from public.form_drafts
   where form_id = p_form_id and member_id = v_actor;
end;
$$;


-- ---------------------------------------------------------------------
-- 6. Ritmo: abertura agendada, varredura e lembrete programado
-- ---------------------------------------------------------------------

-- Agendar: publico definido agora, abertura na data. A lista
-- fica gravada e a varredura abre; quem ficar oculto ou inativo
-- ate la sai do publico na abertura, declarado no evento.
create or replace function public.form_schedule_open(
  p_form_id uuid, p_opens_at timestamptz, p_audience uuid[]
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
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if not public.form_can_command(p_form_id) then
    raise exception 'Formularios: so o responsavel ou o comando '
      'agenda a abertura.';
  end if;
  if v_form.status <> 'rascunho' then
    raise exception 'Formularios: so rascunho agenda abertura.';
  end if;
  if p_opens_at is null or p_opens_at <= now() then
    raise exception 'Formularios: abertura agendada precisa '
      'ser futura.';
  end if;
  if v_form.deadline_at is not null
     and v_form.deadline_at <= p_opens_at then
    raise exception 'Formularios: o prazo precisa ser depois '
      'da abertura agendada.';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(v_form.questions) q
    where q ->> 'type' not in ('secao', 'texto_apoio')
      and not coalesce((q ->> 'archived')::boolean, false)
  ) then
    raise exception 'Formularios: formulario sem pergunta para '
      'responder nao agenda abertura.';
  end if;
  perform public.form_check_combo(
    v_form.anonymous, v_form.questions);
  v_members := public.form_check_audience(
    p_form_id, v_actor, p_audience);
  delete from public.form_audience where form_id = p_form_id;
  insert into public.form_audience (form_id, member_id)
  select p_form_id, m from unnest(v_members) as m;
  update public.form_surveys
     set opens_at = p_opens_at, updated_at = now()
   where id = p_form_id;
  perform public.form_log_event(
    p_form_id, v_actor, 'abertura_agendada',
    array_length(v_members, 1) || ' pessoa(s) no publico, '
    || 'abertura em '
    || to_char(p_opens_at at time zone 'America/Bahia',
               'DD/MM/YYYY HH24:MI') || '.');
end;
$$;

revoke execute on function public.form_schedule_open(
  uuid, timestamptz, uuid[]) from public, anon;
grant execute on function public.form_schedule_open(
  uuid, timestamptz, uuid[]) to authenticated;

create or replace function public.form_cancel_schedule(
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
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if not public.form_can_command(p_form_id) then
    raise exception 'Formularios: so o responsavel ou o comando '
      'cancela o agendamento.';
  end if;
  if v_form.status <> 'rascunho' or v_form.opens_at is null then
    raise exception 'Formularios: este formulario nao tem '
      'abertura agendada para cancelar.';
  end if;
  delete from public.form_audience where form_id = p_form_id;
  update public.form_surveys
     set opens_at = null, updated_at = now()
   where id = p_form_id;
  perform public.form_log_event(
    p_form_id, v_actor, 'agendamento_cancelado', v_form.title);
end;
$$;

revoke execute on function public.form_cancel_schedule(uuid)
  from public, anon;
grant execute on function public.form_cancel_schedule(uuid)
  to authenticated;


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
  perform public.form_check_combo(
    v_form.anonymous, v_form.questions);
  if coalesce(array_length(p_audience, 1), 0) = 0 then
    -- Abrir agora um agendado usa o publico ja definido,
    -- conferido de novo na cerca e na conta oculta.
    select coalesce(array_agg(member_id), array[]::uuid[])
      into p_audience
      from public.form_audience where form_id = p_form_id;
  end if;
  v_members := public.form_check_audience(p_form_id, v_actor, p_audience);
  insert into public.form_audience (form_id, member_id)
  select p_form_id, m from unnest(v_members) as m
  on conflict (form_id, member_id) do nothing;
  update public.form_surveys
     set status = 'aberto', closed_at = null, opens_at = null,
         opened_at = now(), updated_at = now()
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
         closed_at = null, opened_at = now(), updated_at = now()
   where id = p_form_id;
  perform public.form_log_event(
    p_form_id, v_actor, 'reaberto', v_form.title);
end;
$$;


-- Varredura: abre agendado vencido, fecha prazo vencido e manda
-- lembrete programado de 3 e de 1 dia. Chamada pela tela ao
-- abrir o hub, como o fechamento por prazo ja era. Cada
-- formulario e travado na sua linha: varredura dupla nao abre
-- nem lembra duas vezes, e o teto de um lembrete por dia soma
-- manual e programado na mesma coluna.
create or replace function public.form_sweep_deadlines()
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_form public.form_surveys%rowtype;
  v_today date := (now() at time zone 'America/Bahia')::date;
  v_actions integer := 0;
  v_member uuid;
  v_removed integer;
  v_days_left integer;
  v_targets uuid[];
begin
  if public.form_actor_id() is null then
    raise exception 'Formularios: sessao sem acesso ao sistema.';
  end if;
  -- Abertura agendada vencida.
  for v_form in
    select * from public.form_surveys
     where status = 'rascunho' and opens_at is not null
       and opens_at <= now()
     order by opens_at
     for update skip locked
  loop
    if v_form.deadline_at is not null
       and v_form.deadline_at <= now() then
      update public.form_surveys
         set status = 'fechado', closed_at = now(),
             opens_at = null, updated_at = now()
       where id = v_form.id;
      perform public.form_log_event(
        v_form.id, null, 'fechado_prazo',
        'Abertura agendada passou do prazo: fechado sem abrir.');
      v_actions := v_actions + 1;
      continue;
    end if;
    delete from public.form_audience a
     where a.form_id = v_form.id
       and (public.member_is_hidden(a.member_id)
            or not exists (
              select 1 from public.profiles p
               where p.id = a.member_id and p.status = 'ativo'));
    get diagnostics v_removed = row_count;
    if not exists (
      select 1 from public.form_audience
       where form_id = v_form.id
    ) then
      update public.form_surveys
         set opens_at = null, updated_at = now()
       where id = v_form.id;
      perform public.form_log_event(
        v_form.id, null, 'agendamento_cancelado',
        'Publico ficou vazio ate a abertura: agendamento '
        || 'cancelado, formulario segue rascunho.');
      v_actions := v_actions + 1;
      continue;
    end if;
    update public.form_surveys
       set status = 'aberto', opened_at = now(), opens_at = null,
           closed_at = null, updated_at = now()
     where id = v_form.id;
    for v_member in
      select member_id from public.form_audience
       where form_id = v_form.id
    loop
      perform public.form_notify(
        v_member, 'Novo formulário para responder',
        '"' || v_form.title
        || '" está aberto para a sua resposta.');
    end loop;
    perform public.form_log_event(
      v_form.id, null, 'aberto_agendado',
      'Abertura agendada cumprida.'
      || case when v_removed > 0
              then ' ' || v_removed || ' pessoa(s) fora do '
                   || 'publico por conta oculta ou inativa.'
              else '' end);
    v_actions := v_actions + 1;
  end loop;
  -- Fechamento por prazo.
  for v_form in
    select * from public.form_surveys
     where status = 'aberto' and deadline_at is not null
       and deadline_at <= now()
     order by deadline_at
     for update skip locked
  loop
    update public.form_surveys
       set status = 'fechado', closed_at = now(),
           updated_at = now()
     where id = v_form.id;
    perform public.form_log_event(
      v_form.id, null, 'fechado_prazo',
      'Prazo encerrado: fechamento automatico.');
    v_actions := v_actions + 1;
  end loop;
  -- Lembrete programado de 3 e de 1 dia antes do prazo.
  for v_form in
    select * from public.form_surveys
     where status = 'aberto' and deadline_at is not null
       and (remind_3d or remind_1d)
     order by deadline_at
     for update skip locked
  loop
    v_days_left := (v_form.deadline_at
                    at time zone 'America/Bahia')::date - v_today;
    if v_days_left < 0 then
      continue;
    end if;
    select coalesce(array_agg(a.member_id), array[]::uuid[])
      into v_targets
      from public.form_audience a
     where a.form_id = v_form.id
       and not exists (
         select 1 from public.form_response_marks m
          where m.form_id = a.form_id
            and m.member_id = a.member_id)
       and (a.last_reminded_on is null
            or a.last_reminded_on < v_today)
       and ((v_form.remind_3d and v_days_left <= 3
             and a.reminded_3d_on is null)
            or (v_form.remind_1d and v_days_left <= 1
                and a.reminded_1d_on is null));
    if coalesce(array_length(v_targets, 1), 0) = 0 then
      continue;
    end if;
    foreach v_member in array v_targets
    loop
      perform public.form_notify(
        v_member, 'Formulário aguardando a sua resposta',
        '"' || v_form.title || '" ainda espera a sua resposta. '
        || case when v_days_left = 0
                then 'O prazo é hoje.'
                when v_days_left = 1
                then 'O prazo é amanhã.'
                else 'Faltam ' || v_days_left
                     || ' dias para o prazo.' end);
    end loop;
    update public.form_audience a
       set last_reminded_on = v_today,
           reminded_3d_on = case
             when v_form.remind_3d and v_days_left <= 3
             then v_today else a.reminded_3d_on end,
           reminded_1d_on = case
             when v_form.remind_1d and v_days_left <= 1
             then v_today else a.reminded_1d_on end
     where a.form_id = v_form.id
       and a.member_id = any (v_targets);
    perform public.form_log_event(
      v_form.id, null, 'lembrete_programado',
      array_length(v_targets, 1) || ' faltante(s) lembrado(s), '
      || v_days_left || ' dia(s) para o prazo.');
    v_actions := v_actions + array_length(v_targets, 1);
  end loop;
  return v_actions;
end;
$$;

revoke execute on function public.form_sweep_deadlines()
  from public, anon;
grant execute on function public.form_sweep_deadlines()
  to authenticated;


-- ---------------------------------------------------------------------
-- 7. Perguntas: caminho novo versiona, vaga nova promove
-- ---------------------------------------------------------------------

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
    perform public.form_check_combo(
      v_form.anonymous,
      public.form_validate_questions(
        coalesce(p_questions, '[]'::jsonb)));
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
  perform public.form_log_event(
    p_form_id, v_actor, 'perguntas_editadas',
    'Formulario ' || v_form.status || ': '
    || jsonb_array_length(v_out) || ' pergunta(s).' || v_splits);
end;
$$;

revoke execute on function public.form_save_questions(uuid, jsonb)
  from public, anon;
grant execute on function public.form_save_questions(uuid, jsonb)
  to authenticated;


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
  perform public.form_check_combo(
    coalesce(p_anonymous, false),
    public.form_validate_questions(
      coalesce(p_questions, '[]'::jsonb)));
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
  perform public.form_check_combo(
    coalesce(p_anonymous, false),
    public.form_validate_questions(
      coalesce(p_questions, '[]'::jsonb)));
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
  perform public.form_check_combo(
    coalesce(p_anonymous, false),
    public.form_validate_questions(
      coalesce(p_questions, '[]'::jsonb)));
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


-- Assinaturas novas: mensagem de confirmacao e lembrete
-- programado. As antigas seguem valendo sem tocar nesses
-- campos, para o codigo anterior nao quebrar na janela entre
-- rodar o SQL e subir o deploy.
create or replace function public.form_create_template(
  p_title text,
  p_description text,
  p_questions jsonb,
  p_anonymous boolean,
  p_allow_edit boolean,
  p_release_summary boolean,
  p_retention_days integer,
  p_confirmation_message text,
  p_remind_3d boolean,
  p_remind_1d boolean
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  v_id := public.form_create_template(
    p_title, p_description, p_questions, p_anonymous,
    p_allow_edit, p_release_summary, p_retention_days);
  update public.form_templates
     set confirmation_message =
           nullif(btrim(coalesce(p_confirmation_message, '')), ''),
         remind_3d = coalesce(p_remind_3d, false),
         remind_1d = coalesce(p_remind_1d, false),
         updated_at = now()
   where id = v_id;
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
  p_retention_days integer,
  p_confirmation_message text,
  p_remind_3d boolean,
  p_remind_1d boolean
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  perform public.form_update_template(
    p_template_id, p_title, p_description, p_questions,
    p_anonymous, p_allow_edit, p_release_summary,
    p_retention_days);
  update public.form_templates
     set confirmation_message =
           nullif(btrim(coalesce(p_confirmation_message, '')), ''),
         remind_3d = coalesce(p_remind_3d, false),
         remind_1d = coalesce(p_remind_1d, false),
         updated_at = now()
   where id = p_template_id;
end;
$$;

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
  p_template_id uuid,
  p_confirmation_message text,
  p_remind_3d boolean,
  p_remind_1d boolean
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  v_id := public.form_create(
    p_title, p_description, p_questions, p_anonymous,
    p_allow_edit, p_release_summary, p_retention_days,
    p_responsible_id, p_deadline_at, p_template_id);
  update public.form_surveys
     set confirmation_message =
           nullif(btrim(coalesce(p_confirmation_message, '')), ''),
         remind_3d = coalesce(p_remind_3d, false),
         remind_1d = coalesce(p_remind_1d, false),
         updated_at = now()
   where id = v_id;
  return v_id;
end;
$$;

-- Editar com os campos novos: rascunho muda tudo, aberto muda
-- prazo, editar resposta, resumo, confirmacao e lembretes pelo
-- comando, fechado segue so liberacao de resumo.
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
  p_deadline_at timestamptz,
  p_confirmation_message text,
  p_remind_3d boolean,
  p_remind_1d boolean
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_form public.form_surveys%rowtype;
begin
  perform public.form_update(
    p_form_id, p_title, p_description, p_questions, p_anonymous,
    p_allow_edit, p_release_summary, p_retention_days,
    p_responsible_id, p_deadline_at);
  select * into v_form from public.form_surveys
   where id = p_form_id;
  if v_form.status in ('rascunho', 'aberto', 'fechado') then
    update public.form_surveys
       set confirmation_message =
             nullif(btrim(coalesce(p_confirmation_message, '')), ''),
           remind_3d = coalesce(p_remind_3d, false),
           remind_1d = coalesce(p_remind_1d, false),
           updated_at = now()
     where id = p_form_id;
  end if;
end;
$$;

revoke execute on function public.form_create_template(
  text, text, jsonb, boolean, boolean, boolean, integer, text,
  boolean, boolean) from public, anon;
revoke execute on function public.form_update_template(
  uuid, text, text, jsonb, boolean, boolean, boolean, integer,
  text, boolean, boolean) from public, anon;
revoke execute on function public.form_create(
  text, text, jsonb, boolean, boolean, boolean, integer, uuid,
  timestamptz, uuid, text, boolean, boolean) from public, anon;
revoke execute on function public.form_update(
  uuid, text, text, jsonb, boolean, boolean, boolean, integer,
  uuid, timestamptz, text, boolean, boolean) from public, anon;
grant execute on function public.form_create_template(
  text, text, jsonb, boolean, boolean, boolean, integer, text,
  boolean, boolean) to authenticated;
grant execute on function public.form_update_template(
  uuid, text, text, jsonb, boolean, boolean, boolean, integer,
  text, boolean, boolean) to authenticated;
grant execute on function public.form_create(
  text, text, jsonb, boolean, boolean, boolean, integer, uuid,
  timestamptz, uuid, text, boolean, boolean) to authenticated;
grant execute on function public.form_update(
  uuid, text, text, jsonb, boolean, boolean, boolean, integer,
  uuid, timestamptz, text, boolean, boolean) to authenticated;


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
     template_id, confirmation_message, remind_3d, remind_1d)
  values
    (v_form.title || ' (cópia)', v_form.description,
     v_form.questions, v_form.anonymous, v_form.allow_edit,
     v_form.release_summary, v_form.retention_days, v_actor,
     v_actor, v_form.template_id, v_form.confirmation_message,
     v_form.remind_3d, v_form.remind_1d)
  returning id into v_id;
  perform public.form_log_event(
    v_id, v_actor, 'criado',
    'Duplicado de "' || v_form.title || '".');
  return v_id;
end;
$$;


-- ---------------------------------------------------------------------
-- 8. Repetir a partir do modelo, em um ato
-- ---------------------------------------------------------------------
-- Titulo e datas novos, perguntas e padroes do modelo ativo,
-- vinculo template_id mantido para comparar edicoes depois.
-- Sem publico, nasce rascunho. Com publico e data futura,
-- agenda. Com publico sem data, abre agora e avisa o publico.

create or replace function public.form_repeat_template(
  p_template_id uuid,
  p_title text,
  p_opens_at timestamptz,
  p_deadline_at timestamptz,
  p_audience uuid[]
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_template public.form_templates%rowtype;
  v_id uuid;
  v_members uuid[];
  v_member uuid;
begin
  if v_actor is null or not public.form_can_create() then
    raise exception 'Formularios: sem permissao para repetir '
      'modelo.';
  end if;
  select * into v_template from public.form_templates
   where id = p_template_id;
  if not found then
    raise exception 'Formularios: modelo nao encontrado.';
  end if;
  if v_template.status <> 'ativo' then
    raise exception 'Formularios: repetir pede modelo ativo; '
      'revise e ative o modelo antes.';
  end if;
  if coalesce(btrim(p_title), '') = '' then
    raise exception 'Formularios: repeticao sem titulo novo.';
  end if;
  if p_opens_at is not null and p_opens_at <= now() then
    raise exception 'Formularios: abertura da repeticao '
      'precisa ser futura, ou deixe sem data para abrir agora.';
  end if;
  if p_deadline_at is not null and p_deadline_at <= now() then
    raise exception 'Formularios: prazo da repeticao ja '
      'vencido.';
  end if;
  if p_opens_at is not null and p_deadline_at is not null
     and p_deadline_at <= p_opens_at then
    raise exception 'Formularios: o prazo precisa ser depois '
      'da abertura.';
  end if;
  if p_opens_at is not null
     and coalesce(array_length(p_audience, 1), 0) = 0 then
    raise exception 'Formularios: agendar a repeticao pede o '
      'publico no mesmo ato.';
  end if;
  perform public.form_check_combo(
    v_template.anonymous, v_template.questions);
  insert into public.form_surveys
    (title, description, questions, anonymous, allow_edit,
     release_summary, retention_days, responsible_id, created_by,
     template_id, deadline_at, confirmation_message, remind_3d,
     remind_1d)
  values
    (btrim(p_title), v_template.description,
     public.form_validate_questions(v_template.questions),
     v_template.anonymous, v_template.allow_edit,
     v_template.release_summary, v_template.retention_days,
     v_actor, v_actor, p_template_id, p_deadline_at,
     v_template.confirmation_message, v_template.remind_3d,
     v_template.remind_1d)
  returning id into v_id;
  if coalesce(array_length(p_audience, 1), 0) > 0 then
    v_members := public.form_check_audience(
      v_id, v_actor, p_audience);
    insert into public.form_audience (form_id, member_id)
    select v_id, m from unnest(v_members) as m;
    if p_opens_at is not null then
      update public.form_surveys
         set opens_at = p_opens_at, updated_at = now()
       where id = v_id;
    else
      update public.form_surveys
         set status = 'aberto', opened_at = now(),
             updated_at = now()
       where id = v_id;
      foreach v_member in array v_members
      loop
        perform public.form_notify(
          v_member, 'Novo formulário para responder',
          '"' || btrim(p_title)
          || '" está aberto para a sua resposta.');
      end loop;
    end if;
  end if;
  perform public.form_log_event(
    v_id, v_actor, 'criado',
    'Repetido do modelo "' || v_template.title || '" como "'
    || btrim(p_title) || '", vinculo com o modelo mantido.');
  return v_id;
end;
$$;

revoke execute on function public.form_repeat_template(
  uuid, text, timestamptz, timestamptz, uuid[])
  from public, anon;
grant execute on function public.form_repeat_template(
  uuid, text, timestamptz, timestamptz, uuid[])
  to authenticated;
