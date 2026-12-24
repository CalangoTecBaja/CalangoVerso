-- Calangoverso — 0006: ideias do Cronograma Pré-Teste Baja incorporadas
-- (2026-12-23), SEM importar tarefas nem nomes reais dele.
-- Rode DEPOIS de 0001 → 0002 → 0003 → 0004 → 0005. Não quebra as anteriores:
-- só adiciona colunas/tabelas/triggers novos e preenche cores vazias.
--
-- Conteúdo:
--   1. Cor fixa por subsistema (coluna `color` já existia na 0001; aqui ela
--      ganha formato validado e os padrões por slug).
--   2. Tarefas: starts_at (Gantt), is_milestone (marco) e depends_on_ids
--      (dependências, inclusive de outro subsistema) + triggers de
--      integridade: sem auto-dependência, sem ciclo, tarefa bloqueada NÃO
--      conclui, excluir tarefa limpa quem dependia dela.
--   3. Tabelas ideas, idea_votes e reminders com RLS coerente com
--      has_permission/is_member (0004) e proteção contra sessão nula.
-- Atraso e estado liberado/bloqueado são DERIVADOS na aplicação
-- (lib/schedule.ts); não existe coluna de "atrasado" digitada à mão.

-- ---------------------------------------------------------------------------
-- 1. Cor fixa por subsistema
-- ---------------------------------------------------------------------------
-- 5 cores do cronograma observado (Powertrain laranja, Suspensão azul,
-- Freio rosa/vermelho, Eletrônica ciano, Estrutura verde) + 2 extras dos
-- 7 subsistemas: Ergonomia roxo e Gestão amarelo (cor da equipe/"geral").
-- Cor já cadastrada pela equipe é preservada (só preenche onde está vazia).
update public.subsystems set color = case slug
    when 'powertrain' then '#F97316'
    when 'suspensao-direcao' then '#3B82F6'
    when 'freios' then '#EC4899'
    when 'eletronica' then '#06B6D4'
    when 'estrutura' then '#22C55E'
    when 'ergonomia' then '#A855F7'
    when 'gestao' then '#FFCC00'
    else color
  end
where color is null or color !~ '^#[0-9a-fA-F]{6}$';

alter table public.subsystems
  drop constraint if exists subsystems_color_hex;
alter table public.subsystems
  add constraint subsystems_color_hex
  check (color is null or color ~ '^#[0-9a-fA-F]{6}$');

-- ---------------------------------------------------------------------------
-- 2. Tarefas: início, marco e dependências
-- ---------------------------------------------------------------------------
alter table public.tasks
  add column if not exists starts_at timestamptz,
  add column if not exists is_milestone boolean not null default false,
  add column if not exists depends_on_ids uuid[] not null default '{}';

alter table public.tasks
  drop constraint if exists tasks_starts_before_due;
alter table public.tasks
  add constraint tasks_starts_before_due
  check (starts_at is null or due_at is null or starts_at <= due_at);

create index if not exists tasks_depends_idx
  on public.tasks using gin (depends_on_ids);
create index if not exists tasks_milestone_due_idx
  on public.tasks (due_at) where is_milestone;

-- Integridade das dependências + regra de bloqueio:
--   * tarefa não depende de si mesma;
--   * sem ciclo (A depende de B que depende de A, direta ou indiretamente);
--   * tarefa com dependência ainda não concluída (ou removida) NÃO pode
--     passar para 'concluido' — marco concluído libera os dependentes
--     porque a dependência passa a estar concluída.
create or replace function public.guard_task_dependencies()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cycle boolean;
  v_blocked boolean;
begin
  if new.depends_on_ids is null then
    new.depends_on_ids := '{}';
  end if;

  if new.id = any (new.depends_on_ids) then
    raise exception 'Uma tarefa não pode depender de si mesma.';
  end if;

  -- Ciclo: seguindo as dependências a partir das novas, voltamos a esta?
  with recursive walk(id) as (
    select unnest(new.depends_on_ids)
    union
    select unnest(t.depends_on_ids)
    from public.tasks t
    join walk w on t.id = w.id
  )
  select exists (select 1 from walk where id = new.id) into v_cycle;
  if coalesce(v_cycle, false) then
    raise exception 'Dependência criaria um ciclo entre tarefas.';
  end if;

  if new.status = 'concluido'
     and (tg_op = 'INSERT' or old.status is distinct from 'concluido') then
    select exists (
      select 1
      from unnest(new.depends_on_ids) as dep(id)
      where not exists (
        select 1 from public.tasks t
        where t.id = dep.id and t.status = 'concluido'
      )
    ) into v_blocked;
    if coalesce(v_blocked, false) then
      raise exception 'Tarefa bloqueada: conclua antes as dependências (ou o marco) dela.';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists guard_task_dependencies on public.tasks;
create trigger guard_task_dependencies
  before insert or update of depends_on_ids, status on public.tasks
  for each row execute function public.guard_task_dependencies();

-- Excluir uma tarefa tira o id dela das dependências das outras (array não
-- tem FK; sem isto o dependente ficaria bloqueado para sempre).
create or replace function public.cleanup_task_dependencies()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.tasks
     set depends_on_ids = array_remove(depends_on_ids, old.id)
   where old.id = any (depends_on_ids);
  return old;
end;
$$;

drop trigger if exists cleanup_task_dependencies on public.tasks;
create trigger cleanup_task_dependencies
  after delete on public.tasks
  for each row execute function public.cleanup_task_dependencies();

-- ---------------------------------------------------------------------------
-- 3. Repositório de Ideias, votos e Lembretes
-- ---------------------------------------------------------------------------
create table if not exists public.ideas (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  subsystem_id uuid references public.subsystems (id) on delete set null,
  author_id uuid references public.profiles (id) on delete set null,
  status text not null default 'nova'
    check (status in ('nova', 'em_analise', 'aprovada', 'arquivada')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ideas_status_idx on public.ideas (status);
create index if not exists ideas_subsystem_idx on public.ideas (subsystem_id);

create table if not exists public.idea_votes (
  id uuid primary key default gen_random_uuid(),
  idea_id uuid not null references public.ideas (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (idea_id, user_id)
);
create index if not exists idea_votes_idea_idx on public.idea_votes (idea_id);

create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  notes text,
  due_at timestamptz not null,
  assignee_id uuid references public.profiles (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  task_id uuid references public.tasks (id) on delete set null,
  competition_id uuid references public.competitions (id) on delete set null,
  is_done boolean not null default false,
  done_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists reminders_due_idx on public.reminders (due_at) where not is_done;
create index if not exists reminders_assignee_idx on public.reminders (assignee_id);

alter table public.ideas enable row level security;
alter table public.idea_votes enable row level security;
alter table public.reminders enable row level security;

-- Sem permissão nova (matriz segue com 44): membro ativo cria/apoia;
-- editar/excluir é do autor ou de quem modera (knowledge.manage nas ideias,
-- calendar.manage nos lembretes). is_member()/has_permission() já retornam
-- false sem sessão (coalesce na 0004) e as comparações com auth.uid()
-- nulo resultam em nulo = negado; o "auth.uid() is not null" deixa explícito.
drop policy if exists ideas_select on public.ideas;
create policy ideas_select on public.ideas for select to authenticated
  using (public.is_member());
drop policy if exists ideas_insert on public.ideas;
create policy ideas_insert on public.ideas for insert to authenticated
  with check (auth.uid() is not null and public.is_member() and author_id = auth.uid());
drop policy if exists ideas_update on public.ideas;
create policy ideas_update on public.ideas for update to authenticated
  using (author_id = auth.uid() or public.has_permission('knowledge.manage'))
  with check (author_id = auth.uid() or public.has_permission('knowledge.manage'));
drop policy if exists ideas_delete on public.ideas;
create policy ideas_delete on public.ideas for delete to authenticated
  using (author_id = auth.uid() or public.has_permission('knowledge.manage'));

drop policy if exists idea_votes_select on public.idea_votes;
create policy idea_votes_select on public.idea_votes for select to authenticated
  using (public.is_member());
drop policy if exists idea_votes_insert on public.idea_votes;
create policy idea_votes_insert on public.idea_votes for insert to authenticated
  with check (auth.uid() is not null and public.is_member() and user_id = auth.uid());
drop policy if exists idea_votes_delete on public.idea_votes;
create policy idea_votes_delete on public.idea_votes for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists reminders_select on public.reminders;
create policy reminders_select on public.reminders for select to authenticated
  using (public.is_member());
drop policy if exists reminders_insert on public.reminders;
create policy reminders_insert on public.reminders for insert to authenticated
  with check (auth.uid() is not null and public.is_member() and created_by = auth.uid());
drop policy if exists reminders_update on public.reminders;
create policy reminders_update on public.reminders for update to authenticated
  using (
    created_by = auth.uid()
    or assignee_id = auth.uid()
    or public.has_permission('calendar.manage')
  )
  with check (
    created_by = auth.uid()
    or assignee_id = auth.uid()
    or public.has_permission('calendar.manage')
  );
drop policy if exists reminders_delete on public.reminders;
create policy reminders_delete on public.reminders for delete to authenticated
  using (created_by = auth.uid() or public.has_permission('calendar.manage'));

-- Auditoria (mesmo trigger da 0004).
drop trigger if exists audit_ideas on public.ideas;
create trigger audit_ideas after insert or update or delete on public.ideas
  for each row execute function public.log_audit();
drop trigger if exists audit_reminders on public.reminders;
create trigger audit_reminders after insert or update or delete on public.reminders
  for each row execute function public.log_audit();
