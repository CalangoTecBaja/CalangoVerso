-- Calangoverso: 0071, taxonomia nova do RIC (T1 da revisao de tipos
-- do RIC, decisoes de Marcelo pelas recomendacoes em 2026-12-29).
--
-- Tipo passa a dizer o que a ideia entrega, escolha unica entre
-- carro, oficina, processo_gestao, conhecimento, pessoas_regras e
-- comunidade. O eixo de impacto vira beneficio esperado, opcional e
-- com teto de 2 marcacoes: performance, custo, qualidade (inclui
-- seguranca e confiabilidade), tempo, formacao e visibilidade.
-- Manufatura saiu do eixo porque virou o tipo Oficina,
-- Organizacional se dividiu entre tipos e o beneficio Tempo e
-- Marketing virou Visibilidade.
--
-- As 53 ideias da planilha 2026.2 sao reclassificadas pelo numero
-- oficial, conforme a tabela conferida da revisao, com evento
-- classificacao no historico dizendo o tipo antigo e o novo. So
-- muda quem esta diferente ou sem tipo, entao rodar de novo nao
-- duplica evento. Beneficio nasce vazio nas 53, como o impacto ja
-- estava: nada de marcacao retroativa inventada, quem adotar
-- declara e o checklist cobra na adocao. Impacto antigo que ja
-- existir em alguma ideia e convertido com declaracao no historico.
--
-- Ideias sobre o proprio RIC (n 1, 16, 29 e 42) NAO sao marcadas
-- implementadas aqui: isso e triagem humana, com o evento explicando.
-- Nenhum status muda nesta migration.
--
-- Ideias relacionadas ganham related_idea_ids (uuid[], padrao do
-- depends_on_ids das tarefas): vinculo manual de um lado so, a
-- leitura junta os dois lados. A coluna mora em ideas, entao a cerca
-- e a RLS existente da tabela: leitura de membro ativo, escrita de
-- autor, adotante ou quem modera (knowledge.manage, 0058). Sem
-- permissao nova: a matriz segue 63 x 7.
--
-- O gatilho de integridade traduz o vocabulario antigo (tipo e
-- beneficio) antes da constraint, para tela antiga nao quebrar na
-- janela entre rodar o SQL e subir o codigo novo. A constraint nova
-- continua sendo a cerca: valor fora dos seis tipos ou dos seis
-- beneficios, ou mais de 2 beneficios, nao grava.
--
-- Aditiva e idempotente. Aplicar depois da 0070 e antes do deploy do
-- codigo que le os rotulos novos. SCHEMA_MIGRATION so muda quando
-- Marcelo rodar esta migration em producao.

-- ---------------------------------------------------------------------
-- 1. Ideias relacionadas e evento de classificacao
-- ---------------------------------------------------------------------
alter table public.ideas
  add column if not exists related_idea_ids uuid[] not null default '{}';

create index if not exists ideas_related_idx
  on public.ideas using gin (related_idea_ids);

alter table public.ideas drop constraint if exists ideas_related_check;
alter table public.ideas add constraint ideas_related_check
  check (not (id = any (related_idea_ids)));

comment on column public.ideas.related_idea_ids is
  'Ideias relacionadas do RIC (0071): vinculo manual de um lado so, '
  'sem repetir e sem a propria ideia. A leitura junta os dois lados. '
  'Mesma RLS de ideas: leitura de membro, escrita de autor, adotante '
  'ou knowledge.manage.';

alter table public.idea_events
  drop constraint if exists idea_events_event_type_check;
alter table public.idea_events
  add constraint idea_events_event_type_check
  check (event_type in (
    'submetida', 'adotada', 'status', 'decisao', 'feedback',
    'apresentacao', 'importada', 'reativada', 'projeto',
    'classificacao'));

-- ---------------------------------------------------------------------
-- 2. Solta as constraints antigas para converter os valores
-- ---------------------------------------------------------------------
alter table public.ideas drop constraint if exists ideas_change_type_check;
alter table public.ideas drop constraint if exists ideas_impact_check;

-- ---------------------------------------------------------------------
-- 3. Beneficio esperado: converte o impacto antigo que existir
--    marketing vira visibilidade, organizacional vira tempo e
--    manufatura sai do eixo. Teto de 2 aplicado pela ordem de
--    prioridade performance, custo, qualidade, tempo, formacao e
--    visibilidade; o que cair fora fica declarado no historico.
--    Ideia sem impacto nao ganha marcacao nenhuma.
-- ---------------------------------------------------------------------
with converted as (
  select
    i.id,
    i.impact_categories as old_impacts,
    coalesce((
      select array_agg(b order by priority)
      from (
        select distinct mapped.b, mapped.priority
        from (
          select
            case x
              when 'marketing' then 'visibilidade'
              when 'organizacional' then 'tempo'
              when 'manufatura' then null
              else x
            end as b,
            case x
              when 'performance' then 1
              when 'custo' then 2
              when 'qualidade' then 3
              when 'organizacional' then 4
              when 'tempo' then 4
              when 'formacao' then 5
              when 'marketing' then 6
              when 'visibilidade' then 6
              else 7
            end as priority
          from unnest(i.impact_categories) as x
        ) mapped
        where mapped.b is not null
        order by mapped.priority
        limit 2
      ) kept
    ), '{}'::text[]) as new_impacts
  from public.ideas i
  where cardinality(i.impact_categories) > 0
),
changed as (
  select *
  from converted
  where (select array_agg(x order by x) from unnest(old_impacts) as x)
        is distinct from
        (select array_agg(x order by x) from unnest(new_impacts) as x)
),
events as (
  insert into public.idea_events (idea_id, actor_id, event_type, detail)
  select
    id,
    null,
    'classificacao',
    'Benefício esperado convertido na taxonomia nova (0071): impacto antigo ['
    || array_to_string(old_impacts, ', ')
    || '] virou ['
    || coalesce(nullif(array_to_string(new_impacts, ', '), ''), 'nenhum')
    || ']. Marketing virou Visibilidade, Organizacional virou Tempo, '
    || 'Manufatura saiu do eixo porque virou o tipo Oficina e o teto '
    || 'é de 2 marcações.'
  from changed
  returning idea_id
)
update public.ideas i
   set impact_categories = c.new_impacts
  from changed c
 where i.id = c.id
   and exists (select 1 from events e where e.idea_id = c.id);

-- ---------------------------------------------------------------------
-- 4. Reclassificacao das 53 pelo numero oficial
--    Tabela conferida da revisao de tipos: Oficina 15, Processo e
--    gestao 12, Carro 11, Conhecimento 7, Pessoas e regras 6 e
--    Comunidade 2. So muda quem esta diferente ou sem tipo; o tipo
--    declarado na submissao original fica no evento do historico.
-- ---------------------------------------------------------------------
with classified (ric_number, new_type) as (
  values
    (1, 'processo_gestao'),
    (2, 'pessoas_regras'),
    (3, 'oficina'),
    (4, 'carro'),
    (5, 'processo_gestao'),
    (6, 'processo_gestao'),
    (7, 'processo_gestao'),
    (8, 'pessoas_regras'),
    (9, 'pessoas_regras'),
    (10, 'carro'),
    (11, 'oficina'),
    (12, 'conhecimento'),
    (13, 'conhecimento'),
    (14, 'oficina'),
    (15, 'conhecimento'),
    (16, 'processo_gestao'),
    (17, 'carro'),
    (18, 'carro'),
    (19, 'processo_gestao'),
    (20, 'processo_gestao'),
    (21, 'pessoas_regras'),
    (22, 'conhecimento'),
    (23, 'processo_gestao'),
    (24, 'oficina'),
    (25, 'carro'),
    (26, 'conhecimento'),
    (27, 'oficina'),
    (28, 'oficina'),
    (29, 'processo_gestao'),
    (30, 'carro'),
    (31, 'oficina'),
    (32, 'conhecimento'),
    (33, 'oficina'),
    (34, 'oficina'),
    (35, 'carro'),
    (36, 'oficina'),
    (37, 'comunidade'),
    (38, 'pessoas_regras'),
    (39, 'oficina'),
    (40, 'carro'),
    (41, 'oficina'),
    (42, 'processo_gestao'),
    (43, 'conhecimento'),
    (44, 'processo_gestao'),
    (45, 'processo_gestao'),
    (46, 'oficina'),
    (47, 'oficina'),
    (48, 'carro'),
    (49, 'carro'),
    (50, 'pessoas_regras'),
    (51, 'carro'),
    (52, 'oficina'),
    (53, 'comunidade')
),
changed as (
  select i.id, i.change_type as old_type, c.new_type
  from public.ideas i
  join classified c on c.ric_number = i.ric_number
  where i.change_type is distinct from c.new_type
),
events as (
  insert into public.idea_events (idea_id, actor_id, event_type, detail)
  select
    id,
    null,
    'classificacao',
    'Tipo reclassificado na taxonomia nova (0071): de '
    || case old_type
         when 'design_projeto' then 'Design/projeto (design_projeto)'
         when 'processo' then 'Processo (processo)'
         when 'ferramenta_dispositivo'
           then 'Ferramenta/dispositivo (ferramenta_dispositivo)'
         when 'politica_estatuto'
           then 'Política/estatuto (politica_estatuto)'
         when 'carro' then 'Carro (carro)'
         when 'oficina' then 'Oficina (oficina)'
         when 'processo_gestao' then 'Processo e gestão (processo_gestao)'
         when 'conhecimento' then 'Conhecimento (conhecimento)'
         when 'pessoas_regras' then 'Pessoas e regras (pessoas_regras)'
         when 'comunidade' then 'Comunidade (comunidade)'
         else 'sem tipo declarado'
       end
    || ' para '
    || case new_type
         when 'carro' then 'Carro (carro)'
         when 'oficina' then 'Oficina (oficina)'
         when 'processo_gestao' then 'Processo e gestão (processo_gestao)'
         when 'conhecimento' then 'Conhecimento (conhecimento)'
         when 'pessoas_regras' then 'Pessoas e regras (pessoas_regras)'
         when 'comunidade' then 'Comunidade (comunidade)'
       end
    || '. O tipo declarado na submissão original fica neste histórico.'
  from changed
  returning idea_id
)
update public.ideas i
   set change_type = c.new_type
  from changed c
 where i.id = c.id
   and exists (select 1 from events e where e.idea_id = c.id);

-- ---------------------------------------------------------------------
-- 5. Ideia fora das 53 ainda no vocabulario antigo
--    Conversao generica declarada, para a constraint nova nao
--    recusar ideia submetida depois da importacao: design vira
--    carro, politica vira pessoas e regras, ferramenta vira oficina
--    e processo vira processo e gestao. Ferramenta e processo eram
--    baldes residuais, entao o evento pede conferencia na triagem.
-- ---------------------------------------------------------------------
with changed as (
  select
    i.id,
    i.change_type as old_type,
    case i.change_type
      when 'design_projeto' then 'carro'
      when 'politica_estatuto' then 'pessoas_regras'
      when 'ferramenta_dispositivo' then 'oficina'
      when 'processo' then 'processo_gestao'
    end as new_type
  from public.ideas i
  where i.change_type in (
    'design_projeto', 'processo', 'ferramenta_dispositivo',
    'politica_estatuto')
),
events as (
  insert into public.idea_events (idea_id, actor_id, event_type, detail)
  select
    id,
    null,
    'classificacao',
    'Tipo convertido do vocabulário antigo na taxonomia nova (0071): de '
    || case old_type
         when 'design_projeto' then 'Design/projeto (design_projeto)'
         when 'processo' then 'Processo (processo)'
         when 'ferramenta_dispositivo'
           then 'Ferramenta/dispositivo (ferramenta_dispositivo)'
         when 'politica_estatuto'
           then 'Política/estatuto (politica_estatuto)'
       end
    || ' para '
    || case new_type
         when 'carro' then 'Carro (carro)'
         when 'oficina' then 'Oficina (oficina)'
         when 'processo_gestao' then 'Processo e gestão (processo_gestao)'
         when 'pessoas_regras' then 'Pessoas e regras (pessoas_regras)'
       end
    || ', conversão genérica fora das 53 reclassificadas. Conferir na '
    || 'triagem: o tipo antigo era balde residual.'
  from changed
  returning idea_id
)
update public.ideas i
   set change_type = c.new_type
  from changed c
 where i.id = c.id
   and exists (select 1 from events e where e.idea_id = c.id);

-- ---------------------------------------------------------------------
-- 6. Constraints novas: seis tipos e beneficio com teto de 2
--    Tipo continua aceitando null no banco para ideia historica ou
--    importada sem declaracao; a submissao exige na tela. Beneficio
--    e opcional, mas nunca mais de 2 marcacoes.
-- ---------------------------------------------------------------------
alter table public.ideas add constraint ideas_change_type_check
  check (change_type is null or change_type in (
    'carro', 'oficina', 'processo_gestao', 'conhecimento',
    'pessoas_regras', 'comunidade'));

alter table public.ideas add constraint ideas_impact_check
  check (impact_categories <@ array[
    'performance', 'custo', 'qualidade', 'tempo', 'formacao',
    'visibilidade']::text[]
    and coalesce(cardinality(impact_categories), 0) <= 2);

comment on column public.ideas.change_type is
  'Tipo da ideia (0071): o que a ideia entrega, escolha unica entre '
  'carro, oficina, processo_gestao, conhecimento, pessoas_regras e '
  'comunidade. Substitui os quatro tipos do formulario antigo, '
  'traduzidos na importacao e no gatilho de integridade.';
comment on column public.ideas.impact_categories is
  'Beneficio esperado (0071), opcional e com teto de 2: performance, '
  'custo, qualidade (inclui seguranca e confiabilidade), tempo, '
  'formacao e visibilidade. Coluna da 0058, eixo convertido: '
  'marketing virou visibilidade, organizacional virou tempo e '
  'manufatura saiu, porque virou o tipo Oficina.';

-- ---------------------------------------------------------------------
-- 7. Gatilho de integridade com a taxonomia nova
--    Mesmo guard_ric_idea da 0058, com traducao do vocabulario
--    antigo, teto de beneficio e validacao das relacionadas.
-- ---------------------------------------------------------------------
create or replace function public.guard_ric_idea()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_import boolean := coalesce(
    current_setting('app.ric_import', true), '') = 'on';
begin
  if tg_op = 'UPDATE' and new.ric_number is distinct from old.ric_number
     and not v_import then
    raise exception 'O Nº do RIC é sequencial e não pode ser alterado.';
  end if;

  if tg_op = 'UPDATE' and new.import_key is distinct from old.import_key
     and not v_import
     and not coalesce(public.has_permission('knowledge.manage'), false) then
    raise exception 'A chave de importação do RIC não pode ser alterada.';
  end if;

  -- Transicoes guardadas do processo. Importacao conferida e quem
  -- modera com knowledge.manage podem corrigir o passado; o caminho
  -- comum segue o fluxo.
  if tg_op = 'UPDATE' and new.status is distinct from old.status
     and not v_import
     and coalesce(current_setting('app.ric_decision', true), '') <> 'on'
     and not coalesce(public.has_permission('knowledge.manage'), false)
     and not (
       (old.status = 'em_espera'
         and new.status in ('desenvolvimento', 'velha', 'rejeitada'))
       or (old.status = 'desenvolvimento'
         and new.status in ('execucao', 'em_espera', 'rejeitada'))
       or (old.status = 'execucao'
         and new.status in ('implementada', 'desenvolvimento'))
       or (old.status = 'velha'
         and new.status in ('em_espera', 'desenvolvimento', 'rejeitada'))
       or (old.status = 'rejeitada' and new.status = 'em_espera')
     ) then
    raise exception 'Transição de status fora do fluxo do RIC: % para %.',
      old.status, new.status;
  end if;

  if new.status = 'em_espera'
     and (tg_op = 'INSERT' or old.status is distinct from 'em_espera') then
    new.waiting_since := coalesce(new.waiting_since, now());
    if tg_op = 'UPDATE' and not v_import then
      new.waiting_since := now();
    end if;
  end if;

  if tg_op = 'UPDATE'
     and (new.adopter_id is distinct from old.adopter_id
       or new.adopter_name is distinct from old.adopter_name
       or new.adopter_role is distinct from old.adopter_role
       or new.adopted_at is distinct from old.adopted_at)
     and coalesce(current_setting('app.ric_adoption', true), '') <> 'on'
     and not v_import
     and coalesce(current_setting('app.ric_decision', true), '') <> 'on'
     and not coalesce(public.has_permission('knowledge.manage'), false) then
    raise exception 'Adoção só pela ação "Adotar ideia" (RPC adopt_idea) ou por quem modera o RIC.';
  end if;

  if new.adopter_name is not null and new.adopted_at is null then
    new.adopted_at := now();
  end if;

  -- Taxonomia da 0071: vocabulario antigo traduzido antes da
  -- constraint, para tela antiga nao quebrar entre o SQL e o deploy.
  if new.change_type is not null then
    new.change_type := case new.change_type
      when 'design_projeto' then 'carro'
      when 'processo' then 'processo_gestao'
      when 'ferramenta_dispositivo' then 'oficina'
      when 'politica_estatuto' then 'pessoas_regras'
      else new.change_type
    end;
  end if;

  -- Beneficio sem duplicidade, ordem estavel e teto de 2. Marketing
  -- vira visibilidade, organizacional vira tempo e manufatura sai.
  if new.impact_categories is not null then
    select coalesce(array_agg(distinct mapped order by mapped), '{}')
      into new.impact_categories
      from (
        select case x
                 when 'marketing' then 'visibilidade'
                 when 'organizacional' then 'tempo'
                 when 'manufatura' then null
                 else x
               end as mapped
        from unnest(new.impact_categories) as x
      ) m
      where mapped is not null;
    if cardinality(new.impact_categories) > 2 then
      raise exception 'Benefício esperado aceita no máximo 2 marcações.';
    end if;
  end if;

  -- Relacionadas (0071): sem repetir, sem a propria ideia e so
  -- ideia que existe. O vinculo e de um lado so; a leitura junta
  -- os dois lados.
  if new.related_idea_ids is null then
    new.related_idea_ids := '{}';
  end if;
  select coalesce(array_agg(distinct x order by x), '{}')
    into new.related_idea_ids
    from unnest(new.related_idea_ids) as x;
  if new.id = any (new.related_idea_ids) then
    raise exception 'Uma ideia não pode ser relacionada a ela mesma.';
  end if;
  if exists (
    select 1
    from unnest(new.related_idea_ids) as related_id
    where not exists (
      select 1 from public.ideas i where i.id = related_id)
  ) then
    raise exception 'Ideia relacionada não encontrada.';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists guard_ric_idea on public.ideas;
create trigger guard_ric_idea
  before insert or update on public.ideas
  for each row execute function public.guard_ric_idea();

-- Ideia excluida sai das relacionadas das outras, no padrao do
-- depends_on_ids das tarefas: nenhum id morto fica apontando.
create or replace function public.ric_related_cleanup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.ideas
     set related_idea_ids = array_remove(related_idea_ids, old.id)
   where old.id = any (related_idea_ids);
  return old;
end;
$$;

revoke execute on function public.ric_related_cleanup()
  from public, anon, authenticated;

drop trigger if exists ric_related_cleanup on public.ideas;
create trigger ric_related_cleanup
  after delete on public.ideas
  for each row execute function public.ric_related_cleanup();

-- ---------------------------------------------------------------------
-- 8. Importacao conferida aceitando vocabulario antigo e novo
--    Mesma import_ric_ideas da 0058, traduzindo tipo e beneficio
--    antigos e aplicando o teto de 2 no banco, alem da previa.
-- ---------------------------------------------------------------------
create or replace function public.import_ric_ideas(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row jsonb;
  v_created integer := 0;
  v_updated integer := 0;
  v_skipped integer := 0;
  v_id uuid;
  v_number integer;
  v_import_key text;
  v_change_type text;
  v_impacts text[];
begin
  if auth.uid() is null
     or not coalesce(public.has_permission('knowledge.manage'), false) then
    raise exception 'Importação do RIC é de quem modera (knowledge.manage), com prévia conferida.';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Importação espera a lista de ideias da prévia.';
  end if;

  perform set_config('app.ric_import', 'on', true);
  for v_row in select value from jsonb_array_elements(p_rows) loop
    if coalesce(btrim(v_row ->> 'title'), '') = '' then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    v_number := nullif(v_row ->> 'ric_number', '')::integer;
    v_import_key := nullif(btrim(coalesce(v_row ->> 'import_key', '')), '');
    -- Vocabulario antigo e novo da taxonomia (0071): tipo e beneficio
    -- antigos sao traduzidos aqui tambem, nao so na previa da tela,
    -- e o beneficio respeita o teto de 2 pela mesma prioridade da
    -- conversao da migration.
    v_change_type := case nullif(v_row ->> 'change_type', '')
      when 'design_projeto' then 'carro'
      when 'processo' then 'processo_gestao'
      when 'ferramenta_dispositivo' then 'oficina'
      when 'politica_estatuto' then 'pessoas_regras'
      else nullif(v_row ->> 'change_type', '')
    end;
    select coalesce(array_agg(b order by priority), '{}')
      into v_impacts
      from (
        select distinct mapped.b, mapped.priority
        from (
          select
            case x
              when 'marketing' then 'visibilidade'
              when 'organizacional' then 'tempo'
              when 'manufatura' then null
              else x
            end as b,
            case x
              when 'performance' then 1
              when 'custo' then 2
              when 'qualidade' then 3
              when 'organizacional' then 4
              when 'tempo' then 4
              when 'formacao' then 5
              when 'marketing' then 6
              when 'visibilidade' then 6
              else 7
            end as priority
          from jsonb_array_elements_text(
            coalesce(v_row -> 'impact_categories', '[]'::jsonb)) as x
        ) mapped
        where mapped.b is not null
        order by mapped.priority
        limit 2
      ) kept;
    v_id := null;
    if v_number is not null then
      select id into v_id from public.ideas where ric_number = v_number;
    elsif v_import_key is not null then
      select id into v_id from public.ideas where import_key = v_import_key;
    end if;

    if v_id is null then
      insert into public.ideas (
        ric_number, title, description, author_name, author_role,
        change_type, impact_categories, estimated_cost, status,
        adopter_name, adopter_role, waiting_since, created_at, import_key)
      values (
        coalesce(v_number,
          nextval('public.ideas_ric_number_seq')),
        btrim(v_row ->> 'title'),
        nullif(btrim(coalesce(v_row ->> 'description', '')), ''),
        nullif(btrim(coalesce(v_row ->> 'author_name', '')), ''),
        nullif(v_row ->> 'author_role', ''),
        v_change_type,
        v_impacts,
        nullif(v_row ->> 'estimated_cost', '')::numeric,
        coalesce(nullif(v_row ->> 'status', ''), 'em_espera'),
        nullif(btrim(coalesce(v_row ->> 'adopter_name', '')), ''),
        case when nullif(btrim(coalesce(v_row ->> 'adopter_name', '')), '')
                  is not null then 'membro' end,
        coalesce(nullif(v_row ->> 'created_at', '')::timestamptz, now()),
        coalesce(nullif(v_row ->> 'created_at', '')::timestamptz, now()),
        case when v_number is null then v_import_key end)
      returning id into v_id;
      v_created := v_created + 1;
    else
      update public.ideas set
        title = btrim(v_row ->> 'title'),
        description = coalesce(
          nullif(btrim(coalesce(v_row ->> 'description', '')), ''),
          description),
        author_name = coalesce(
          nullif(btrim(coalesce(v_row ->> 'author_name', '')), ''),
          author_name),
        author_role = coalesce(
          nullif(v_row ->> 'author_role', ''), author_role),
        change_type = coalesce(v_change_type, change_type),
        impact_categories = case
          when jsonb_array_length(
                 coalesce(v_row -> 'impact_categories', '[]'::jsonb)) > 0
          then v_impacts
          else impact_categories end,
        estimated_cost = coalesce(
          nullif(v_row ->> 'estimated_cost', '')::numeric,
          estimated_cost),
        status = coalesce(nullif(v_row ->> 'status', ''), status),
        adopter_name = coalesce(
          nullif(btrim(coalesce(v_row ->> 'adopter_name', '')), ''),
          adopter_name),
        adopter_role = coalesce(adopter_role,
          case when nullif(btrim(coalesce(v_row ->> 'adopter_name', '')), '')
                    is not null then 'membro' end),
        created_at = coalesce(
          nullif(v_row ->> 'created_at', '')::timestamptz, created_at),
        import_key = coalesce(import_key,
          case when v_number is null then v_import_key end)
      where id = v_id;
      v_updated := v_updated + 1;
    end if;

    insert into public.idea_events (idea_id, actor_id, event_type, detail)
    values (v_id, auth.uid(), 'importada',
            'Importada da planilha do RIC com prévia conferida.');
  end loop;

  -- A sequencia continua depois do maior numero oficial importado.
  perform setval('public.ideas_ric_number_seq',
    coalesce((select max(ric_number) from public.ideas), 0) + 1, false);

  return jsonb_build_object(
    'created', v_created, 'updated', v_updated, 'skipped', v_skipped);
end;
$$;

revoke execute on function public.import_ric_ideas(jsonb)
  from public, anon;
grant execute on function public.import_ric_ideas(jsonb)
  to authenticated;

comment on function public.import_ric_ideas(jsonb) is
  'Importacao conferida da planilha do RIC (0058, taxonomia da 0071): '
  'previa humana na tela, numero oficial preservado, idempotente pelo '
  'numero e, sem numero, pela chave estavel da linha. Aceita o '
  'vocabulario antigo e o novo de tipo e beneficio, com teto de 2. '
  'So knowledge.manage.';

-- Reversao manual, se um dia precisar: voltar as constraints antigas
-- exige converter tipo e beneficio de volta antes, e a conversao nao
-- e reversivel sem perda (ferramenta e processo eram baldes). Os
-- eventos classificacao guardam o tipo antigo de cada ideia e
-- related_idea_ids pode ficar sem uso. Nada e apagado aqui.
