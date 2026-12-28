-- Calangoverso: 0065, busca semântica e conhecimento completos do
-- CalangoGPT (onda G5, 2026-12-27). Aditiva e idempotente. Rodar
-- depois da 0064 e antes de subir o código G4+G5.
--
-- O que entra:
-- 1. Vetor persistido no trecho (ai_knowledge_chunks), com modelo,
--    dimensão, hash do conteúdo e data. O vetor mora em
--    embedding_values (double precision[]) para a dimensão ser a do
--    modelo que a equipe configurar, sem prender a base a 1536 nem
--    exigir índice vetorial: o ranking é cosseno no servidor, sobre
--    os trechos visíveis, na escala da equipe (varredura declarada,
--    sem índice aproximado fingido). A coluna vector(1536) da 0013
--    fica como legado sem uso novo.
-- 2. Ranking no servidor (cali_search_knowledge_semantic): só trecho
--    cuja permissão gravada quem pergunta tem E cuja fonte continua
--    publicada ou conferida no ato da busca. Trecho de fonte
--    despublicada, editada ou arquivada não volta, mesmo se o
--    retrato ainda existir. Resultado carrega título, seção e
--    versão para a interface linkar a fonte.
-- 3. Extração cadastrada e conferida de PDF e planilha
--    (ai_knowledge_extractions): texto só entra na base depois de
--    outra pessoa com ai.manage_knowledge conferir contra o
--    arquivo. Editar o texto conferido devolve a extração para
--    pendente e apaga os trechos dela no ato. Regulamento é
--    extração com is_regulamento e permissão dashboard.view, para
--    todo membro aprovado: sem extração conferida, o assistente
--    continua sem ler o PDF e declara a falta, nunca inventa regra.
-- 4. Invalidação: editar ou despublicar artigo, documento,
--    comunicado ou extração apaga trecho e vetor juntos (o vetor
--    mora na linha do trecho). Documento ligado a extração que muda
--    de título, versão ou status devolve a extração para pendente.
--
-- Cercas que não mudam: sensível, NAAB, pilotos, candidatos e
-- contato continuam fora de trecho, vetor e busca. Extração com
-- padrão de CPF ou e-mail é recusada no banco. Sem permissão nova.

-- ---------------------------------------------------------------------------
-- 1. Vetor persistido no trecho
-- ---------------------------------------------------------------------------
alter table public.ai_knowledge_chunks
  add column if not exists embedding_values double precision[];
alter table public.ai_knowledge_chunks
  add column if not exists embedding_model text;
alter table public.ai_knowledge_chunks
  add column if not exists embedding_dimensions integer;
alter table public.ai_knowledge_chunks
  add column if not exists embedding_content_hash text;
alter table public.ai_knowledge_chunks
  add column if not exists embedded_at timestamptz;

comment on column public.ai_knowledge_chunks.embedding_values is
  'Vetor do trecho (0065): dimensão do modelo configurado pela equipe, '
  'com modelo, hash do conteúdo e data nas colunas vizinhas. Editar o '
  'conteúdo limpa o vetor no guard; despublicar a fonte apaga a linha.';
comment on column public.ai_knowledge_chunks.embedding is
  'Legado da 0013 (vector 1536), sem uso novo desde a 0065: o vetor '
  'vigente é embedding_values, com a dimensão do modelo configurado.';

-- ---------------------------------------------------------------------------
-- 2. Extração cadastrada e conferida de PDF e planilha
-- ---------------------------------------------------------------------------
create table if not exists public.ai_knowledge_extractions (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('pdf', 'planilha')),
  is_regulamento boolean not null default false,
  document_id uuid references public.documents (id) on delete cascade,
  source_title text not null check (char_length(trim(source_title)) > 0),
  source_url text check (
    source_url is null or source_url ~ '^https://'),
  source_version text,
  section text,
  page_label text,
  extracted_text text not null check (
    char_length(trim(extracted_text)) > 0
    and char_length(extracted_text) <= 20000),
  required_permission text not null check (required_permission in (
    'dashboard.view', 'knowledge.view', 'engineering.view',
    'announcements.view')),
  subsystem_id uuid references public.subsystems (id) on delete set null,
  status text not null default 'pendente' check (status in (
    'pendente', 'conferida', 'rejeitada', 'arquivada')),
  created_by uuid references public.profiles (id) on delete set null,
  checked_by uuid references public.profiles (id) on delete set null,
  checked_at timestamptz,
  check_note text check (
    check_note is null or char_length(check_note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not is_regulamento
         or required_permission = 'dashboard.view')
);
create index if not exists ai_knowledge_extractions_status_idx
  on public.ai_knowledge_extractions (status, is_regulamento);
create index if not exists ai_knowledge_extractions_document_idx
  on public.ai_knowledge_extractions (document_id);

alter table public.ai_knowledge_extractions enable row level security;

-- Leitura: quem gerencia a base vê tudo para conferir; quem cadastrou
-- vê a própria; os demais só extração conferida cuja permissão da
-- fonte eles têm. Pendente de outra pessoa não vaza texto.
drop policy if exists ai_extractions_select
  on public.ai_knowledge_extractions;
create policy ai_extractions_select on public.ai_knowledge_extractions
  for select to authenticated
  using (
    auth.uid() is not null and public.has_permission('ai.use') and (
      public.has_permission('ai.manage_knowledge')
      or created_by = auth.uid()
      or (status = 'conferida'
          and public.has_permission(required_permission))));

drop policy if exists ai_extractions_insert
  on public.ai_knowledge_extractions;
create policy ai_extractions_insert on public.ai_knowledge_extractions
  for insert to authenticated
  with check (
    auth.uid() is not null
    and public.has_permission('ai.manage_knowledge')
    and created_by = auth.uid() and status = 'pendente');

drop policy if exists ai_extractions_update
  on public.ai_knowledge_extractions;
create policy ai_extractions_update on public.ai_knowledge_extractions
  for update to authenticated
  using (
    auth.uid() is not null
    and public.has_permission('ai.manage_knowledge'))
  with check (
    auth.uid() is not null
    and public.has_permission('ai.manage_knowledge'));

drop policy if exists ai_extractions_delete
  on public.ai_knowledge_extractions;
create policy ai_extractions_delete on public.ai_knowledge_extractions
  for delete to authenticated
  using (
    auth.uid() is not null
    and public.has_permission('ai.manage_knowledge'));

create or replace function public.guard_ai_knowledge_extraction()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_text_changed boolean;
  v_forced_pending boolean := false;
begin
  -- auth.uid() nulo é SQL Editor ou service role: a trava vale para
  -- sessão de usuário, como nas demais guardas do assistente.
  if auth.uid() is null then
    return new;
  end if;
  if new.extracted_text ~ '\m[0-9]{3}\.[0-9]{3}\.[0-9]{3}-[0-9]{2}\M'
     or new.extracted_text ~*
       '\m[[:alnum:]][[:alnum:]._%+-]*@[[:alnum:].-]+\.[[:alpha:]]{2,}\M'
     or new.source_title ~*
       '\m[[:alnum:]][[:alnum:]._%+-]*@[[:alnum:].-]+\.[[:alpha:]]{2,}\M' then
    raise exception
      'Extração com dado sensível é proibida: remova CPF e e-mail.';
  end if;
  if tg_op = 'INSERT' then
    if new.created_by is distinct from auth.uid()
       or new.status <> 'pendente'
       or new.checked_by is not null or new.checked_at is not null then
      raise exception
        'Extração nasce pendente, em nome próprio e sem conferência.';
    end if;
    return new;
  end if;
  if new.kind is distinct from old.kind
     or new.is_regulamento is distinct from old.is_regulamento
     or new.document_id is distinct from old.document_id
     or new.created_by is distinct from old.created_by then
    raise exception
      'Tipo, vínculo e autoria da extração são imutáveis.';
  end if;
  v_text_changed :=
    new.extracted_text is distinct from old.extracted_text
    or new.source_title is distinct from old.source_title
    or new.source_url is distinct from old.source_url
    or new.source_version is distinct from old.source_version
    or new.section is distinct from old.section
    or new.page_label is distinct from old.page_label
    or new.required_permission is distinct from old.required_permission
    or new.subsystem_id is distinct from old.subsystem_id;
  if v_text_changed and old.status = 'conferida'
     and new.status = 'conferida' then
    -- Texto conferido editado volta a pendente: a conferência era
    -- sobre o texto anterior. Os trechos somem pelo trigger de
    -- invalidação, no mesmo ato.
    new.status := 'pendente';
    new.checked_by := null;
    new.checked_at := null;
    v_forced_pending := true;
  end if;
  if v_forced_pending then
    -- Devolução automática por edição: não é transição pedida pela
    -- pessoa e não passa pela matriz abaixo.
    null;
  elsif new.status is distinct from old.status then
    if new.status = 'conferida' then
      if old.status <> 'pendente' or v_text_changed then
        raise exception
          'Só extração pendente e sem edição simultânea é conferida.';
      end if;
      if old.created_by = auth.uid() then
        raise exception
          'Quem cadastrou a extração não confere a própria.';
      end if;
      new.checked_by := auth.uid();
      new.checked_at := now();
    elsif new.status = 'rejeitada' then
      if old.status <> 'pendente' then
        raise exception 'Só extração pendente pode ser rejeitada.';
      end if;
      if old.created_by = auth.uid() then
        raise exception
          'Quem cadastrou arquiva a própria extração, não rejeita.';
      end if;
      if coalesce(char_length(trim(new.check_note)), 0) = 0 then
        raise exception 'Rejeitar extração exige o motivo registrado.';
      end if;
      new.checked_by := auth.uid();
      new.checked_at := now();
    elsif new.status = 'arquivada' then
      if old.created_by is distinct from auth.uid()
         and not public.has_permission('ai.manage_knowledge') then
        raise exception 'Sem permissão para arquivar esta extração.';
      end if;
    elsif new.status = 'pendente' then
      if old.status not in ('rejeitada', 'arquivada') then
        raise exception
          'Transição de extração não permitida: % para pendente.',
          old.status;
      end if;
      new.checked_by := null;
      new.checked_at := null;
    else
      raise exception 'Transição de extração não permitida: % para %.',
        old.status, new.status;
    end if;
  elsif new.checked_by is distinct from old.checked_by
     or new.checked_at is distinct from old.checked_at then
    raise exception 'Conferência só muda na decisão sobre a extração.';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists guard_ai_knowledge_extractions
  on public.ai_knowledge_extractions;
create trigger guard_ai_knowledge_extractions
  before insert or update on public.ai_knowledge_extractions
  for each row execute function public.guard_ai_knowledge_extraction();

create or replace function public.guard_ai_extraction_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and old.status = 'conferida' then
    raise exception
      'Extração conferida se arquiva antes de excluir.';
  end if;
  return old;
end;
$$;

drop trigger if exists guard_ai_extraction_delete_trigger
  on public.ai_knowledge_extractions;
create trigger guard_ai_extraction_delete_trigger
  before delete on public.ai_knowledge_extractions
  for each row execute function public.guard_ai_extraction_delete();

comment on table public.ai_knowledge_extractions is
  'Extração de PDF ou planilha cadastrada e conferida por outra '
  'pessoa (0065): só conferida indexa, com a permissão da fonte. '
  'Regulamento sem extração conferida continua fora da leitura do '
  'assistente, declarado, nunca inventado.';

-- ---------------------------------------------------------------------------
-- 3. Trecho de extração: fonte nova no retrato, mesma cerca
-- ---------------------------------------------------------------------------
alter table public.ai_knowledge_chunks
  drop constraint if exists ai_knowledge_chunks_source_type_check;
alter table public.ai_knowledge_chunks
  drop constraint if exists ai_knowledge_chunks_source_type_check_v2;
alter table public.ai_knowledge_chunks
  add constraint ai_knowledge_chunks_source_type_check_v2
  check (source_type in (
    'artigo', 'documento', 'comunicado', 'extracao'));

-- Leitura do trecho aperta: permissão gravada nula não lê mais nada
-- (a 0024 já limpou os órfãos; trecho válido sempre tem a exata).
drop policy if exists ai_chunks_select on public.ai_knowledge_chunks;
create policy ai_chunks_select on public.ai_knowledge_chunks
  for select to authenticated
  using (
    auth.uid() is not null and public.has_permission('ai.use')
    and required_permission is not null
    and public.has_permission(required_permission));

create or replace function public.guard_ai_knowledge_chunk()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_expected_permission text;
  v_extraction_permission text;
begin
  if new.source_type = 'extracao' then
    select e.required_permission into v_extraction_permission
      from public.ai_knowledge_extractions e
     where e.id = new.source_id and e.status = 'conferida';
    if v_extraction_permission is null then
      raise exception
        'Fonte do trecho (extração) não existe ou não está conferida.';
    end if;
    v_expected_permission := v_extraction_permission;
  else
    v_expected_permission := case new.source_type
      when 'artigo' then 'knowledge.view'
      when 'documento' then 'engineering.view'
      when 'comunicado' then 'announcements.view'
      else null
    end;
    if v_expected_permission is null then
      raise exception 'Tipo de fonte de trecho desconhecido: %.',
        new.source_type;
    end if;
    if new.source_type = 'artigo' and not exists (
      select 1 from public.knowledge_articles a
       where a.id = new.source_id and a.is_published) then
      raise exception
        'Fonte do trecho (artigo) não existe ou não está publicada.';
    end if;
    if new.source_type = 'documento' and not exists (
      select 1 from public.documents d
       where d.id = new.source_id and d.status = 'Aprovado') then
      raise exception
        'Fonte do trecho (documento) não existe ou não está Aprovado.';
    end if;
    if new.source_type = 'comunicado' and not exists (
      select 1 from public.announcements an
       where an.id = new.source_id
         and an.category <> 'Rascunho CalangoGPT') then
      raise exception
        'Fonte do trecho (comunicado) não existe ou é rascunho.';
    end if;
  end if;
  if new.required_permission is distinct from v_expected_permission then
    raise exception
      'Trecho de % exige required_permission = % (permissão da fonte).',
      new.source_type, v_expected_permission;
  end if;
  -- Vetor é tudo ou nada, com dimensão conferida contra o array.
  if (new.embedding_values is null)
     <> (new.embedding_model is null)
     or (new.embedding_values is null)
     <> (new.embedding_dimensions is null)
     or (new.embedding_values is null)
     <> (new.embedding_content_hash is null)
     or (new.embedding_values is null)
     <> (new.embedded_at is null) then
    raise exception
      'Vetor do trecho exige modelo, dimensão, hash e data juntos.';
  end if;
  if new.embedding_values is not null and (
       new.embedding_dimensions < 1
       or new.embedding_dimensions > 8192
       or cardinality(new.embedding_values)
          <> new.embedding_dimensions
       or exists (
         select 1 from unnest(new.embedding_values) as v(x)
          where x is null or x = 'NaN'::double precision
             or x = 'Infinity'::double precision
             or x = '-Infinity'::double precision)) then
    raise exception 'Vetor do trecho com dimensão ou valor inválido.';
  end if;
  if tg_op = 'UPDATE' then
    -- Conteúdo editado sem vetor novo: o vetor antigo era de outro
    -- texto e sai no ato, para o ranking nunca casar trecho velho.
    if (new.content is distinct from old.content
        or new.title is distinct from old.title
        or new.section is distinct from old.section)
       and new.embedding_values is not distinct from old.embedding_values
       and new.embedding_content_hash
           is not distinct from old.embedding_content_hash then
      new.embedding_values := null;
      new.embedding_model := null;
      new.embedding_dimensions := null;
      new.embedding_content_hash := null;
      new.embedded_at := null;
    end if;
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists guard_ai_knowledge_chunks
  on public.ai_knowledge_chunks;
create trigger guard_ai_knowledge_chunks
  before insert or update on public.ai_knowledge_chunks
  for each row execute function public.guard_ai_knowledge_chunk();

-- Invalidação da extração e do documento ligado a ela.
drop trigger if exists invalidate_ai_chunks_extraction
  on public.ai_knowledge_extractions;
create trigger invalidate_ai_chunks_extraction
  after update of extracted_text, source_title, source_url,
    source_version, section, page_label, required_permission,
    subsystem_id, status
     or delete on public.ai_knowledge_extractions
  for each row execute function
    public.invalidate_ai_knowledge_chunks('extracao');

create or replace function public.reopen_extractions_on_document_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Documento mudou de título, versão ou status: a extração conferida
  -- era da versão anterior e volta a pendente até nova conferência.
  -- O update dispara a invalidação dos trechos da extração.
  update public.ai_knowledge_extractions
     set status = 'pendente', checked_by = null, checked_at = null
   where document_id = old.id and status = 'conferida';
  return old;
end;
$$;

drop trigger if exists reopen_extractions_on_document
  on public.documents;
create trigger reopen_extractions_on_document
  after update of title, version, status on public.documents
  for each row execute function
    public.reopen_extractions_on_document_change();

-- ---------------------------------------------------------------------------
-- 4. Ranking semântico no servidor, só fonte visível
-- ---------------------------------------------------------------------------
create or replace function public.cali_cosine_similarity(
  p_a double precision[], p_b double precision[]
)
returns double precision
language sql
immutable
as $$
  select case
    when p_a is null or p_b is null
      or cardinality(p_a) <> cardinality(p_b)
      or cardinality(p_a) = 0 then 0::double precision
    else coalesce((
      select sum(x * y)
             / nullif(sqrt(sum(x * x)) * sqrt(sum(y * y)), 0)
        from unnest(p_a, p_b) as t(x, y)
    ), 0::double precision)
  end;
$$;

revoke execute on function
  public.cali_cosine_similarity(double precision[], double precision[])
  from anon, public;
grant execute on function
  public.cali_cosine_similarity(double precision[], double precision[])
  to authenticated;

-- Security invoker de propósito: a RLS de quem pergunta vale, e a
-- função ainda confere permissão gravada e fonte publicada ou
-- conferida no ato. Vetor de outro modelo ou dimensão não entra no
-- ranking, declarado pela contagem que a interface mostra.
create or replace function public.cali_search_knowledge_semantic(
  p_query_embedding double precision[],
  p_embedding_model text,
  p_limit integer default 5,
  p_min_score double precision default 0
)
returns table (
  chunk_id uuid,
  source_type text,
  source_id uuid,
  title text,
  section text,
  version text,
  content text,
  required_permission text,
  subsystem_id uuid,
  is_regulamento boolean,
  score double precision
)
language plpgsql
stable
set search_path = public
as $$
begin
  if auth.uid() is null
     or not public.has_permission('ai.use')
     or not public.has_permission('ai.use_internal_tools') then
    raise exception 'Sem ai.use para busca semântica.';
  end if;
  if p_query_embedding is null
     or cardinality(p_query_embedding) < 1
     or cardinality(p_query_embedding) > 8192
     or coalesce(char_length(trim(p_embedding_model)), 0) = 0 then
    raise exception 'Vetor de consulta inválido.';
  end if;
  return query
  select c.id, c.source_type, c.source_id, c.title, c.section,
         c.version, c.content, c.required_permission, c.subsystem_id,
         coalesce(e.is_regulamento, false),
         public.cali_cosine_similarity(
           p_query_embedding, c.embedding_values) as score
    from public.ai_knowledge_chunks c
    left join public.ai_knowledge_extractions e
      on c.source_type = 'extracao' and e.id = c.source_id
   where c.embedding_values is not null
     and c.embedding_model = p_embedding_model
     and c.embedding_dimensions = cardinality(p_query_embedding)
     and c.required_permission is not null
     and public.has_permission(c.required_permission)
     and case c.source_type
       when 'artigo' then exists (
         select 1 from public.knowledge_articles a
          where a.id = c.source_id and a.is_published)
       when 'documento' then exists (
         select 1 from public.documents d
          where d.id = c.source_id and d.status = 'Aprovado')
       when 'comunicado' then exists (
         select 1 from public.announcements an
          where an.id = c.source_id
            and an.category <> 'Rascunho CalangoGPT')
       when 'extracao' then e.status = 'conferida'
       else false
     end
     and public.cali_cosine_similarity(
           p_query_embedding, c.embedding_values)
         >= coalesce(p_min_score, 0)
   order by score desc, c.title, c.id
   limit least(greatest(coalesce(p_limit, 5), 1), 10);
end;
$$;

revoke execute on function public.cali_search_knowledge_semantic(
  double precision[], text, integer, double precision)
  from anon, public;
grant execute on function public.cali_search_knowledge_semantic(
  double precision[], text, integer, double precision)
  to authenticated;

comment on function public.cali_search_knowledge_semantic(
  double precision[], text, integer, double precision) is
  'Ranking semântico do CalangoGPT no servidor (0065): cosseno sobre '
  'vetor persistido, só trecho com a permissão de quem pergunta e '
  'fonte publicada ou conferida no ato. Sem trecho de fonte '
  'despublicada, mesmo com retrato gravado.';

-- ---------------------------------------------------------------------------
-- 5. Uso companheiro dentro do chat não conta o dia em dobro
-- ---------------------------------------------------------------------------
-- Pesquisa externa e embeddings embutidos numa pergunta gravam uso
-- próprio, com custo próprio, mas a pergunta é um uso diário só.
-- counts_daily falso marca o companheiro: o orçamento mensal soma
-- todos, o limite diário conta só o uso principal.
alter table public.ai_usage_records
  add column if not exists counts_daily boolean not null default true;

comment on column public.ai_usage_records.counts_daily is
  'Uso companheiro dentro do chat, como busca externa e embeddings '
  'da pergunta, grava custo próprio sem consumir o limite diário '
  'de novo (0065). Orçamento mensal soma todos.';

create or replace function public.cali_limits_snapshot(p_actor uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_daily_limit integer;
  v_budget numeric;
  v_day_start timestamptz :=
    date_trunc('day', now() at time zone 'America/Sao_Paulo')
      at time zone 'America/Sao_Paulo';
  v_month_start timestamptz :=
    date_trunc('month', now() at time zone 'America/Sao_Paulo')
      at time zone 'America/Sao_Paulo';
  v_used_today bigint;
  v_spent_known numeric;
  v_unknown bigint;
begin
  select daily_message_limit, monthly_budget_usd
    into v_daily_limit, v_budget
    from public.ai_settings
    order by created_at asc
    limit 1;
  v_daily_limit := coalesce(v_daily_limit, 200);
  select
    (select count(*) from public.ai_usage_records u
      where u.actor_id = p_actor and u.mode = 'provedor'
        and u.counts_daily
        and u.created_at >= v_day_start)
    + (select count(*) from public.ai_provider_reservations r
      where r.actor_id = p_actor and r.count_daily
        and r.status = 'reservada' and r.expires_at > now()
        and r.created_at >= v_day_start)
    into v_used_today;
  select
    coalesce((select sum(u.estimated_cost_usd)
      from public.ai_usage_records u
      where u.mode = 'provedor' and u.created_at >= v_month_start), 0)
    + coalesce((select sum(r.reserved_cost_usd)
      from public.ai_provider_reservations r
      where r.status = 'reservada' and r.expires_at > now()
        and r.created_at >= v_month_start), 0),
    (select count(*) from public.ai_usage_records u
      where u.mode = 'provedor' and u.estimated_cost_usd is null
        and u.created_at >= v_month_start)
    + (select count(*) from public.ai_provider_reservations r
      where r.status = 'reservada' and r.expires_at > now()
        and r.reserved_cost_usd is null
        and r.created_at >= v_month_start)
    into v_spent_known, v_unknown;
  return jsonb_build_object(
    'daily_limit', v_daily_limit,
    'provider_used_today', v_used_today,
    'monthly_budget_usd', v_budget,
    'budget_spent_known_usd', v_spent_known,
    'budget_unknown_count', v_unknown);
end;
$$;

revoke execute on function public.cali_limits_snapshot(uuid)
  from public, anon, authenticated, service_role;
