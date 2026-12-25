-- Calangoverso: 0028, memória sem beco e auditoria não forjável do
-- CalangoGPT (ondas A+B, frente servidor, 2026-12-24).
-- Aditiva e idempotente: recria policies/trigger/funções com
-- drop if exists ou create or replace e revoga grants. Não apaga dado.
--
-- 1. Memória individual/conversa deixa de ser beco sem saída. A regra de
--    aprovação humana vigente fica coerente em todos os escopos:
--    aprovar/rejeitar exige ai.approve_memories de OUTRA pessoa, nunca o
--    proponente (institucional continua só Capitania/Administrador).
--    Para isso, quem aprova passa a enxergar memória PENDENTE de
--    qualquer escopo, inclusive individual/conversa. Consequência
--    declarada: o conteúdo de uma memória individual pendente é visível
--    para quem tem ai.approve_memories até a decisão; a interface deve
--    avisar isso antes da proposta. Memória individual aprovada,
--    rejeitada ou arquivada continua visível só para o dono.
-- 2. Arquivar/excluir com regra clara: o dono arquiva e exclui as
--    próprias individual/conversa em qualquer status e retira a própria
--    proposta coletiva ainda pendente (arquivar ou excluir). Coletiva
--    aprovada não é excluída pela aplicação: quem tem
--    ai.approve_memories (não o proponente) pode arquivá-la. Memória
--    aprovada não é editável: mudar conteúdo ou validade depois da
--    aprovação exige arquivar e propor uma nova, que passa por nova
--    aprovação. Sem isso, aprovar um texto e trocar o texto depois
--    furaria a aprovação humana.
-- 3. Auditoria/uso não forjáveis: log_ai_event deixa de ser chamável
--    por authenticated/anon/public. Quem grava é só o servidor, pela
--    nova log_ai_event_server, executável apenas por service_role. O
--    ator é informado pelo servidor a partir da sessão validada, nunca
--    pelo cliente, e a função confere perfil ativo com ai.use. Uso
--    local é forçado a tokens zero, custo zero e fonte local. Sem a
--    chave de serviço configurada no servidor, nada é gravado e a rota
--    declara isso na resposta: nunca volta a aceitar valor do cliente.

-- ---------------------------------------------------------------------------
-- 1. ai_memories: aprovador enxerga pendente de qualquer escopo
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
      -- Aprovador decide pendente de qualquer escopo, inclusive
      -- individual/conversa, mas nunca a própria proposta.
      or (status = 'pendente'
          and proposed_by is distinct from auth.uid()
          and public.has_permission('ai.approve_memories'))
    ));

-- Update: dono nas próprias regras, aprovador decide pendente de
-- qualquer escopo e arquiva coletiva aprovada. O trigger abaixo decide
-- a transição exata; o with check é mais largo porque não enxerga a
-- linha antiga (pendente para aprovada precisa passar).
drop policy if exists ai_memories_update on public.ai_memories;
create policy ai_memories_update on public.ai_memories
  for update to authenticated
  using (
    auth.uid() is not null and (
      (owner_id = auth.uid()
       and (scope in ('individual', 'conversa') or status = 'pendente'))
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

-- Delete segue a regra da 0018, recriada aqui para a regra ficar
-- completa num lugar só: só o dono, individual/conversa em qualquer
-- status ou proposta coletiva ainda pendente. Coletiva aprovada se
-- arquiva, não se exclui pela aplicação.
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
  -- vale para sessões de usuário, como na 0018.
  if auth.uid() is null then
    return new;
  end if;

  -- Memória nunca guarda padrão sensível óbvio, nem por chamada direta
  -- ao banco fora da interface. CPF formatado e e-mail são recusados;
  -- a redação na leitura continua como rede de segurança.
  if new.content ~ '\m[0-9]{3}\.[0-9]{3}\.[0-9]{3}-[0-9]{2}\M'
     or new.content ~* '\m[[:alnum:]][[:alnum:]._%+-]*@[[:alnum:].-]+\.[[:alpha:]]{2,}\M' then
    raise exception 'Memória com dado sensível é proibida.';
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

  -- Aprovada não se edita: conteúdo/validade novos exigem nova
  -- proposta e nova aprovação de outra pessoa.
  if old.status = 'aprovada'
     and (new.content is distinct from old.content
          or new.valid_until is distinct from old.valid_until) then
    raise exception 'Memória aprovada não é editável: arquive e proponha uma nova.';
  end if;

  if new.status is distinct from old.status then
    if new.status in ('aprovada', 'rejeitada') then
      -- Aprovação/rejeição: só de pendente, só ai.approve_memories,
      -- nunca o proponente, em qualquer escopo. Institucional só
      -- Capitania/Administrador.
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
      -- Arquivar: dono de individual/conversa em qualquer status, dono
      -- retirando a própria proposta coletiva pendente, ou aprovador
      -- (não proponente) encerrando pendente de qualquer escopo ou
      -- coletiva aprovada.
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

comment on table public.ai_memories is
  'Memórias do CalangoGPT (0028): nascem pendentes; aprovar/rejeitar '
  'exige ai.approve_memories de outra pessoa em qualquer escopo '
  '(institucional só Capitania/Administrador). Pendente individual é '
  'visível para aprovadores até a decisão. Aprovada não é editável.';

-- ---------------------------------------------------------------------------
-- 2. Auditoria/uso: só o servidor grava, com ator da sessão validada
-- ---------------------------------------------------------------------------

-- Permissão de um usuário específico (has_permission olha auth.uid();
-- aqui o ator vem do servidor, que já validou a sessão).
create or replace function public.ai_user_has_permission(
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

revoke execute on function public.ai_user_has_permission(uuid, text)
  from anon, authenticated, public;
grant execute on function public.ai_user_has_permission(uuid, text)
  to service_role;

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
  if p_actor_id is null
     or not public.ai_user_has_permission(p_actor_id, 'ai.use') then
    raise exception 'Ator sem perfil ativo com ai.use.';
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
  -- Ferramenta é nome interno do servidor, nunca texto livre: lista de
  -- nomes separados por vírgula, sem espaço nem conteúdo de registro.
  if p_tool is not null
     and p_tool !~ '^[a-z0-9][a-z0-9_,/-]{0,119}$' then
    raise exception 'Ferramenta de auditoria fora do padrão interno.';
  end if;
  if coalesce(char_length(p_provider), 0) > 120
     or coalesce(char_length(p_model), 0) > 120 then
    raise exception 'Provedor/modelo acima de 120 caracteres.';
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
      -- Local é custo zero declarado: qualquer valor diferente é erro
      -- de quem chama, nunca um número para gravar.
      if coalesce(p_input_tokens, 0) <> 0
         or coalesce(p_output_tokens, 0) <> 0
         or coalesce(p_estimated_cost_usd, 0) <> 0
         or p_provider is not null or p_model is not null then
        raise exception 'Uso local só grava tokens zero, custo zero e sem provedor.';
      end if;
      insert into public.ai_usage_records (
        actor_id, mode, provider, model, input_tokens, output_tokens,
        estimated_cost_usd, usage_source)
      values (p_actor_id, 'local', null, null, 0, 0, 0, 'local')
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
        estimated_cost_usd, usage_source)
      values (
        p_actor_id, 'provedor', p_provider, p_model,
        coalesce(p_input_tokens, 0), coalesce(p_output_tokens, 0),
        p_estimated_cost_usd,
        coalesce(p_usage_source, 'desconhecido'))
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
  text, boolean, boolean) from anon, authenticated, public;
grant execute on function public.log_ai_event_server(
  uuid, text, text, text, text, text, text, integer, integer, numeric,
  text, boolean, boolean) to service_role;

-- A RPC antiga era chamável direto por qualquer membro com ai.use,
-- com tokens e custo inventados. Fecha para todo mundo: o caminho
-- vigente é log_ai_event_server pelo servidor. A função fica no banco
-- só como histórico; voltar atrás exige grant explícito e reabre a
-- forja, então não é um rollback silencioso.
revoke execute on function public.log_ai_event(
  text, text, text, text, text, text, integer, integer, numeric, text,
  boolean, boolean) from anon, authenticated, public;

comment on function public.log_ai_event(
  text, text, text, text, text, text, integer, integer, numeric, text,
  boolean, boolean) is
  'Depreciada na 0028: sem execute para authenticated/anon/public. '
  'Auditoria/uso do CalangoGPT só por log_ai_event_server (servidor).';
comment on function public.log_ai_event_server(
  uuid, text, text, text, text, text, text, integer, integer, numeric,
  text, boolean, boolean) is
  'Único caminho de escrita em ai_audit_logs/ai_usage_records (0028): '
  'só service_role, ator validado pelo servidor a partir da sessão, '
  'ação de lista fechada, local sempre tokens e custo zero.';

-- Reafirma o fechamento das tabelas (0018), para a 0028 ser
-- autossuficiente se rodar de novo.
revoke insert, update, delete on public.ai_audit_logs
  from authenticated, anon;
revoke insert, update, delete on public.ai_usage_records
  from authenticated, anon;
