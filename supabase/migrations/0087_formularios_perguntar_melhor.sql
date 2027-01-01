-- Calangoverso: 0087, formularios onda M1, perguntar melhor.
--
-- Revisao REVISAO-FORMULARIOS-MELHORIAS.md (2026-12-31), onda M1
-- somente: Outro com texto livre em escolha unica e caixas,
-- validacao simples (minimo e maximo de selecoes, limite de
-- caracteres, numero inteiro ou decimal), hora e data com hora,
-- grade generica de dias por turnos configuravel (decisao 1 da
-- revisao) e matriz de escala, ordenacao de prioridades, opcoes
-- dinamicas de subsistema, nucleo, prototipo e pessoa do cadastro
-- vivo congeladas no texto ao responder, e modelos de partida
-- atualizados em rascunho. Importar pergunta e colar opcoes sao
-- editor, sem banco novo. M2 a M5 nao entram aqui: sem logica
-- condicional, sem vaga, sem cruzamento, sem quiz.
--
-- Sem tabela nem coluna nova: pergunta e resposta seguem em jsonb.
-- Campos novos da pergunta: allow_other, min_selections,
-- max_selections, max_chars, number_kind, rows, columns e
-- dynamic_source. Tipos novos: hora, data_hora, grade,
-- matriz_escala e ordenacao. Outro grava como "Outro: texto" na
-- propria resposta. Grade grava objeto linha para lista de
-- colunas; matriz grava objeto item para nota; ordenacao grava a
-- lista na ordem escolhida.
--
-- Servidor recusa invalido: form_validate_questions e
-- form_validate_answers sao redefinidas com as regras novas, e
-- opcao dinamica e conferida no cadastro vivo ao responder.
-- Pessoa dinamica e so ativa e visivel: conta oculta fica fora,
-- como no publico. Permissoes, anonima sem vinculo, selo sem
-- leitura e CalangoGPT fora seguem como na 0085, sem mudanca.
-- Pergunta respondida que muda de definicao (linhas, colunas,
-- fonte dinamica, limites e afins) ganha versao nova, como ja
-- acontecia com rotulo, tipo e opcoes.
--
-- Aditiva e idempotente: rodar duas vezes nao duplica nada.
-- Aplicar depois da 0086. SCHEMA_MIGRATION e a ultima migration
-- versionada no codigo, nao a versao medida no banco.

-- ---------------------------------------------------------------------
-- 1. Opcao dinamica conferida no cadastro vivo
-- ---------------------------------------------------------------------
-- O texto gravado na resposta e o rotulo do cadastro no momento
-- de responder. Renomear depois nao muda resposta antiga, e
-- responder com rotulo que nao existe mais e recusado.

create or replace function public.form_dynamic_option_exists(
  p_source text, p_value text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case p_source
    when 'subsistema' then exists (
      select 1 from public.subsystems s
       where s.is_active and s.name = p_value)
    when 'nucleo' then exists (
      select 1 from public.gestao_nucleos n
       where n.is_active and n.name = p_value)
    when 'prototipo' then exists (
      select 1 from public.prototypes pr
       where pr.name = p_value)
    when 'pessoa' then exists (
      select 1 from public.profiles p
       where p.status = 'ativo'
         and not coalesce(p.is_hidden, false)
         and coalesce(nullif(btrim(p.display_name), ''),
                      p.full_name) = p_value)
    else false
  end;
$$;

comment on function public.form_dynamic_option_exists(text, text) is
  'Formularios M1 (0087): opcao dinamica existe no cadastro vivo '
  '(subsistema e nucleo ativos, prototipo, pessoa ativa e '
  'visivel; conta oculta fora). A resposta guarda o texto do '
  'rotulo congelado ao responder.';

revoke execute on function public.form_dynamic_option_exists(
  text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Validacao de perguntas com os tipos e limites da M1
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
      'dynamic_source', v_dynamic);
  end loop;
  return v_out;
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Validacao de respostas com as regras da M1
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
-- 4. Pergunta respondida: definicao nova ganha versao nova
-- ---------------------------------------------------------------------
-- Mesma regra da 0085, comparando tambem os campos da M1. Ajuda,
-- obrigatoriedade e arquivamento nao criam versao: nao mudam o
-- sentido da resposta antiga.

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
               coalesce(v_old_q ->> 'max', '')) then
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

revoke execute on function public.form_save_questions(uuid, jsonb)
  from public, anon;
grant execute on function public.form_save_questions(uuid, jsonb)
  to authenticated;

-- ---------------------------------------------------------------------
-- 5. Modelos de partida atualizados, em rascunho
-- ---------------------------------------------------------------------
-- Disponibilidade vira grade somente se o modelo de partida da
-- 0085 estiver intocado em rascunho (mesmas tres perguntas da
-- semente). Modelo ja editado pela equipe nao e tocado.
-- Prioridade do semestre entra como quinto modelo de partida.

update public.form_templates t
   set description =
         'Grade de dias e turnos livres para montar escala de '
         || 'oficina, reuniao e treinamento. Modelo de partida: '
         || 'revise as perguntas com o comando antes de ativar.',
       questions = public.form_validate_questions('[
         {"id":"q1","key":"disponibilidade","label":"Em quais dias e turnos você costuma estar livre?","type":"grade","required":true,"rows":["Segunda","Terça","Quarta","Quinta","Sexta","Sábado","Domingo"],"columns":["Manhã","Tarde","Noite"],"help":"Marque cada combinação de dia e turno em que você consegue participar."},
         {"id":"q2","key":"horas_semana","label":"Quantas horas por semana você consegue dedicar à equipe?","type":"numero","required":true,"min":0,"max":80,"number_kind":"inteiro"},
         {"id":"q3","key":"observacoes","label":"Observações sobre a sua agenda","type":"texto_longo","required":false,"max_chars":500}
       ]'::jsonb),
       updated_at = now()
 where t.title = 'Disponibilidade de horários'
   and t.created_by is null
   and t.status = 'rascunho'
   and jsonb_array_length(t.questions) = 3
   and exists (select 1 from jsonb_array_elements(t.questions) q
                where q ->> 'key' = 'dias')
   and exists (select 1 from jsonb_array_elements(t.questions) q
                where q ->> 'key' = 'turnos')
   and not exists (select 1 from jsonb_array_elements(t.questions) q
                    where q ->> 'type' = 'grade');

insert into public.form_templates
  (title, description, status, questions, anonymous, allow_edit,
   release_summary, created_by)
select 'Prioridade do semestre',
       'Ordenação das frentes do semestre para a gestão decidir '
       || 'com a posição média de cada uma. Modelo de partida: '
       || 'revise as perguntas com o comando antes de ativar e '
       || 'troque as opções pelas frentes reais.',
       'rascunho',
       public.form_validate_questions('[
         {"id":"q1","key":"prioridades","label":"Ordene as frentes da mais importante para a menos importante neste semestre","type":"ordenacao","required":true,"options":["Protótipo e oficina","Treinamento da equipe","Patrocínio e recursos","Competição e logística","Gestão e processos"]},
         {"id":"q2","key":"justificativa","label":"Por que a primeira colocada vem antes das outras?","type":"texto_longo","required":false,"max_chars":500}
       ]'::jsonb),
       false, true, false, null
where not exists (
  select 1 from public.form_templates t
  where t.title = 'Prioridade do semestre'
    and t.created_by is null);
