-- Calangoverso — 0010: Mapa de Dependências (2026-12-23).
-- Rode DEPOIS de 0001 → ... → 0009. Não quebra as anteriores: só adiciona
-- tabelas/funções/triggers novos. NUNCA foi rodada num Supabase real nesta
-- entrega (declarado no README) — homologar em projeto de teste antes.
--
-- Conteúdo:
--   1. entity_relationships: relações MANUAIS entre entidades do mapa.
--      Relações derivadas de FK/depends_on_ids NÃO são recadastradas aqui.
--      Anti-duplicada por índice único parcial (relação ativa), exclusão
--      lógica (deleted_at/deleted_by) auditada, pontas validadas por
--      trigger (entidade precisa existir) e ciclo entre relações manuais
--      temporais (DEPENDE_DE/BLOQUEIA) recusado no banco.
--   2. task_dependencies: metadados da dependência temporal entre tarefas
--      (FS/SS/FF/SF, lag, justificativa, criticidade). A MEMBRESIA continua
--      sendo tasks.depends_on_ids (0006, fonte da verdade): trigger
--      sincroniza os dois lados e recusa ciclo temporal considerando a
--      união depends_on_ids + task_dependencies. Backfill dos pares que já
--      existiam em depends_on_ids como FS (sem duplicar aresta no mapa).
--   3. graph_views + graph_node_positions: visualização pessoal salva
--      (filtros/visão/viewport no jsonb + posições/fixados em tabela).
--   4. impact_simulations: What If? salvo, isolado do dado oficial.
--   5. RLS: sessão nula negada explicitamente (auth.uid() is not null +
--      coalesce de is_member/has_permission da 0004); nó/relação só para
--      quem pode ver a entidade (Financeiro/Pilotos nem são tipos do mapa);
--      relação manual exige gestão de pelo menos uma área envolvida;
--      dependência temporal exige tasks.manage; view/simulação só do dono.
--   6. Auditoria (log_audit da 0004) em relações, dependências temporais e
--      simulações; limpeza de relação órfã quando a entidade é excluída.

-- ---------------------------------------------------------------------------
-- 1. Funções de apoio: existência, leitura e gestão por tipo de entidade
-- ---------------------------------------------------------------------------

create or replace function public.graph_entity_exists(p_type text, p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case p_type
    when 'prototipo' then exists (select 1 from public.prototypes where id = p_id)
    when 'subsistema' then exists (select 1 from public.subsystems where id = p_id)
    when 'projeto' then exists (select 1 from public.projects where id = p_id)
    when 'tarefa' then exists (select 1 from public.tasks where id = p_id)
    when 'marco' then exists (select 1 from public.tasks where id = p_id and is_milestone)
    when 'item_estoque' then exists (select 1 from public.inventory_items where id = p_id)
    when 'documento' then exists (select 1 from public.documents where id = p_id)
    when 'compra' then exists (select 1 from public.purchase_requests where id = p_id)
    when 'membro' then exists (select 1 from public.profiles where id = p_id and status = 'ativo')
    when 'competicao' then exists (select 1 from public.competitions where id = p_id)
    when 'validacao' then exists (select 1 from public.validation_records where id = p_id)
    else false
  end;
$$;

-- Leitura da entidade no mapa (espelho de ENTITY_VIEW_PERMISSIONS em
-- lib/graph.ts e das policies das tabelas de origem). Sessão nula = false
-- explícito: auth.uid() is null nunca passa por negação de null.
create or replace function public.graph_can_view_entity(p_type text, p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
    and public.graph_entity_exists(p_type, p_id)
    and case p_type
      when 'prototipo' then public.has_permission('prototypes.view')
      when 'subsistema' then public.has_permission('subsystems.view')
      when 'projeto' then public.has_permission('projects.view')
      when 'tarefa' then public.has_permission('projects.view')
      when 'marco' then public.has_permission('projects.view')
      when 'item_estoque' then public.has_permission('inventory.view')
      when 'documento' then public.has_permission('engineering.view')
      when 'compra' then public.has_permission('purchases.view')
        or public.has_permission('purchases.approve')
        or (public.has_permission('purchases.request') and exists (
          select 1 from public.purchase_requests
          where id = p_id and requested_by = auth.uid()))
      when 'membro' then public.has_permission('members.view')
      when 'competicao' then public.has_permission('competitions.view')
      when 'validacao' then public.has_permission('quality.view')
      else false
    end;
$$;

-- Gestão da área (espelho de ENTITY_MANAGE_PERMISSION em lib/graph.ts).
create or replace function public.graph_can_manage_entity(p_type text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and case p_type
    when 'prototipo' then public.has_permission('prototypes.manage')
    when 'subsistema' then public.has_permission('subsystems.manage')
    when 'projeto' then public.has_permission('projects.manage')
    when 'tarefa' then public.has_permission('tasks.manage')
    when 'marco' then public.has_permission('tasks.manage')
    when 'item_estoque' then public.has_permission('inventory.manage')
    when 'documento' then public.has_permission('engineering.manage')
    when 'compra' then public.has_permission('purchases.approve')
    when 'membro' then public.has_permission('members.manage')
    when 'competicao' then public.has_permission('competitions.manage')
    when 'validacao' then public.has_permission('quality.manage')
    else false
  end;
$$;

-- Relação manual: leitura das duas pontas + gestão de pelo menos uma área.
create or replace function public.graph_can_manage_relation(
  p_source_type text, p_source_id uuid, p_target_type text, p_target_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
    and public.graph_can_view_entity(p_source_type, p_source_id)
    and public.graph_can_view_entity(p_target_type, p_target_id)
    and (public.graph_can_manage_entity(p_source_type)
      or public.graph_can_manage_entity(p_target_type));
$$;

revoke execute on function public.graph_entity_exists(text, uuid) from anon;
revoke execute on function public.graph_can_view_entity(text, uuid) from anon;
revoke execute on function public.graph_can_manage_entity(text) from anon;
revoke execute on function public.graph_can_manage_relation(text, uuid, text, uuid) from anon;
grant execute on function public.graph_entity_exists(text, uuid) to authenticated;
grant execute on function public.graph_can_view_entity(text, uuid) to authenticated;
grant execute on function public.graph_can_manage_entity(text) to authenticated;
grant execute on function public.graph_can_manage_relation(text, uuid, text, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. entity_relationships (relações manuais)
-- ---------------------------------------------------------------------------

create table if not exists public.entity_relationships (
  id uuid primary key default gen_random_uuid(),
  source_type text not null check (source_type in (
    'prototipo', 'subsistema', 'projeto', 'tarefa', 'marco', 'item_estoque',
    'documento', 'compra', 'membro', 'competicao', 'validacao')),
  source_id uuid not null,
  target_type text not null check (target_type in (
    'prototipo', 'subsistema', 'projeto', 'tarefa', 'marco', 'item_estoque',
    'documento', 'compra', 'membro', 'competicao', 'validacao')),
  target_id uuid not null,
  relation_type text not null check (relation_type in (
    'PERTENCE_A', 'CONTEM', 'DEPENDE_DE', 'BLOQUEIA', 'RELACIONADO_A',
    'UTILIZA', 'REQUER', 'DOCUMENTADO_POR', 'VALIDADO_POR',
    'RESPONSAVEL_POR', 'FORNECIDO_POR', 'FINANCIADO_POR', 'SUBSTITUI',
    'REVISA', 'ASSOCIADO_A', 'AFETADO_POR')),
  notes text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references public.profiles (id) on delete set null,
  check (source_type <> target_type or source_id <> target_id),
  check ((deleted_at is null) = (deleted_by is null) or deleted_at is not null)
);

-- Anti-duplicada: mesma origem/destino/tipo ativa só uma vez. Relação
-- excluída logicamente libera recriar (histórico fica na linha excluída).
create unique index if not exists entity_relationships_unique_active
  on public.entity_relationships
    (source_type, source_id, target_type, target_id, relation_type)
  where deleted_at is null;
create index if not exists entity_relationships_source_idx
  on public.entity_relationships (source_type, source_id) where deleted_at is null;
create index if not exists entity_relationships_target_idx
  on public.entity_relationships (target_type, target_id) where deleted_at is null;

create or replace function public.guard_entity_relationship()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cycle boolean;
begin
  if not public.graph_entity_exists(new.source_type, new.source_id) then
    raise exception 'Entidade de origem da relação não existe (%).', new.source_type;
  end if;
  if not public.graph_entity_exists(new.target_type, new.target_id) then
    raise exception 'Entidade de destino da relação não existe (%).', new.target_type;
  end if;
  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, auth.uid());
  end if;
  new.updated_at := now();

  -- Ciclo entre relações manuais temporais: informativas podem ciclar,
  -- DEPENDE_DE/BLOQUEIA não. (O ciclo temporal entre TAREFAS, incluindo
  -- depends_on_ids, é validado em guard_task_dependency abaixo.)
  if new.deleted_at is null and new.relation_type in ('DEPENDE_DE', 'BLOQUEIA') then
    with recursive walk(type, id) as (
      select new.target_type, new.target_id
      union
      select r.target_type, r.target_id
      from public.entity_relationships r
      join walk w on r.source_type = w.type and r.source_id = w.id
      where r.deleted_at is null
        and r.relation_type in ('DEPENDE_DE', 'BLOQUEIA')
        and r.id <> new.id
    )
    select exists (
      select 1 from walk where type = new.source_type and id = new.source_id
    ) into v_cycle;
    if coalesce(v_cycle, false) then
      raise exception 'Relação criaria um ciclo temporal.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_entity_relationship on public.entity_relationships;
create trigger guard_entity_relationship
  before insert or update on public.entity_relationships
  for each row execute function public.guard_entity_relationship();

-- ---------------------------------------------------------------------------
-- 3. task_dependencies (metadados temporais; membresia em depends_on_ids)
-- ---------------------------------------------------------------------------

create table if not exists public.task_dependencies (
  id uuid primary key default gen_random_uuid(),
  predecessor_id uuid not null references public.tasks (id) on delete cascade,
  successor_id uuid not null references public.tasks (id) on delete cascade,
  dependency_type text not null default 'FS'
    check (dependency_type in ('FS', 'SS', 'FF', 'SF')),
  lag_days integer not null default 0 check (lag_days between -365 and 365),
  justification text,
  criticality text not null default 'media'
    check (criticality in ('baixa', 'media', 'alta', 'critica')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (predecessor_id <> successor_id),
  unique (predecessor_id, successor_id)
);
create index if not exists task_dependencies_predecessor_idx
  on public.task_dependencies (predecessor_id);
create index if not exists task_dependencies_successor_idx
  on public.task_dependencies (successor_id);

-- Sem ciclo temporal, considerando a UNIÃO depends_on_ids (0006) +
-- task_dependencies: seguindo as predecessoras da nova predecessora,
-- voltamos à sucessora? Então é ciclo e a escrita é recusada.
create or replace function public.guard_task_dependency()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cycle boolean;
begin
  if new.predecessor_id = new.successor_id then
    raise exception 'Uma tarefa não pode depender de si mesma.';
  end if;
  with recursive walk(id) as (
    select new.predecessor_id
    union
    select pred.id
    from walk w
    join lateral (
      select unnest(t.depends_on_ids) as id
      from public.tasks t where t.id = w.id
      union
      select d.predecessor_id
      from public.task_dependencies d
      where d.successor_id = w.id and d.id <> new.id
    ) pred on true
  )
  select exists (select 1 from walk where id = new.successor_id) into v_cycle;
  if coalesce(v_cycle, false) then
    raise exception 'Dependência criaria um ciclo temporal entre tarefas.';
  end if;
  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, auth.uid());
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists guard_task_dependency on public.task_dependencies;
create trigger guard_task_dependency
  before insert or update on public.task_dependencies
  for each row execute function public.guard_task_dependency();

-- Sincronização da membresia: inserir/atualizar aqui adiciona a
-- predecessora em depends_on_ids da sucessora; excluir aqui remove.
-- (Editar depends_on_ids direto na tarefa continua valendo: o mapa mostra
-- o par como FS sem metadados até alguém detalhar aqui — sem duplicar.)
create or replace function public.sync_task_dependency_membership()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    update public.tasks
       set depends_on_ids = array_remove(depends_on_ids, old.predecessor_id)
     where id = old.successor_id
       and old.predecessor_id = any (depends_on_ids);
    return old;
  end if;
  if tg_op = 'UPDATE'
     and (old.predecessor_id <> new.predecessor_id
       or old.successor_id <> new.successor_id) then
    update public.tasks
       set depends_on_ids = array_remove(depends_on_ids, old.predecessor_id)
     where id = old.successor_id
       and old.predecessor_id = any (depends_on_ids);
  end if;
  update public.tasks
     set depends_on_ids = array_append(depends_on_ids, new.predecessor_id)
   where id = new.successor_id
     and not (new.predecessor_id = any (depends_on_ids));
  return new;
end;
$$;

drop trigger if exists sync_task_dependency_membership on public.task_dependencies;
create trigger sync_task_dependency_membership
  after insert or update or delete on public.task_dependencies
  for each row execute function public.sync_task_dependency_membership();

-- Backfill: pares que já existiam em depends_on_ids ganham metadados FS
-- editáveis. Idempotente (on conflict do nothing); predecessora removida
-- (id órfão no array) é ignorada, como no mapa.
insert into public.task_dependencies
  (predecessor_id, successor_id, dependency_type, lag_days, justification, criticality)
select pred.id, t.id, 'FS', 0,
  'Migrado de tasks.depends_on_ids na migration 0010 (metadados a detalhar).',
  'media'
from public.tasks t
cross join lateral unnest(t.depends_on_ids) as dep(id)
join public.tasks pred on pred.id = dep.id
on conflict (predecessor_id, successor_id) do nothing;

-- ---------------------------------------------------------------------------
-- 4. graph_views, graph_node_positions, impact_simulations
-- ---------------------------------------------------------------------------

create table if not exists public.graph_views (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  -- { filters, viewMode, viewport, positions, pinned, focusId, focusDepth }
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists graph_views_owner_idx
  on public.graph_views (owner_id, created_at desc);
create unique index if not exists graph_views_owner_name_unique
  on public.graph_views (owner_id, lower(name));

create table if not exists public.graph_node_positions (
  id uuid primary key default gen_random_uuid(),
  view_id uuid not null references public.graph_views (id) on delete cascade,
  entity_type text not null check (entity_type in (
    'prototipo', 'subsistema', 'projeto', 'tarefa', 'marco', 'item_estoque',
    'documento', 'compra', 'membro', 'competicao', 'validacao')),
  entity_id uuid not null,
  x double precision not null,
  y double precision not null,
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  unique (view_id, entity_type, entity_id)
);
create index if not exists graph_node_positions_view_idx
  on public.graph_node_positions (view_id);

create table if not exists public.impact_simulations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  -- Cenário What If? + resultado resumido. Isolado: salvar simulação
  -- NUNCA altera o dado oficial.
  scenario jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists impact_simulations_owner_idx
  on public.impact_simulations (owner_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 5. Limpeza de órfãs + auditoria
-- ---------------------------------------------------------------------------

-- Excluir a entidade limpa relações manuais/posições dela (relação órfã
-- nunca vira nó fantasma; a exclusão da relação fica na auditoria).
create or replace function public.cleanup_graph_entity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.entity_relationships
   where (source_type = tg_argv[0] and source_id = old.id)
      or (target_type = tg_argv[0] and target_id = old.id);
  delete from public.graph_node_positions
   where entity_type = tg_argv[0] and entity_id = old.id;
  return old;
end;
$$;

do $$
declare
  pair text[];
begin
  foreach pair slice 1 in array array[
    array['prototypes', 'prototipo'],
    array['subsystems', 'subsistema'],
    array['projects', 'projeto'],
    array['tasks', 'tarefa'],
    array['inventory_items', 'item_estoque'],
    array['documents', 'documento'],
    array['purchase_requests', 'compra'],
    array['profiles', 'membro'],
    array['competitions', 'competicao'],
    array['validation_records', 'validacao']
  ] loop
    execute format('drop trigger if exists cleanup_graph_entity on public.%I', pair[1]);
    execute format(
      'create trigger cleanup_graph_entity after delete on public.%I '
      || 'for each row execute function public.cleanup_graph_entity(%L)',
      pair[1], pair[2]);
  end loop;
end;
$$;
-- Marco é tarefa com is_milestone: a limpeza de 'tarefa' cobre o id; uma
-- relação gravada como 'marco' do mesmo id é limpa aqui também.
create or replace function public.cleanup_graph_milestone()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.entity_relationships
   where (source_type = 'marco' and source_id = old.id)
      or (target_type = 'marco' and target_id = old.id);
  delete from public.graph_node_positions
   where entity_type = 'marco' and entity_id = old.id;
  return old;
end;
$$;
drop trigger if exists cleanup_graph_milestone on public.tasks;
create trigger cleanup_graph_milestone
  after delete on public.tasks
  for each row execute function public.cleanup_graph_milestone();

drop trigger if exists audit_entity_relationships on public.entity_relationships;
create trigger audit_entity_relationships
  after insert or update or delete on public.entity_relationships
  for each row execute function public.log_audit();
drop trigger if exists audit_task_dependencies on public.task_dependencies;
create trigger audit_task_dependencies
  after insert or update or delete on public.task_dependencies
  for each row execute function public.log_audit();
drop trigger if exists audit_impact_simulations on public.impact_simulations;
create trigger audit_impact_simulations
  after insert or update or delete on public.impact_simulations
  for each row execute function public.log_audit();

-- ---------------------------------------------------------------------------
-- 6. RLS (sessão nula negada explicitamente em toda policy)
-- ---------------------------------------------------------------------------

alter table public.entity_relationships enable row level security;
alter table public.task_dependencies enable row level security;
alter table public.graph_views enable row level security;
alter table public.graph_node_positions enable row level security;
alter table public.impact_simulations enable row level security;

drop policy if exists entity_relationships_select on public.entity_relationships;
create policy entity_relationships_select on public.entity_relationships
  for select to authenticated
  using (
    auth.uid() is not null
    and public.graph_can_view_entity(source_type, source_id)
    and public.graph_can_view_entity(target_type, target_id)
    and (deleted_at is null or public.has_permission('admin.access'))
  );
drop policy if exists entity_relationships_insert on public.entity_relationships;
create policy entity_relationships_insert on public.entity_relationships
  for insert to authenticated
  with check (
    auth.uid() is not null
    and deleted_at is null
    and created_by = auth.uid()
    and public.graph_can_manage_relation(source_type, source_id, target_type, target_id)
  );
drop policy if exists entity_relationships_update on public.entity_relationships;
create policy entity_relationships_update on public.entity_relationships
  for update to authenticated
  using (
    auth.uid() is not null
    and public.graph_can_manage_relation(source_type, source_id, target_type, target_id)
  )
  with check (
    auth.uid() is not null
    and public.graph_can_manage_relation(source_type, source_id, target_type, target_id)
    and (deleted_by is null or deleted_by = auth.uid())
  );
-- Exclusão física só admin; o caminho normal é exclusão lógica auditada.
drop policy if exists entity_relationships_delete on public.entity_relationships;
create policy entity_relationships_delete on public.entity_relationships
  for delete to authenticated
  using (auth.uid() is not null and public.has_permission('admin.access'));

drop policy if exists task_dependencies_select on public.task_dependencies;
create policy task_dependencies_select on public.task_dependencies
  for select to authenticated
  using (auth.uid() is not null and public.has_permission('projects.view'));
drop policy if exists task_dependencies_insert on public.task_dependencies;
create policy task_dependencies_insert on public.task_dependencies
  for insert to authenticated
  with check (
    auth.uid() is not null
    and public.has_permission('tasks.manage')
    and created_by = auth.uid()
  );
drop policy if exists task_dependencies_update on public.task_dependencies;
create policy task_dependencies_update on public.task_dependencies
  for update to authenticated
  using (auth.uid() is not null and public.has_permission('tasks.manage'))
  with check (auth.uid() is not null and public.has_permission('tasks.manage'));
drop policy if exists task_dependencies_delete on public.task_dependencies;
create policy task_dependencies_delete on public.task_dependencies
  for delete to authenticated
  using (auth.uid() is not null and public.has_permission('tasks.manage'));

drop policy if exists graph_views_all_own on public.graph_views;
create policy graph_views_all_own on public.graph_views
  for all to authenticated
  using (auth.uid() is not null and owner_id = auth.uid())
  with check (auth.uid() is not null and owner_id = auth.uid());

drop policy if exists graph_node_positions_all_own on public.graph_node_positions;
create policy graph_node_positions_all_own on public.graph_node_positions
  for all to authenticated
  using (
    auth.uid() is not null and exists (
      select 1 from public.graph_views v
      where v.id = view_id and v.owner_id = auth.uid())
  )
  with check (
    auth.uid() is not null and exists (
      select 1 from public.graph_views v
      where v.id = view_id and v.owner_id = auth.uid())
  );

drop policy if exists impact_simulations_all_own on public.impact_simulations;
create policy impact_simulations_all_own on public.impact_simulations
  for all to authenticated
  using (auth.uid() is not null and owner_id = auth.uid())
  with check (auth.uid() is not null and owner_id = auth.uid());
