-- Calangoverso: 0089, formularios onda M4, ler com profundidade.
--
-- Revisao REVISAO-FORMULARIOS-MELHORIAS.md (2026-12-31), onda M4
-- somente: cruzamento por subsistema principal, nucleo de Gestao,
-- cargo e temporada de ingresso; evolucao dos envios no tempo e
-- funil por secao na tela; tabela com busca, filtro e ordenacao e
-- exportacao registrada do recorte ou do todo, declarado;
-- relatorio imprimivel do resumo no padrao da casa e palavra
-- frequente do texto livre declarada como contagem, na tela.
-- M3 e M5 nao entram: sem resposta virando acao, sem quiz nem
-- coeditor.
--
-- Cruzamento: o envio carimba na resposta o rotulo do recorte da
-- pessoa naquele momento (subsistema principal, nucleo, cargo,
-- temporada de ingresso). E rotulo de grupo, nunca a pessoa. Na
-- anonima a resposta continua sem member_id e sem vinculo com a
-- marca; o carimbo e o que permite cruzar sem identificar, e ele
-- so sai do servidor agregado pela RPC form_cross_tab, com celula
-- minima de 5 respostas por recorte na anonima: recorte abaixo do
-- minimo nao e detalhado, so contado como omitido. Linha anonima
-- continua ilegivel direto por RLS, como na 0085, entao o carimbo
-- nao vaza por select. Resposta anterior a esta migration nao tem
-- carimbo: na identificada o cruzamento usa o cadastro atual da
-- pessoa, na anonima cai no recorte sem registro, declarado.
-- Editar a propria resposta atualiza o carimbo para o recorte do
-- ultimo envio.
--
-- Funil: abertura nao era registrada. form_progress_events guarda
-- o evento minimo sem conteudo: pessoa, formulario e chave da
-- secao (vazia na abertura, chave da secao na primeira resposta
-- dada naquele trecho). Nunca guarda o que foi respondido, entao
-- o funil nao expoe resposta de quem nao enviou. Leitura direta so
-- da propria linha; quem le respostas recebe so contagem agregada
-- pela RPC form_funnel, sem nome de ninguem. Envio anterior a M4
-- nao tem evento e aparece so em enviados, declarado na tela.
--
-- Exportacao: form_log_export_scoped registra tipo, escopo
-- declarado (todo ou recorte) e quantas linhas de quantas, sem
-- conteudo no log. Na anonima o todo e o recorte pedem o minimo
-- de 5, como o resumo. A RPC antiga form_log_export segue valendo.
--
-- Permissoes, selo sem leitura, conta oculta fora do publico e
-- CalangoGPT fora seguem como na 0085, sem mudanca: cruzamento e
-- funil pedem form_can_read_responses, o mesmo cerca do resumo.
--
-- Aditiva e idempotente: rodar duas vezes nao duplica nada.
-- Aplicar depois da 0088. SCHEMA_MIGRATION e a ultima migration
-- versionada no codigo, nao a versao medida no banco.

-- ---------------------------------------------------------------------
-- 1. Carimbo de recorte na resposta e evento minimo de funil
-- ---------------------------------------------------------------------

alter table public.form_responses
  add column if not exists cross_subsystem text;
alter table public.form_responses
  add column if not exists cross_nucleo text;
alter table public.form_responses
  add column if not exists cross_role text;
alter table public.form_responses
  add column if not exists cross_season text;

comment on column public.form_responses.cross_subsystem is
  'M4 (0089): subsistema principal de quem respondeu, congelado '
  'no envio para o cruzamento. Rotulo de grupo, nunca a pessoa. '
  'Na anonima so sai agregado com celula minima de 5.';
comment on column public.form_responses.cross_nucleo is
  'M4 (0089): nucleo de Gestao de quem respondeu, congelado no '
  'envio para o cruzamento. Sem nucleo fica nulo.';
comment on column public.form_responses.cross_role is
  'M4 (0089): cargo de quem respondeu, congelado no envio para '
  'o cruzamento.';
comment on column public.form_responses.cross_season is
  'M4 (0089): temporada de ingresso de quem respondeu, congelada '
  'no envio para o cruzamento.';

create table if not exists public.form_progress_events (
  form_id uuid not null
    references public.form_surveys (id) on delete cascade,
  member_id uuid not null references public.profiles (id)
    on delete cascade,
  -- Vazia e a abertura; senao e a chave da secao alcancada.
  section_key text not null default '',
  created_at timestamptz not null default now(),
  primary key (form_id, member_id, section_key)
);
create index if not exists form_progress_events_form_idx
  on public.form_progress_events (form_id, section_key);

comment on table public.form_progress_events is
  'Funil de formularios (0089): evento minimo sem conteudo. '
  'Chave vazia e a abertura; chave de secao e a primeira resposta '
  'dada naquele trecho. Nunca guarda o que foi respondido. '
  'Leitura direta so da propria linha; quem le respostas recebe '
  'so contagem agregada pela RPC form_funnel.';

alter table public.form_progress_events enable row level security;
revoke all on public.form_progress_events from anon, authenticated;
grant select on public.form_progress_events to authenticated;
drop policy if exists form_progress_events_select
  on public.form_progress_events;
create policy form_progress_events_select
  on public.form_progress_events
  for select to authenticated
  using (member_id = auth.uid());

-- ---------------------------------------------------------------------
-- 2. Rotulos do recorte de uma pessoa, do cadastro vivo
-- ---------------------------------------------------------------------

create or replace function public.form_cross_labels(p_user uuid)
returns table (
  subsystem text, nucleo text, role text, season text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    coalesce(
      (select s.name
         from public.subsystem_members sm
         join public.subsystems s on s.id = sm.subsystem_id
        where sm.user_id = p_user and sm.is_primary
        limit 1),
      (select s.name
         from public.profiles p
         join public.subsystems s
           on s.id = p.primary_subsystem_id
        where p.id = p_user)),
    (select n.name
       from public.nucleo_members nm
       join public.gestao_nucleos n on n.id = nm.nucleo_id
      where nm.user_id = p_user
      order by nm.is_primary desc, nm.is_leader desc
      limit 1),
    (select r.label
       from public.user_roles ur
       join public.roles r on r.id = ur.role_id
      where ur.user_id = p_user
      order by case r.slug
        when 'capitania' then 0
        when 'vice-capitania' then 1
        when 'gerente' then 2
        when 'lider_subsistema' then 3
        when 'membro' then 4
        when 'trainee' then 5
        when 'orientador' then 6
        else 7 end
      limit 1),
    coalesce(
      (select s.name || ' (' || s.year || ')'
         from public.profiles p
         join public.seasons s on s.id = p.entry_season_id
        where p.id = p_user),
      (select p.entry_year::text
         from public.profiles p
        where p.id = p_user and p.entry_year is not null));
$$;

revoke execute on function public.form_cross_labels(uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Envio com carimbo de recorte, resto igual a 0088
-- ---------------------------------------------------------------------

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
  v_cross record;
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
  select * into v_cross from public.form_cross_labels(v_actor);
  if v_form.anonymous then
    if exists (
      select 1 from public.form_response_marks m
      where m.form_id = p_form_id and m.member_id = v_actor
    ) then
      raise exception 'Formularios: resposta anonima ja enviada '
        'e nao pode ser editada, porque ela nao tem vinculo com '
        'voce.';
    end if;
    insert into public.form_responses
      (form_id, member_id, answers, cross_subsystem, cross_nucleo,
       cross_role, cross_season)
    values (p_form_id, null, p_answers, v_cross.subsystem,
      v_cross.nucleo, v_cross.role, v_cross.season);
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
         set answers = p_answers, updated_at = now(),
             cross_subsystem = v_cross.subsystem,
             cross_nucleo = v_cross.nucleo,
             cross_role = v_cross.role,
             cross_season = v_cross.season
       where id = v_existing;
      update public.form_response_marks
         set responded_at = now()
       where form_id = p_form_id and member_id = v_actor;
      perform public.form_log_event(
        p_form_id, v_actor, 'resposta_editada', v_form.title);
    else
      insert into public.form_responses
        (form_id, member_id, answers, cross_subsystem,
         cross_nucleo, cross_role, cross_season)
      values (p_form_id, v_actor, p_answers, v_cross.subsystem,
        v_cross.nucleo, v_cross.role, v_cross.season);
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
-- 4. Funil: registrar o evento minimo e ler so a contagem
-- ---------------------------------------------------------------------

create or replace function public.form_record_progress(
  p_form_id uuid, p_section_key text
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
  v_key text := coalesce(btrim(p_section_key), '');
begin
  select * into v_form from public.form_surveys
   where id = p_form_id;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if v_actor is null then
    raise exception 'Formularios: sessao sem acesso ao sistema.';
  end if;
  if v_form.status <> 'aberto' then
    raise exception 'Formularios: formulario nao esta aberto '
      'para resposta.';
  end if;
  if not public.form_is_audience(p_form_id, v_actor) then
    raise exception 'Formularios: voce nao esta no publico deste '
      'formulario.';
  end if;
  if v_key <> '' and not exists (
    select 1
      from jsonb_array_elements(v_form.questions) q
     where q ->> 'key' = v_key
       and q ->> 'type' = 'secao'
       and coalesce((q ->> 'archived')::boolean, false) = false
  ) then
    raise exception 'Formularios: secao nao encontrada neste '
      'formulario.';
  end if;
  -- Chegar numa secao tambem prova a abertura. Sem conteudo:
  -- so a chave do trecho, uma vez por pessoa.
  insert into public.form_progress_events
    (form_id, member_id, section_key)
  values (p_form_id, v_actor, '')
  on conflict do nothing;
  if v_key <> '' then
    insert into public.form_progress_events
      (form_id, member_id, section_key)
    values (p_form_id, v_actor, v_key)
    on conflict do nothing;
  end if;
end;
$$;

create or replace function public.form_funnel(p_form_id uuid)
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
    raise exception 'Formularios: sem permissao para o funil '
      'deste formulario.';
  end if;
  with segments as (
    select ''::text as key, 'Início'::text as label, 0 as ord
    union all
    select q ->> 'key', coalesce(q ->> 'label', q ->> 'key'),
           (row_number() over ())::integer
      from jsonb_array_elements(v_form.questions)
        with ordinality as item(q, pos)
     where q ->> 'type' = 'secao'
  ),
  ordered as (
    select key, label,
           row_number() over (order by ord, key)::integer as pos
      from segments
  ),
  reached as (
    select o.key, o.label, o.pos,
           count(distinct e.member_id)::integer as reached
      from ordered o
      left join public.form_progress_events e
        on e.form_id = p_form_id and e.section_key = o.key
     group by o.key, o.label, o.pos
  ),
  stopped as (
    select o.key,
           count(distinct e.member_id)::integer as stopped
      from ordered o
      join public.form_progress_events e
        on e.form_id = p_form_id and e.section_key = o.key
     where not exists (
             select 1
               from public.form_progress_events later
               join ordered o2
                 on o2.key = later.section_key and o2.pos > o.pos
              where later.form_id = p_form_id
                and later.member_id = e.member_id)
       and not exists (
             select 1 from public.form_response_marks m
              where m.form_id = p_form_id
                and m.member_id = e.member_id)
     group by o.key
  )
  select jsonb_build_object(
    'audience', (select count(*)::integer
                   from public.form_audience
                  where form_id = p_form_id),
    'opened', (select count(distinct member_id)::integer
                 from public.form_progress_events
                where form_id = p_form_id and section_key = ''),
    'submitted', (select count(*)::integer
                    from public.form_response_marks
                   where form_id = p_form_id),
    'sections', coalesce((
      select jsonb_agg(jsonb_build_object(
               'key', r.key, 'label', r.label,
               'reached', r.reached,
               'stopped', coalesce(s.stopped, 0))
             order by r.pos)
        from reached r
        left join stopped s on s.key = r.key), '[]'::jsonb))
    into v_result;
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Cruzamento agregado, com celula minima na anonima
-- ---------------------------------------------------------------------

create or replace function public.form_cross_tab(
  p_form_id uuid, p_dimension text, p_question_key text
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
  v_question jsonb;
  v_type text;
  v_missing text;
  v_total_responses integer;
  v_result jsonb;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if v_actor is null
     or not public.form_can_read_responses(p_form_id) then
    raise exception 'Formularios: sem permissao para o '
      'cruzamento deste formulario.';
  end if;
  if p_dimension not in
      ('subsistema', 'nucleo', 'cargo', 'temporada') then
    raise exception 'Formularios: recorte de cruzamento '
      'invalido.';
  end if;
  select q into v_question
    from jsonb_array_elements(v_form.questions) q
   where q ->> 'key' = p_question_key
   limit 1;
  if v_question is null then
    raise exception 'Formularios: pergunta nao encontrada neste '
      'formulario.';
  end if;
  v_type := v_question ->> 'type';
  if v_type not in ('escolha_unica', 'lista_suspensa',
      'caixas_selecao', 'sim_nao', 'aceite', 'escala', 'numero') then
    raise exception 'Formularios: esta pergunta nao entra no '
      'cruzamento; grade, matriz, ordenacao e texto tem leitura '
      'propria no resumo.';
  end if;
  if v_form.anonymous then
    select count(*) into v_total_responses
      from public.form_responses where form_id = p_form_id;
    if v_total_responses < 5 then
      raise exception 'Formularios: cruzamento anonimo so abre '
        'com 5 respostas ou mais; agora sao %.', v_total_responses;
    end if;
  end if;
  v_missing := case p_dimension
    when 'subsistema' then 'Sem subsistema principal registrado'
    when 'nucleo' then 'Sem núcleo de Gestão registrado'
    when 'cargo' then 'Sem cargo registrado'
    else 'Sem temporada de ingresso registrada' end;

  with entries as (
    select
      coalesce(
        case p_dimension
          when 'subsistema' then r.cross_subsystem
          when 'nucleo' then r.cross_nucleo
          when 'cargo' then r.cross_role
          else r.cross_season end,
        case when r.member_id is not null then
          case p_dimension
            when 'subsistema' then labels.subsystem
            when 'nucleo' then labels.nucleo
            when 'cargo' then labels.role
            else labels.season end
        end,
        v_missing) as grp,
      r.answers -> p_question_key as value
    from public.form_responses r
    left join lateral public.form_cross_labels(r.member_id) labels
      on r.member_id is not null
    where r.form_id = p_form_id
      and r.answers ? p_question_key
      and (r.answers -> p_question_key) <> 'null'::jsonb
      and (r.answers -> p_question_key) <> '""'::jsonb
      and (r.answers -> p_question_key) <> '[]'::jsonb
  ),
  picked as (
    -- Uma linha por opcao marcada; Outro agrupa sem o texto.
    select grp, label from entries,
      lateral (
        select case
          when v_type = 'caixas_selecao' then
            case when item like 'Outro: %' then 'Outro'
                 else item end
          when v_type in ('escolha_unica', 'lista_suspensa') then
            case when value #>> '{}' like 'Outro: %'
                 then 'Outro' else value #>> '{}' end
          when v_type = 'sim_nao' then
            case when value = 'true'::jsonb then 'Sim'
                 else 'Não' end
          when v_type = 'aceite' then
            case when value = 'true'::jsonb then 'Aceito'
                 else 'Não aceito' end
          when v_type = 'escala' then value #>> '{}'
          else null end as label
        from (
          select jsonb_array_elements_text(
            case when jsonb_typeof(value) = 'array' then value
                 else '[]'::jsonb end) as item
          union all
          select null where jsonb_typeof(value) <> 'array'
        ) items
      ) opt
    where label is not null
  ),
  declared as (
    select jsonb_array_elements_text(
      coalesce(v_question -> 'options', '[]'::jsonb)) as label
    union
    select 'Outro' where coalesce(
      (v_question ->> 'allow_other')::boolean, false)
    union
    select unnest(case v_type
      when 'sim_nao' then array['Sim', 'Não']
      when 'aceite' then array['Aceito', 'Não aceito']
      else array[]::text[] end)
  ),
  group_totals as (
    select grp, count(*)::integer as total,
      case when v_type in ('escala', 'numero') then
        round(avg((value #>> '{}')::numeric), 2) end as average,
      case when v_type in ('escala', 'numero') then
        min((value #>> '{}')::numeric) end as min_value,
      case when v_type in ('escala', 'numero') then
        max((value #>> '{}')::numeric) end as max_value
    from entries
    group by grp
  ),
  option_counts as (
    select grp, label, count(*)::integer as count
      from picked
     group by grp, label
  ),
  group_options as (
    select g.grp,
      coalesce(jsonb_agg(jsonb_build_object(
        'label', labels.label,
        'count', coalesce(oc.count, 0),
        'percent', case when g.total = 0 then 0
          else round(coalesce(oc.count, 0) * 100.0 / g.total)
          end)
        order by labels.ord, labels.label), '[]'::jsonb) as options
    from group_totals g
    left join (
      select label, min(ord) as ord from (
        select label, 0 as ord from declared
        union all
        select distinct label, 1 from option_counts
      ) all_labels
      group by label
    ) labels on true
    left join option_counts oc
      on oc.grp = g.grp and oc.label = labels.label
    where labels.label is not null
    group by g.grp
  ),
  visible as (
    select * from group_totals
     where not v_form.anonymous or total >= 5
  )
  select jsonb_build_object(
    'anonymous', v_form.anonymous,
    'min_cell', 5,
    'total', coalesce((select sum(total)::integer
                          from group_totals), 0),
    'suppressed_groups', (select count(*)::integer
                            from group_totals
                           where v_form.anonymous
                             and total < 5),
    'suppressed_responses', coalesce((
      select sum(total)::integer from group_totals
       where v_form.anonymous and total < 5), 0),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
               'label', v.grp, 'total', v.total,
               'options', coalesce(go.options, '[]'::jsonb),
               'average', v.average,
               'min', v.min_value, 'max', v.max_value)
             order by v.total desc, v.grp)
        from visible v
        left join group_options go on go.grp = v.grp),
      '[]'::jsonb))
    into v_result;

  perform public.form_log_event(
    p_form_id, v_actor, 'cruzamento_lido',
    p_dimension || ' x ' || p_question_key);
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Exportacao registrada do recorte ou do todo, declarado
-- ---------------------------------------------------------------------

create or replace function public.form_log_export_scoped(
  p_form_id uuid, p_kind text, p_scope text,
  p_rows integer, p_total integer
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
  if p_kind not in ('csv', 'planilha')
     or p_scope not in ('todo', 'recorte')
     or p_rows is null or p_total is null
     or p_rows < 0 or p_total < p_rows then
    raise exception 'Formularios: exportacao declarada invalida.';
  end if;
  if v_form.anonymous then
    select count(*) into v_count from public.form_responses
     where form_id = p_form_id;
    if v_count < 5 then
      raise exception 'Formularios: exportacao anonima so com 5 '
        'respostas ou mais; agora sao %.', v_count;
    end if;
    if p_scope = 'recorte' and p_rows < 5 then
      raise exception 'Formularios: recorte anonimo so exporta '
        'com 5 linhas ou mais, para o filtro nao identificar '
        'ninguem.';
    end if;
  end if;
  perform public.form_log_event(
    p_form_id, v_actor, 'exportacao',
    p_kind || ' ' || p_scope || ' ' || p_rows || ' de ' || p_total);
end;
$$;

-- ---------------------------------------------------------------------
-- 7. Grants das RPCs novas
-- ---------------------------------------------------------------------

revoke execute on function public.form_record_progress(uuid, text)
  from public, anon;
revoke execute on function public.form_funnel(uuid)
  from public, anon;
revoke execute on function public.form_cross_tab(uuid, text, text)
  from public, anon;
revoke execute on function public.form_log_export_scoped(
  uuid, text, text, integer, integer) from public, anon;
grant execute on function public.form_record_progress(uuid, text)
  to authenticated;
grant execute on function public.form_funnel(uuid)
  to authenticated;
grant execute on function public.form_cross_tab(uuid, text, text)
  to authenticated;
grant execute on function public.form_log_export_scoped(
  uuid, text, text, integer, integer) to authenticated;
