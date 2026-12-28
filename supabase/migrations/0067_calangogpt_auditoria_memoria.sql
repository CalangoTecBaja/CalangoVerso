-- Calangoverso: 0067, auditoria completa e memória sem beco do
-- CalangoGPT (onda G5, 2026-12-27). Aditiva e idempotente. Rodar
-- depois da 0066 e antes de subir o código G4+G5.
--
-- 1. Eventos de auditoria que faltavam, gravados por trigger no
--    banco, sem depender da tela lembrar: prévia criada, prévia
--    recusada pela pessoa, prévia confirmada, memória proposta,
--    aprovada, rejeitada, arquivada e reaberta, indexação e
--    remoção de trechos em contagem, extração cadastrada e
--    conferida ou rejeitada, mudança de configuração do assistente
--    e conversa excluída pela dona ou dono. Detalhe é só escopo,
--    ferramenta interna e contagem: conteúdo de memória, pergunta,
--    título de lembrete e texto de trecho nunca entram no log.
-- 2. Memória desarquiva e reabre com motivo: rejeitada guarda o
--    motivo da decisão, arquivada e rejeitada voltam a pendente
--    pela mão de quem propôs, com motivo da reabertura registrado,
--    e passam por nova aprovação de outra pessoa. Nada volta a
--    aprovada direto. Validade no passado é recusada no banco.
--
-- Cercas que não mudam: aprovação sempre por outra pessoa,
-- institucional só Capitania ou Administrador no desenho vigente,
-- memória aprovada não editável, sensível proibido. Sem permissão
-- nova.

-- ---------------------------------------------------------------------------
-- 1. Memória: motivo da decisão e reabertura
-- ---------------------------------------------------------------------------
alter table public.ai_memories
  add column if not exists decision_reason text;
alter table public.ai_memories
  add column if not exists decided_by uuid
    references public.profiles (id) on delete set null;
alter table public.ai_memories
  add column if not exists decided_at timestamptz;
alter table public.ai_memories
  add column if not exists reopen_reason text;
alter table public.ai_memories
  add column if not exists reopened_by uuid
    references public.profiles (id) on delete set null;
alter table public.ai_memories
  add column if not exists reopened_at timestamptz;

-- Dono enxerga e reabre a própria em qualquer status e escopo; o
-- trigger decide a transição exata. Aprovador continua decidindo
-- pendente e arquivando coletiva aprovada.
drop policy if exists ai_memories_update on public.ai_memories;
create policy ai_memories_update on public.ai_memories
  for update to authenticated
  using (
    auth.uid() is not null and (
      owner_id = auth.uid()
      or (proposed_by is distinct from auth.uid()
          and public.has_permission('ai.approve_memories')
          and (status = 'pendente'
               or (status = 'aprovada'
                   and scope in ('subsistema', 'projeto', 'prototipo',
                                 'institucional'))))))
  with check (
    auth.uid() is not null and (
      owner_id = auth.uid()
      or public.has_permission('ai.approve_memories')));

-- Rejeitar ou arquivar memória coletiva precisa enxergar a linha
-- nova: sem esta cláusula, a policy de leitura barrava o update do
-- aprovador no ato da decisão. Aprovador vê o que ele decidiu e
-- coletiva rejeitada ou arquivada; individual alheia decidida por
-- outra pessoa continua fora.
drop policy if exists ai_memories_select on public.ai_memories;
create policy ai_memories_select on public.ai_memories
  for select to authenticated
  using (
    auth.uid() is not null and public.has_permission('ai.use') and (
      owner_id = auth.uid()
      or (status = 'aprovada'
          and scope in ('subsistema', 'projeto', 'prototipo',
                        'institucional')
          and public.ai_memory_scope_member(scope, scope_id, auth.uid()))
      or (status = 'pendente'
          and proposed_by is distinct from auth.uid()
          and public.has_permission('ai.approve_memories'))
      or (decided_by = auth.uid()
          and public.has_permission('ai.approve_memories'))
      or (status in ('rejeitada', 'arquivada')
          and scope in ('subsistema', 'projeto', 'prototipo',
                        'institucional')
          and public.has_permission('ai.approve_memories'))));

create or replace function public.guard_ai_memory()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if new.content ~ '\m[0-9]{3}\.[0-9]{3}\.[0-9]{3}-[0-9]{2}\M'
     or new.content ~*
       '\m[[:alnum:]][[:alnum:]._%+-]*@[[:alnum:].-]+\.[[:alpha:]]{2,}\M'
     or coalesce(new.decision_reason, '') ~*
       '\m[[:alnum:]][[:alnum:]._%+-]*@[[:alnum:].-]+\.[[:alpha:]]{2,}\M'
     or coalesce(new.reopen_reason, '') ~*
       '\m[[:alnum:]][[:alnum:]._%+-]*@[[:alnum:].-]+\.[[:alpha:]]{2,}\M' then
    raise exception 'Memória com dado sensível é proibida.';
  end if;
  if coalesce(char_length(new.decision_reason), 0) > 500
     or coalesce(char_length(new.reopen_reason), 0) > 500 then
    raise exception 'Motivo de memória acima de 500 caracteres.';
  end if;

  if tg_op = 'INSERT' then
    if new.owner_id is distinct from auth.uid()
       or new.proposed_by is distinct from auth.uid() then
      raise exception 'Memória só pode ser proposta em nome próprio.';
    end if;
    if new.approved_by is not null or new.status <> 'pendente'
       or new.decision_reason is not null
       or new.decided_by is not null or new.decided_at is not null
       or new.reopen_reason is not null
       or new.reopened_by is not null or new.reopened_at is not null then
      raise exception 'Memória nasce pendente e sem decisão.';
    end if;
    if new.valid_until is not null and new.valid_until <= now() then
      raise exception 'Validade da memória no passado.';
    end if;
    if new.scope in ('individual', 'conversa', 'institucional')
       and new.scope_id is not null then
      raise exception 'Escopo % não aceita scope_id.', new.scope;
    end if;
    if new.scope = 'subsistema' and not exists (
      select 1 from public.subsystem_members sm
       where sm.subsystem_id = new.scope_id and sm.user_id = auth.uid()) then
      raise exception 'Só membro do subsistema propõe memória dele.';
    end if;
    if new.scope = 'projeto' and not exists (
      select 1 from public.projects pr where pr.id = new.scope_id) then
      raise exception 'Projeto da memória não existe.';
    end if;
    if new.scope = 'prototipo' and not exists (
      select 1 from public.prototypes pt where pt.id = new.scope_id) then
      raise exception 'Protótipo da memória não existe.';
    end if;
    return new;
  end if;

  if new.owner_id is distinct from old.owner_id
     or new.proposed_by is distinct from old.proposed_by
     or new.scope is distinct from old.scope
     or new.scope_id is distinct from old.scope_id
     or new.origin is distinct from old.origin then
    raise exception
      'Dono, proponente, escopo e origem da memória são imutáveis.';
  end if;
  if old.status = 'aprovada'
     and (new.content is distinct from old.content
          or new.valid_until is distinct from old.valid_until) then
    raise exception
      'Memória aprovada não é editável: arquive e proponha uma nova.';
  end if;
  if new.valid_until is distinct from old.valid_until
     and new.valid_until is not null and new.valid_until <= now()
     and new.status in ('pendente', 'aprovada') then
    raise exception 'Validade da memória no passado.';
  end if;

  if new.status is distinct from old.status then
    if new.status in ('aprovada', 'rejeitada') then
      if old.status <> 'pendente' then
        raise exception
          'Só memória pendente pode ser aprovada ou rejeitada.';
      end if;
      if not public.has_permission('ai.approve_memories') then
        raise exception
          'Sem ai.approve_memories para aprovar ou rejeitar memória.';
      end if;
      if old.proposed_by = auth.uid() then
        raise exception 'Quem propôs não aprova a própria memória.';
      end if;
      if old.scope = 'institucional' and not public.ai_user_has_role(
           auth.uid(), array['capitania', 'administrador']) then
        raise exception
          'Memória institucional só Capitania ou Administrador aprova.';
      end if;
      if new.status = 'rejeitada'
         and coalesce(char_length(trim(new.decision_reason)), 0) = 0 then
        raise exception 'Rejeitar memória exige o motivo registrado.';
      end if;
      new.approved_by := case when new.status = 'aprovada'
                              then auth.uid() else null end;
      new.decided_by := auth.uid();
      new.decided_at := now();
      if new.status = 'aprovada' then
        new.decision_reason := null;
      end if;
    elsif new.status = 'arquivada' then
      if not ((old.owner_id = auth.uid()
               and (old.scope in ('individual', 'conversa')
                    or old.status = 'pendente'))
              or (old.proposed_by is distinct from auth.uid()
                  and public.has_permission('ai.approve_memories')
                  and (old.status = 'pendente'
                       or (old.status = 'aprovada'
                           and old.scope in ('subsistema', 'projeto',
                                             'prototipo',
                                             'institucional'))))) then
        raise exception 'Sem permissão para arquivar esta memória.';
      end if;
    elsif new.status = 'pendente' then
      -- Desarquivar e reabrir: só quem propôs, com motivo, e a
      -- memória volta a pendente para nova aprovação de outra
      -- pessoa. Coletiva aprovada arquivada também reabre assim,
      -- nunca direto para aprovada.
      if old.status not in ('arquivada', 'rejeitada') then
        raise exception
          'Transição de status de memória não permitida: % para %.',
          old.status, new.status;
      end if;
      if old.owner_id is distinct from auth.uid() then
        raise exception
          'Só quem propôs desarquiva ou reabre a memória.';
      end if;
      if coalesce(char_length(trim(new.reopen_reason)), 0) = 0 then
        raise exception
          'Desarquivar ou reabrir memória exige o motivo registrado.';
      end if;
      if new.valid_until is not null and new.valid_until <= now() then
        raise exception
          'Validade vencida: ajuste a validade ao reabrir.';
      end if;
      new.approved_by := null;
      new.reopened_by := auth.uid();
      new.reopened_at := now();
    else
      raise exception
        'Transição de status de memória não permitida: % para %.',
        old.status, new.status;
    end if;
  else
    if new.approved_by is distinct from old.approved_by
       or new.decided_by is distinct from old.decided_by
       or new.decided_at is distinct from old.decided_at
       or new.reopened_by is distinct from old.reopened_by
       or new.reopened_at is distinct from old.reopened_at then
      raise exception 'Decisão e reabertura só mudam na transição.';
    end if;
    if new.decision_reason is distinct from old.decision_reason
       and old.status <> 'rejeitada' then
      raise exception 'Motivo da decisão só muda na rejeição.';
    end if;
    if new.reopen_reason is distinct from old.reopen_reason
       and old.status <> 'pendente' then
      raise exception 'Motivo da reabertura só muda ao reabrir.';
    end if;
  end if;

  if old.owner_id is distinct from auth.uid()
     and (new.content is distinct from old.content
          or new.valid_until is distinct from old.valid_until) then
    raise exception 'Aprovador não edita o conteúdo da memória alheia.';
  end if;
  -- Coletiva aprovada: dono não edita nem arquiva por update direto
  -- além das transições acima; conteúdo já está travado e status
  -- arquivada pelo dono só vale nos casos da regra.
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists guard_ai_memories on public.ai_memories;
create trigger guard_ai_memories
  before insert or update on public.ai_memories
  for each row execute function public.guard_ai_memory();

comment on table public.ai_memories is
  'Memórias do CalangoGPT (0067): nascem pendentes, aprovação por '
  'outra pessoa, rejeição com motivo, desarquivar e reabrir pelo '
  'proponente com motivo voltando a pendente para nova aprovação.';

-- ---------------------------------------------------------------------------
-- 2. Lista fechada de auditoria ganha os eventos novos
-- ---------------------------------------------------------------------------
create or replace function public.log_ai_event_server(
  p_actor_id uuid,
  p_action text,
  p_tool text default null,
  p_detail text default null,
  p_mode text default null,
  p_provider text default null,
  p_model text default null,
  p_input_tokens integer default null,
  p_output_tokens integer default null,
  p_estimated_cost_usd numeric default null,
  p_usage_source text default 'desconhecido',
  p_record_audit boolean default true,
  p_record_usage boolean default false,
  p_counts_daily boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_audit public.ai_audit_logs%rowtype;
  v_usage public.ai_usage_records%rowtype;
begin
  if p_actor_id is null
     or not public.ai_user_has_permission(p_actor_id, 'ai.use') then
    raise exception 'Ator sem perfil ativo com ai.use.';
  end if;
  if p_action is null or p_action not in (
    'consulta_local', 'consulta_provedor', 'busca_externa',
    'ferramenta_negada', 'acao_previa', 'acao_confirmada',
    'acao_executada', 'acao_recusada', 'acao_falhou',
    'memoria_proposta', 'memoria_aprovada', 'memoria_rejeitada',
    'memoria_arquivada', 'memoria_reaberta',
    'conhecimento_indexado', 'extracao_cadastrada',
    'extracao_conferida', 'extracao_rejeitada',
    'configuracao_alterada', 'retencao_executada',
    'limite_excedido', 'erro_provedor', 'exportacao_conversa',
    'conversa_excluida'
  ) then
    raise exception 'Ação de auditoria fora da lista fechada: %.', p_action;
  end if;
  if coalesce(char_length(p_detail), 0) > 300 then
    raise exception 'Detalhe de auditoria acima de 300 caracteres.';
  end if;
  if p_tool is not null
     and p_tool !~ '^[a-z0-9][a-z0-9_,/-]{0,119}$' then
    raise exception 'Ferramenta de auditoria fora do padrão interno.';
  end if;
  if coalesce(char_length(p_provider), 0) > 120
     or coalesce(char_length(p_model), 0) > 120 then
    raise exception 'Provedor ou modelo acima de 120 caracteres.';
  end if;
  if not coalesce(p_record_audit, false)
     and not coalesce(p_record_usage, false) then
    raise exception 'Nada a registrar (auditoria e uso desligados).';
  end if;
  if coalesce(p_record_audit, false) then
    insert into public.ai_audit_logs (actor_id, action, tool, detail)
    values (p_actor_id, p_action, p_tool, p_detail)
    returning * into v_audit;
  end if;
  if coalesce(p_record_usage, false) then
    if p_mode is null or p_mode not in ('local', 'provedor') then
      raise exception 'Modo de uso inválido: %.', p_mode;
    end if;
    if coalesce(p_input_tokens, 0) < 0
       or coalesce(p_output_tokens, 0) < 0 then
      raise exception 'Tokens não podem ser negativos.';
    end if;
    if p_estimated_cost_usd is not null and p_estimated_cost_usd < 0 then
      raise exception 'Custo não pode ser negativo.';
    end if;
    if p_mode = 'local' then
      if coalesce(p_input_tokens, 0) <> 0
         or coalesce(p_output_tokens, 0) <> 0
         or coalesce(p_estimated_cost_usd, 0) <> 0
         or p_provider is not null or p_model is not null then
        raise exception
          'Uso local só grava tokens zero, custo zero e sem provedor.';
      end if;
      insert into public.ai_usage_records (
        actor_id, mode, provider, model, input_tokens, output_tokens,
        estimated_cost_usd, usage_source, counts_daily)
      values (p_actor_id, 'local', null, null, 0, 0, 0, 'local', false)
      returning * into v_usage;
    else
      if coalesce(p_usage_source, 'desconhecido')
           not in ('real', 'desconhecido') then
        raise exception 'usage_source de provedor inválido: %.',
          p_usage_source;
      end if;
      if p_usage_source = 'real'
         and (p_input_tokens is null or p_output_tokens is null) then
        raise exception 'Uso real exige tokens informados pelo provedor.';
      end if;
      insert into public.ai_usage_records (
        actor_id, mode, provider, model, input_tokens, output_tokens,
        estimated_cost_usd, usage_source, counts_daily)
      values (
        p_actor_id, 'provedor', p_provider, p_model,
        coalesce(p_input_tokens, 0), coalesce(p_output_tokens, 0),
        p_estimated_cost_usd,
        coalesce(p_usage_source, 'desconhecido'),
        coalesce(p_counts_daily, true))
      returning * into v_usage;
    end if;
  end if;
  return jsonb_build_object(
    'audit', case when v_audit.id is null then null
                  else to_jsonb(v_audit) end,
    'usage', case when v_usage.id is null then null
                  else to_jsonb(v_usage) end);
end;
$$;

revoke execute on function public.log_ai_event_server(
  uuid, text, text, text, text, text, text, integer, integer, numeric,
  text, boolean, boolean, boolean) from anon, authenticated, public;
grant execute on function public.log_ai_event_server(
  uuid, text, text, text, text, text, text, integer, integer, numeric,
  text, boolean, boolean, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- 3. Triggers de auditoria dos eventos que faltavam
-- ---------------------------------------------------------------------------
create or replace function public.cali_audit_insert(
  p_actor uuid, p_action text, p_tool text, p_detail text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.ai_audit_logs (actor_id, action, tool, detail)
  values (p_actor, p_action,
          case when p_tool ~ '^[a-z0-9][a-z0-9_,/-]{0,119}$'
               then p_tool else 'desconhecida' end,
          left(p_detail, 300));
end;
$$;

revoke execute on function
  public.cali_audit_insert(uuid, text, text, text)
  from anon, authenticated, public;

create or replace function public.audit_ai_action_run()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' and new.status = 'previa' then
    perform public.cali_audit_insert(
      coalesce(auth.uid(), new.owner_id), 'acao_previa', new.tool,
      'Prévia de escrita criada, aguardando confirmação da pessoa.');
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
    if new.status = 'recusada' then
      perform public.cali_audit_insert(
        coalesce(auth.uid(), new.owner_id), 'acao_recusada', new.tool,
        'Prévia recusada pela pessoa, sem execução.');
    elsif new.status = 'confirmada' then
      perform public.cali_audit_insert(
        coalesce(auth.uid(), new.owner_id), 'acao_confirmada', new.tool,
        'Prévia confirmada, execução reivindicada pelo servidor.');
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists audit_ai_action_runs on public.ai_action_runs;
create trigger audit_ai_action_runs
  after insert or update of status on public.ai_action_runs
  for each row execute function public.audit_ai_action_run();

create or replace function public.audit_ai_memory()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_action text;
begin
  if tg_op = 'INSERT' then
    perform public.cali_audit_insert(
      coalesce(auth.uid(), new.proposed_by), 'memoria_proposta',
      'memoria',
      'Memória proposta no escopo ' || new.scope
      || ', aguardando aprovação de outra pessoa.');
  elsif new.status is distinct from old.status then
    v_action := case new.status
      when 'aprovada' then 'memoria_aprovada'
      when 'rejeitada' then 'memoria_rejeitada'
      when 'arquivada' then 'memoria_arquivada'
      when 'pendente' then 'memoria_reaberta'
      else null end;
    if v_action is not null then
      perform public.cali_audit_insert(
        coalesce(auth.uid(), new.owner_id), v_action, 'memoria',
        'Memória do escopo ' || new.scope || ': '
        || old.status || ' para ' || new.status
        || case when new.status in ('rejeitada', 'pendente')
                then ', motivo registrado na memória.'
                else '.' end);
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists audit_ai_memories on public.ai_memories;
create trigger audit_ai_memories
  after insert or update of status on public.ai_memories
  for each row execute function public.audit_ai_memory();

create or replace function public.audit_ai_knowledge_chunks_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  select count(*) into v_count from new_rows;
  if v_count > 0 and auth.uid() is not null then
    perform public.cali_audit_insert(
      auth.uid(), 'conhecimento_indexado', 'conhecimento',
      'Trechos indexados gravados: ' || v_count || '.');
  end if;
  return null;
end;
$$;

drop trigger if exists audit_ai_chunks_insert
  on public.ai_knowledge_chunks;
create trigger audit_ai_chunks_insert
  after insert on public.ai_knowledge_chunks
  referencing new table as new_rows
  for each statement
  execute function public.audit_ai_knowledge_chunks_insert();

create or replace function public.audit_ai_knowledge_chunks_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  select count(*) into v_count from old_rows;
  if v_count > 0 and auth.uid() is not null then
    perform public.cali_audit_insert(
      auth.uid(), 'conhecimento_indexado', 'conhecimento',
      'Trechos indexados removidos por reindexação ou '
      || 'invalidação da fonte: ' || v_count || '.');
  end if;
  return null;
end;
$$;

drop trigger if exists audit_ai_chunks_delete
  on public.ai_knowledge_chunks;
create trigger audit_ai_chunks_delete
  after delete on public.ai_knowledge_chunks
  referencing old table as old_rows
  for each statement
  execute function public.audit_ai_knowledge_chunks_delete();

create or replace function public.audit_ai_extraction()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_action text;
begin
  if tg_op = 'INSERT' then
    perform public.cali_audit_insert(
      coalesce(auth.uid(), new.created_by), 'extracao_cadastrada',
      'conhecimento',
      'Extração de ' || new.kind || ' cadastrada'
      || case when new.is_regulamento then ' do Regulamento' else '' end
      || ', aguardando conferência de outra pessoa.');
  elsif new.status is distinct from old.status then
    v_action := case new.status
      when 'conferida' then 'extracao_conferida'
      when 'rejeitada' then 'extracao_rejeitada'
      else null end;
    if v_action is not null then
      perform public.cali_audit_insert(
        coalesce(auth.uid(), new.checked_by), v_action,
        'conhecimento',
        'Extração de ' || new.kind || ': ' || old.status
        || ' para ' || new.status || '.');
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists audit_ai_extractions
  on public.ai_knowledge_extractions;
create trigger audit_ai_extractions
  after insert or update of status on public.ai_knowledge_extractions
  for each row execute function public.audit_ai_extraction();

create or replace function public.audit_ai_settings()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fields text[] := array[]::text[];
begin
  if auth.uid() is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    perform public.cali_audit_insert(
      auth.uid(), 'configuracao_alterada', 'configuracao',
      'Configuração do CalangoGPT criada.');
    return new;
  end if;
  if new.external_search_enabled is distinct from
       old.external_search_enabled then
    v_fields := array_append(v_fields, 'pesquisa externa');
  end if;
  if new.daily_message_limit is distinct from old.daily_message_limit then
    v_fields := array_append(v_fields, 'limite diário');
  end if;
  if new.monthly_budget_usd is distinct from old.monthly_budget_usd then
    v_fields := array_append(v_fields, 'orçamento mensal');
  end if;
  if new.retention_days is distinct from old.retention_days then
    v_fields := array_append(v_fields, 'retenção');
  end if;
  if cardinality(v_fields) > 0 then
    perform public.cali_audit_insert(
      auth.uid(), 'configuracao_alterada', 'configuracao',
      'Configuração do CalangoGPT alterada: '
      || array_to_string(v_fields, ', ') || '.');
  end if;
  return new;
end;
$$;

drop trigger if exists audit_ai_settings_trigger on public.ai_settings;
create trigger audit_ai_settings_trigger
  after insert or update on public.ai_settings
  for each row execute function public.audit_ai_settings();

create or replace function public.audit_ai_conversation_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Só exclusão pela própria pessoa gera evento. Retenção agendada
  -- roda sem sessão e registra o total dela, sem linha por conversa.
  if auth.uid() is not null and auth.uid() = old.owner_id then
    perform public.cali_audit_insert(
      auth.uid(), 'conversa_excluida', 'conversa',
      'Conversa excluída pela pessoa dona dela.');
  end if;
  return old;
end;
$$;

drop trigger if exists audit_ai_conversations_delete
  on public.ai_conversations;
create trigger audit_ai_conversations_delete
  after delete on public.ai_conversations
  for each row execute function public.audit_ai_conversation_delete();

comment on function public.cali_audit_insert(uuid, text, text, text) is
  'Escrita interna de auditoria do CalangoGPT pelos triggers da '
  '0067: detalhe só com escopo, ferramenta interna e contagem, '
  'nunca conteúdo de memória, pergunta ou trecho.';
