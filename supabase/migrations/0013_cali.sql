-- Calangoverso — 0013: CalangoGPT, assistente interno da CalangoTec Baja.
-- "A inteligência por trás de cada conquista."
-- ADITIVA: preserva todas as tabelas/registros existentes; nada é apagado.
--
-- REGRAS QUE ESTA MIGRATION CARREGA:
-- * CalangoGPT ≤ acesso de quem pergunta: conversa/mensagem/rascunho/prévia são
--   do DONO (owner_id = auth.uid()); Control Center lê agregados/auditoria,
--   nunca conversa privada alheia. Sessão nula é negada explicitamente
--   (auth.uid() is not null) — null nunca vira acesso.
-- * Sensível de membro (CPF/RG/telefone/e-mail pessoal/sangue/alergias/
--   emergência) NÃO tem tabela nem coluna aqui e nunca é indexado:
--   ai_knowledge_chunks só guarda artigo/documento/comunicado autorizado,
--   com a permissão exigida gravada no trecho e verificada na leitura.
-- * Chave de provedor NÃO vive no banco: só em variável de ambiente do
--   servidor. ai_settings guarda limites/retenção, nunca segredo.
-- * Escrita do CalangoGPT passa por ai_action_runs (prévia → confirmação
--   vinculada por hash → idempotência única → auditoria). A gravação no
--   módulo dono continua sujeita à RLS daquele módulo.
-- * pgvector: extensão criada se disponível; a coluna embedding é
--   vector(1536) apenas como capacidade — dimensão/modelo reais dependem
--   do provedor escolhido pela administração (ajustar antes de indexar
--   em produção se o modelo tiver outra dimensão). Sem provedor, a busca
--   textual funciona e embedding fica nulo.

-- ---------------------------------------------------------------------------
-- 1. Permissões ai.* + mapeamento de cargos (espelho de lib/permissions.ts)
-- ---------------------------------------------------------------------------
insert into public.permissions (slug, label) values
  ('ai.use', 'Usar o CalangoGPT'),
  ('ai.use_internal_tools', 'CalangoGPT consultar ferramentas internas'),
  ('ai.use_external_search', 'CalangoGPT pesquisar fontes externas'),
  ('ai.execute_actions', 'CalangoGPT executar ações com prévia/confirmação'),
  ('ai.manage_knowledge', 'Gerenciar base indexada do CalangoGPT'),
  ('ai.approve_memories', 'Aprovar memórias do CalangoGPT'),
  ('ai.manage_models', 'Gerenciar provedores/modelos do CalangoGPT'),
  ('ai.view_usage', 'Ver uso/custos do CalangoGPT'),
  ('ai.manage_settings', 'Gerenciar configurações do CalangoGPT')
on conflict (slug) do nothing;

-- Todos os cargos ativos: usar + ferramentas internas (a ferramenta ainda
-- verifica a permissão do módulo dono — trainee não lê financeiro).
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where p.slug in ('ai.use', 'ai.use_internal_tools')
on conflict do nothing;

-- Quem já escreve nos módulos pode executar ação com prévia/confirmação.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug in ('administrador', 'capitania', 'gerente',
                 'lider_subsistema', 'membro', 'piloto')
  and p.slug = 'ai.execute_actions'
on conflict do nothing;

-- Liderança: pesquisa externa, base indexada e aprovação de memórias.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug in ('administrador', 'capitania', 'gerente', 'lider_subsistema')
  and p.slug in ('ai.use_external_search', 'ai.manage_knowledge',
                 'ai.approve_memories')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug in ('administrador', 'capitania', 'gerente')
  and p.slug = 'ai.view_usage'
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug in ('administrador', 'capitania')
  and p.slug in ('ai.manage_models', 'ai.manage_settings')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 2. pgvector (capacidade; sem provedor, embedding fica nulo)
-- ---------------------------------------------------------------------------
create extension if not exists vector;

-- ---------------------------------------------------------------------------
-- 3. Tabelas ai_*
-- ---------------------------------------------------------------------------
create table if not exists public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  specialty text not null default 'automatico',
  context text not null default '[]',
  is_archived boolean not null default false,
  is_favorite boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ai_conversations_owner_idx
  on public.ai_conversations (owner_id, updated_at desc);

create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null
    references public.ai_conversations (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null,
  specialty text,
  mode text check (mode in ('local', 'provedor')),
  provider text,
  model text,
  citations text,
  cards text,
  tools_used text,
  feedback text check (feedback in ('util', 'nao_util')),
  created_at timestamptz not null default now()
);
create index if not exists ai_messages_conversation_idx
  on public.ai_messages (conversation_id, created_at);

create table if not exists public.ai_memories (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in
    ('conversa', 'individual', 'subsistema', 'projeto', 'prototipo',
     'institucional')),
  scope_id uuid,
  content text not null check (char_length(content) <= 1000),
  status text not null default 'pendente' check (status in
    ('pendente', 'aprovada', 'rejeitada', 'arquivada')),
  origin text not null default 'manual',
  owner_id uuid references public.profiles (id) on delete set null,
  proposed_by uuid references public.profiles (id) on delete set null,
  approved_by uuid references public.profiles (id) on delete set null,
  valid_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ai_memories_scope_idx
  on public.ai_memories (scope, scope_id, status);

create table if not exists public.ai_action_runs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  conversation_id uuid
    references public.ai_conversations (id) on delete set null,
  tool text not null,
  payload text not null,
  confirmation_hash text not null,
  idempotency_key text not null unique,
  status text not null default 'previa' check (status in
    ('previa', 'confirmada', 'executada', 'recusada', 'expirada', 'falhou')),
  result text,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ai_action_runs_owner_idx
  on public.ai_action_runs (owner_id, created_at desc);

create table if not exists public.ai_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null,
  tool text,
  detail text,
  created_at timestamptz not null default now()
);
create index if not exists ai_audit_logs_created_idx
  on public.ai_audit_logs (created_at desc);

create table if not exists public.ai_usage_records (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  mode text not null check (mode in ('local', 'provedor')),
  provider text,
  model text,
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  estimated_cost_usd numeric,
  created_at timestamptz not null default now()
);

create table if not exists public.ai_knowledge_chunks (
  id uuid primary key default gen_random_uuid(),
  source_type text not null check (source_type in
    ('artigo', 'documento', 'comunicado')),
  source_id uuid not null,
  title text not null,
  section text,
  version text,
  content text not null,
  required_permission text,
  subsystem_id uuid references public.subsystems (id) on delete set null,
  embedding vector(1536),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
  -- Sem unique por seção: um artigo gera vários trechos na mesma categoria.
);
create index if not exists ai_knowledge_chunks_source_idx
  on public.ai_knowledge_chunks (source_type, source_id);
-- Índice vetorial criado só quando houver embeddings reais (ivfflat exige
-- dados para treinar); busca textual usa o índice abaixo.
create index if not exists ai_knowledge_chunks_content_idx
  on public.ai_knowledge_chunks
  using gin (to_tsvector('portuguese', title || ' ' || content));

create table if not exists public.ai_drafts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  title text not null,
  content text not null,
  status text not null default 'rascunho' check (status in
    ('rascunho', 'em_revisao', 'descartado')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ai_settings (
  id uuid primary key default gen_random_uuid(),
  external_search_enabled boolean not null default false,
  daily_message_limit integer not null default 200
    check (daily_message_limit > 0),
  monthly_budget_usd numeric,
  retention_days integer not null default 365 check (retention_days > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 4. RLS: dono/escopo, sessão nula negada
-- ---------------------------------------------------------------------------
alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;
alter table public.ai_memories enable row level security;
alter table public.ai_action_runs enable row level security;
alter table public.ai_audit_logs enable row level security;
alter table public.ai_usage_records enable row level security;
alter table public.ai_knowledge_chunks enable row level security;
alter table public.ai_drafts enable row level security;
alter table public.ai_settings enable row level security;

-- Conversa/mensagem/rascunho/prévia: só o dono, com ai.use.
create policy ai_conversations_owner on public.ai_conversations
  for all to authenticated
  using (auth.uid() is not null and owner_id = auth.uid()
         and public.has_permission('ai.use'))
  with check (auth.uid() is not null and owner_id = auth.uid()
              and public.has_permission('ai.use'));

create policy ai_messages_owner on public.ai_messages
  for all to authenticated
  using (auth.uid() is not null and owner_id = auth.uid()
         and public.has_permission('ai.use'))
  with check (auth.uid() is not null and owner_id = auth.uid()
              and public.has_permission('ai.use'));

create policy ai_drafts_owner on public.ai_drafts
  for all to authenticated
  using (auth.uid() is not null and owner_id = auth.uid()
         and public.has_permission('ai.use'))
  with check (auth.uid() is not null and owner_id = auth.uid()
              and public.has_permission('ai.use'));

create policy ai_action_runs_owner on public.ai_action_runs
  for all to authenticated
  using (auth.uid() is not null and owner_id = auth.uid()
         and public.has_permission('ai.execute_actions'))
  with check (auth.uid() is not null and owner_id = auth.uid()
              and public.has_permission('ai.execute_actions'));

-- Memória: individual/conversa só do dono; aprovada de escopo coletivo é
-- legível por quem usa o CalangoGPT; aprovar exige ai.approve_memories (e a
-- regra institucional Capitania/Admin é reforçada na aplicação).
create policy ai_memories_select on public.ai_memories
  for select to authenticated
  using (
    auth.uid() is not null and public.has_permission('ai.use') and (
      owner_id = auth.uid()
      or (status = 'aprovada' and scope in
            ('subsistema', 'projeto', 'prototipo', 'institucional'))
      or public.has_permission('ai.approve_memories')
    ));
create policy ai_memories_insert on public.ai_memories
  for insert to authenticated
  with check (
    auth.uid() is not null and public.has_permission('ai.use')
    and proposed_by = auth.uid() and status = 'pendente');
create policy ai_memories_update on public.ai_memories
  for update to authenticated
  using (
    auth.uid() is not null and (
      owner_id = auth.uid()
      or public.has_permission('ai.approve_memories')))
  with check (
    auth.uid() is not null and (
      owner_id = auth.uid()
      or public.has_permission('ai.approve_memories')));
create policy ai_memories_delete on public.ai_memories
  for delete to authenticated
  using (
    auth.uid() is not null and (
      owner_id = auth.uid()
      or public.has_permission('ai.approve_memories')));

-- Auditoria/uso: ator grava o próprio evento; leitura agregada só com
-- ai.view_usage. Sem update/delete pelo cliente.
create policy ai_audit_insert on public.ai_audit_logs
  for insert to authenticated
  with check (auth.uid() is not null and actor_id = auth.uid()
              and public.has_permission('ai.use'));
create policy ai_audit_select on public.ai_audit_logs
  for select to authenticated
  using (auth.uid() is not null
         and public.has_permission('ai.view_usage'));

create policy ai_usage_insert on public.ai_usage_records
  for insert to authenticated
  with check (auth.uid() is not null and actor_id = auth.uid()
              and public.has_permission('ai.use'));
create policy ai_usage_select on public.ai_usage_records
  for select to authenticated
  using (auth.uid() is not null
         and (actor_id = auth.uid()
              or public.has_permission('ai.view_usage')));

-- Trechos: leitura só com a permissão gravada no trecho (ou sem exigência
-- e com ai.use); escrita só ai.manage_knowledge.
create policy ai_chunks_select on public.ai_knowledge_chunks
  for select to authenticated
  using (
    auth.uid() is not null and public.has_permission('ai.use') and (
      required_permission is null
      or public.has_permission(required_permission)));
create policy ai_chunks_write on public.ai_knowledge_chunks
  for all to authenticated
  using (auth.uid() is not null
         and public.has_permission('ai.manage_knowledge'))
  with check (auth.uid() is not null
              and public.has_permission('ai.manage_knowledge'));

-- Settings: leitura por quem usa o CalangoGPT; escrita ai.manage_settings.
create policy ai_settings_select on public.ai_settings
  for select to authenticated
  using (auth.uid() is not null and public.has_permission('ai.use'));
create policy ai_settings_write on public.ai_settings
  for all to authenticated
  using (auth.uid() is not null
         and public.has_permission('ai.manage_settings'))
  with check (auth.uid() is not null
              and public.has_permission('ai.manage_settings'));

-- Linha única de configuração padrão (pesquisa externa desligada).
insert into public.ai_settings (external_search_enabled)
select false
where not exists (select 1 from public.ai_settings);

-- ---------------------------------------------------------------------------
-- 5. Retenção configurável (função para agendar; não apaga sozinha aqui)
-- ---------------------------------------------------------------------------
create or replace function public.cali_apply_retention()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_days integer;
  v_deleted integer := 0;
  v_count integer;
begin
  select retention_days into v_days from public.ai_settings limit 1;
  if v_days is null then
    return 0;
  end if;
  delete from public.ai_conversations
   where updated_at < now() - make_interval(days => v_days);
  get diagnostics v_count = row_count;
  v_deleted := v_deleted + v_count;
  delete from public.ai_audit_logs
   where created_at < now() - make_interval(days => v_days);
  get diagnostics v_count = row_count;
  v_deleted := v_deleted + v_count;
  return v_deleted;
end;
$$;
revoke execute on function public.cali_apply_retention() from anon, authenticated;
-- Agendamento sugerido (pg_cron, se habilitado pela equipe):
-- select cron.schedule('cali-retencao', '0 4 * * *',
--                      $$select public.cali_apply_retention()$$);
