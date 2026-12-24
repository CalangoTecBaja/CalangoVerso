-- Calangoverso — 0018: segurança RLS/integridade/limites (2026-12-24).
-- Incremental e idempotente quando possível: pode rodar de novo sem
-- duplicar objeto (drop policy if exists, create or replace, add column
-- if not exists, constraint só se ausente). Não edita 0001–0017.
--
-- Fecha os achados da auditoria de segurança:
-- * ai_memories: autoaprovação coletiva pelo dono, select coletivo sem
--   escopo e insert com owner de terceiro (0013).
-- * ai_messages/ai_action_runs: conversation_id sem amarrar ao dono.
-- * ai_audit_logs/ai_usage_records: insert forjável pelo cliente e custo
--   negativo sem check. Escrita passa a ser só pela RPC log_ai_event.
-- * ai_settings sem unicidade; ai_knowledge_chunks com
--   required_permission livre e fonte não conferida.
-- * Storage sem file_size_limit/mime e policies sem prefixo
--   (engineering.manage apagava qualquer objeto de 'documentos').
-- * member_data_requests: dono mudava o próprio status.
-- * Rate limit persistente para as rotas do CalangoGPT
--   (cali_consume_rate_limit) e leitura sensível auditada
--   (get_member_sensitive).
--
-- DECISÃO MANTIDA (arquivado × acesso do titular): perfil 'arquivado'
-- perde has_permission()/is_member() (ambos exigem status 'ativo'), mas
-- as policies de member_personal_data/member_health_data/
-- member_emergency_contacts (0012) continuam permitindo
-- member_id = auth.uid() — ou seja, a pessoa arquivada ainda lê/edita os
-- PRÓPRIOS dados sensíveis e vê os logs em que é alvo. Isso é acesso do
-- titular aos próprios dados (LGPD), decisão mantida de propósito nesta
-- migration; NÃO foi alterado. Mudar exige decisão explícita da equipe.
--
-- NÃO revoga (declarado): o select direto nas tabelas sensíveis de
-- membro continua valendo nesta etapa. get_member_sensitive nasce como
-- caminho auditado; revogar o select direto só numa etapa coordenada,
-- depois que o cliente migrar todas as leituras para a RPC.

-- ---------------------------------------------------------------------------
-- 0. Helpers (security definer; sessão nula nunca vira acesso)
-- ---------------------------------------------------------------------------

-- Usuário tem algum dos cargos? (institucional é por cargo, não permissão)
create or replace function public.ai_user_has_role(
  p_user uuid, p_slugs text[]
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
      join public.roles r on r.id = ur.role_id
      where ur.user_id = p.id and r.slug = any (p_slugs)
    )
    from public.profiles p
    where p.id = p_user
  ), false);
$$;

-- Usuário é membro do escopo coletivo da memória?
--   subsistema: está em subsystem_members daquele subsistema.
--   projeto: é owner do projeto, ou membro do subsistema do projeto;
--            projeto sem subsistema = qualquer membro ativo.
--   prototipo/institucional: qualquer membro ativo (protótipo não tem
--            tabela de membros; institucional é da equipe inteira).
create or replace function public.ai_memory_scope_member(
  p_scope text, p_scope_id uuid, p_user uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_user is null then false
    when p_scope = 'subsistema' then exists (
      select 1 from public.subsystem_members sm
       where sm.subsystem_id = p_scope_id and sm.user_id = p_user)
    when p_scope = 'projeto' then exists (
      select 1 from public.projects pr
       where pr.id = p_scope_id
         and (pr.owner_id = p_user
              or pr.subsystem_id is null
              or exists (select 1 from public.subsystem_members sm
                          where sm.subsystem_id = pr.subsystem_id
                            and sm.user_id = p_user)))
    when p_scope in ('prototipo', 'institucional') then exists (
      select 1 from public.profiles p
       where p.id = p_user and p.status = 'ativo'
         and exists (select 1 from public.user_roles ur
                      where ur.user_id = p.id))
    else false
  end;
$$;

revoke execute on function public.ai_user_has_role(uuid, text[]) from anon, public;
revoke execute on function public.ai_memory_scope_member(text, uuid, uuid) from anon, public;
grant execute on function public.ai_user_has_role(uuid, text[]) to authenticated;
grant execute on function public.ai_memory_scope_member(text, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 1. ai_messages / ai_action_runs: conversa amarrada ao mesmo dono
-- ---------------------------------------------------------------------------
drop policy if exists ai_messages_owner on public.ai_messages;
create policy ai_messages_owner on public.ai_messages
  for all to authenticated
  using (
    auth.uid() is not null and owner_id = auth.uid()
    and public.has_permission('ai.use')
    and exists (
      select 1 from public.ai_conversations c
       where c.id = conversation_id and c.owner_id = auth.uid()))
  with check (
    auth.uid() is not null and owner_id = auth.uid()
    and public.has_permission('ai.use')
    and exists (
      select 1 from public.ai_conversations c
       where c.id = conversation_id and c.owner_id = auth.uid()));

drop policy if exists ai_action_runs_owner on public.ai_action_runs;
create policy ai_action_runs_owner on public.ai_action_runs
  for all to authenticated
  using (
    auth.uid() is not null and owner_id = auth.uid()
    and public.has_permission('ai.execute_actions')
    and (conversation_id is null or exists (
      select 1 from public.ai_conversations c
       where c.id = conversation_id and c.owner_id = auth.uid())))
  with check (
    auth.uid() is not null and owner_id = auth.uid()
    and public.has_permission('ai.execute_actions')
    and (conversation_id is null or exists (
      select 1 from public.ai_conversations c
       where c.id = conversation_id and c.owner_id = auth.uid())));

-- ---------------------------------------------------------------------------
-- 2. ai_memories: proposta só em nome próprio, escopo validado, aprovação
--    nunca pelo proponente, coletiva aprovada só para membro do escopo.
--    ATENÇÃO (mudança de comportamento declarada): memória
--    individual/conversa também não é mais autoaprovável pelo dono —
--    aprovar/rejeitar exige ai.approve_memories de OUTRA pessoa. A UI do
--    CalangoGPT precisa refletir isso (botão de aprovar a própria
--    memória individual passa a ser recusado pelo servidor).
-- ---------------------------------------------------------------------------
drop policy if exists ai_memories_select on public.ai_memories;
create policy ai_memories_select on public.ai_memories
  for select to authenticated
  using (
    auth.uid() is not null and public.has_permission('ai.use') and (
      -- A própria proposta, em qualquer status/escopo.
      owner_id = auth.uid()
      -- Coletiva aprovada: só membro do escopo (institucional: equipe).
      or (status = 'aprovada'
          and scope in ('subsistema', 'projeto', 'prototipo', 'institucional')
          and public.ai_memory_scope_member(scope, scope_id, auth.uid()))
      -- Aprovador vê só coletivas pendentes — nunca individual alheia.
      or (status = 'pendente'
          and scope in ('subsistema', 'projeto', 'prototipo', 'institucional')
          and public.has_permission('ai.approve_memories'))
    ));

drop policy if exists ai_memories_insert on public.ai_memories;
create policy ai_memories_insert on public.ai_memories
  for insert to authenticated
  with check (
    auth.uid() is not null and public.has_permission('ai.use')
    and owner_id = auth.uid()
    and proposed_by = auth.uid()
    and approved_by is null
    and status = 'pendente'
    and case scope
      when 'individual' then scope_id is null
      when 'conversa' then scope_id is null
      when 'subsistema' then scope_id is not null and exists (
        select 1 from public.subsystem_members sm
         where sm.subsystem_id = scope_id and sm.user_id = auth.uid())
      when 'projeto' then scope_id is not null and exists (
        select 1 from public.projects pr where pr.id = scope_id)
      when 'prototipo' then scope_id is not null and exists (
        select 1 from public.prototypes pt where pt.id = scope_id)
      when 'institucional' then scope_id is null
      else false
    end);

-- Update: dono só individual/conversa (qualquer status) ou coletiva
-- pendente própria; aprovador só coletiva pendente. O trigger abaixo
-- decide o que cada um pode mudar (dono de coletiva não muda status;
-- aprovador só muda status). O with check é mais largo que o using
-- porque não enxerga a linha antiga (pendente -> aprovada precisa passar).
drop policy if exists ai_memories_update on public.ai_memories;
create policy ai_memories_update on public.ai_memories
  for update to authenticated
  using (
    auth.uid() is not null and (
      (owner_id = auth.uid()
       and (scope in ('individual', 'conversa') or status = 'pendente'))
      or (status = 'pendente'
          and scope in ('subsistema', 'projeto', 'prototipo', 'institucional')
          and public.has_permission('ai.approve_memories'))))
  with check (
    auth.uid() is not null and (
      owner_id = auth.uid()
      or (scope in ('subsistema', 'projeto', 'prototipo', 'institucional')
          and public.has_permission('ai.approve_memories'))));

-- Delete: só o dono, e só individual/conversa ou coletiva pendente
-- própria. Coletiva aprovada não some pela mão do proponente.
drop policy if exists ai_memories_delete on public.ai_memories;
create policy ai_memories_delete on public.ai_memories
  for delete to authenticated
  using (
    auth.uid() is not null and owner_id = auth.uid()
    and (scope in ('individual', 'conversa') or status = 'pendente'));

create or replace function public.guard_ai_memory()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- auth.uid() nulo = SQL Editor/service role (dono do banco); a trava
  -- vale para sessões de usuário, como em guard_profile_update (0012).
  if auth.uid() is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.owner_id is distinct from auth.uid()
       or new.proposed_by is distinct from auth.uid() then
      raise exception 'Memória só pode ser proposta em nome próprio.';
    end if;
    if new.approved_by is not null or new.status <> 'pendente' then
      raise exception 'Memória nasce pendente e sem aprovador.';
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

  -- UPDATE: identidade da proposta é imutável.
  if new.owner_id is distinct from old.owner_id
     or new.proposed_by is distinct from old.proposed_by
     or new.scope is distinct from old.scope
     or new.scope_id is distinct from old.scope_id
     or new.origin is distinct from old.origin then
    raise exception 'Dono, proponente, escopo e origem da memória são imutáveis.';
  end if;

  if new.status is distinct from old.status then
    if new.status in ('aprovada', 'rejeitada') then
      -- Aprovação/rejeição: só de pendente, só ai.approve_memories,
      -- nunca o proponente; institucional só Capitania/Administrador.
      if old.status <> 'pendente' then
        raise exception 'Só memória pendente pode ser aprovada/rejeitada.';
      end if;
      if not public.has_permission('ai.approve_memories') then
        raise exception 'Sem ai.approve_memories para aprovar/rejeitar memória.';
      end if;
      if old.proposed_by = auth.uid() then
        raise exception 'Quem propôs não aprova a própria memória.';
      end if;
      if old.scope = 'institucional' and not public.ai_user_has_role(
           auth.uid(), array['capitania', 'administrador']) then
        raise exception 'Memória institucional só Capitania/Administrador aprova.';
      end if;
      new.approved_by := case when new.status = 'aprovada'
                              then auth.uid() else null end;
    elsif new.status = 'arquivada' then
      -- Arquivar: dono de individual/conversa, ou aprovador (não
      -- proponente) encerrando uma pendente.
      if not ((old.owner_id = auth.uid()
               and old.scope in ('individual', 'conversa'))
              or (old.status = 'pendente'
                  and old.proposed_by is distinct from auth.uid()
                  and public.has_permission('ai.approve_memories'))) then
        raise exception 'Sem permissão para arquivar esta memória.';
      end if;
    else
      raise exception 'Transição de status de memória não permitida: % -> %.',
        old.status, new.status;
    end if;
  elsif new.approved_by is distinct from old.approved_by then
    raise exception 'approved_by só muda na aprovação.';
  end if;

  -- Aprovador que não é o dono só decide status: conteúdo e validade
  -- são do proponente.
  if old.owner_id is distinct from auth.uid()
     and (new.content is distinct from old.content
          or new.valid_until is distinct from old.valid_until) then
    raise exception 'Aprovador não edita o conteúdo da memória alheia.';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists guard_ai_memories on public.ai_memories;
create trigger guard_ai_memories
  before insert or update on public.ai_memories
  for each row execute function public.guard_ai_memory();

-- ---------------------------------------------------------------------------
-- 3. ai_audit_logs / ai_usage_records: sem insert direto do cliente.
--    Escrita só pela RPC log_ai_event (ator = auth.uid(), ação de lista
--    fechada, detalhe <= 300, tokens/custo >= 0 ou nulos).
-- ---------------------------------------------------------------------------
alter table public.ai_usage_records
  add column if not exists usage_source text not null default 'desconhecido';

do $$
begin
  if not exists (select 1 from pg_constraint
                  where conname = 'ai_usage_cost_nonneg') then
    alter table public.ai_usage_records
      add constraint ai_usage_cost_nonneg
      check (estimated_cost_usd is null or estimated_cost_usd >= 0);
  end if;
  if not exists (select 1 from pg_constraint
                  where conname = 'ai_usage_tokens_nonneg') then
    alter table public.ai_usage_records
      add constraint ai_usage_tokens_nonneg
      check (input_tokens >= 0 and output_tokens >= 0);
  end if;
  if not exists (select 1 from pg_constraint
                  where conname = 'ai_usage_source_check') then
    alter table public.ai_usage_records
      add constraint ai_usage_source_check
      check (usage_source in ('real', 'estimado', 'desconhecido', 'local'));
  end if;
end;
$$;

drop policy if exists ai_audit_insert on public.ai_audit_logs;
drop policy if exists ai_usage_insert on public.ai_usage_records;
revoke insert, update, delete on public.ai_audit_logs from authenticated, anon;
revoke insert, update, delete on public.ai_usage_records from authenticated, anon;
grant select on public.ai_audit_logs to authenticated;
grant select on public.ai_usage_records to authenticated;
-- Leitura continua a da 0013 (ai.view_usage / próprio uso); recriada
-- aqui só para a migration ser autossuficiente na idempotência.
drop policy if exists ai_audit_select on public.ai_audit_logs;
create policy ai_audit_select on public.ai_audit_logs
  for select to authenticated
  using (auth.uid() is not null
         and public.has_permission('ai.view_usage'));
drop policy if exists ai_usage_select on public.ai_usage_records;
create policy ai_usage_select on public.ai_usage_records
  for select to authenticated
  using (auth.uid() is not null
         and (actor_id = auth.uid()
              or public.has_permission('ai.view_usage')));

-- Lista fechada de ações: inclui as já usadas pelo cliente
-- (consulta_local, consulta_provedor, acao_recusada). Ação nova exige
-- migration — auditoria não aceita texto livre do cliente.
create or replace function public.log_ai_event(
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
  p_record_usage boolean default false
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
  if auth.uid() is null then
    raise exception 'Sessão necessária.';
  end if;
  if not public.has_permission('ai.use') then
    raise exception 'Sem ai.use para registrar evento do CalangoGPT.';
  end if;
  if p_action is null or p_action not in (
    'consulta_local', 'consulta_provedor', 'busca_externa',
    'ferramenta_negada', 'acao_previa', 'acao_confirmada',
    'acao_executada', 'acao_recusada', 'acao_falhou',
    'memoria_proposta', 'memoria_aprovada', 'memoria_rejeitada',
    'conhecimento_indexado', 'configuracao_alterada',
    'limite_excedido', 'erro_provedor', 'exportacao_conversa',
    'conversa_excluida'
  ) then
    raise exception 'Ação de auditoria fora da lista fechada: %.', p_action;
  end if;
  if coalesce(char_length(p_detail), 0) > 300 then
    raise exception 'Detalhe de auditoria acima de 300 caracteres.';
  end if;
  if coalesce(char_length(p_tool), 0) > 120
     or coalesce(char_length(p_provider), 0) > 120
     or coalesce(char_length(p_model), 0) > 120 then
    raise exception 'Ferramenta/provedor/modelo acima de 120 caracteres.';
  end if;
  if not coalesce(p_record_audit, false)
     and not coalesce(p_record_usage, false) then
    raise exception 'Nada a registrar (auditoria e uso desligados).';
  end if;

  if coalesce(p_record_audit, false) then
    insert into public.ai_audit_logs (actor_id, action, tool, detail)
    values (auth.uid(), p_action, p_tool, p_detail)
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
    if coalesce(p_usage_source, 'desconhecido')
         not in ('real', 'estimado', 'desconhecido', 'local') then
      raise exception 'usage_source inválido: %.', p_usage_source;
    end if;
    insert into public.ai_usage_records (
      actor_id, mode, provider, model, input_tokens, output_tokens,
      estimated_cost_usd, usage_source)
    values (
      auth.uid(), p_mode, p_provider, p_model,
      coalesce(p_input_tokens, 0), coalesce(p_output_tokens, 0),
      p_estimated_cost_usd, coalesce(p_usage_source, 'desconhecido'))
    returning * into v_usage;
  end if;

  return jsonb_build_object(
    'audit', case when v_audit.id is null then null
                  else to_jsonb(v_audit) end,
    'usage', case when v_usage.id is null then null
                  else to_jsonb(v_usage) end);
end;
$$;

revoke execute on function public.log_ai_event(
  text, text, text, text, text, text, integer, integer, numeric, text,
  boolean, boolean) from anon, public;
grant execute on function public.log_ai_event(
  text, text, text, text, text, text, integer, integer, numeric, text,
  boolean, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Rate limit persistente (janela fixa, atômico)
-- ---------------------------------------------------------------------------
create table if not exists public.ai_rate_limits (
  user_id uuid not null references public.profiles (id) on delete cascade,
  route text not null,
  window_start timestamptz not null,
  count integer not null default 0 check (count >= 0),
  primary key (user_id, route, window_start)
);
alter table public.ai_rate_limits enable row level security;
-- Sem policy nenhuma + sem grant: cliente não lê nem escreve direto;
-- só a RPC (security definer) toca a tabela. O revoke desfaz o grant
-- automático dos default privileges da 0014.
revoke all on public.ai_rate_limits from authenticated, anon;

create or replace function public.cali_consume_rate_limit(
  p_route text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_window timestamptz;
  v_count integer;
begin
  if auth.uid() is null then
    raise exception 'Sessão necessária.';
  end if;
  if not exists (select 1 from public.profiles p where p.id = auth.uid()) then
    raise exception 'Perfil de membro necessário.';
  end if;
  if p_route is null or p_route !~ '^[a-z0-9][a-z0-9_/-]{0,79}$' then
    raise exception 'Rota de rate limit inválida.';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 10000 then
    raise exception 'Limite de rate limit fora de 1..10000.';
  end if;
  if p_window_seconds is null
     or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'Janela de rate limit fora de 1..86400 segundos.';
  end if;

  v_window := to_timestamp(
    floor(extract(epoch from now()) / p_window_seconds)
    * p_window_seconds);

  -- Limpeza oportunista das janelas velhas do próprio usuário/rota.
  delete from public.ai_rate_limits
   where user_id = auth.uid() and route = p_route
     and window_start < now() - interval '7 days';

  -- Incremento atômico: tentativas acima do limite também contam
  -- (martelar a rota não zera a janela).
  insert into public.ai_rate_limits (user_id, route, window_start, count)
  values (auth.uid(), p_route, v_window, 1)
  on conflict (user_id, route, window_start)
  do update set count = public.ai_rate_limits.count + 1
  returning count into v_count;

  return v_count <= p_limit;
end;
$$;

revoke execute on function public.cali_consume_rate_limit(text, integer, integer)
  from anon, public;
grant execute on function public.cali_consume_rate_limit(text, integer, integer)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 5. ai_settings: linha única, só select/update pelo cliente
-- ---------------------------------------------------------------------------
-- Duplicadas pré-0018: fica a atualizada mais recentemente (desempate:
-- criada primeiro). Configuração duplicada era ambígua por definição.
delete from public.ai_settings s
 where exists (
   select 1 from public.ai_settings keep
    where keep.id <> s.id
      and (keep.updated_at > s.updated_at
           or (keep.updated_at = s.updated_at
               and keep.created_at < s.created_at)
           or (keep.updated_at = s.updated_at
               and keep.created_at = s.created_at
               and keep.id < s.id)));

create unique index if not exists ai_settings_singleton
  on public.ai_settings ((true));

insert into public.ai_settings (external_search_enabled)
select false
where not exists (select 1 from public.ai_settings);

drop policy if exists ai_settings_write on public.ai_settings;
drop policy if exists ai_settings_select on public.ai_settings;
create policy ai_settings_select on public.ai_settings
  for select to authenticated
  using (auth.uid() is not null and public.has_permission('ai.use'));
drop policy if exists ai_settings_update on public.ai_settings;
create policy ai_settings_update on public.ai_settings
  for update to authenticated
  using (auth.uid() is not null
         and public.has_permission('ai.manage_settings'))
  with check (auth.uid() is not null
              and public.has_permission('ai.manage_settings'));
revoke insert, delete on public.ai_settings from authenticated, anon;
grant select, update on public.ai_settings to authenticated;

create or replace function public.guard_ai_settings()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.id is distinct from old.id
     or new.created_at is distinct from old.created_at then
    raise exception 'Linha única de ai_settings: id/created_at imutáveis.';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists guard_ai_settings on public.ai_settings;
create trigger guard_ai_settings
  before update on public.ai_settings
  for each row execute function public.guard_ai_settings();

-- ---------------------------------------------------------------------------
-- 6. ai_knowledge_chunks: required_permission real + fonte existente
--    artigo -> knowledge_articles, documento -> documents,
--    comunicado -> announcements. Linhas antigas inválidas não são
--    apagadas aqui; conferir com a query no fim desta seção.
-- ---------------------------------------------------------------------------
create or replace function public.guard_ai_knowledge_chunk()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.required_permission is not null and not exists (
    select 1 from public.permissions p
     where p.slug = new.required_permission) then
    raise exception 'required_permission inexistente: %.',
      new.required_permission;
  end if;
  if new.source_type = 'artigo' and not exists (
    select 1 from public.knowledge_articles a where a.id = new.source_id) then
    raise exception 'Fonte do trecho (artigo) não existe.';
  end if;
  if new.source_type = 'documento' and not exists (
    select 1 from public.documents d where d.id = new.source_id) then
    raise exception 'Fonte do trecho (documento) não existe.';
  end if;
  if new.source_type = 'comunicado' and not exists (
    select 1 from public.announcements an where an.id = new.source_id) then
    raise exception 'Fonte do trecho (comunicado) não existe.';
  end if;
  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists guard_ai_knowledge_chunks on public.ai_knowledge_chunks;
create trigger guard_ai_knowledge_chunks
  before insert or update on public.ai_knowledge_chunks
  for each row execute function public.guard_ai_knowledge_chunk();
-- Conferência manual de trechos antigos órfãos (não apaga nada):
-- select c.id, c.source_type, c.source_id, c.required_permission
--   from public.ai_knowledge_chunks c
--  where (c.required_permission is not null and not exists
--           (select 1 from public.permissions p
--             where p.slug = c.required_permission))
--     or (c.source_type = 'artigo' and not exists
--           (select 1 from public.knowledge_articles a where a.id = c.source_id))
--     or (c.source_type = 'documento' and not exists
--           (select 1 from public.documents d where d.id = c.source_id))
--     or (c.source_type = 'comunicado' and not exists
--           (select 1 from public.announcements an where an.id = c.source_id));

-- ---------------------------------------------------------------------------
-- 7. Storage: limites por bucket + policies com prefixo.
--    documentos: escrita CAD só em modelo-cad/... (caminho atual do
--    upload, components/modules/modelo-cad.tsx) e sem DELETE amplo —
--    apagar continua possível dentro do prefixo (limpeza de upload que
--    falhou ao gravar metadados), nunca o bucket inteiro. Upload de
--    documento fora do CAD ainda não existe na UI; quando existir,
--    ganha prefixo próprio em migration nova, não escrita livre.
--    Leitura de documentos preservada: engineering.view no bucket todo.
--    avatars: escrita só membro ativo na própria pasta (<uid>/...).
--    SVG fora dos mimes de propósito (script embutido); CAD binário
--    (STEP/IGES/OBJ) chega como application/octet-stream — declarado.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('documentos', 'documentos', false, 52428800, array[
    'application/pdf', 'text/plain', 'text/markdown', 'text/csv',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'image/png', 'image/jpeg', 'image/webp',
    'application/zip',
    'model/gltf-binary', 'model/gltf+json', 'model/stl',
    'application/octet-stream']),
  ('avatars', 'avatars', false, 2097152, array[
    'image/png', 'image/jpeg', 'image/webp', 'image/gif']),
  ('competicoes', 'competicoes', false, 52428800, array[
    'application/pdf', 'text/plain', 'text/csv',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'image/png', 'image/jpeg', 'image/webp', 'image/gif',
    'video/mp4', 'video/quicktime',
    'application/zip', 'application/octet-stream'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "documentos_select" on storage.objects;
create policy "documentos_select" on storage.objects for select to authenticated
  using (bucket_id = 'documentos' and public.has_permission('engineering.view'));
drop policy if exists "documentos_insert" on storage.objects;
create policy "documentos_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'documentos'
              and public.has_permission('engineering.manage')
              and name like 'modelo-cad/%');
drop policy if exists "documentos_update" on storage.objects;
create policy "documentos_update" on storage.objects for update to authenticated
  using (bucket_id = 'documentos'
         and public.has_permission('engineering.manage')
         and name like 'modelo-cad/%')
  with check (bucket_id = 'documentos'
              and public.has_permission('engineering.manage')
              and name like 'modelo-cad/%');
drop policy if exists "documentos_delete" on storage.objects;
create policy "documentos_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'documentos'
         and public.has_permission('engineering.manage')
         and name like 'modelo-cad/%');

drop policy if exists "avatars_select" on storage.objects;
create policy "avatars_select" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and public.is_member());
drop policy if exists "avatars_write_own" on storage.objects;
create policy "avatars_write_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and public.is_member()
              and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatars_update_own" on storage.objects;
create policy "avatars_update_own" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and public.is_member()
         and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and public.is_member()
              and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatars_delete_own" on storage.objects;
create policy "avatars_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and public.is_member()
         and (storage.foldername(name))[1] = auth.uid()::text);
-- competicoes: policies da 0005 mantidas (competitions.view/manage);
-- nesta etapa só ganham limite de tamanho/mime acima. Não há convenção
-- de prefixo conhecida para esse bucket — restringir exige decisão.

-- ---------------------------------------------------------------------------
-- 8. member_data_requests: dono não muda o próprio status
-- ---------------------------------------------------------------------------
create or replace function public.guard_member_data_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return new; -- SQL Editor/service role
  end if;
  if tg_op = 'INSERT' then
    if not public.has_permission('members.manage')
       and new.status <> 'aberta' then
      raise exception 'Solicitação nasce aberta; quem atende muda o status.';
    end if;
    return new;
  end if;
  if new.member_id is distinct from old.member_id
     or new.requested_by is distinct from old.requested_by
     or new.kind is distinct from old.kind then
    raise exception 'Membro, solicitante e tipo da solicitação são imutáveis.';
  end if;
  if new.status is distinct from old.status
     and not public.has_permission('members.manage') then
    raise exception 'Só members.manage muda o status da solicitação.';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists guard_member_data_requests on public.member_data_requests;
create trigger guard_member_data_requests
  before insert or update on public.member_data_requests
  for each row execute function public.guard_member_data_request();

-- ---------------------------------------------------------------------------
-- 9. get_member_sensitive: leitura sensível auditada antes de devolver.
--    Confere permissão da categoria ou própria pessoa, grava
--    sensitive_data_access_logs (categoria/ação/finalidade, nunca o
--    valor) e só então retorna a(s) linha(s) em jsonb.
--    NÃO revoga o select direto (ver cabeçalho): etapa coordenada.
-- ---------------------------------------------------------------------------
create or replace function public.get_member_sensitive(
  p_member uuid,
  p_category text,
  p_purpose text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_allowed boolean := false;
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'Sessão necessária.';
  end if;
  if p_member is null then
    raise exception 'Membro não informado.';
  end if;
  if p_category not in ('dados_pessoais', 'saude', 'emergencia') then
    raise exception 'Categoria sensível inválida: %.', p_category;
  end if;
  if p_member <> auth.uid()
     and coalesce(trim(p_purpose), '') = '' then
    raise exception 'Finalidade obrigatória para consultar dado de outra pessoa.';
  end if;

  v_allowed := p_member = auth.uid() or case p_category
    when 'dados_pessoais'
      then public.has_permission('members.view_personal_data')
    when 'saude'
      then public.has_permission('members.view_health_data')
    when 'emergencia'
      then public.has_permission('members.view_emergency_contacts')
    else false
  end;
  if not coalesce(v_allowed, false) then
    raise exception 'Sem permissão para esta categoria de dados deste membro.';
  end if;

  -- Log ANTES de devolver: se o log falhar, nada é revelado.
  insert into public.sensitive_data_access_logs
    (actor_id, target_member_id, category, action, purpose)
  values (
    auth.uid(), p_member, p_category, 'consulta',
    left(coalesce(nullif(trim(p_purpose), ''),
                  'Consulta dos próprios dados'), 300));

  if p_category = 'dados_pessoais' then
    select to_jsonb(pd) into v_result
      from public.member_personal_data pd
     where pd.member_id = p_member;
  elsif p_category = 'saude' then
    select to_jsonb(hd) into v_result
      from public.member_health_data hd
     where hd.member_id = p_member;
  else
    select coalesce(jsonb_agg(to_jsonb(ec) order by ec.sort_order), '[]'::jsonb)
      into v_result
      from public.member_emergency_contacts ec
     where ec.member_id = p_member;
  end if;

  return v_result; -- null = sem cadastro na categoria (não é erro)
end;
$$;

revoke execute on function public.get_member_sensitive(uuid, text, text)
  from anon, public;
grant execute on function public.get_member_sensitive(uuid, text, text)
  to authenticated;

comment on table public.ai_rate_limits is
  'Rate limit persistente do CalangoGPT (janela fixa). Sem acesso '
  'direto do cliente: só pela RPC cali_consume_rate_limit.';
comment on function public.log_ai_event(
  text, text, text, text, text, text, integer, integer, numeric, text,
  boolean, boolean) is
  'Único caminho de escrita em ai_audit_logs/ai_usage_records pelo '
  'cliente: ator = auth.uid(), ação de lista fechada, detalhe <= 300, '
  'tokens/custo >= 0 ou nulos.';
comment on function public.get_member_sensitive(uuid, text, text) is
  'Leitura sensível auditada (log antes de devolver). Select direto '
  'ainda não revogado — revogar só após o cliente migrar (0018).';
