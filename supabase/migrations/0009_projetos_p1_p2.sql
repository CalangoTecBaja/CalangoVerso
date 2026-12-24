-- Calangoverso — 0009: aba Projetos P1+P2 (2026-12-23).
-- Rode DEPOIS de 0001 → ... → 0008. Não quebra as anteriores: só adiciona
-- colunas/tabelas/triggers novos e reforça policies de task_comments.
--
-- Conteúdo:
--   1. tasks.completed_by + trigger de conclusão auditável: concluir grava
--      quando/quem; REABRIR limpa completed_at/completed_by no banco, mesmo
--      se o cliente esquecer (a UI também manda null explícito).
--   2. projects.archived_at (arquivar ≠ excluir; status do projeto é
--      derivado das tarefas na aplicação, só Pausado/Arquivado são manuais).
--   3. purchase_requests.project_id e documents.project_id (página do
--      projeto: compras ligadas com total e documentos ligados).
--   4. task_checklist_items (checklist estruturado — decisão P2 em vez de
--      subtarefa) e task_links (links de evidência com rótulo + URL http(s);
--      upload de anexo de tarefa NÃO entra: sem tela genérica de anexo no
--      padrão existente, limite declarado no README).
--   5. task_history: histórico auditável gravado SÓ por trigger (cliente
--      não tem insert/update/delete). Começa a registrar a partir desta
--      migration — passado anterior não é inventado nem retropreenchido.
--   6. RLS coerente com 0004: leitura com projects.view; escrita de
--      checklist/links por quem gerencia tarefas OU é responsável da
--      tarefa (mesma regra de tasks_update); comentários por membro ativo
--      como si mesmo, exclusão do autor ou de tasks.manage. Sessão nula é
--      negada explicitamente (auth.uid() is not null + coalesce das
--      funções da 0004).

-- ---------------------------------------------------------------------------
-- 1. Conclusão auditável
-- ---------------------------------------------------------------------------
alter table public.tasks
  add column if not exists completed_by uuid
    references public.profiles (id) on delete set null;

create index if not exists tasks_completed_by_idx
  on public.tasks (completed_by) where completed_by is not null;

create or replace function public.guard_task_completion()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'concluido' then
    -- Só carimba na transição para concluído (editar tarefa já concluída
    -- não reescreve quando/quem concluiu).
    if tg_op = 'INSERT' or old.status is distinct from 'concluido' then
      new.completed_at := coalesce(new.completed_at, now());
      new.completed_by := coalesce(new.completed_by, auth.uid());
    end if;
  else
    -- Reabrir (ou nascer aberta) limpa a conclusão de verdade.
    new.completed_at := null;
    new.completed_by := null;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_task_completion on public.tasks;
create trigger guard_task_completion
  before insert or update of status, completed_at, completed_by
  on public.tasks
  for each row execute function public.guard_task_completion();

-- ---------------------------------------------------------------------------
-- 2/3. Arquivo do projeto e vínculos da página do projeto
-- ---------------------------------------------------------------------------
alter table public.projects
  add column if not exists archived_at timestamptz;

alter table public.purchase_requests
  add column if not exists project_id uuid
    references public.projects (id) on delete set null;
create index if not exists purchase_requests_project_idx
  on public.purchase_requests (project_id);

alter table public.documents
  add column if not exists project_id uuid
    references public.projects (id) on delete set null;
create index if not exists documents_project_idx
  on public.documents (project_id);

-- ---------------------------------------------------------------------------
-- 4. Checklist e links de evidência
-- ---------------------------------------------------------------------------
create table if not exists public.task_checklist_items (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  is_done boolean not null default false,
  done_by uuid references public.profiles (id) on delete set null,
  done_at timestamptz,
  sort_order integer not null default 0,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists task_checklist_task_idx
  on public.task_checklist_items (task_id, sort_order);

create table if not exists public.task_links (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  label text not null check (length(trim(label)) > 0),
  url text not null check (url ~ '^https?://[^[:space:]]+$'),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists task_links_task_idx
  on public.task_links (task_id);

-- Quem concluiu o item é carimbado pelo banco (auth.uid()), não pelo
-- cliente; desmarcar limpa done_at/done_by.
create or replace function public.guard_checklist_done()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.is_done then
    if tg_op = 'INSERT' or not coalesce(old.is_done, false) then
      new.done_at := now();
      new.done_by := auth.uid();
    end if;
  else
    new.done_at := null;
    new.done_by := null;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists guard_checklist_done on public.task_checklist_items;
create trigger guard_checklist_done
  before insert or update on public.task_checklist_items
  for each row execute function public.guard_checklist_done();

-- ---------------------------------------------------------------------------
-- 5. Histórico auditável (só trigger grava)
-- ---------------------------------------------------------------------------
create table if not exists public.task_history (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  event_type text not null check (event_type in (
    'criada', 'status', 'concluida', 'reaberta', 'editada',
    'comentario', 'checklist', 'link')),
  detail text not null,
  created_at timestamptz not null default now()
);
create index if not exists task_history_task_idx
  on public.task_history (task_id, created_at desc);

create or replace function public.log_task_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_changed text[] := '{}';
begin
  if tg_op = 'INSERT' then
    insert into public.task_history (task_id, actor_id, event_type, detail)
    values (new.id, auth.uid(), 'criada', 'Tarefa criada.');
    return new;
  end if;

  if old.status is distinct from new.status then
    insert into public.task_history (task_id, actor_id, event_type, detail)
    values (
      new.id, auth.uid(),
      case
        when new.status = 'concluido' then 'concluida'
        when old.status = 'concluido' then 'reaberta'
        else 'status'
      end,
      'Status: ' || old.status || ' → ' || new.status || '.'
    );
  end if;

  if old.title is distinct from new.title then v_changed := array_append(v_changed, 'título'); end if;
  if old.description is distinct from new.description then v_changed := array_append(v_changed, 'descrição'); end if;
  if old.priority is distinct from new.priority then v_changed := array_append(v_changed, 'prioridade'); end if;
  if old.due_at is distinct from new.due_at then v_changed := array_append(v_changed, 'prazo'); end if;
  if old.starts_at is distinct from new.starts_at then v_changed := array_append(v_changed, 'início'); end if;
  if old.project_id is distinct from new.project_id then v_changed := array_append(v_changed, 'projeto'); end if;
  if old.subsystem_id is distinct from new.subsystem_id then v_changed := array_append(v_changed, 'subsistema'); end if;
  if old.assignee_ids is distinct from new.assignee_ids then v_changed := array_append(v_changed, 'responsáveis'); end if;
  if old.depends_on_ids is distinct from new.depends_on_ids then v_changed := array_append(v_changed, 'dependências'); end if;
  if old.is_milestone is distinct from new.is_milestone then v_changed := array_append(v_changed, 'marco'); end if;

  if array_length(v_changed, 1) is not null then
    insert into public.task_history (task_id, actor_id, event_type, detail)
    values (new.id, auth.uid(), 'editada',
            'Editou: ' || array_to_string(v_changed, ', ') || '.');
  end if;
  return new;
end;
$$;

drop trigger if exists log_task_history on public.tasks;
create trigger log_task_history
  after insert or update on public.tasks
  for each row execute function public.log_task_history();

create or replace function public.log_task_child_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  v_new jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  v_rec jsonb := coalesce(v_new, v_old);
  v_type text;
  v_detail text;
begin
  if tg_table_name = 'task_comments' then
    v_type := 'comentario';
    v_detail := case when tg_op = 'DELETE'
      then 'Comentário excluído.' else 'Comentário adicionado.' end;
  elsif tg_table_name = 'task_checklist_items' then
    v_type := 'checklist';
    if tg_op = 'INSERT' then
      v_detail := 'Checklist: item "' || (v_new ->> 'title') || '" adicionado.';
    elsif tg_op = 'DELETE' then
      v_detail := 'Checklist: item "' || (v_old ->> 'title') || '" removido.';
    elsif (v_old ->> 'is_done') is distinct from (v_new ->> 'is_done') then
      v_detail := 'Checklist: "' || (v_new ->> 'title') || '" '
        || case when (v_new ->> 'is_done')::boolean
             then 'concluído.' else 'reaberto.' end;
    else
      return coalesce(new, old);
    end if;
  elsif tg_table_name = 'task_links' then
    v_type := 'link';
    v_detail := case when tg_op = 'DELETE'
      then 'Link de evidência "' || (v_old ->> 'label') || '" removido.'
      else 'Link de evidência "' || (v_new ->> 'label') || '" adicionado.' end;
  else
    return coalesce(new, old);
  end if;

  -- Se a tarefa já foi excluída (cascade), não há onde pendurar o evento.
  if exists (select 1 from public.tasks t where t.id = (v_rec ->> 'task_id')::uuid) then
    insert into public.task_history (task_id, actor_id, event_type, detail)
    values ((v_rec ->> 'task_id')::uuid, auth.uid(), v_type, v_detail);
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists log_task_comment_history on public.task_comments;
create trigger log_task_comment_history
  after insert or delete on public.task_comments
  for each row execute function public.log_task_child_history();

drop trigger if exists log_task_checklist_history on public.task_checklist_items;
create trigger log_task_checklist_history
  after insert or update or delete on public.task_checklist_items
  for each row execute function public.log_task_child_history();

drop trigger if exists log_task_link_history on public.task_links;
create trigger log_task_link_history
  after insert or delete on public.task_links
  for each row execute function public.log_task_child_history();

-- Auditoria administrativa (mesmo trigger da 0004).
drop trigger if exists audit_task_checklist on public.task_checklist_items;
create trigger audit_task_checklist
  after insert or update or delete on public.task_checklist_items
  for each row execute function public.log_audit();
drop trigger if exists audit_task_links on public.task_links;
create trigger audit_task_links
  after insert or update or delete on public.task_links
  for each row execute function public.log_audit();

-- ---------------------------------------------------------------------------
-- 6. RLS
-- ---------------------------------------------------------------------------
-- Mesma regra de escrita da tarefa (tasks_update, 0004): quem gerencia
-- tarefas ou é responsável dela. Sem sessão = false, nunca nulo.
create or replace function public.can_write_task(p_task_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select public.has_permission('tasks.manage')
        or auth.uid() = any (t.assignee_ids)
    from public.tasks t
    where t.id = p_task_id
  ), false) and auth.uid() is not null;
$$;

revoke execute on function public.can_write_task(uuid) from anon;
grant execute on function public.can_write_task(uuid) to authenticated;

alter table public.task_checklist_items enable row level security;
alter table public.task_links enable row level security;
alter table public.task_history enable row level security;

drop policy if exists task_checklist_select on public.task_checklist_items;
create policy task_checklist_select on public.task_checklist_items
  for select to authenticated
  using (public.has_permission('projects.view'));
drop policy if exists task_checklist_insert on public.task_checklist_items;
create policy task_checklist_insert on public.task_checklist_items
  for insert to authenticated
  with check (public.can_write_task(task_id) and created_by = auth.uid());
drop policy if exists task_checklist_update on public.task_checklist_items;
create policy task_checklist_update on public.task_checklist_items
  for update to authenticated
  using (public.can_write_task(task_id))
  with check (public.can_write_task(task_id));
drop policy if exists task_checklist_delete on public.task_checklist_items;
create policy task_checklist_delete on public.task_checklist_items
  for delete to authenticated
  using (public.can_write_task(task_id));

drop policy if exists task_links_select on public.task_links;
create policy task_links_select on public.task_links
  for select to authenticated
  using (public.has_permission('projects.view'));
drop policy if exists task_links_insert on public.task_links;
create policy task_links_insert on public.task_links
  for insert to authenticated
  with check (public.can_write_task(task_id) and created_by = auth.uid());
drop policy if exists task_links_delete on public.task_links;
create policy task_links_delete on public.task_links
  for delete to authenticated
  using (public.can_write_task(task_id));

-- Histórico: leitura para quem vê projetos; escrita NENHUMA direta
-- (só os triggers security definer acima gravam).
drop policy if exists task_history_select on public.task_history;
create policy task_history_select on public.task_history
  for select to authenticated
  using (public.has_permission('projects.view'));

-- Comentários: mesma regra da 0004, com sessão nula negada explicitamente.
-- Sem policy de update de propósito: comentário não se edita.
drop policy if exists task_comments_select on public.task_comments;
create policy task_comments_select on public.task_comments
  for select to authenticated
  using (public.has_permission('projects.view'));
drop policy if exists task_comments_insert on public.task_comments;
create policy task_comments_insert on public.task_comments
  for insert to authenticated
  with check (auth.uid() is not null and public.is_member()
              and author_id = auth.uid());
drop policy if exists task_comments_delete on public.task_comments;
create policy task_comments_delete on public.task_comments
  for delete to authenticated
  using (auth.uid() is not null
         and (author_id = auth.uid()
              or public.has_permission('tasks.manage')));
