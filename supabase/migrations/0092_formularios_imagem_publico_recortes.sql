-- Calangoverso: 0092, formularios imagem e publico com varios
-- recortes.
--
-- Pedido de Marcelo (2027-01-01): anexar imagem nas perguntas
-- dos formularios e em blocos fora da pergunta, e selecionar
-- dois ou mais recortes do publico, como dois cargos, valendo
-- para os outros publicos tambem.
--
-- Imagem: campo image_path e image_alt na pergunta (jsonb),
-- valendo para pergunta respondivel, secao e texto de apoio, e
-- tipo novo imagem para o bloco solto entre perguntas, com
-- legenda opcional no rotulo e sem coletar resposta. O arquivo
-- mora no bucket privado formularios, no prefixo de quem
-- enviou, otimizado no navegador com lado maior ate 1600 px e
-- teto gravado de 800 KB, abaixo do limite de 1 MB do bucket.
-- Transparencia que ja existe e mantida. Data URL e recusada
-- no servidor para nao inchar o jsonb: ela so existe no demo
-- marcado, que nao passa pelo servidor. Leitura do arquivo so
-- de quem ja le o formulario ou o modelo que mostra a imagem,
-- de quem enviou e de quem le a pergunta no banco do escopo,
-- por policy. Envio so de quem cria formulario ou de coeditor
-- convidado, sempre no proprio prefixo. Selo sozinho nao envia
-- nem le. Trocar a imagem ou o texto alternativo de pergunta
-- ja respondida versiona a pergunta como trocar o rotulo: a
-- antiga arquiva com a imagem dela e a nova entra no lugar,
-- sem mudar o sentido da resposta antiga em silencio. Remover
-- a imagem do editor nao apaga o arquivo do bucket, porque a
-- versao arquivada e outros formularios podem apontar para o
-- mesmo caminho.
--
-- Publico com varios recortes: uniao de recortes do mesmo
-- tipo, resolvida na tela. Marcar Cargo Lider e Cargo Gerente
-- inclui quem estiver em qualquer um dos dois, pessoa contada
-- uma vez; vale igual para subsistema, nucleo, temporada de
-- ingresso e competicao. Pessoas nomeadas ja era multiplo e
-- equipe toda continua sem recorte e so do comando. O
-- servidor nao muda: ja recebe a lista nominal de uuid,
-- deduplica, confere ativo, conta oculta e cerca pessoa a
-- pessoa em form_check_audience e grava em form_audience com
-- chave primaria por pessoa. Publico nominal congelado e
-- cerca de escopo intactos, sem RPC nova.
--
-- Aditiva e idempotente: rodar duas vezes nao duplica nada.
-- Aplicar depois da 0091. SCHEMA_MIGRATION e a ultima migration
-- versionada no codigo, nao a versao medida no banco.

-- ---------------------------------------------------------------------
-- 1. Bucket privado das imagens de pergunta e de bloco
-- ---------------------------------------------------------------------

insert into storage.buckets
  (id, name, public, file_size_limit, allowed_mime_types)
values
  ('formularios', 'formularios', false, 1048576,
   array['image/webp', 'image/png', 'image/jpeg'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Leitura: quem enviou, quem ja le o formulario que mostra a
-- imagem (criador, responsavel, comando, colaborador e publico
-- depois da abertura, pela mesma form_can_read_form da tela),
-- quem le o modelo que mostra a imagem, pelo mesmo criterio da
-- policy de modelos, e quem le a pergunta no banco do escopo,
-- pelo mesmo criterio da policy do banco. Fora disso, nem com
-- o caminho na mao: o arquivo e privado e a exibicao usa URL
-- assinada curta.
drop policy if exists formularios_imagens_select
  on storage.objects;
create policy formularios_imagens_select
  on storage.objects
  for select to authenticated
  using (
    bucket_id = 'formularios'
    and public.form_actor_id() is not null
    and (
      split_part(name, '/', 1) = auth.uid()::text
      or exists (
        select 1
          from public.form_surveys f,
               jsonb_array_elements(f.questions) q
         where q ->> 'image_path' = name
           and public.form_can_read_form(f.id))
      or exists (
        select 1
          from public.form_templates t,
               jsonb_array_elements(t.questions) q
         where q ->> 'image_path' = name
           and public.form_can_create()
           and (t.created_by = auth.uid()
                or t.created_by is null
                or t.status = 'ativo'
                or public.has_permission('forms.manage_all')))
      or exists (
        select 1
          from public.form_question_bank b
         where b.question ->> 'image_path' = name
           and (b.owner_id = auth.uid()
                or public.has_permission('forms.manage_all')
                or (not b.archived
                    and public.form_can_create()
                    and b.owner_id is not null
                    and public.signature_shares_scope(
                          b.owner_id, auth.uid()))))
    ));

-- Envio e troca: so no proprio prefixo, por quem cria
-- formulario ou por coeditor convidado de algum formulario.
-- Selo sozinho nao cria, entao nao envia.
drop policy if exists formularios_imagens_insert
  on storage.objects;
create policy formularios_imagens_insert
  on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'formularios'
    and split_part(name, '/', 1) = auth.uid()::text
    and public.form_actor_id() is not null
    and (public.form_can_create()
         or exists (
           select 1 from public.form_collaborators c
            where c.member_id = auth.uid()
              and c.role = 'coeditor')));

drop policy if exists formularios_imagens_update
  on storage.objects;
create policy formularios_imagens_update
  on storage.objects
  for update to authenticated
  using (
    bucket_id = 'formularios'
    and split_part(name, '/', 1) = auth.uid()::text
    and public.form_actor_id() is not null
    and (public.form_can_create()
         or exists (
           select 1 from public.form_collaborators c
            where c.member_id = auth.uid()
              and c.role = 'coeditor')))
  with check (
    bucket_id = 'formularios'
    and split_part(name, '/', 1) = auth.uid()::text);

-- Apagar arquivo e do dono do prefixo. A tela nao apaga ao
-- remover a imagem do editor, porque versao arquivada e outro
-- formulario podem apontar para o mesmo caminho.
drop policy if exists formularios_imagens_delete
  on storage.objects;
create policy formularios_imagens_delete
  on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'formularios'
    and split_part(name, '/', 1) = auth.uid()::text
    and public.form_actor_id() is not null
    and (public.form_can_create()
         or exists (
           select 1 from public.form_collaborators c
            where c.member_id = auth.uid()
              and c.role = 'coeditor')));

-- ---------------------------------------------------------------------
-- 2. Validacao de perguntas com imagem e bloco de imagem
-- ---------------------------------------------------------------------
-- Mesma funcao da 0088, com o tipo imagem, image_path e
-- image_alt validados e preservados na normalizacao. Bloco de
-- imagem nao coleta resposta: required nasce falso e a
-- validacao de respostas nao exige nada dele, como secao e
-- texto de apoio.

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
       or (coalesce(btrim(v_q ->> 'label'), '') = ''
           and coalesce(v_q ->> 'type', '') <> 'imagem') then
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
                      'texto_apoio', 'imagem') then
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
    -- 0092: imagem anexada a pergunta ou bloco e bloco de
    -- imagem solto. O caminho e arquivo do bucket privado
    -- formularios no prefixo de quem enviou; data URL e
    -- recusada aqui para nao inchar o jsonb, ela so existe no
    -- demo marcado, que nao passa pelo servidor.
    if nullif(btrim(coalesce(v_q ->> 'image_path', '')), '')
         is not null
       and btrim(v_q ->> 'image_path') !~
         '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|png|jpg)$' then
      raise exception 'Formularios: imagem de % nao e arquivo '
        'valido do bucket de formularios. Envie a imagem de '
        'novo pelo editor.',
        coalesce(nullif(btrim(v_q ->> 'label'), ''),
                 'bloco de imagem');
    end if;
    if v_type = 'imagem'
       and nullif(btrim(coalesce(v_q ->> 'image_path', '')), '')
             is null then
      raise exception 'Formularios: bloco de imagem precisa de '
        'uma imagem enviada. Anexe a imagem ou tire o bloco.';
    end if;
    if char_length(coalesce(v_q ->> 'image_alt', '')) > 300 then
      raise exception 'Formularios: texto alternativo da imagem '
        'de % passa de 300 caracteres.',
        coalesce(nullif(btrim(v_q ->> 'label'), ''),
                 'bloco de imagem');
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
      'required', case when v_type in ('secao', 'texto_apoio',
                                     'imagem')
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
        then v_q -> 'slot_limits' else '{}'::jsonb end,
      'image_path', nullif(btrim(coalesce(
        v_q ->> 'image_path', '')), ''),
      'image_alt', nullif(btrim(coalesce(
        v_q ->> 'image_alt', '')), ''));
  end loop;
  return v_out;
end;
$$;

revoke execute on function public.form_validate_questions(jsonb)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Salvar perguntas versionando troca de imagem respondida
-- ---------------------------------------------------------------------
-- Mesma funcao da 0091, com image_path e image_alt na lista do
-- que versiona pergunta ja respondida.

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
               coalesce(v_old_q -> 'branch_rules', '[]'::jsonb)
            or coalesce(v_new_q ->> 'image_path', '') <>
               coalesce(v_old_q ->> 'image_path', '')
            or coalesce(v_new_q ->> 'image_alt', '') <>
               coalesce(v_old_q ->> 'image_alt', ''))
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

revoke execute on function public.form_save_questions(uuid, jsonb)
  from public, anon;
grant execute on function public.form_save_questions(uuid, jsonb)
  to authenticated;
