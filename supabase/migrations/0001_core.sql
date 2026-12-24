-- Calangoverso — 0001: núcleo (perfis, RBAC, temporadas, protótipos,
-- subsistemas, projetos/tarefas, comunicação, notificações, auditoria).
-- Rode na ordem: 0001 → 0002 → 0003 → 0004 → 0005. Seed demo é opcional e
-- separado (supabase/seed.sql), nunca dado oficial.
create extension if not exists pgcrypto;

-- Perfis: 1:1 com auth.users. Cadastro público nasce 'pendente' e SEM cargo;
-- só ganha acesso quando aprovado com cargo (ver trigger em 0004).
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  status text not null default 'pendente'
    check (status in ('ativo', 'pendente', 'arquivado')),
  course text,
  entry_year integer,
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  label text not null,
  description text,
  created_at timestamptz not null default now()
);

create table public.permissions (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  label text not null,
  created_at timestamptz not null default now()
);

-- Múltiplos cargos por pessoa.
create table public.user_roles (
  user_id uuid not null references public.profiles (id) on delete cascade,
  role_id uuid not null references public.roles (id) on delete cascade,
  granted_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  primary key (user_id, role_id)
);

create table public.role_permissions (
  role_id uuid not null references public.roles (id) on delete cascade,
  permission_id uuid not null references public.permissions (id) on delete cascade,
  primary key (role_id, permission_id)
);

create table public.seasons (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  year integer not null,
  is_current boolean not null default false,
  created_at timestamptz not null default now()
);
-- No máximo uma temporada atual.
create unique index seasons_one_current on public.seasons (is_current) where is_current;

create table public.prototypes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  season_id uuid references public.seasons (id) on delete set null,
  status text not null default 'Em projeto',
  description text,
  started_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Sete subsistemas configuráveis (nomes oficiais ajustáveis pela equipe).
create table public.subsystems (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text,
  leader_id uuid references public.profiles (id) on delete set null,
  color text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Múltiplos subsistemas por pessoa.
create table public.subsystem_members (
  user_id uuid not null references public.profiles (id) on delete cascade,
  subsystem_id uuid not null references public.subsystems (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, subsystem_id)
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  subsystem_id uuid references public.subsystems (id) on delete set null,
  prototype_id uuid references public.prototypes (id) on delete set null,
  status text not null default 'Planejado',
  owner_id uuid references public.profiles (id) on delete set null,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- assignee_ids como array (adaptação documentada: evita tabela de junção só
-- para responsáveis; índice GIN sustenta "minhas tarefas").
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  project_id uuid references public.projects (id) on delete set null,
  subsystem_id uuid references public.subsystems (id) on delete set null,
  status text not null default 'a_fazer'
    check (status in ('backlog', 'a_fazer', 'em_andamento', 'em_revisao', 'bloqueado', 'concluido')),
  priority text not null default 'media'
    check (priority in ('baixa', 'media', 'alta', 'critica')),
  assignee_ids uuid[] not null default '{}',
  due_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tasks_assignees_idx on public.tasks using gin (assignee_ids);
create index tasks_status_idx on public.tasks (status);
create index tasks_subsystem_idx on public.tasks (subsystem_id);

create table public.task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  body text not null,
  created_at timestamptz not null default now()
);
create index task_comments_task_idx on public.task_comments (task_id);

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  category text not null default 'Geral',
  audience text not null default 'Toda a equipe',
  is_pinned boolean not null default false,
  author_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  category text not null default 'Reunião',
  starts_at timestamptz not null,
  ends_at timestamptz,
  location text,
  subsystem_id uuid references public.subsystems (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index events_starts_idx on public.events (starts_at);

create table public.meetings (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  event_id uuid references public.events (id) on delete set null,
  subsystem_id uuid references public.subsystems (id) on delete set null,
  minutes text,
  decisions text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid references public.meetings (id) on delete cascade,
  event_id uuid references public.events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'presente'
    check (status in ('presente', 'ausente', 'justificado')),
  created_at timestamptz not null default now(),
  check (meeting_id is not null or event_id is not null)
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles (id) on delete cascade,
  title text not null,
  body text,
  href text,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, is_read);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid,
  table_name text not null,
  record_id text,
  action text not null,
  details jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_created_idx on public.audit_logs (created_at desc);
