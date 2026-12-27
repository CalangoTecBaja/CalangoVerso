-- Calangoverso — baseline de homologação (R2, 2026-12-24; anexos até 0040)
-- Consolidação ORDENADA das migrations 0001-0040 (sem 0022). Equivalente mecânico
-- à soma das migrations (ver scripts/audit-baseline.mjs e
-- supabase/baseline/INVENTARIO.md).
-- Uso: rodar UMA vez, inteiro, num projeto Supabase de TESTE vazio.
-- NÃO rodar sobre banco que já tenha as migrations aplicadas — banco
-- existente recebe só as migrations que faltam, na ordem (ex.: projeto
-- já com 0001-0019 recebe apenas 0020-0024 na ordem).
-- As migrations originais seguem intactas como histórico.

-- ===== 0001_core.sql =====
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

-- ===== 0002_rbac_seed.sql =====
-- Calangoverso — 0002: cargos, permissões e matriz cargo→permissão.
-- GERADO a partir de lib/permissions.ts (mesma matriz da UI); se mudar um,
-- mude o outro. Aplicada no banco por RLS (0004), não só na interface.
insert into public.roles (slug, label) values
  ('administrador', 'Administrador'),
  ('capitania', 'Capitania'),
  ('gerente', 'Gerente'),
  ('lider_subsistema', 'Líder de subsistema'),
  ('membro', 'Membro'),
  ('piloto', 'Piloto'),
  ('orientador', 'Orientador'),
  ('conselheiro', 'Conselheiro'),
  ('trainee', 'Trainee')
on conflict (slug) do nothing;

insert into public.permissions (slug, label) values
  ('dashboard.view', 'dashboard.view'),
  ('announcements.view', 'announcements.view'),
  ('announcements.manage', 'announcements.manage'),
  ('calendar.view', 'calendar.view'),
  ('calendar.manage', 'calendar.manage'),
  ('prototypes.view', 'prototypes.view'),
  ('prototypes.manage', 'prototypes.manage'),
  ('subsystems.view', 'subsystems.view'),
  ('subsystems.manage', 'subsystems.manage'),
  ('projects.view', 'projects.view'),
  ('projects.manage', 'projects.manage'),
  ('tasks.manage', 'tasks.manage'),
  ('engineering.view', 'engineering.view'),
  ('engineering.manage', 'engineering.manage'),
  ('quality.view', 'quality.view'),
  ('quality.manage', 'quality.manage'),
  ('workshop.view', 'workshop.view'),
  ('workshop.manage', 'workshop.manage'),
  ('inventory.view', 'inventory.view'),
  ('inventory.move', 'inventory.move'),
  ('inventory.manage', 'inventory.manage'),
  ('inventory.adjust', 'inventory.adjust'),
  ('tools.view', 'tools.view'),
  ('tools.manage', 'tools.manage'),
  ('purchases.view', 'purchases.view'),
  ('purchases.request', 'purchases.request'),
  ('purchases.approve', 'purchases.approve'),
  ('finance.view', 'finance.view'),
  ('finance.manage', 'finance.manage'),
  ('sponsors.view', 'sponsors.view'),
  ('sponsors.manage', 'sponsors.manage'),
  ('members.view', 'members.view'),
  ('members.manage', 'members.manage'),
  ('drivers.view', 'drivers.view'),
  ('drivers.manage', 'drivers.manage'),
  ('recruitment.view', 'recruitment.view'),
  ('recruitment.manage', 'recruitment.manage'),
  ('competitions.view', 'competitions.view'),
  ('competitions.manage', 'competitions.manage'),
  ('knowledge.view', 'knowledge.view'),
  ('knowledge.manage', 'knowledge.manage'),
  ('reports.view', 'reports.view'),
  ('settings.manage', 'settings.manage'),
  ('admin.access', 'admin.access')
on conflict (slug) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'administrador' and p.slug in ('dashboard.view', 'announcements.view', 'announcements.manage', 'calendar.view', 'calendar.manage', 'prototypes.view', 'prototypes.manage', 'subsystems.view', 'subsystems.manage', 'projects.view', 'projects.manage', 'tasks.manage', 'engineering.view', 'engineering.manage', 'quality.view', 'quality.manage', 'workshop.view', 'workshop.manage', 'inventory.view', 'inventory.move', 'inventory.manage', 'inventory.adjust', 'tools.view', 'tools.manage', 'purchases.view', 'purchases.request', 'purchases.approve', 'finance.view', 'finance.manage', 'sponsors.view', 'sponsors.manage', 'members.view', 'members.manage', 'drivers.view', 'drivers.manage', 'recruitment.view', 'recruitment.manage', 'competitions.view', 'competitions.manage', 'knowledge.view', 'knowledge.manage', 'reports.view', 'settings.manage', 'admin.access')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'capitania' and p.slug in ('dashboard.view', 'announcements.view', 'announcements.manage', 'calendar.view', 'calendar.manage', 'prototypes.view', 'prototypes.manage', 'subsystems.view', 'subsystems.manage', 'projects.view', 'projects.manage', 'tasks.manage', 'engineering.view', 'engineering.manage', 'quality.view', 'quality.manage', 'workshop.view', 'workshop.manage', 'inventory.view', 'inventory.move', 'inventory.manage', 'inventory.adjust', 'tools.view', 'tools.manage', 'purchases.view', 'purchases.request', 'purchases.approve', 'finance.view', 'finance.manage', 'sponsors.view', 'sponsors.manage', 'members.view', 'members.manage', 'drivers.view', 'drivers.manage', 'recruitment.view', 'recruitment.manage', 'competitions.view', 'competitions.manage', 'knowledge.view', 'knowledge.manage', 'reports.view', 'settings.manage')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'gerente' and p.slug in ('dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view', 'subsystems.view', 'projects.view', 'engineering.view', 'quality.view', 'workshop.view', 'inventory.view', 'tools.view', 'members.view', 'competitions.view', 'knowledge.view', 'announcements.manage', 'calendar.manage', 'prototypes.manage', 'subsystems.manage', 'projects.manage', 'tasks.manage', 'engineering.manage', 'quality.manage', 'workshop.manage', 'inventory.move', 'inventory.manage', 'inventory.adjust', 'tools.manage', 'purchases.view', 'purchases.request', 'purchases.approve', 'finance.view', 'finance.manage', 'sponsors.view', 'sponsors.manage', 'members.manage', 'recruitment.view', 'recruitment.manage', 'competitions.manage', 'knowledge.manage', 'reports.view')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'lider_subsistema' and p.slug in ('dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view', 'subsystems.view', 'projects.view', 'engineering.view', 'quality.view', 'workshop.view', 'inventory.view', 'tools.view', 'members.view', 'competitions.view', 'knowledge.view', 'announcements.manage', 'calendar.manage', 'projects.manage', 'tasks.manage', 'engineering.manage', 'quality.manage', 'workshop.manage', 'inventory.move', 'inventory.manage', 'tools.manage', 'purchases.view', 'purchases.request', 'sponsors.view', 'recruitment.view', 'knowledge.manage', 'reports.view')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'membro' and p.slug in ('dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view', 'subsystems.view', 'projects.view', 'engineering.view', 'quality.view', 'workshop.view', 'inventory.view', 'tools.view', 'members.view', 'competitions.view', 'knowledge.view', 'tasks.manage', 'inventory.move', 'purchases.request', 'knowledge.manage')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'piloto' and p.slug in ('dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view', 'subsystems.view', 'projects.view', 'engineering.view', 'quality.view', 'workshop.view', 'inventory.view', 'tools.view', 'members.view', 'competitions.view', 'knowledge.view', 'tasks.manage', 'drivers.view')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'orientador' and p.slug in ('dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view', 'subsystems.view', 'projects.view', 'engineering.view', 'quality.view', 'workshop.view', 'inventory.view', 'tools.view', 'members.view', 'competitions.view', 'knowledge.view', 'announcements.manage', 'calendar.manage', 'reports.view', 'finance.view', 'sponsors.view', 'purchases.view', 'recruitment.view')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'conselheiro' and p.slug in ('dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view', 'subsystems.view', 'projects.view', 'engineering.view', 'quality.view', 'workshop.view', 'inventory.view', 'tools.view', 'members.view', 'competitions.view', 'knowledge.view', 'reports.view')
on conflict do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'trainee' and p.slug in ('dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view', 'subsystems.view', 'projects.view', 'members.view', 'knowledge.view', 'competitions.view')
on conflict do nothing;

-- Estrutura inicial: sete subsistemas configuráveis (nomes do spec; a equipe
-- ajusta para os nomes oficiais) e uma temporada corrente editável.
insert into public.subsystems (name, slug, sort_order) values
  ('Estrutura', 'estrutura', 0),
  ('Freios', 'freios', 1),
  ('Suspensão e direção', 'suspensao-direcao', 2),
  ('Powertrain', 'powertrain', 3),
  ('Eletrônica', 'eletronica', 4),
  ('Ergonomia', 'ergonomia', 5),
  ('Gestão', 'gestao', 6)
on conflict (slug) do nothing;

insert into public.seasons (name, year, is_current)
select 'Temporada ' || extract(year from now())::int, extract(year from now())::int, true
where not exists (select 1 from public.seasons);

-- ===== 0003_operations.sql =====
-- Calangoverso — 0003: operação (estoque, oficina, engenharia, qualidade,
-- financeiro, compras, patrocínios, competições, pilotos, seletivos, wiki).

-- Estoque interno (sem vendas). Saldo muda SOMENTE via RPC inventory_move
-- (0004), que grava a transação com responsável/data e impede saldo negativo.
create table public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sku text,
  category text not null default 'Outros',
  unit text not null default 'un',
  quantity numeric not null default 0 check (quantity >= 0),
  min_quantity numeric not null default 0 check (min_quantity >= 0),
  location text not null, -- localização física (gaveta, caixa, prateleira…)
  subsystem_id uuid references public.subsystems (id) on delete set null,
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index inventory_items_category_idx on public.inventory_items (category);
create unique index inventory_items_sku_idx on public.inventory_items (sku) where sku is not null;

create table public.inventory_transactions (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inventory_items (id) on delete restrict,
  type text not null check (type in ('entrada', 'retirada', 'devolucao', 'reserva', 'ajuste')),
  quantity numeric not null check (quantity >= 0),
  balance_after numeric not null check (balance_after >= 0),
  reason text,
  performed_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index inventory_tx_item_idx on public.inventory_transactions (item_id, created_at desc);
create index inventory_tx_actor_idx on public.inventory_transactions (performed_by);

create table public.tools (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null default 'Geral',
  location text not null,
  status text not null default 'disponivel'
    check (status in ('disponivel', 'em_uso', 'manutencao', 'indisponivel')),
  responsible_id uuid references public.profiles (id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.reservations (
  id uuid primary key default gen_random_uuid(),
  resource_type text not null check (resource_type in ('ferramenta', 'bancada', 'sala', 'veiculo')),
  tool_id uuid references public.tools (id) on delete cascade,
  resource_name text,
  user_id uuid not null references public.profiles (id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'ativa' check (status in ('ativa', 'cancelada', 'concluida')),
  notes text,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  doc_type text not null default 'Relatório',
  subsystem_id uuid references public.subsystems (id) on delete set null,
  prototype_id uuid references public.prototypes (id) on delete set null,
  version text not null default 'v0.1',
  status text not null default 'Rascunho',
  storage_path text, -- arquivo no bucket privado 'documentos' (0005)
  notes text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id) on delete cascade,
  version text not null,
  storage_path text,
  change_notes text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (document_id, version)
);

create table public.bom_items (
  id uuid primary key default gen_random_uuid(),
  prototype_id uuid references public.prototypes (id) on delete cascade,
  subsystem_id uuid references public.subsystems (id) on delete set null,
  inventory_item_id uuid references public.inventory_items (id) on delete set null,
  name text not null,
  quantity numeric not null default 1 check (quantity > 0),
  unit text not null default 'un',
  estimated_cost numeric,
  notes text,
  created_at timestamptz not null default now()
);

create table public.engineering_changes (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  subsystem_id uuid references public.subsystems (id) on delete set null,
  prototype_id uuid references public.prototypes (id) on delete set null,
  status text not null default 'proposta'
    check (status in ('proposta', 'em_analise', 'aprovada', 'rejeitada', 'implementada')),
  requested_by uuid references public.profiles (id) on delete set null,
  decided_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.requirements (
  id uuid primary key default gen_random_uuid(),
  code text,
  title text not null,
  description text,
  source text, -- ex.: regulamento Baja SAE (item)
  subsystem_id uuid references public.subsystems (id) on delete set null,
  prototype_id uuid references public.prototypes (id) on delete set null,
  status text not null default 'pendente'
    check (status in ('pendente', 'em_andamento', 'atendido', 'nao_atendido', 'nao_aplicavel')),
  evidence text,
  responsible_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.validation_records (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  subsystem_id uuid references public.subsystems (id) on delete set null,
  prototype_id uuid references public.prototypes (id) on delete set null,
  requirement_id uuid references public.requirements (id) on delete set null,
  result text not null default 'pendente'
    check (result in ('pendente', 'aprovado', 'reprovado', 'parcial')),
  scheduled_at timestamptz,
  notes text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.nonconformities (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  subsystem_id uuid references public.subsystems (id) on delete set null,
  severity text not null default 'media'
    check (severity in ('baixa', 'media', 'alta', 'critica')),
  status text not null default 'aberta'
    check (status in ('aberta', 'em_tratamento', 'fechada')),
  responsible_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Financeiro: acesso restrito por permissão (finance.view / finance.manage).
create table public.financial_transactions (
  id uuid primary key default gen_random_uuid(),
  description text not null,
  category text not null default 'Outros',
  type text not null check (type in ('receita', 'despesa')),
  amount numeric not null check (amount >= 0),
  status text not null default 'previsto'
    check (status in ('previsto', 'realizado', 'cancelado')),
  due_at timestamptz,
  paid_at timestamptz,
  subsystem_id uuid references public.subsystems (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index financial_status_idx on public.financial_transactions (status, type);

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  season_id uuid references public.seasons (id) on delete set null,
  subsystem_id uuid references public.subsystems (id) on delete set null,
  category text not null,
  planned_amount numeric not null default 0 check (planned_amount >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  segment text,
  contact_name text,
  email text,
  phone text,
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.purchase_requests (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  subsystem_id uuid references public.subsystems (id) on delete set null,
  estimated_value numeric not null default 0 check (estimated_value >= 0),
  supplier_id uuid references public.suppliers (id) on delete set null,
  supplier_name text,
  status text not null default 'solicitada'
    check (status in ('solicitada', 'em_cotacao', 'aprovada', 'rejeitada', 'comprada', 'recebida')),
  requested_by uuid references public.profiles (id) on delete set null,
  approved_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.quotations (
  id uuid primary key default gen_random_uuid(),
  purchase_request_id uuid not null references public.purchase_requests (id) on delete cascade,
  supplier_id uuid references public.suppliers (id) on delete set null,
  supplier_name text,
  amount numeric not null check (amount >= 0),
  delivery_days integer,
  notes text,
  is_chosen boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.sponsors (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  segment text,
  contact_name text,
  contact_email text,
  stage text not null default 'prospecto'
    check (stage in ('prospecto', 'contato', 'proposta', 'negociacao', 'fechado', 'encerrado')),
  estimated_value numeric check (estimated_value is null or estimated_value >= 0),
  notes text,
  owner_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.sponsorship_interactions (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid not null references public.sponsors (id) on delete cascade,
  kind text not null default 'contato',
  summary text not null,
  occurred_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.competitions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  location text,
  starts_at timestamptz,
  ends_at timestamptz,
  status text not null default 'Planejada',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.competition_checklists (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references public.competitions (id) on delete cascade,
  title text not null,
  category text,
  is_done boolean not null default false,
  responsible_id uuid references public.profiles (id) on delete set null,
  due_at timestamptz,
  created_at timestamptz not null default now()
);

-- Pilotos: acesso restrito (drivers.view / drivers.manage). Dado sensível (LGPD).
create table public.driver_records (
  id uuid primary key default gen_random_uuid(),
  member_id uuid references public.profiles (id) on delete set null,
  name text not null,
  license_category text,
  license_expires_at timestamptz,
  medical_clearance_at timestamptz,
  training_hours numeric not null default 0 check (training_hours >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.recruitment_processes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  status text not null default 'Planejado',
  opens_at timestamptz,
  closes_at timestamptz,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.candidates (
  id uuid primary key default gen_random_uuid(),
  process_id uuid references public.recruitment_processes (id) on delete cascade,
  name text not null,
  email text,
  course text,
  subsystem_interest text,
  stage text not null default 'inscrito'
    check (stage in ('inscrito', 'triagem', 'entrevista', 'dinamica', 'aprovado', 'reprovado')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.knowledge_articles (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  category text not null default 'Procedimentos',
  subsystem_id uuid references public.subsystems (id) on delete set null,
  author_id uuid references public.profiles (id) on delete set null,
  is_published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ===== 0004_functions_rls.sql =====
-- Calangoverso — 0004: funções de permissão, RPC de estoque, triggers e RLS.
-- Princípio: a UI esconde, mas quem decide é o banco (RLS) + server actions.

-- Usuário é membro ativo com algum cargo?
create or replace function public.is_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo' and exists (
      select 1 from public.user_roles ur where ur.user_id = p.id
    )
    from public.profiles p
    where p.id = auth.uid()
  ), false);
$$;

-- Permissão do usuário da sessão. Sem sessão/perfil pendente => false
-- (coalesce evita o clássico "not (null ...)" que vazaria acesso).
create or replace function public.has_permission(p_permission text)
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
    where p.id = auth.uid()
  ), false);
$$;

revoke execute on function public.is_member() from anon;
revoke execute on function public.has_permission(text) from anon;
grant execute on function public.is_member() to authenticated;
grant execute on function public.has_permission(text) to authenticated;

-- Cadastro/convite: cria perfil PENDENTE e sem cargo. Acesso só após aprovação.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email, status)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.email, ''),
    'pendente'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Estoque: movimentação transacional com lock de linha. Impede saldo
-- negativo, confere permissão dentro da RPC e grava responsável + data/hora.
create or replace function public.inventory_move(
  p_item_id uuid,
  p_type text,
  p_quantity numeric,
  p_reason text default null
)
returns public.inventory_transactions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item public.inventory_items%rowtype;
  v_balance numeric;
  v_tx public.inventory_transactions%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Sessão necessária.';
  end if;
  if p_type = 'ajuste' then
    if not public.has_permission('inventory.adjust') then
      raise exception 'Sem permissão para ajuste de estoque.';
    end if;
    if p_quantity < 0 then
      raise exception 'Ajuste não pode deixar saldo negativo.';
    end if;
  else
    if not public.has_permission('inventory.move') then
      raise exception 'Sem permissão para movimentar estoque.';
    end if;
    if p_quantity <= 0 then
      raise exception 'Quantidade deve ser maior que zero.';
    end if;
  end if;

  select * into v_item from public.inventory_items where id = p_item_id for update;
  if not found then
    raise exception 'Item não encontrado.';
  end if;

  v_balance := case p_type
    when 'entrada' then v_item.quantity + p_quantity
    when 'devolucao' then v_item.quantity + p_quantity
    when 'retirada' then v_item.quantity - p_quantity
    when 'ajuste' then p_quantity
    when 'reserva' then v_item.quantity -- reserva registra intenção, não baixa saldo
    else null
  end;
  if v_balance is null then
    raise exception 'Tipo de movimentação inválido: %', p_type;
  end if;
  if v_balance < 0 then
    raise exception 'Saldo insuficiente: há % % em estoque. O estoque nunca fica negativo.',
      v_item.quantity, v_item.unit;
  end if;

  perform set_config('app.inventory_rpc', 'on', true);
  update public.inventory_items
     set quantity = v_balance, updated_at = now()
   where id = p_item_id;

  insert into public.inventory_transactions
    (item_id, type, quantity, balance_after, reason, performed_by)
  values
    (p_item_id, p_type, p_quantity, v_balance, p_reason, auth.uid())
  returning * into v_tx;

  return v_tx;
end;
$$;

revoke execute on function public.inventory_move(uuid, text, numeric, text) from anon;
grant execute on function public.inventory_move(uuid, text, numeric, text) to authenticated;

-- Saldo só muda pela RPC: update direto de quantity é bloqueado (a RPC liga a
-- flag transacional app.inventory_rpc antes de atualizar).
create or replace function public.guard_inventory_quantity()
returns trigger
language plpgsql
as $$
begin
  if new.quantity is distinct from old.quantity
     and coalesce(current_setting('app.inventory_rpc', true), '') <> 'on' then
    raise exception 'Saldo só muda por movimentação (inventory_move), para manter o histórico.';
  end if;
  return new;
end;
$$;

drop trigger if exists inventory_quantity_guard on public.inventory_items;
create trigger inventory_quantity_guard
  before update on public.inventory_items
  for each row execute function public.guard_inventory_quantity();

-- Perfil: dono edita nome/curso/telefone, mas NÃO muda status/e-mail sozinho
-- (aprovação e arquivamento são de quem tem members.manage).
create or replace function public.guard_profile_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- auth.uid() nulo = acesso direto ao banco (SQL Editor/service role),
  -- que já é o dono do banco; a trava vale para sessões de usuário.
  if auth.uid() is not null and not public.has_permission('members.manage') then
    if new.status is distinct from old.status
       or new.email is distinct from old.email
       or new.id is distinct from old.id then
      raise exception 'Sem permissão para alterar status/e-mail do perfil.';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists profile_update_guard on public.profiles;
create trigger profile_update_guard
  before update on public.profiles
  for each row execute function public.guard_profile_update();

-- Auditoria mínima em tabelas sensíveis (leitura só com admin.access).
create or replace function public.log_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
begin
  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (
    auth.uid(), tg_table_name,
    coalesce(v_row ->> 'id', v_row ->> 'user_id'),
    tg_op, null
  );
  return coalesce(new, old);
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.roles enable row level security;
alter table public.permissions enable row level security;
alter table public.user_roles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.seasons enable row level security;
alter table public.prototypes enable row level security;
alter table public.subsystems enable row level security;
alter table public.subsystem_members enable row level security;
alter table public.projects enable row level security;
alter table public.tasks enable row level security;
alter table public.task_comments enable row level security;
alter table public.announcements enable row level security;
alter table public.events enable row level security;
alter table public.meetings enable row level security;
alter table public.attendance enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;
alter table public.inventory_items enable row level security;
alter table public.inventory_transactions enable row level security;
alter table public.tools enable row level security;
alter table public.reservations enable row level security;
alter table public.documents enable row level security;
alter table public.document_versions enable row level security;
alter table public.bom_items enable row level security;
alter table public.engineering_changes enable row level security;
alter table public.requirements enable row level security;
alter table public.validation_records enable row level security;
alter table public.nonconformities enable row level security;
alter table public.financial_transactions enable row level security;
alter table public.budgets enable row level security;
alter table public.suppliers enable row level security;
alter table public.purchase_requests enable row level security;
alter table public.quotations enable row level security;
alter table public.sponsors enable row level security;
alter table public.sponsorship_interactions enable row level security;
alter table public.competitions enable row level security;
alter table public.competition_checklists enable row level security;
alter table public.driver_records enable row level security;
alter table public.recruitment_processes enable row level security;
alter table public.candidates enable row level security;
alter table public.knowledge_articles enable row level security;

-- Perfis: membro ativo vê o diretório; cada um vê/edita o próprio (guard acima).
create policy profiles_select on public.profiles for select to authenticated
  using (public.is_member() or id = auth.uid());
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.has_permission('members.manage'))
  with check (id = auth.uid() or public.has_permission('members.manage'));
create policy profiles_delete on public.profiles for delete to authenticated
  using (public.has_permission('admin.access'));

-- RBAC: leitura para autenticados (a UI precisa da matriz); escrita admin.
create policy roles_select on public.roles for select to authenticated using (true);
create policy roles_write on public.roles for all to authenticated
  using (public.has_permission('admin.access')) with check (public.has_permission('admin.access'));
create policy permissions_select on public.permissions for select to authenticated using (true);
create policy permissions_write on public.permissions for all to authenticated
  using (public.has_permission('admin.access')) with check (public.has_permission('admin.access'));
create policy role_permissions_select on public.role_permissions for select to authenticated using (true);
create policy role_permissions_write on public.role_permissions for all to authenticated
  using (public.has_permission('admin.access')) with check (public.has_permission('admin.access'));

create policy user_roles_select on public.user_roles for select to authenticated
  using (public.is_member() or user_id = auth.uid());
create policy user_roles_write on public.user_roles for all to authenticated
  using (public.has_permission('members.manage')) with check (public.has_permission('members.manage'));
create policy subsystem_members_select on public.subsystem_members for select to authenticated
  using (public.is_member() or user_id = auth.uid());
create policy subsystem_members_write on public.subsystem_members for all to authenticated
  using (public.has_permission('members.manage') or public.has_permission('subsystems.manage'))
  with check (public.has_permission('members.manage') or public.has_permission('subsystems.manage'));

-- Políticas padrão por permissão (select = view, escrita = manage).
do $$
declare
  cfg record;
begin
  for cfg in
    select * from (values
      ('seasons', 'dashboard.view', 'admin.access'),
      ('prototypes', 'prototypes.view', 'prototypes.manage'),
      ('subsystems', 'subsystems.view', 'subsystems.manage'),
      ('projects', 'projects.view', 'projects.manage'),
      ('announcements', 'announcements.view', 'announcements.manage'),
      ('events', 'calendar.view', 'calendar.manage'),
      ('meetings', 'calendar.view', 'calendar.manage'),
      ('attendance', 'calendar.view', 'calendar.manage'),
      ('inventory_items', 'inventory.view', 'inventory.manage'),
      ('tools', 'tools.view', 'tools.manage'),
      ('reservations', 'workshop.view', 'workshop.manage'),
      ('documents', 'engineering.view', 'engineering.manage'),
      ('document_versions', 'engineering.view', 'engineering.manage'),
      ('bom_items', 'engineering.view', 'engineering.manage'),
      ('engineering_changes', 'engineering.view', 'engineering.manage'),
      ('requirements', 'quality.view', 'quality.manage'),
      ('validation_records', 'quality.view', 'quality.manage'),
      ('nonconformities', 'quality.view', 'quality.manage'),
      ('financial_transactions', 'finance.view', 'finance.manage'),
      ('budgets', 'finance.view', 'finance.manage'),
      ('suppliers', 'purchases.view', 'purchases.approve'),
      ('quotations', 'purchases.view', 'purchases.approve'),
      ('sponsors', 'sponsors.view', 'sponsors.manage'),
      ('sponsorship_interactions', 'sponsors.view', 'sponsors.manage'),
      ('competitions', 'competitions.view', 'competitions.manage'),
      ('competition_checklists', 'competitions.view', 'competitions.manage'),
      ('driver_records', 'drivers.view', 'drivers.manage'),
      ('recruitment_processes', 'recruitment.view', 'recruitment.manage'),
      ('candidates', 'recruitment.view', 'recruitment.manage'),
      ('knowledge_articles', 'knowledge.view', 'knowledge.manage')
    ) as t(tbl, view_perm, write_perm)
  loop
    execute format(
      'create policy %I on public.%I for select to authenticated using (public.has_permission(%L))',
      cfg.tbl || '_select', cfg.tbl, cfg.view_perm);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (public.has_permission(%L))',
      cfg.tbl || '_insert', cfg.tbl, cfg.write_perm);
    execute format(
      'create policy %I on public.%I for update to authenticated using (public.has_permission(%L)) with check (public.has_permission(%L))',
      cfg.tbl || '_update', cfg.tbl, cfg.write_perm, cfg.write_perm);
    execute format(
      'create policy %I on public.%I for delete to authenticated using (public.has_permission(%L))',
      cfg.tbl || '_delete', cfg.tbl, cfg.write_perm);
  end loop;
end;
$$;

-- Tarefas: quem gerencia tarefas escreve; responsável pode atualizar a própria.
create policy tasks_select on public.tasks for select to authenticated
  using (public.has_permission('projects.view'));
create policy tasks_insert on public.tasks for insert to authenticated
  with check (public.has_permission('tasks.manage'));
create policy tasks_update on public.tasks for update to authenticated
  using (public.has_permission('tasks.manage') or auth.uid() = any (assignee_ids))
  with check (public.has_permission('tasks.manage') or auth.uid() = any (assignee_ids));
create policy tasks_delete on public.tasks for delete to authenticated
  using (public.has_permission('tasks.manage'));

create policy task_comments_select on public.task_comments for select to authenticated
  using (public.has_permission('projects.view'));
create policy task_comments_insert on public.task_comments for insert to authenticated
  with check (public.is_member() and author_id = auth.uid());
create policy task_comments_delete on public.task_comments for delete to authenticated
  using (author_id = auth.uid() or public.has_permission('tasks.manage'));

-- Transações de estoque: leitura com inventory.view; escrita NENHUMA direta
-- (só a RPC security definer grava). Sem policy de insert/update/delete.
create policy inventory_tx_select on public.inventory_transactions for select to authenticated
  using (public.has_permission('inventory.view'));

-- Compras: solicitante vê as próprias; quem tem purchases.view vê todas;
-- cria quem tem purchases.request (como si mesmo); aprova quem tem approve.
create policy purchases_select on public.purchase_requests for select to authenticated
  using (public.has_permission('purchases.view') or requested_by = auth.uid());
create policy purchases_insert on public.purchase_requests for insert to authenticated
  with check (public.has_permission('purchases.request') and requested_by = auth.uid());
create policy purchases_update on public.purchase_requests for update to authenticated
  using (public.has_permission('purchases.approve'))
  with check (public.has_permission('purchases.approve'));
create policy purchases_delete on public.purchase_requests for delete to authenticated
  using (public.has_permission('purchases.approve'));

-- Notificações: cada um vê/marca as próprias (user_id nulo = aviso geral de membro).
create policy notifications_select on public.notifications for select to authenticated
  using (user_id = auth.uid() or (user_id is null and public.is_member()));
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = auth.uid() or (user_id is null and public.is_member()))
  with check (user_id = auth.uid() or (user_id is null and public.is_member()));
create policy notifications_insert on public.notifications for insert to authenticated
  with check (public.has_permission('announcements.manage'));

-- Auditoria: leitura só administração; escrita só pelos triggers (definer).
create policy audit_select on public.audit_logs for select to authenticated
  using (public.has_permission('admin.access'));

drop trigger if exists audit_profiles on public.profiles;
create trigger audit_profiles after insert or update or delete on public.profiles
  for each row execute function public.log_audit();
drop trigger if exists audit_user_roles on public.user_roles;
create trigger audit_user_roles after insert or update or delete on public.user_roles
  for each row execute function public.log_audit();
drop trigger if exists audit_financial on public.financial_transactions;
create trigger audit_financial after insert or update or delete on public.financial_transactions
  for each row execute function public.log_audit();

-- ===== 0005_storage.sql =====
-- Calangoverso — 0005: buckets privados do Storage.
-- Nenhum bucket público: documento da equipe só com sessão e permissão.
insert into storage.buckets (id, name, public)
values
  ('documentos', 'documentos', false),
  ('avatars', 'avatars', false),
  ('competicoes', 'competicoes', false)
on conflict (id) do nothing;

-- Documentos técnicos: leitura engineering.view, escrita engineering.manage.
create policy "documentos_select" on storage.objects for select to authenticated
  using (bucket_id = 'documentos' and public.has_permission('engineering.view'));
create policy "documentos_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'documentos' and public.has_permission('engineering.manage'));
create policy "documentos_update" on storage.objects for update to authenticated
  using (bucket_id = 'documentos' and public.has_permission('engineering.manage'))
  with check (bucket_id = 'documentos' and public.has_permission('engineering.manage'));
create policy "documentos_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'documentos' and public.has_permission('engineering.manage'));

-- Avatares: membro ativo lê; cada um escreve na própria pasta (<uid>/...).
create policy "avatars_select" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and public.is_member());
create policy "avatars_write_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatars_update_own" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatars_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- Competições: leitura competitions.view, escrita competitions.manage.
create policy "competicoes_select" on storage.objects for select to authenticated
  using (bucket_id = 'competicoes' and public.has_permission('competitions.view'));
create policy "competicoes_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'competicoes' and public.has_permission('competitions.manage'));
create policy "competicoes_update" on storage.objects for update to authenticated
  using (bucket_id = 'competicoes' and public.has_permission('competitions.manage'))
  with check (bucket_id = 'competicoes' and public.has_permission('competitions.manage'));
create policy "competicoes_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'competicoes' and public.has_permission('competitions.manage'));

-- ===== 0006_cronograma_ideias.sql =====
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

-- ===== 0007_ric_repositorio_ideias.sql =====
-- Calangoverso — 0007: Repositório de Ideias (RIC) da CalangoTec (2026-12-23).
-- Rode DEPOIS de 0001 → 0002 → 0003 → 0004 → 0005 → 0006. Não quebra as
-- anteriores: só adiciona colunas/sequence/trigger/RPC em public.ideas e
-- migra os valores de status. Nenhuma permissão nova (matriz segue 9 cargos
-- / 44 permissões; Financeiro/Pilotos restritos como estão).
--
-- Conteúdo:
--   1. Nº do RIC sequencial e visível (sequence + unique + imutável).
--   2. Autor nome + cargo (Trainee/Membro/Líder/Gerente/Capitão), como no
--      formulário "Submeter RIC" (autor pode não ter conta na plataforma).
--   3. Adoção: adotante nome + cargo + data (formulário "Adote uma ideia":
--      Nome e Sobrenome, Cargo, Nº do RIC) via RPC adopt_idea, que move a
--      ideia para 'desenvolvimento'. Quem adota em geral não é o autor, por
--      isso a RPC é security definer com is_member() — a RLS de update de
--      ideas continua autor/knowledge.manage.
--   4. Status do RIC substituindo os genéricos da 0006, com migração:
--        nova       → em_espera       (aguardando triagem do responsável)
--        em_analise → desenvolvimento (já sendo trabalhada/avaliada)
--        aprovada   → execucao        (aprovada em reunião entra em prática)
--        arquivada  → velha           (saiu de circulação sem implementar)
--      Novos: em_espera, desenvolvimento, execucao, velha, implementada.
--      "Velha" também é DERIVADA na aplicação (lib/ric.ts): ideia gravada
--      como em_espera há 30 dias ou mais (waiting_since) aparece como
--      Velha sem rotina manual; 'velha' gravado é a marcação explícita.
--      "Implementada" sai da lista ativa para a aba Implementadas (UI).
--   5. RLS coerente com a 0006 e sessão nula explicitamente negada;
--      auditoria pelo mesmo trigger log_audit() da 0004.
-- As 6 URLs externas do RIC (botões/formulários Google) são configuração da
-- aplicação (lib/ric.ts), não do banco.

-- ---------------------------------------------------------------------------
-- 1. Colunas novas
-- ---------------------------------------------------------------------------
alter table public.ideas
  add column if not exists ric_number integer,
  add column if not exists author_name text,
  add column if not exists author_role text,
  add column if not exists adopter_name text,
  add column if not exists adopter_role text,
  add column if not exists adopted_at timestamptz,
  add column if not exists waiting_since timestamptz;

-- Cargos dos formulários do RIC.
alter table public.ideas drop constraint if exists ideas_author_role_check;
alter table public.ideas add constraint ideas_author_role_check
  check (author_role is null
    or author_role in ('trainee', 'membro', 'lider', 'gerente', 'capitao'));
alter table public.ideas drop constraint if exists ideas_adopter_role_check;
alter table public.ideas add constraint ideas_adopter_role_check
  check (adopter_role is null
    or adopter_role in ('trainee', 'membro', 'lider', 'gerente', 'capitao'));

-- Adoção é tudo-ou-nada: nome, cargo e data juntos (ou nenhum).
alter table public.ideas drop constraint if exists ideas_adoption_complete;
alter table public.ideas add constraint ideas_adoption_complete check (
  (adopter_name is null and adopter_role is null and adopted_at is null)
  or (adopter_name is not null and adopter_role is not null and adopted_at is not null)
);

-- ---------------------------------------------------------------------------
-- 2. Nº do RIC sequencial: backfill em ordem de criação + sequence
-- ---------------------------------------------------------------------------
create sequence if not exists public.ideas_ric_number_seq;

with base as (
  select coalesce(max(ric_number), 0) as offset_n from public.ideas
), numbered as (
  select id, row_number() over (order by created_at, id) as n
  from public.ideas
  where ric_number is null
)
update public.ideas i
   set ric_number = numbered.n + base.offset_n
  from numbered, base
 where numbered.id = i.id;

select setval(
  'public.ideas_ric_number_seq',
  coalesce((select max(ric_number) from public.ideas), 0) + 1,
  false
);

alter table public.ideas
  alter column ric_number set default nextval('public.ideas_ric_number_seq'),
  alter column ric_number set not null;
alter sequence public.ideas_ric_number_seq owned by public.ideas.ric_number;

create unique index if not exists ideas_ric_number_key
  on public.ideas (ric_number);

-- Base da regra dos 30 dias para registros antigos.
update public.ideas set waiting_since = created_at where waiting_since is null;

-- ---------------------------------------------------------------------------
-- 3. Status do RIC (migração dos genéricos da 0006)
-- ---------------------------------------------------------------------------
alter table public.ideas drop constraint if exists ideas_status_check;

update public.ideas set status = case status
    when 'nova' then 'em_espera'
    when 'em_analise' then 'desenvolvimento'
    when 'aprovada' then 'execucao'
    when 'arquivada' then 'velha'
    else status
  end
where status in ('nova', 'em_analise', 'aprovada', 'arquivada');

alter table public.ideas alter column status set default 'em_espera';
alter table public.ideas add constraint ideas_status_check
  check (status in ('em_espera', 'desenvolvimento', 'execucao', 'velha', 'implementada'));

create index if not exists ideas_waiting_idx
  on public.ideas (waiting_since) where status = 'em_espera';

-- ---------------------------------------------------------------------------
-- 4. Trigger de integridade do RIC
--    * ric_number é imutável depois de atribuído;
--    * entrar em 'em_espera' (insert ou transição, inclusive reabrir uma
--      Velha derivada) reinicia waiting_since — a contagem dos 30 dias;
--    * campos de adoção só mudam pela RPC adopt_idea (flag de sessão) ou
--      por quem modera (knowledge.manage); adotante sem data ganha now().
-- ---------------------------------------------------------------------------
create or replace function public.guard_ric_idea()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and new.ric_number is distinct from old.ric_number then
    raise exception 'O Nº do RIC é sequencial e não pode ser alterado.';
  end if;

  if new.status = 'em_espera'
     and (tg_op = 'INSERT' or old.status is distinct from 'em_espera') then
    new.waiting_since := coalesce(new.waiting_since, now());
    if tg_op = 'UPDATE' then
      new.waiting_since := now();
    end if;
  end if;

  if tg_op = 'UPDATE'
     and (new.adopter_name is distinct from old.adopter_name
       or new.adopter_role is distinct from old.adopter_role
       or new.adopted_at is distinct from old.adopted_at)
     and coalesce(current_setting('app.ric_adoption', true), '') <> 'on'
     and not coalesce(public.has_permission('knowledge.manage'), false) then
    raise exception 'Adoção só pela ação "Adotar ideia" (RPC adopt_idea) ou por quem modera o RIC.';
  end if;

  if new.adopter_name is not null and new.adopted_at is null then
    new.adopted_at := now();
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists guard_ric_idea on public.ideas;
create trigger guard_ric_idea
  before insert or update on public.ideas
  for each row execute function public.guard_ric_idea();

-- ---------------------------------------------------------------------------
-- 5. RPC de adoção (Nome e Sobrenome, Cargo, Nº do RIC → Desenvolvimento)
-- ---------------------------------------------------------------------------
create or replace function public.adopt_idea(
  p_idea_id uuid,
  p_adopter_name text,
  p_adopter_role text
)
returns public.ideas
language plpgsql
security definer
set search_path = public
as $$
declare
  v_idea public.ideas;
begin
  -- Sessão nula negada explicitamente (auth.uid() nulo não adota nada).
  if auth.uid() is null or not coalesce(public.is_member(), false) then
    raise exception 'É preciso estar logado como membro ativo para adotar uma ideia.';
  end if;
  if p_adopter_name is null or btrim(p_adopter_name) = '' then
    raise exception 'Informe Nome e Sobrenome de quem adota.';
  end if;
  if p_adopter_role not in ('trainee', 'membro', 'lider', 'gerente', 'capitao') then
    raise exception 'Cargo inválido: use Trainee, Membro, Líder, Gerente ou Capitão.';
  end if;

  select * into v_idea from public.ideas where id = p_idea_id for update;
  if not found then
    raise exception 'Ideia não encontrada.';
  end if;
  -- Adotável: Em espera/Velha, ou em Desenvolvimento ainda sem adotante
  -- (mesma regra de canAdoptRicIdea em lib/ric.ts). Execução/Implementada
  -- e ideia já adotada não são readotadas por esta via.
  if v_idea.status in ('execucao', 'implementada')
     or (v_idea.status = 'desenvolvimento' and v_idea.adopter_name is not null) then
    raise exception 'Esta ideia não está disponível para adoção.';
  end if;

  perform set_config('app.ric_adoption', 'on', true);
  update public.ideas
     set status = 'desenvolvimento',
         adopter_name = btrim(p_adopter_name),
         adopter_role = p_adopter_role,
         adopted_at = now()
   where id = p_idea_id
  returning * into v_idea;
  return v_idea;
end;
$$;

revoke execute on function public.adopt_idea(uuid, text, text) from anon;
grant execute on function public.adopt_idea(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. RLS (mesma regra da 0006, sessão nula explícita) + auditoria
-- ---------------------------------------------------------------------------
alter table public.ideas enable row level security;

drop policy if exists ideas_select on public.ideas;
create policy ideas_select on public.ideas for select to authenticated
  using (auth.uid() is not null and public.is_member());
drop policy if exists ideas_insert on public.ideas;
create policy ideas_insert on public.ideas for insert to authenticated
  with check (auth.uid() is not null and public.is_member() and author_id = auth.uid());
drop policy if exists ideas_update on public.ideas;
create policy ideas_update on public.ideas for update to authenticated
  using (auth.uid() is not null
    and (author_id = auth.uid() or public.has_permission('knowledge.manage')))
  with check (auth.uid() is not null
    and (author_id = auth.uid() or public.has_permission('knowledge.manage')));
drop policy if exists ideas_delete on public.ideas;
create policy ideas_delete on public.ideas for delete to authenticated
  using (auth.uid() is not null
    and (author_id = auth.uid() or public.has_permission('knowledge.manage')));

-- Auditoria (mesmo trigger da 0004, já ligado na 0006; religado por garantia).
drop trigger if exists audit_ideas on public.ideas;
create trigger audit_ideas after insert or update or delete on public.ideas
  for each row execute function public.log_audit();

-- ===== 0008_modelo_cad.sql =====
-- Calangoverso — 0008: Modelo CAD (aba /modelo-cad, 2026-12-23).
-- Rode DEPOIS de 0001 → 0002 → 0003 → 0004 → 0005 → 0006 → 0007. Não quebra
-- as anteriores: só adiciona a tabela public.cad_models, uma RPC e triggers.
-- Nenhuma permissão nova (matriz segue com 9 cargos / 44 permissões):
--   ver/baixar o modelo  = engineering.view
--   enviar/trocar o atual = engineering.manage
-- (as mesmas de documentos/engenharia; Financeiro/Pilotos intactos).
--
-- Conteúdo:
--   1. cad_models: metadados e versões do modelo CAD (nome, arquivo
--      original, formato, tamanho, caminho no Storage, subsistema opcional
--      quando o arquivo é de um subsistema só, protótipo opcional,
--      is_current, uploaded_by, timestamps). Histórico = linhas antigas com
--      is_current = false; no máximo UM atual (índice único parcial).
--   2. Arquivo no bucket privado 'documentos' da 0005 (prefixo
--      'modelo-cad/'): as políticas de lá já são exatamente
--      engineering.view (leitura) / engineering.manage (escrita), então
--      nenhum bucket novo é criado nem política duplicada. Download e
--      pré-visualização usam URL assinada gerada pela aplicação.
--   3. RPC set_current_cad_model: troca do modelo atual transacional
--      (desmarca o anterior e marca o novo na mesma transação, com lock),
--      só com engineering.manage e sessão válida. Update direto de
--      is_current é bloqueado por trigger (flag transacional da RPC,
--      mesmo padrão do estoque na 0004).
--   4. RLS negando sessão nula explicitamente + auditoria pelo log_audit()
--      existente (0004). Sem policy de delete: histórico de versões não é
--      apagado pela aplicação (exclusão, se um dia necessária, é operação
--      administrativa consciente no painel/SQL, registrada na auditoria
--      quando feita por trigger — aqui, sem policy, nem admin apaga via API).
--
-- Formatos: GLB/GLTF/STL/OBJ têm pré-visualização no navegador; STEP/STP e
-- outros CAD nativos são aceitos para armazenar/baixar, sem preview fingido
-- (a aplicação avisa e orienta exportar GLB/STL/OBJ do software CAD).

-- ---------------------------------------------------------------------------
-- 1. Tabela de metadados/versões
-- ---------------------------------------------------------------------------
create table if not exists public.cad_models (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  original_filename text not null,
  format text not null
    check (format ~ '^[a-z0-9_]{2,10}$'),
  size_bytes bigint not null check (size_bytes > 0),
  bucket text not null default 'documentos',
  storage_path text not null unique,
  -- Nulo = modelo completo; preenchido = arquivo de um subsistema só.
  subsystem_id uuid references public.subsystems (id) on delete set null,
  prototype_id uuid references public.prototypes (id) on delete set null,
  is_current boolean not null default false,
  uploaded_by uuid references public.profiles (id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- No máximo um modelo atual por vez.
create unique index if not exists cad_models_one_current
  on public.cad_models (is_current) where is_current;
create index if not exists cad_models_created_idx
  on public.cad_models (created_at desc);
create index if not exists cad_models_subsystem_idx
  on public.cad_models (subsystem_id);

-- ---------------------------------------------------------------------------
-- 2. Guard: is_current só muda pela RPC; origem do arquivo é imutável
-- ---------------------------------------------------------------------------
create or replace function public.guard_cad_model()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    -- Nasce sempre como versão comum; virar "atual" é a RPC transacional.
    if new.is_current then
      raise exception 'Modelo novo nasce como versão; use set_current_cad_model para torná-lo atual.';
    end if;
    return new;
  end if;
  if new.is_current is distinct from old.is_current
     and coalesce(current_setting('app.cad_rpc', true), '') <> 'on' then
    raise exception 'Trocar o modelo atual só pela RPC set_current_cad_model (transacional).';
  end if;
  if new.storage_path is distinct from old.storage_path
     or new.bucket is distinct from old.bucket
     or new.uploaded_by is distinct from old.uploaded_by
     or new.original_filename is distinct from old.original_filename
     or new.format is distinct from old.format
     or new.size_bytes is distinct from old.size_bytes then
    raise exception 'Metadados de origem do arquivo CAD são imutáveis; envie uma nova versão.';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists guard_cad_model on public.cad_models;
create trigger guard_cad_model
  before insert or update on public.cad_models
  for each row execute function public.guard_cad_model();

-- ---------------------------------------------------------------------------
-- 3. RPC de troca do modelo atual (transacional, com lock)
-- ---------------------------------------------------------------------------
create or replace function public.set_current_cad_model(p_id uuid)
returns public.cad_models
language plpgsql
security definer
set search_path = public
as $$
declare
  v_model public.cad_models;
begin
  -- Sessão nula negada explicitamente; trocar o atual exige a permissão de
  -- gerenciar engenharia (a mesma do upload).
  if auth.uid() is null or not public.has_permission('engineering.manage') then
    raise exception 'Sem permissão para trocar o modelo CAD atual (engineering.manage).';
  end if;

  -- Lock em todas as linhas candidatas a "atual" + alvo: duas trocas
  -- simultâneas serializam e o índice único parcial nunca é violado.
  perform 1 from public.cad_models
   where is_current or id = p_id
   order by id
   for update;

  select * into v_model from public.cad_models where id = p_id;
  if not found then
    raise exception 'Versão do modelo CAD não encontrada.';
  end if;
  if v_model.is_current then
    return v_model; -- já é o atual: nada a trocar
  end if;

  perform set_config('app.cad_rpc', 'on', true);
  update public.cad_models
     set is_current = false
   where is_current;
  update public.cad_models
     set is_current = true
   where id = p_id
  returning * into v_model;
  return v_model;
end;
$$;

revoke execute on function public.set_current_cad_model(uuid) from anon;
grant execute on function public.set_current_cad_model(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. RLS (sessão nula negada) + auditoria
-- ---------------------------------------------------------------------------
alter table public.cad_models enable row level security;

drop policy if exists cad_models_select on public.cad_models;
create policy cad_models_select on public.cad_models for select to authenticated
  using (auth.uid() is not null and public.has_permission('engineering.view'));

drop policy if exists cad_models_insert on public.cad_models;
create policy cad_models_insert on public.cad_models for insert to authenticated
  with check (
    auth.uid() is not null
    and public.has_permission('engineering.manage')
    and uploaded_by = auth.uid()
    and is_current = false
  );

-- Update de metadados editáveis (nome/notas/vínculos) por quem gerencia;
-- is_current e origem são travados pelo guard acima.
drop policy if exists cad_models_update on public.cad_models;
create policy cad_models_update on public.cad_models for update to authenticated
  using (auth.uid() is not null and public.has_permission('engineering.manage'))
  with check (auth.uid() is not null and public.has_permission('engineering.manage'));

-- Sem policy de delete de propósito: o histórico de versões é preservado.

drop trigger if exists audit_cad_models on public.cad_models;
create trigger audit_cad_models after insert or update or delete on public.cad_models
  for each row execute function public.log_audit();

-- ===== 0009_projetos_p1_p2.sql =====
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

-- ===== 0010_mapa_dependencias.sql =====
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

-- ===== 0011_mapa_views_equipe.sql =====
-- Calangoverso — migration 0011: visualização salva do Mapa de
-- Dependências com escopo de equipe (M3 da revisão do mapa, 2026-12-23).
--
-- Decisão: REUTILIZAR graph_views (0010) com coluna de escopo, em vez de
-- tabela nova. `scope = 'pessoal'` (padrão, comportamento da 0010: só o
-- dono) ou `scope = 'equipe'` (quem tem engineering.view LÊ; criar,
-- editar e excluir continua sendo só do dono, e criar de equipe exige
-- engineering.manage). A config (filtros/visão/foco/zoom/posições) pode
-- citar ids de entidades restritas: isso não vaza dado, porque ao aplicar
-- a visualização o grafo é montado já filtrado por permissão — nó sem
-- leitura não entra no mapa, na busca, no impacto nem na exportação.
-- Aditiva e idempotente; nenhuma tabela é removida.

alter table public.graph_views
  add column if not exists scope text not null default 'pessoal'
  check (scope in ('pessoal', 'equipe'));

comment on column public.graph_views.scope is
  'pessoal = só o dono; equipe = engineering.view lê, dono edita/exclui (criar de equipe exige engineering.manage).';

-- Unicidade de nome por escopo: pessoal continua única por dono; equipe é
-- única na equipe inteira (dois "Bloqueios do chassi" da equipe confundem).
drop index if exists public.graph_views_owner_name_unique;
create unique index if not exists graph_views_personal_name_unique
  on public.graph_views (owner_id, lower(name)) where scope = 'pessoal';
create unique index if not exists graph_views_team_name_unique
  on public.graph_views (lower(name)) where scope = 'equipe';
create index if not exists graph_views_scope_idx
  on public.graph_views (scope, created_at desc);

-- RLS: sessão nula negada explicitamente em toda policy (padrão da 0010).
alter table public.graph_views enable row level security;

drop policy if exists graph_views_all_own on public.graph_views;
drop policy if exists graph_views_select on public.graph_views;
create policy graph_views_select on public.graph_views
  for select to authenticated
  using (
    auth.uid() is not null
    and (
      owner_id = auth.uid()
      or (scope = 'equipe' and public.has_permission('engineering.view'))
    )
  );

drop policy if exists graph_views_insert on public.graph_views;
create policy graph_views_insert on public.graph_views
  for insert to authenticated
  with check (
    auth.uid() is not null
    and owner_id = auth.uid()
    and (
      scope = 'pessoal'
      or public.has_permission('engineering.manage')
    )
  );

drop policy if exists graph_views_update on public.graph_views;
create policy graph_views_update on public.graph_views
  for update to authenticated
  using (auth.uid() is not null and owner_id = auth.uid())
  with check (
    auth.uid() is not null
    and owner_id = auth.uid()
    and (
      scope = 'pessoal'
      or public.has_permission('engineering.manage')
    )
  );

drop policy if exists graph_views_delete on public.graph_views;
create policy graph_views_delete on public.graph_views
  for delete to authenticated
  using (auth.uid() is not null and owner_id = auth.uid());

-- Posições da visualização: leitura acompanha a leitura da view (equipe
-- lê as posições da view de equipe); escrita continua só do dono.
alter table public.graph_node_positions enable row level security;

drop policy if exists graph_node_positions_all_own on public.graph_node_positions;
drop policy if exists graph_node_positions_select on public.graph_node_positions;
create policy graph_node_positions_select on public.graph_node_positions
  for select to authenticated
  using (
    auth.uid() is not null and exists (
      select 1 from public.graph_views v
      where v.id = view_id
        and (
          v.owner_id = auth.uid()
          or (v.scope = 'equipe' and public.has_permission('engineering.view'))
        )
    )
  );

drop policy if exists graph_node_positions_write_own on public.graph_node_positions;
create policy graph_node_positions_write_own on public.graph_node_positions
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

-- Auditoria da visualização (quem criou/promoveu p/ equipe/excluiu).
drop trigger if exists audit_graph_views on public.graph_views;
create trigger audit_graph_views
  after insert or update or delete on public.graph_views
  for each row execute function public.log_audit();

-- ===== 0012_membros.sql =====
-- Calangoverso — 0012: Membros ("Nossa equipe"), cadastro ampliado com
-- categorias sensíveis separadas e permissões granulares.
-- ADITIVA: preserva profiles/user_roles/subsystem_members e todos os
-- registros existentes; nada é apagado nem recriado.
--
-- PRIVACIDADE (regra central desta migration):
-- * CPF/RG (member_personal_data), saúde (member_health_data) e emergência
--   (member_emergency_contacts) vivem FORA de profiles, em tabelas próprias
--   com RLS por categoria. Diretório/cards/tabela/busca/notificações só leem
--   profiles + cargos/subsistemas — nunca estas tabelas.
-- * Administrador geral NÃO recebe saúde/emergência/dados pessoais/
--   exportação sensível por ser administrador. Mapeamento de cargos:
--     view_directory          todos os cargos
--     manage                  administrador, capitania, gerente (existente)
--     view/edit_personal_data capitania, gerente
--     view_health_data        capitania, orientador (designados)
--     edit_health_data        capitania
--     view_emergency_contacts capitania, orientador
--     edit_emergency_contacts capitania
--     export_sensitive_data   capitania
--     view_access_logs        administrador, capitania
--   A Capitania é a guardiã designada (responsável pela equipe em viagem/
--   competição); o Orientador acompanha saúde/emergência só em consulta.
-- * A própria pessoa sempre vê/edita os próprios dados (member_id =
--   auth.uid()), sem que isso conceda cargo/subsistema/permissão.
-- * Sessão nula é negada explicitamente (auth.uid() is not null) além do
--   coalesce de has_permission/is_member — null nunca vira acesso.
-- * Auditoria (sensitive_data_access_logs) guarda ator/alvo/categoria/ação/
--   finalidade — NUNCA o valor acessado.
-- * LGPD: finalidade = gestão interna e segurança em oficina/viagem/
--   competição. Base legal e prazo de retenção precisam ser definidos pela
--   equipe ANTES de cadastrar dado real (ver README).

-- ---------------------------------------------------------------------------
-- 1. Campos institucionais novos em profiles + subsistema principal
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists display_name text,
  add column if not exists photo_url text,
  add column if not exists primary_subsystem_id uuid
    references public.subsystems (id) on delete set null,
  add column if not exists entry_date date,
  add column if not exists entry_season_id uuid
    references public.seasons (id) on delete set null,
  add column if not exists skills text[] not null default '{}';

alter table public.subsystem_members
  add column if not exists is_primary boolean not null default false;

-- No máximo um subsistema principal por pessoa.
create unique index if not exists subsystem_members_one_primary
  on public.subsystem_members (user_id) where is_primary;

-- Backfill do principal a partir de profiles (se já preenchido) e vice-versa.
update public.subsystem_members sm
   set is_primary = true
  from public.profiles p
 where p.id = sm.user_id and p.primary_subsystem_id = sm.subsystem_id
   and not exists (
     select 1 from public.subsystem_members x
      where x.user_id = sm.user_id and x.is_primary);

-- ---------------------------------------------------------------------------
-- 2. Validação de CPF no banco (dígitos verificadores, só dígitos gravados)
-- ---------------------------------------------------------------------------
create or replace function public.is_valid_cpf(p_cpf text)
returns boolean
language plpgsql
immutable
as $$
declare
  d int[];
  s int;
  r int;
  i int;
begin
  if p_cpf is null or p_cpf !~ '^[0-9]{11}$' then
    return false;
  end if;
  if p_cpf ~ '^([0-9])\1{10}$' then
    return false;
  end if;
  d := array(select substr(p_cpf, g, 1)::int from generate_series(1, 11) g);
  s := 0;
  for i in 1..9 loop s := s + d[i] * (11 - i); end loop;
  r := (s * 10) % 11;
  if r = 10 then r := 0; end if;
  if r <> d[10] then return false; end if;
  s := 0;
  for i in 1..10 loop s := s + d[i] * (12 - i); end loop;
  r := (s * 10) % 11;
  if r = 10 then r := 0; end if;
  return r = d[11];
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Tabelas por categoria
-- ---------------------------------------------------------------------------
create table if not exists public.member_personal_data (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null unique references public.profiles (id) on delete cascade,
  rg text,
  rg_issuer text,
  rg_uf text check (rg_uf is null or rg_uf ~ '^[A-Z]{2}$'),
  -- CPF normalizado: somente os 11 dígitos (máscara é só exibição).
  cpf text unique check (cpf is null or public.is_valid_cpf(cpf)),
  phone text check (phone is null or phone ~ '^\+55[0-9]{10,11}$'),
  contact_email text check (
    contact_email is null or contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]{2,}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);

create table if not exists public.member_health_data (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null unique references public.profiles (id) on delete cascade,
  -- Autodeclarado, NÃO validado clinicamente.
  blood_type text check (blood_type is null or blood_type in (
    'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-',
    'nao_sei', 'prefiro_nao_informar')),
  -- 'nao_sabe' nunca vira 'nao_possui_conhecidas': estados distintos.
  allergy_status text check (allergy_status is null or allergy_status in (
    'possui', 'nao_possui_conhecidas', 'nao_sabe', 'prefere_nao_informar')),
  allergy_description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  -- Descrição obrigatória só com 'possui' e proibida nos demais estados.
  constraint member_health_allergy_description check (
    (allergy_status = 'possui' and allergy_description is not null
      and length(trim(allergy_description)) > 0)
    or (allergy_status is distinct from 'possui' and allergy_description is null)
  )
);

-- Arquitetura para contatos adicionais: várias linhas por membro, um
-- principal (índice parcial único).
create table if not exists public.member_emergency_contacts (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  phone text not null check (phone ~ '^\+55[0-9]{10,11}$'),
  relationship text not null check (length(trim(relationship)) > 0),
  is_primary boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
create unique index if not exists member_emergency_one_primary
  on public.member_emergency_contacts (member_id) where is_primary;
create index if not exists member_emergency_member_idx
  on public.member_emergency_contacts (member_id, sort_order);

-- Histórico institucional (ingresso/cargo/subsistema/situação...). O detail
-- NUNCA carrega dado sensível. Escrita só por trigger (sem insert do cliente).
create table if not exists public.member_history (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles (id) on delete cascade,
  event_type text not null check (event_type in (
    'ingresso', 'cargo', 'subsistema', 'situacao', 'cadastro', 'projeto',
    'competicao', 'treinamento', 'contribuicao')),
  detail text not null,
  actor_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists member_history_member_idx
  on public.member_history (member_id, created_at desc);

-- Auditoria de acesso sensível: categoria/ação/finalidade, NUNCA o valor.
create table if not exists public.sensitive_data_access_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  target_member_id uuid references public.profiles (id) on delete set null,
  category text not null check (category in (
    'dados_pessoais', 'saude', 'emergencia', 'exportacao')),
  action text not null check (action in (
    'consulta', 'revelacao', 'criacao', 'alteracao', 'exclusao',
    'exportacao', 'modo_emergencia')),
  purpose text,
  created_at timestamptz not null default now()
);
create index if not exists sensitive_logs_target_idx
  on public.sensitive_data_access_logs (target_member_id, created_at desc);
create index if not exists sensitive_logs_actor_idx
  on public.sensitive_data_access_logs (actor_id, created_at desc);

-- Solicitações de atualização/correção/exclusão (LGPD).
create table if not exists public.member_data_requests (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles (id) on delete cascade,
  requested_by uuid references public.profiles (id) on delete set null,
  kind text not null check (kind in ('atualizacao', 'correcao', 'exclusao')),
  message text,
  status text not null default 'aberta'
    check (status in ('aberta', 'atendida', 'recusada')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists member_data_requests_member_idx
  on public.member_data_requests (member_id, status);

-- ---------------------------------------------------------------------------
-- 4. Permissões granulares + mapeamento de cargos (espelho de
--    lib/permissions.ts). O delete do administrador é explícito: mesmo que
--    uma concessão manual antiga exista, admin geral não fica com sensível.
-- ---------------------------------------------------------------------------
insert into public.permissions (slug, label) values
  ('members.view_directory', 'Ver diretório de membros'),
  ('members.view_personal_data', 'Ver dados pessoais de membros'),
  ('members.edit_personal_data', 'Editar dados pessoais de membros'),
  ('members.view_health_data', 'Ver dados de saúde de membros'),
  ('members.edit_health_data', 'Editar dados de saúde de membros'),
  ('members.view_emergency_contacts', 'Ver contatos de emergência'),
  ('members.edit_emergency_contacts', 'Editar contatos de emergência'),
  ('members.export_sensitive_data', 'Exportar dados sensíveis de membros'),
  ('members.view_access_logs', 'Ver logs de acesso a dados sensíveis')
on conflict (slug) do nothing;

-- Diretório: todos os cargos.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where p.slug = 'members.view_directory'
on conflict do nothing;

-- Capitania: guardiã designada de todas as categorias + logs.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'capitania' and p.slug in (
  'members.view_personal_data', 'members.edit_personal_data',
  'members.view_health_data', 'members.edit_health_data',
  'members.view_emergency_contacts', 'members.edit_emergency_contacts',
  'members.export_sensitive_data', 'members.view_access_logs')
on conflict do nothing;

-- Gerente: documentos/contato (cadastro operacional), sem saúde/emergência.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'gerente' and p.slug in (
  'members.view_personal_data', 'members.edit_personal_data')
on conflict do nothing;

-- Orientador: consulta designada de saúde/emergência, sem edição.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'orientador' and p.slug in (
  'members.view_health_data', 'members.view_emergency_contacts')
on conflict do nothing;

-- Administrador: só logs de acesso (supervisão), NUNCA as categorias.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id from public.roles r, public.permissions p
where r.slug = 'administrador' and p.slug = 'members.view_access_logs'
on conflict do nothing;

delete from public.role_permissions rp
using public.roles r, public.permissions p
where rp.role_id = r.id and rp.permission_id = p.id
  and r.slug = 'administrador'
  and p.slug in (
    'members.view_personal_data', 'members.edit_personal_data',
    'members.view_health_data', 'members.edit_health_data',
    'members.view_emergency_contacts', 'members.edit_emergency_contacts',
    'members.export_sensitive_data');

-- ---------------------------------------------------------------------------
-- 5. Triggers: updated_at/by, auditoria de escrita sensível, histórico
--    institucional automático e proteção do autocadastro.
-- ---------------------------------------------------------------------------
create or replace function public.touch_member_sensitive()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  if tg_op = 'UPDATE' and new.member_id is distinct from old.member_id then
    raise exception 'member_id não pode ser alterado.';
  end if;
  return new;
end;
$$;

create or replace function public.log_sensitive_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_category text := case tg_table_name
    when 'member_personal_data' then 'dados_pessoais'
    when 'member_health_data' then 'saude'
    when 'member_emergency_contacts' then 'emergencia'
  end;
  v_action text := case tg_op
    when 'INSERT' then 'criacao'
    when 'UPDATE' then 'alteracao'
    when 'DELETE' then 'exclusao'
  end;
begin
  -- Só categoria/ação/ator/alvo. O valor NUNCA entra no log.
  insert into public.sensitive_data_access_logs
    (actor_id, target_member_id, category, action, purpose)
  values (
    auth.uid(),
    -- Em exclusão em cascata do perfil, o alvo já não existe: loga sem alvo
    -- em vez de quebrar a FK.
    case when exists (
      select 1 from public.profiles
       where id = case when tg_op = 'DELETE' then old.member_id
                       else new.member_id end)
      then case when tg_op = 'DELETE' then old.member_id else new.member_id end
    end,
    v_category, v_action, null);
  return coalesce(new, old);
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'member_personal_data', 'member_health_data', 'member_emergency_contacts']
  loop
    execute format('drop trigger if exists touch_%I on public.%I', t, t);
    execute format(
      'create trigger touch_%I before insert or update on public.%I '
      'for each row execute function public.touch_member_sensitive()', t, t);
    execute format('drop trigger if exists audit_%I on public.%I', t, t);
    execute format(
      'create trigger audit_%I after insert or update or delete on public.%I '
      'for each row execute function public.log_sensitive_write()', t, t);
  end loop;
end;
$$;

-- Histórico: ingresso e mudança de situação a partir de profiles.
create or replace function public.log_member_profile_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.member_history (member_id, event_type, detail, actor_id)
    values (new.id, 'ingresso', 'Ingresso na equipe.', auth.uid());
  elsif new.status is distinct from old.status then
    insert into public.member_history (member_id, event_type, detail, actor_id)
    values (new.id, 'situacao',
      'Situação alterada para ' || case new.status
        when 'ativo' then 'Ativo'
        when 'pendente' then 'Pendente'
        else 'Inativo (arquivado)' end || '.',
      auth.uid());
  end if;
  return new;
end;
$$;

drop trigger if exists member_profile_history on public.profiles;
create trigger member_profile_history
  after insert or update of status on public.profiles
  for each row execute function public.log_member_profile_history();

-- Histórico: cargo atribuído/removido.
create or replace function public.log_member_role_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_label text;
begin
  select label into v_label from public.roles
   where id = coalesce(new.role_id, old.role_id);
  if not exists (select 1 from public.profiles
                  where id = coalesce(new.user_id, old.user_id)) then
    return coalesce(new, old); -- exclusão em cascata do perfil
  end if;
  insert into public.member_history (member_id, event_type, detail, actor_id)
  values (
    coalesce(new.user_id, old.user_id), 'cargo',
    case when tg_op = 'INSERT' then 'Cargo atribuído: '
         else 'Cargo removido: ' end || coalesce(v_label, 'cargo') || '.',
    auth.uid());
  return coalesce(new, old);
end;
$$;

drop trigger if exists member_role_history on public.user_roles;
create trigger member_role_history
  after insert or delete on public.user_roles
  for each row execute function public.log_member_role_history();

-- Histórico: entrada/saída de subsistema e troca do principal.
create or replace function public.log_member_subsystem_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
begin
  select name into v_name from public.subsystems
   where id = coalesce(new.subsystem_id, old.subsystem_id);
  if not exists (select 1 from public.profiles
                  where id = coalesce(new.user_id, old.user_id)) then
    return coalesce(new, old); -- exclusão em cascata do perfil
  end if;
  if tg_op = 'INSERT' then
    insert into public.member_history (member_id, event_type, detail, actor_id)
    values (new.user_id, 'subsistema',
      'Entrou no subsistema ' || coalesce(v_name, 'subsistema') || '.',
      auth.uid());
  elsif tg_op = 'DELETE' then
    insert into public.member_history (member_id, event_type, detail, actor_id)
    values (old.user_id, 'subsistema',
      'Saiu do subsistema ' || coalesce(v_name, 'subsistema') || '.',
      auth.uid());
  elsif new.is_primary and not old.is_primary then
    insert into public.member_history (member_id, event_type, detail, actor_id)
    values (new.user_id, 'subsistema',
      'Subsistema principal: ' || coalesce(v_name, 'subsistema') || '.',
      auth.uid());
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists member_subsystem_history on public.subsystem_members;
create trigger member_subsystem_history
  after insert or update or delete on public.subsystem_members
  for each row execute function public.log_member_subsystem_history();

-- Perfil: dono edita exibição/foto/curso/competências e pode desativar a
-- própria conta (arquivar), mas NÃO muda status para ativo/pendente,
-- e-mail de autenticação, ingresso ou subsistema principal sozinho —
-- institucional é de quem tem members.manage (autocadastro sem privilégio).
create or replace function public.guard_profile_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_permission('members.manage') then
    if new.email is distinct from old.email
       or new.id is distinct from old.id
       or new.entry_date is distinct from old.entry_date
       or new.entry_season_id is distinct from old.entry_season_id
       or new.primary_subsystem_id is distinct from old.primary_subsystem_id
       or (new.status is distinct from old.status and new.status <> 'arquivado') then
      raise exception 'Sem permissão para alterar dados institucionais do perfil.';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. RPC de auditoria de leitura/revelação/exportação/emergência.
--    Confere sessão + permissão da categoria/ação no servidor e grava só
--    categoria/ação/finalidade. Finalidade obrigatória para revelação,
--    exportação e modo emergência.
-- ---------------------------------------------------------------------------
create or replace function public.log_sensitive_access(
  p_target_member_id uuid,
  p_category text,
  p_action text,
  p_purpose text default null
)
returns public.sensitive_data_access_logs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.sensitive_data_access_logs%rowtype;
  v_allowed boolean := false;
begin
  if auth.uid() is null then
    raise exception 'Sessão necessária.';
  end if;
  if p_action in ('revelacao', 'exportacao', 'modo_emergencia')
     and coalesce(trim(p_purpose), '') = '' then
    raise exception 'Finalidade obrigatória para este acesso.';
  end if;
  v_allowed := case
    when p_category = 'exportacao' then
      public.has_permission('members.manage')
      or public.has_permission('members.export_sensitive_data')
      or p_target_member_id = auth.uid()
    when p_action = 'modo_emergencia' then
      public.has_permission('members.view_health_data')
      and public.has_permission('members.view_emergency_contacts')
    when p_category = 'dados_pessoais' then
      p_target_member_id = auth.uid()
      or public.has_permission('members.view_personal_data')
    when p_category = 'saude' then
      p_target_member_id = auth.uid()
      or public.has_permission('members.view_health_data')
    when p_category = 'emergencia' then
      p_target_member_id = auth.uid()
      or public.has_permission('members.view_emergency_contacts')
    else false
  end;
  if not coalesce(v_allowed, false) then
    raise exception 'Sem permissão para este acesso a dado sensível.';
  end if;
  insert into public.sensitive_data_access_logs
    (actor_id, target_member_id, category, action, purpose)
  values (auth.uid(), p_target_member_id, p_category, p_action, p_purpose)
  returning * into v_row;
  return v_row;
end;
$$;

revoke execute on function public.log_sensitive_access(uuid, text, text, text) from anon;
grant execute on function public.log_sensitive_access(uuid, text, text, text) to authenticated;
revoke execute on function public.is_valid_cpf(text) from anon;

-- ---------------------------------------------------------------------------
-- 7. RLS por categoria. Sessão nula negada explicitamente em toda política.
-- ---------------------------------------------------------------------------
alter table public.member_personal_data enable row level security;
alter table public.member_health_data enable row level security;
alter table public.member_emergency_contacts enable row level security;
alter table public.member_history enable row level security;
alter table public.sensitive_data_access_logs enable row level security;
alter table public.member_data_requests enable row level security;

-- Dados pessoais: própria pessoa ou permissão da categoria.
drop policy if exists member_personal_select on public.member_personal_data;
create policy member_personal_select on public.member_personal_data
  for select to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.view_personal_data')));
drop policy if exists member_personal_insert on public.member_personal_data;
create policy member_personal_insert on public.member_personal_data
  for insert to authenticated
  with check (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.edit_personal_data')));
drop policy if exists member_personal_update on public.member_personal_data;
create policy member_personal_update on public.member_personal_data
  for update to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.edit_personal_data')))
  with check (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.edit_personal_data')));
drop policy if exists member_personal_delete on public.member_personal_data;
create policy member_personal_delete on public.member_personal_data
  for delete to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.edit_personal_data')));

-- Saúde: idem, com as permissões de saúde (admin NÃO tem).
drop policy if exists member_health_select on public.member_health_data;
create policy member_health_select on public.member_health_data
  for select to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.view_health_data')));
drop policy if exists member_health_insert on public.member_health_data;
create policy member_health_insert on public.member_health_data
  for insert to authenticated
  with check (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.edit_health_data')));
drop policy if exists member_health_update on public.member_health_data;
create policy member_health_update on public.member_health_data
  for update to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.edit_health_data')))
  with check (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.edit_health_data')));
drop policy if exists member_health_delete on public.member_health_data;
create policy member_health_delete on public.member_health_data
  for delete to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.edit_health_data')));

-- Emergência: idem, com as permissões de emergência.
drop policy if exists member_emergency_select on public.member_emergency_contacts;
create policy member_emergency_select on public.member_emergency_contacts
  for select to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.view_emergency_contacts')));
drop policy if exists member_emergency_insert on public.member_emergency_contacts;
create policy member_emergency_insert on public.member_emergency_contacts
  for insert to authenticated
  with check (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.edit_emergency_contacts')));
drop policy if exists member_emergency_update on public.member_emergency_contacts;
create policy member_emergency_update on public.member_emergency_contacts
  for update to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.edit_emergency_contacts')))
  with check (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.edit_emergency_contacts')));
drop policy if exists member_emergency_delete on public.member_emergency_contacts;
create policy member_emergency_delete on public.member_emergency_contacts
  for delete to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.edit_emergency_contacts')));

-- Histórico institucional: diretório ou própria pessoa. Sem escrita direta
-- do cliente (só triggers) — nenhuma policy de insert/update/delete.
drop policy if exists member_history_select on public.member_history;
create policy member_history_select on public.member_history
  for select to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.view_directory')));

-- Logs: supervisão (view_access_logs), o ator ou a pessoa alvo. Escrita só
-- por RPC/trigger — nenhuma policy de insert do cliente.
drop policy if exists sensitive_logs_select on public.sensitive_data_access_logs;
create policy sensitive_logs_select on public.sensitive_data_access_logs
  for select to authenticated
  using (auth.uid() is not null and (
    actor_id = auth.uid()
    or target_member_id = auth.uid()
    or public.has_permission('members.view_access_logs')));

-- Solicitações: própria pessoa, solicitante ou quem gerencia membros.
drop policy if exists member_requests_select on public.member_data_requests;
create policy member_requests_select on public.member_data_requests
  for select to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid() or requested_by = auth.uid()
    or public.has_permission('members.manage')));
drop policy if exists member_requests_insert on public.member_data_requests;
create policy member_requests_insert on public.member_data_requests
  for insert to authenticated
  with check (auth.uid() is not null and requested_by = auth.uid() and (
    member_id = auth.uid()
    or public.has_permission('members.manage')));
drop policy if exists member_requests_update on public.member_data_requests;
create policy member_requests_update on public.member_data_requests
  for update to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.manage')))
  with check (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.manage')));

-- ---------------------------------------------------------------------------
-- 8. Completude derivada para o diretório: SÓ percentual/status/categorias
--    genéricas — nunca o conteúdo sensível. A view roda como dona (ignora a
--    RLS das categorias de propósito, para o percentual ser correto para
--    quem não acessa a categoria) e por isso filtra o chamador aqui dentro:
--    membro ativo com view_directory ou a própria pessoa; sessão nula não
--    recebe linha alguma. "Prefiro não informar"/"não sei" contam como
--    respondido. Espelho de computeCompleteness (lib/members.ts).
-- ---------------------------------------------------------------------------
create or replace view public.member_directory_completeness as
with base as (
  select
    p.id as member_id,
    p.status,
    p.created_at,
    (p.display_name is not null and length(trim(p.display_name)) > 0) as has_display,
    (pd.phone is not null) as has_phone,
    (pd.contact_email is not null) as has_contact_email,
    (pd.cpf is not null) as has_cpf,
    (pd.rg is not null) as has_rg,
    (hd.blood_type is not null) as has_blood,
    (hd.allergy_status is not null) as has_allergy,
    exists (
      select 1 from public.member_emergency_contacts ec
       where ec.member_id = p.id) as has_emergency,
    exists (
      select 1 from public.user_roles ur where ur.user_id = p.id) as has_role,
    exists (
      select 1 from public.subsystem_members sm where sm.user_id = p.id)
      as has_subsystem,
    (p.entry_date is not null or p.entry_season_id is not null
      or p.entry_year is not null) as has_entry,
    greatest(
      coalesce(pd.updated_at, '-infinity'::timestamptz),
      coalesce(hd.updated_at, '-infinity'::timestamptz),
      coalesce(p.updated_at, '-infinity'::timestamptz)) as last_updated_at
  from public.profiles p
  left join public.member_personal_data pd on pd.member_id = p.id
  left join public.member_health_data hd on hd.member_id = p.id
),
scored as (
  select
    *,
    (has_display::int + has_phone::int + has_contact_email::int
      + has_cpf::int + has_rg::int + has_blood::int + has_allergy::int
      + has_emergency::int + has_role::int + has_subsystem::int
      + has_entry::int) as done_count
  from base
)
select
  member_id as id,
  member_id,
  round(done_count * 100.0 / 11)::int as percent,
  case
    when status = 'pendente' then 'aguardando'
    when done_count = 11
      and last_updated_at >= now() - interval '365 days' then 'completo'
    when last_updated_at < now() - interval '365 days'
      and round(done_count * 100.0 / 11) >= 60 then 'atualizacao_necessaria'
    else 'parcial'
  end as status,
  array_remove(array[
    case when not has_display then 'identificação' end,
    case when not (has_phone and has_contact_email) then 'contato' end,
    case when not (has_cpf and has_rg) then 'documentos' end,
    case when not (has_blood and has_allergy) then 'dados complementares' end,
    case when not has_emergency then 'contato de emergência' end,
    case when not (has_role and has_subsystem and has_entry)
      then 'dados da equipe' end
  ], null) as missing_categories,
  nullif(last_updated_at, '-infinity'::timestamptz) as last_updated_at,
  created_at
from scored
where auth.uid() is not null
  and (member_id = auth.uid()
    or public.has_permission('members.view_directory'));

revoke all on public.member_directory_completeness from anon;
grant select on public.member_directory_completeness to authenticated;

comment on table public.member_health_data is
  'Saúde autodeclarada (não validada clinicamente). RLS: própria pessoa ou '
  'members.view/edit_health_data (Capitania/Orientador). Admin geral NÃO '
  'acessa por ser administrador. LGPD: retenção/base legal a definir antes '
  'de dado real.';
comment on table public.sensitive_data_access_logs is
  'Auditoria de acesso sensível: categoria/ação/finalidade, nunca o valor.';

-- ===== 0013_cali.sql =====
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
-- ===== 0014_grants.sql =====
-- Grants da API (PostgREST): sem eles, authenticated recebe 403 em tudo,
-- mesmo com RLS correta. RLS continua decidindo linha a linha.
grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
alter default privileges in schema public
  grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public
  grant all on tables to service_role;

-- ===== 0015_cadastros_pendentes.sql =====
-- 0015: perfil de membro só surge após aprovação na Administração.
-- Cadastro novo (público ou convite aceito) entra em pending_registrations,
-- sem perfil, sem cargo e sem acesso. A aprovação (RPC approve_registration,
-- exige members.manage) cria o perfil ativo já com cargo e subsistema.

create table if not exists public.pending_registrations (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  created_at timestamptz not null default now()
);

-- Novo usuário de autenticação vira cadastro pendente, não perfil.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.pending_registrations (id, full_name, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce(new.email, '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- Migra perfis pendentes já existentes para a fila e apaga os perfis.
insert into public.pending_registrations (id, full_name, email, created_at)
select id, full_name, email, created_at
from public.profiles
where status = 'pendente'
on conflict (id) do nothing;

delete from public.user_roles
where user_id in (select id from public.profiles where status = 'pendente');
delete from public.subsystem_members
where user_id in (select id from public.profiles where status = 'pendente');
delete from public.profiles where status = 'pendente';

-- RLS: a própria pessoa vê o seu cadastro pendente; quem gerencia membros
-- vê a fila. Sem insert/update/delete direto para authenticated — escrita
-- só pelo trigger de cadastro e pelas RPCs de aprovação/recusa.
alter table public.pending_registrations enable row level security;

drop policy if exists pending_registrations_select on public.pending_registrations;
create policy pending_registrations_select on public.pending_registrations
  for select to authenticated
  using (id = auth.uid() or public.has_permission('members.manage'));

grant select on public.pending_registrations to authenticated;
grant all on public.pending_registrations to service_role;

-- Aprovação: cria o perfil ativo com cargo (e subsistema principal, se
-- informado) e tira da fila, tudo numa transação.
create or replace function public.approve_registration(
  p_user_id uuid,
  p_role_slug text,
  p_subsystem_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pending public.pending_registrations%rowtype;
  v_role_id uuid;
begin
  if not public.has_permission('members.manage') then
    raise exception 'Sem permissão para aprovar cadastros.';
  end if;

  select * into v_pending
  from public.pending_registrations
  where id = p_user_id;
  if not found then
    raise exception 'Cadastro pendente não encontrado.';
  end if;

  select id into v_role_id from public.roles where slug = p_role_slug;
  if v_role_id is null then
    raise exception 'Cargo inválido: %', p_role_slug;
  end if;

  if p_subsystem_id is not null
     and not exists (select 1 from public.subsystems where id = p_subsystem_id) then
    raise exception 'Subsistema inválido.';
  end if;

  insert into public.profiles (id, full_name, email, status, primary_subsystem_id)
  values (v_pending.id, v_pending.full_name, v_pending.email, 'ativo', p_subsystem_id)
  on conflict (id) do update
    set status = 'ativo',
        primary_subsystem_id = coalesce(excluded.primary_subsystem_id, public.profiles.primary_subsystem_id);

  insert into public.user_roles (user_id, role_id, granted_by)
  values (p_user_id, v_role_id, auth.uid())
  on conflict do nothing;

  if p_subsystem_id is not null then
    insert into public.subsystem_members (user_id, subsystem_id, is_primary)
    values (p_user_id, p_subsystem_id, true)
    on conflict (user_id, subsystem_id) do update set is_primary = true;
  end if;

  delete from public.pending_registrations where id = p_user_id;
end;
$$;

grant execute on function public.approve_registration(uuid, text, uuid) to authenticated;

-- Recusa: tira da fila sem criar perfil. A conta de autenticação continua
-- existindo; se a pessoa tentar entrar, volta para a tela de espera sem
-- cadastro — para barrar de vez, apague o usuário em Authentication.
create or replace function public.reject_registration(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_permission('members.manage') then
    raise exception 'Sem permissão para recusar cadastros.';
  end if;
  delete from public.pending_registrations where id = p_user_id;
  if not found then
    raise exception 'Cadastro pendente não encontrado.';
  end if;
end;
$$;

grant execute on function public.reject_registration(uuid) to authenticated;
-- ===== 0016_historico_tarefa_array.sql =====
-- Calangoverso — 0016: corrige log_task_history (homologação 2026-12-24).
-- text[] || 'texto' era interpretado como literal de array e quebrava
-- qualquer edição de tarefa ("malformed array literal"). array_append resolve.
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
-- ===== 0017_cad_link_drive.sql =====
-- Calangoverso — 0017: Modelo CAD otimizado + arquivo completo no Drive
-- (2026-12-24). O GLB real passa de 100 MB e o Storage Free recusa >50 MB:
-- o site otimiza/simplifica o GLB no navegador e sobe a prévia leve;
-- o arquivo completo fica no Google Drive, com o link guardado aqui.
--
-- Colunas novas em cad_models (aditivas, nada destrutivo):
--   external_url        link https do arquivo completo (Drive/Docs)
--   original_size_bytes tamanho do arquivo original antes da otimização
-- size_bytes continua sendo o tamanho do arquivo NO STORAGE (otimizado).
-- O guard passa a tratar as duas como metadados de origem imutáveis.

alter table public.cad_models
  add column if not exists external_url text
    check (external_url is null or external_url ~ '^https://(drive|docs)\.google\.com/'),
  add column if not exists original_size_bytes bigint
    check (original_size_bytes is null or original_size_bytes > 0);

create or replace function public.guard_cad_model()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.is_current then
      raise exception 'Modelo novo nasce como versão; use set_current_cad_model para torná-lo atual.';
    end if;
    return new;
  end if;
  if new.is_current is distinct from old.is_current
     and coalesce(current_setting('app.cad_rpc', true), '') <> 'on' then
    raise exception 'Trocar o modelo atual só pela RPC set_current_cad_model (transacional).';
  end if;
  if new.storage_path is distinct from old.storage_path
     or new.bucket is distinct from old.bucket
     or new.uploaded_by is distinct from old.uploaded_by
     or new.original_filename is distinct from old.original_filename
     or new.format is distinct from old.format
     or new.size_bytes is distinct from old.size_bytes
     or new.external_url is distinct from old.external_url
     or new.original_size_bytes is distinct from old.original_size_bytes then
    raise exception 'Metadados de origem do arquivo CAD são imutáveis; envie uma nova versão.';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- ===== 0018_seguranca_rls.sql =====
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

-- ===== 0019_cad_unidade.sql =====
-- Calangoverso — 0019: unidade original do Modelo CAD (2026-12-24).
-- STL/OBJ não declaram unidade e exportadores de GLB variam: a unidade é
-- DECLARADA por quem envia (mm/cm/m/polegadas) ou fica 'desconhecida', e
-- medida com unidade desconhecida nunca é apresentada como dimensão
-- física confiável na tela. A escala original do arquivo é preservada
-- (a normalização visual do viewer não altera número nenhum).
--
-- Coluna nova em cad_models (aditiva, nada destrutivo):
--   unit  unidade original declarada do arquivo; editável depois por quem
--         tem engineering.manage (a policy cad_models_update da 0008 já
--         cobre; o guard_cad_model NÃO lista unit entre os metadados de
--         origem imutáveis de propósito — corrigir a unidade declarada
--         não exige reenviar o arquivo). Versões antigas nascem
--         'desconhecida' até alguém declarar a unidade delas.
-- Sem permissão nova: ver = engineering.view, declarar/corrigir =
-- engineering.manage, como o restante do Modelo CAD.

alter table public.cad_models
  add column if not exists unit text not null default 'desconhecida'
    check (unit in ('mm', 'cm', 'm', 'in', 'desconhecida'));

comment on column public.cad_models.unit is
  'Unidade original declarada do arquivo CAD (mm/cm/m/in/desconhecida). '
  'Editável por engineering.manage; desconhecida = medida sem unidade '
  'confiável, nunca apresentada como dimensão física.';

-- ===== 0020_integracao_operacional.sql =====
-- Calangoverso — 0020: integração operacional (P2 Fase 6, 2026-12-24).
-- Fluxo: atividade (tasks) → necessidade de material → estoque/reserva ou
-- compra → aprovação → financeiro (previsto) → compra (realizado) →
-- recebimento parcial → entrada no estoque + reserva automática →
-- retirada da reserva → revisão de desbloqueio (humana, nunca automática).
--
-- Reaproveita as tabelas existentes (tasks, inventory_items,
-- inventory_transactions, purchase_requests, financial_transactions) e só
-- adiciona o que faltava para ligar o fluxo:
--   material_needs          necessidade de material de uma atividade
--   inventory_reservations  reserva REAL de estoque (a transação legada
--                           type='reserva' da 0004 era só intenção, sem
--                           vínculo nem saldo reservado; ela NÃO entra no
--                           cálculo de reservado)
--   purchase_receipts       recebimentos (parciais) de uma compra
--   operational_events      histórico quem/quando de cada passo do fluxo
--   operational_idempotency_keys  chave de idempotência das RPCs críticas
-- Colunas de ligação nas tabelas existentes (todas nullable/aditivas).
--
-- Saldos DERIVADOS (view inventory_stock_balances + lib/integracao-
-- operacional.ts, mesmas fórmulas): físico = inventory_items.quantity;
-- reservado = Σ(quantity − consumed_quantity) das reservas ativas;
-- disponível = físico − reservado. A RPC inventory_move é substituída
-- (mesma assinatura) para retirada/ajuste nunca furarem o reservado —
-- sem isso, "disponível" seria ficção.
--
-- Escrita SOMENTE pelas RPCs op_* (security definer, permissão conferida
-- dentro, lock de linha, idempotência por chave): as tabelas novas não têm
-- policy de insert/update/delete. Compra ligada a necessidade também só
-- muda de status pela RPC (trigger guard), para aprovação não pular o
-- lançamento financeiro nem recebimento pular a entrada no estoque.
-- Sem permissão nova: necessidade = tasks.manage/responsável da tarefa;
-- reserva/retirada/recebimento = inventory.move; pedir compra =
-- purchases.request; aprovar/comprar = purchases.approve. O lançamento
-- financeiro previsto nasce dentro da RPC de aprovação (quem aprova pode
-- não ter finance.manage; LER o financeiro continua exigindo
-- finance.view) e vira realizado ao marcar comprada pelo valor real
-- informado (ou o estimado, editável depois por finance.manage).

-- ---------------------------------------------------------------------------
-- 1. Necessidade de material da atividade
-- ---------------------------------------------------------------------------
create table if not exists public.material_needs (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  notes text,
  inventory_item_id uuid references public.inventory_items (id) on delete set null,
  subsystem_id uuid references public.subsystems (id) on delete set null,
  quantity_needed numeric not null check (quantity_needed > 0),
  unit text not null default 'un',
  status text not null default 'aberta'
    check (status in ('aberta', 'aguardando_compra', 'atendida', 'cancelada')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists material_needs_task_idx
  on public.material_needs (task_id, status);
create index if not exists material_needs_item_idx
  on public.material_needs (inventory_item_id) where inventory_item_id is not null;

-- ---------------------------------------------------------------------------
-- 2. Reserva real de estoque para uma necessidade
-- ---------------------------------------------------------------------------
create table if not exists public.inventory_reservations (
  id uuid primary key default gen_random_uuid(),
  material_need_id uuid not null
    references public.material_needs (id) on delete cascade,
  item_id uuid not null
    references public.inventory_items (id) on delete restrict,
  quantity numeric not null check (quantity > 0),
  consumed_quantity numeric not null default 0
    check (consumed_quantity >= 0 and consumed_quantity <= quantity),
  status text not null default 'ativa'
    check (status in ('ativa', 'consumida', 'liberada')),
  reserved_by uuid references public.profiles (id) on delete set null,
  released_by uuid references public.profiles (id) on delete set null,
  released_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists inventory_reservations_item_idx
  on public.inventory_reservations (item_id, status);
create index if not exists inventory_reservations_need_idx
  on public.inventory_reservations (material_need_id, status);

-- ---------------------------------------------------------------------------
-- 3. Recebimentos de compra (parciais) e histórico do fluxo
-- ---------------------------------------------------------------------------
create table if not exists public.purchase_receipts (
  id uuid primary key default gen_random_uuid(),
  purchase_request_id uuid not null
    references public.purchase_requests (id) on delete restrict,
  material_need_id uuid references public.material_needs (id) on delete set null,
  item_id uuid not null
    references public.inventory_items (id) on delete restrict,
  quantity_received numeric not null check (quantity_received > 0),
  unit_cost numeric check (unit_cost is null or unit_cost >= 0),
  inventory_transaction_id uuid
    references public.inventory_transactions (id) on delete set null,
  received_by uuid references public.profiles (id) on delete set null,
  notes text,
  idempotency_key text not null unique,
  created_at timestamptz not null default now()
);
create index if not exists purchase_receipts_purchase_idx
  on public.purchase_receipts (purchase_request_id, created_at);
create index if not exists purchase_receipts_need_idx
  on public.purchase_receipts (material_need_id) where material_need_id is not null;

create table if not exists public.operational_events (
  id uuid primary key default gen_random_uuid(),
  material_need_id uuid references public.material_needs (id) on delete set null,
  purchase_request_id uuid
    references public.purchase_requests (id) on delete set null,
  item_id uuid references public.inventory_items (id) on delete set null,
  task_id uuid references public.tasks (id) on delete set null,
  event_type text not null,
  detail text not null,
  actor_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists operational_events_need_idx
  on public.operational_events (material_need_id, created_at desc);
create index if not exists operational_events_task_idx
  on public.operational_events (task_id, created_at desc);

-- Idempotência: uma chave = uma intenção. Retry com a mesma chave (mesma
-- operação e mesmo ator) devolve o resultado original sem reaplicar
-- efeito; chave reusada para outra operação/ator é erro explícito.
create table if not exists public.operational_idempotency_keys (
  key text primary key check (length(key) between 8 and 128),
  operation text not null,
  actor_id uuid not null,
  result jsonb,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 4. Colunas de ligação nas tabelas existentes (aditivas, nullable)
-- ---------------------------------------------------------------------------
alter table public.purchase_requests
  add column if not exists task_id uuid
    references public.tasks (id) on delete set null;
alter table public.purchase_requests
  add column if not exists material_need_id uuid
    references public.material_needs (id) on delete set null;
alter table public.purchase_requests
  add column if not exists inventory_item_id uuid
    references public.inventory_items (id) on delete set null;
alter table public.purchase_requests
  add column if not exists quantity_requested numeric
    check (quantity_requested is null or quantity_requested > 0);
alter table public.purchase_requests
  add column if not exists unit text;
alter table public.purchase_requests
  add column if not exists approved_at timestamptz;
alter table public.purchase_requests
  add column if not exists purchased_at timestamptz;
create index if not exists purchase_requests_need_idx
  on public.purchase_requests (material_need_id)
  where material_need_id is not null;
create index if not exists purchase_requests_task_idx
  on public.purchase_requests (task_id) where task_id is not null;

alter table public.material_needs
  add column if not exists purchase_request_id uuid
    references public.purchase_requests (id) on delete set null;

alter table public.financial_transactions
  add column if not exists purchase_request_id uuid
    references public.purchase_requests (id) on delete set null;
-- Um lançamento financeiro vivo por compra: aprovar duas vezes (ou retry)
-- nunca duplica o previsto.
create unique index if not exists financial_one_per_purchase_idx
  on public.financial_transactions (purchase_request_id)
  where purchase_request_id is not null and status <> 'cancelado';

alter table public.inventory_transactions
  add column if not exists material_need_id uuid
    references public.material_needs (id) on delete set null;
create index if not exists inventory_tx_need_idx
  on public.inventory_transactions (material_need_id)
  where material_need_id is not null;

-- ---------------------------------------------------------------------------
-- 5. Saldos derivados (físico / reservado / disponível)
-- ---------------------------------------------------------------------------
create or replace view public.inventory_stock_balances
with (security_invoker = true) as
select
  i.id as item_id,
  i.quantity as physical_quantity,
  coalesce(r.reserved_quantity, 0) as reserved_quantity,
  i.quantity - coalesce(r.reserved_quantity, 0) as available_quantity
from public.inventory_items i
left join (
  select item_id, sum(quantity - consumed_quantity) as reserved_quantity
  from public.inventory_reservations
  where status = 'ativa'
  group by item_id
) r on r.item_id = i.id;

grant select on public.inventory_stock_balances to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Helpers internos (sem execute para o cliente)
-- ---------------------------------------------------------------------------
create or replace function public.op_claim_idempotency(
  p_key text, p_operation text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_claimed text;
  v_row public.operational_idempotency_keys%rowtype;
begin
  if p_key is null or length(trim(p_key)) < 8 or length(p_key) > 128 then
    raise exception 'Chave de idempotência inválida.';
  end if;
  insert into public.operational_idempotency_keys (key, operation, actor_id)
  values (p_key, p_operation, auth.uid())
  on conflict (key) do nothing
  returning key into v_claimed;
  if v_claimed is not null then
    return null; -- intenção nova: quem chamou executa e grava o resultado
  end if;
  -- Replay (ou corrida com a mesma chave): espera a transação original
  -- terminar e devolve o resultado dela, sem reaplicar efeito.
  select * into v_row from public.operational_idempotency_keys
   where key = p_key for update;
  if v_row.operation <> p_operation or v_row.actor_id <> auth.uid() then
    raise exception 'Chave de idempotência já usada para outra operação.';
  end if;
  if v_row.result is null then
    raise exception 'Operação com esta chave ainda está em andamento; tente de novo.';
  end if;
  return v_row.result || jsonb_build_object('replayed', true);
end;
$$;

create or replace function public.op_store_idempotency(
  p_key text, p_result jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.operational_idempotency_keys
     set result = p_result
   where key = p_key;
  return p_result || jsonb_build_object('replayed', false);
end;
$$;

create or replace function public.op_log_event(
  p_need_id uuid, p_purchase_id uuid, p_item_id uuid, p_task_id uuid,
  p_event_type text, p_detail text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.operational_events
    (material_need_id, purchase_request_id, item_id, task_id,
     event_type, detail, actor_id)
  values (p_need_id, p_purchase_id, p_item_id, p_task_id,
          p_event_type, p_detail, auth.uid());
end;
$$;

-- Progresso derivado da necessidade (mesmas fórmulas de
-- lib/integracao-operacional.ts): atendido / reservado ativo / em compra.
create or replace function public.op_need_progress(p_need_id uuid)
returns table (fulfilled numeric, reserved_active numeric, on_order numeric)
language sql
stable
security definer
set search_path = public
as $$
  select
    coalesce((select sum(consumed_quantity)
                from public.inventory_reservations
               where material_need_id = p_need_id), 0),
    coalesce((select sum(quantity - consumed_quantity)
                from public.inventory_reservations
               where material_need_id = p_need_id and status = 'ativa'), 0),
    coalesce((select sum(quantity_requested)
                from public.purchase_requests
               where material_need_id = p_need_id
                 and status in ('solicitada', 'em_cotacao', 'aprovada', 'comprada')), 0);
$$;

create or replace function public.op_refresh_need_status(p_need_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_need public.material_needs%rowtype;
  v_progress record;
  v_status text;
begin
  select * into v_need from public.material_needs where id = p_need_id;
  if not found or v_need.status = 'cancelada' then
    return v_need.status;
  end if;
  select * into v_progress from public.op_need_progress(p_need_id);
  v_status := case
    when v_progress.fulfilled >= v_need.quantity_needed then 'atendida'
    when exists (select 1 from public.purchase_requests
                  where material_need_id = p_need_id
                    and status in ('solicitada', 'em_cotacao', 'aprovada', 'comprada'))
      then 'aguardando_compra'
    else 'aberta'
  end;
  update public.material_needs
     set status = v_status, updated_at = now()
   where id = p_need_id;
  return v_status;
end;
$$;

-- Revisão de desbloqueio: cruza necessidades + dependências da tarefa.
-- NÃO muda status de tarefa nenhuma: liberar é decisão de pessoa.
create or replace function public.op_unlock_review(p_task_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_needs_total integer;
  v_needs_fulfilled integer;
  v_pending_deps integer;
begin
  select count(*) into v_needs_total
    from public.material_needs
   where task_id = p_task_id and status <> 'cancelada';
  select count(*) into v_needs_fulfilled
    from public.material_needs n
   where n.task_id = p_task_id and n.status = 'atendida';
  select count(*) into v_pending_deps
    from public.tasks t
    cross join lateral unnest(coalesce(t.depends_on_ids, '{}')) as dep_id
    left join public.tasks dep on dep.id = dep_id
   where t.id = p_task_id
     and (dep.id is null or dep.status <> 'concluido');
  return jsonb_build_object(
    'task_id', p_task_id,
    'needs_total', v_needs_total,
    'needs_fulfilled', v_needs_fulfilled,
    'pending_dependencies', v_pending_deps,
    'ready_for_review', v_needs_total > 0
      and v_needs_fulfilled = v_needs_total
      and v_pending_deps = 0
  );
end;
$$;

revoke execute on function public.op_claim_idempotency(text, text)
  from anon, authenticated, public;
revoke execute on function public.op_store_idempotency(text, jsonb)
  from anon, authenticated, public;
revoke execute on function public.op_log_event(uuid, uuid, uuid, uuid, text, text)
  from anon, authenticated, public;
revoke execute on function public.op_need_progress(uuid)
  from anon, authenticated, public;
revoke execute on function public.op_refresh_need_status(uuid)
  from anon, authenticated, public;
revoke execute on function public.op_unlock_review(uuid)
  from anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- 7. inventory_move reforçada: retirada/ajuste respeitam o reservado
--    (mesma assinatura e regras da 0004; só soma a trava do reservado)
-- ---------------------------------------------------------------------------
create or replace function public.inventory_move(
  p_item_id uuid,
  p_type text,
  p_quantity numeric,
  p_reason text default null
)
returns public.inventory_transactions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item public.inventory_items%rowtype;
  v_balance numeric;
  v_reserved numeric;
  v_tx public.inventory_transactions%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Sessão necessária.';
  end if;
  if p_type = 'ajuste' then
    if not public.has_permission('inventory.adjust') then
      raise exception 'Sem permissão para ajuste de estoque.';
    end if;
    if p_quantity < 0 then
      raise exception 'Ajuste não pode deixar saldo negativo.';
    end if;
  else
    if not public.has_permission('inventory.move') then
      raise exception 'Sem permissão para movimentar estoque.';
    end if;
    if p_quantity <= 0 then
      raise exception 'Quantidade deve ser maior que zero.';
    end if;
  end if;

  select * into v_item from public.inventory_items where id = p_item_id for update;
  if not found then
    raise exception 'Item não encontrado.';
  end if;

  v_balance := case p_type
    when 'entrada' then v_item.quantity + p_quantity
    when 'devolucao' then v_item.quantity + p_quantity
    when 'retirada' then v_item.quantity - p_quantity
    when 'ajuste' then p_quantity
    when 'reserva' then v_item.quantity -- legado: intenção, não reserva real
    else null
  end;
  if v_balance is null then
    raise exception 'Tipo de movimentação inválido: %', p_type;
  end if;
  if v_balance < 0 then
    raise exception 'Saldo insuficiente: há % % em estoque. O estoque nunca fica negativo.',
      v_item.quantity, v_item.unit;
  end if;
  -- 0020: o físico nunca cai abaixo do reservado para necessidades —
  -- retirar material reservado é consumir a reserva (op_consume_reservation).
  select coalesce(sum(quantity - consumed_quantity), 0) into v_reserved
    from public.inventory_reservations
   where item_id = p_item_id and status = 'ativa';
  if v_balance < v_reserved then
    raise exception 'Saldo reservado: % % estão reservados para atividades (físico %, disponível %). Retire pela reserva da necessidade ou libere a reserva.',
      v_reserved, v_item.unit, v_item.quantity, v_item.quantity - v_reserved;
  end if;

  perform set_config('app.inventory_rpc', 'on', true);
  update public.inventory_items
     set quantity = v_balance, updated_at = now()
   where id = p_item_id;

  insert into public.inventory_transactions
    (item_id, type, quantity, balance_after, reason, performed_by)
  values
    (p_item_id, p_type, p_quantity, v_balance, p_reason, auth.uid())
  returning * into v_tx;

  return v_tx;
end;
$$;

revoke execute on function public.inventory_move(uuid, text, numeric, text) from anon;
grant execute on function public.inventory_move(uuid, text, numeric, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 8. Guards: compra ligada / lançamento ligado só nascem e mudam pela RPC
-- ---------------------------------------------------------------------------
create or replace function public.guard_linked_purchase()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(current_setting('app.op_rpc', true), '') = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' and new.material_need_id is not null then
    raise exception 'Compra ligada a necessidade nasce pelo fluxo operacional (op_request_purchase_for_need).';
  end if;
  if tg_op = 'UPDATE' and old.material_need_id is not null
     and new.status is distinct from old.status then
    raise exception 'Compra ligada a necessidade muda de status pelo fluxo operacional (aprovação gera o financeiro; recebimento dá entrada no estoque).';
  end if;
  if tg_op = 'UPDATE'
     and new.material_need_id is distinct from old.material_need_id then
    raise exception 'Vínculo compra/necessidade só muda pelo fluxo operacional.';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_linked_purchase on public.purchase_requests;
create trigger guard_linked_purchase
  before insert or update on public.purchase_requests
  for each row execute function public.guard_linked_purchase();

create or replace function public.guard_linked_financial()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(current_setting('app.op_rpc', true), '') = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' and new.purchase_request_id is not null then
    raise exception 'Lançamento ligado a compra nasce na aprovação (op_decide_purchase).';
  end if;
  if tg_op = 'UPDATE'
     and new.purchase_request_id is distinct from old.purchase_request_id then
    raise exception 'Vínculo financeiro/compra só muda pelo fluxo operacional.';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_linked_financial on public.financial_transactions;
create trigger guard_linked_financial
  before insert or update on public.financial_transactions
  for each row execute function public.guard_linked_financial();

revoke execute on function public.guard_linked_purchase()
  from anon, authenticated, public;
revoke execute on function public.guard_linked_financial()
  from anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- 9. RPCs do fluxo (todas idempotentes por chave, com histórico)
-- ---------------------------------------------------------------------------

-- 9.1 Atividade → necessidade de material
create or replace function public.op_create_material_need(
  p_task_id uuid,
  p_title text,
  p_inventory_item_id uuid,
  p_quantity numeric,
  p_unit text,
  p_notes text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_replay jsonb;
  v_task public.tasks%rowtype;
  v_item_name text;
  v_item_unit text;
  v_need public.material_needs%rowtype;
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'Sessão de membro ativo necessária.';
  end if;
  v_replay := public.op_claim_idempotency(p_idempotency_key, 'op_create_material_need');
  if v_replay is not null then return v_replay; end if;

  select * into v_task from public.tasks where id = p_task_id;
  if not found then raise exception 'Atividade não encontrada.'; end if;
  if not (public.has_permission('tasks.manage')
          or auth.uid() = any (v_task.assignee_ids)
          or v_task.created_by = auth.uid()) then
    raise exception 'Sem permissão para registrar necessidade nesta atividade.';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantidade necessária deve ser maior que zero.';
  end if;
  if p_inventory_item_id is not null then
    select name, unit into v_item_name, v_item_unit
      from public.inventory_items where id = p_inventory_item_id;
    if not found then raise exception 'Item de estoque não encontrado.'; end if;
  end if;

  insert into public.material_needs
    (task_id, title, notes, inventory_item_id, subsystem_id,
     quantity_needed, unit, created_by)
  values
    (p_task_id,
     coalesce(nullif(trim(p_title), ''), v_item_name, 'Material da atividade'),
     nullif(trim(coalesce(p_notes, '')), ''),
     p_inventory_item_id, v_task.subsystem_id, p_quantity,
     coalesce(nullif(trim(coalesce(p_unit, '')), ''), v_item_unit, 'un'),
     auth.uid())
  returning * into v_need;

  perform public.op_log_event(v_need.id, null, p_inventory_item_id, p_task_id,
    'necessidade_criada',
    format('Necessidade registrada: %s %s de "%s" para a atividade.',
           p_quantity, v_need.unit, v_need.title));
  return public.op_store_idempotency(p_idempotency_key,
    jsonb_build_object('need', to_jsonb(v_need)));
end;
$$;

-- 9.2 Necessidade → reserva do estoque (disponível derivado, transacional)
create or replace function public.op_reserve_material(
  p_need_id uuid,
  p_item_id uuid,
  p_quantity numeric,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_replay jsonb;
  v_need public.material_needs%rowtype;
  v_item public.inventory_items%rowtype;
  v_progress record;
  v_reserved numeric;
  v_available numeric;
  v_shortage numeric;
  v_reservation public.inventory_reservations%rowtype;
begin
  if auth.uid() is null or not public.has_permission('inventory.move') then
    raise exception 'Sem permissão para reservar estoque (inventory.move).';
  end if;
  v_replay := public.op_claim_idempotency(p_idempotency_key, 'op_reserve_material');
  if v_replay is not null then return v_replay; end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantidade a reservar deve ser maior que zero.';
  end if;

  select * into v_need from public.material_needs where id = p_need_id for update;
  if not found then raise exception 'Necessidade não encontrada.'; end if;
  if v_need.status in ('cancelada', 'atendida') then
    raise exception 'Necessidade % não aceita reserva.', v_need.status;
  end if;
  select * into v_item from public.inventory_items where id = p_item_id for update;
  if not found then raise exception 'Item de estoque não encontrado.'; end if;

  select * into v_progress from public.op_need_progress(p_need_id);
  v_shortage := v_need.quantity_needed
    - v_progress.fulfilled - v_progress.reserved_active;
  if p_quantity > v_shortage then
    raise exception 'A necessidade só falta % %; reservar mais criaria sobra presa.',
      greatest(v_shortage, 0), v_need.unit;
  end if;
  select coalesce(sum(quantity - consumed_quantity), 0) into v_reserved
    from public.inventory_reservations
   where item_id = p_item_id and status = 'ativa';
  v_available := v_item.quantity - v_reserved;
  if p_quantity > v_available then
    raise exception 'Disponível insuficiente: físico % %, reservado %, disponível %.',
      v_item.quantity, v_item.unit, v_reserved, v_available;
  end if;

  insert into public.inventory_reservations
    (material_need_id, item_id, quantity, reserved_by)
  values (p_need_id, p_item_id, p_quantity, auth.uid())
  returning * into v_reservation;

  insert into public.inventory_transactions
    (item_id, type, quantity, balance_after, reason, performed_by, material_need_id)
  values (p_item_id, 'reserva', p_quantity, v_item.quantity,
          format('Reserva para a necessidade "%s"', v_need.title),
          auth.uid(), p_need_id);

  perform public.op_log_event(p_need_id, null, p_item_id, v_need.task_id,
    'reserva_criada',
    format('Reservados %s %s de "%s" (%s). Disponível após a reserva: %s.',
           p_quantity, v_item.unit, v_item.name, v_item.location,
           v_available - p_quantity));
  perform public.op_refresh_need_status(p_need_id);
  return public.op_store_idempotency(p_idempotency_key, jsonb_build_object(
    'reservation', to_jsonb(v_reservation),
    'balances', jsonb_build_object(
      'physical', v_item.quantity,
      'reserved', v_reserved + p_quantity,
      'available', v_available - p_quantity)));
end;
$$;

-- 9.3 Liberar reserva (devolve ao disponível; físico não muda)
create or replace function public.op_release_reservation(
  p_reservation_id uuid,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_replay jsonb;
  v_reservation public.inventory_reservations%rowtype;
  v_need public.material_needs%rowtype;
begin
  if auth.uid() is null or not public.has_permission('inventory.move') then
    raise exception 'Sem permissão para liberar reserva (inventory.move).';
  end if;
  v_replay := public.op_claim_idempotency(p_idempotency_key, 'op_release_reservation');
  if v_replay is not null then return v_replay; end if;

  select * into v_reservation from public.inventory_reservations
   where id = p_reservation_id for update;
  if not found then raise exception 'Reserva não encontrada.'; end if;
  if v_reservation.status <> 'ativa' then
    raise exception 'Reserva já está %; nada a liberar.', v_reservation.status;
  end if;
  update public.inventory_reservations
     set status = 'liberada', released_by = auth.uid(),
         released_at = now(), updated_at = now()
   where id = p_reservation_id
  returning * into v_reservation;

  select * into v_need from public.material_needs
   where id = v_reservation.material_need_id;
  perform public.op_log_event(v_reservation.material_need_id, null,
    v_reservation.item_id, v_need.task_id, 'reserva_liberada',
    format('Reserva liberada: %s devolvidos ao disponível.',
           v_reservation.quantity - v_reservation.consumed_quantity));
  perform public.op_refresh_need_status(v_reservation.material_need_id);
  return public.op_store_idempotency(p_idempotency_key,
    jsonb_build_object('reservation', to_jsonb(v_reservation)));
end;
$$;

-- 9.4 Retirar da reserva para a atividade (baixa o físico, atende a
--     necessidade; parcial permitido)
create or replace function public.op_consume_reservation(
  p_reservation_id uuid,
  p_quantity numeric,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_replay jsonb;
  v_reservation public.inventory_reservations%rowtype;
  v_need public.material_needs%rowtype;
  v_item public.inventory_items%rowtype;
  v_remaining numeric;
  v_balance numeric;
  v_status text;
begin
  if auth.uid() is null or not public.has_permission('inventory.move') then
    raise exception 'Sem permissão para retirar do estoque (inventory.move).';
  end if;
  v_replay := public.op_claim_idempotency(p_idempotency_key, 'op_consume_reservation');
  if v_replay is not null then return v_replay; end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantidade a retirar deve ser maior que zero.';
  end if;

  select * into v_reservation from public.inventory_reservations
   where id = p_reservation_id for update;
  if not found then raise exception 'Reserva não encontrada.'; end if;
  if v_reservation.status <> 'ativa' then
    raise exception 'Reserva está %; só reserva ativa pode ser retirada.',
      v_reservation.status;
  end if;
  v_remaining := v_reservation.quantity - v_reservation.consumed_quantity;
  if p_quantity > v_remaining then
    raise exception 'Restam % nesta reserva; retirada maior não é permitida.',
      v_remaining;
  end if;

  select * into v_need from public.material_needs
   where id = v_reservation.material_need_id for update;
  select * into v_item from public.inventory_items
   where id = v_reservation.item_id for update;
  v_balance := v_item.quantity - p_quantity;
  if v_balance < 0 then
    raise exception 'Saldo físico insuficiente para a retirada. O estoque nunca fica negativo.';
  end if;

  perform set_config('app.inventory_rpc', 'on', true);
  update public.inventory_items
     set quantity = v_balance, updated_at = now()
   where id = v_item.id;
  insert into public.inventory_transactions
    (item_id, type, quantity, balance_after, reason, performed_by, material_need_id)
  values (v_item.id, 'retirada', p_quantity, v_balance,
          format('Retirada da reserva para a necessidade "%s"', v_need.title),
          auth.uid(), v_need.id);

  update public.inventory_reservations
     set consumed_quantity = consumed_quantity + p_quantity,
         status = case when consumed_quantity + p_quantity >= quantity
                       then 'consumida' else 'ativa' end,
         updated_at = now()
   where id = p_reservation_id
  returning * into v_reservation;

  v_status := public.op_refresh_need_status(v_need.id);
  perform public.op_log_event(v_need.id, null, v_item.id, v_need.task_id,
    'reserva_consumida',
    format('Retirados %s %s de "%s" para a atividade. Necessidade: %s.',
           p_quantity, v_item.unit, v_item.name, v_status));
  return public.op_store_idempotency(p_idempotency_key, jsonb_build_object(
    'reservation', to_jsonb(v_reservation),
    'need_status', v_status,
    'unlock_review', public.op_unlock_review(v_need.task_id)));
end;
$$;

-- 9.5 Necessidade → solicitação de compra ligada (falta derivada)
create or replace function public.op_request_purchase_for_need(
  p_need_id uuid,
  p_title text,
  p_quantity numeric,
  p_estimated_value numeric,
  p_supplier_name text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_replay jsonb;
  v_need public.material_needs%rowtype;
  v_task public.tasks%rowtype;
  v_progress record;
  v_to_buy numeric;
  v_purchase public.purchase_requests%rowtype;
begin
  if auth.uid() is null or not public.has_permission('purchases.request') then
    raise exception 'Sem permissão para solicitar compra (purchases.request).';
  end if;
  v_replay := public.op_claim_idempotency(p_idempotency_key, 'op_request_purchase_for_need');
  if v_replay is not null then return v_replay; end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantidade a comprar deve ser maior que zero.';
  end if;
  if p_estimated_value is null or p_estimated_value <= 0 then
    raise exception 'Valor estimado deve ser maior que zero (ele vira o financeiro previsto na aprovação).';
  end if;

  select * into v_need from public.material_needs where id = p_need_id for update;
  if not found then raise exception 'Necessidade não encontrada.'; end if;
  if v_need.status in ('cancelada', 'atendida') then
    raise exception 'Necessidade % não aceita compra.', v_need.status;
  end if;
  select * into v_progress from public.op_need_progress(p_need_id);
  v_to_buy := v_need.quantity_needed - v_progress.fulfilled
    - v_progress.reserved_active - v_progress.on_order;
  if p_quantity > v_to_buy then
    raise exception 'Falta comprar % % (atendido %, reservado %, já em compra %).',
      greatest(v_to_buy, 0), v_need.unit, v_progress.fulfilled,
      v_progress.reserved_active, v_progress.on_order;
  end if;
  select * into v_task from public.tasks where id = v_need.task_id;

  perform set_config('app.op_rpc', 'on', true);
  insert into public.purchase_requests
    (title, description, subsystem_id, project_id, estimated_value,
     supplier_name, status, requested_by, task_id, material_need_id,
     inventory_item_id, quantity_requested, unit)
  values
    (coalesce(nullif(trim(p_title), ''), v_need.title),
     format('Compra para a necessidade da atividade "%s".', v_task.title),
     v_need.subsystem_id, v_task.project_id, p_estimated_value,
     nullif(trim(coalesce(p_supplier_name, '')), ''),
     'solicitada', auth.uid(), v_need.task_id, p_need_id,
     v_need.inventory_item_id, p_quantity, v_need.unit)
  returning * into v_purchase;

  update public.material_needs
     set purchase_request_id = v_purchase.id, updated_at = now()
   where id = p_need_id;
  perform public.op_refresh_need_status(p_need_id);
  perform public.op_log_event(p_need_id, v_purchase.id,
    v_need.inventory_item_id, v_need.task_id, 'compra_solicitada',
    format('Compra solicitada: %s %s, estimado R$ %s.',
           p_quantity, v_need.unit, p_estimated_value));
  return public.op_store_idempotency(p_idempotency_key,
    jsonb_build_object('purchase', to_jsonb(v_purchase)));
end;
$$;

-- 9.6 Aprovação → financeiro previsto (um por compra, idempotente)
create or replace function public.op_decide_purchase(
  p_purchase_id uuid,
  p_decision text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_replay jsonb;
  v_purchase public.purchase_requests%rowtype;
  v_financial public.financial_transactions%rowtype;
  v_financial_id uuid;
begin
  if auth.uid() is null or not public.has_permission('purchases.approve') then
    raise exception 'Sem permissão para aprovar compra (purchases.approve).';
  end if;
  v_replay := public.op_claim_idempotency(p_idempotency_key, 'op_decide_purchase');
  if v_replay is not null then return v_replay; end if;
  if p_decision not in ('aprovada', 'rejeitada') then
    raise exception 'Decisão inválida: % (use aprovada ou rejeitada).', p_decision;
  end if;

  select * into v_purchase from public.purchase_requests
   where id = p_purchase_id for update;
  if not found then raise exception 'Compra não encontrada.'; end if;
  if v_purchase.status not in ('solicitada', 'em_cotacao') then
    raise exception 'Compra já está %; decisão só sobre solicitada/em cotação.',
      v_purchase.status;
  end if;

  perform set_config('app.op_rpc', 'on', true);
  update public.purchase_requests
     set status = p_decision,
         approved_by = case when p_decision = 'aprovada' then auth.uid()
                            else approved_by end,
         approved_at = case when p_decision = 'aprovada' then now()
                            else approved_at end,
         updated_at = now()
   where id = p_purchase_id
  returning * into v_purchase;

  if p_decision = 'aprovada' then
    insert into public.financial_transactions
      (description, category, type, amount, status, subsystem_id,
       created_by, purchase_request_id)
    values
      (format('Compra aprovada: %s', v_purchase.title), 'Peças', 'despesa',
       v_purchase.estimated_value, 'previsto', v_purchase.subsystem_id,
       auth.uid(), p_purchase_id)
    on conflict (purchase_request_id)
      where purchase_request_id is not null and status <> 'cancelado'
      do nothing
    returning * into v_financial;
    v_financial_id := v_financial.id;
    if v_financial_id is null then
      select * into v_financial from public.financial_transactions
       where purchase_request_id = p_purchase_id and status <> 'cancelado';
      v_financial_id := v_financial.id;
    end if;
  end if;

  if v_purchase.material_need_id is not null then
    perform public.op_refresh_need_status(v_purchase.material_need_id);
  end if;
  perform public.op_log_event(v_purchase.material_need_id, p_purchase_id,
    v_purchase.inventory_item_id, v_purchase.task_id,
    case when p_decision = 'aprovada' then 'compra_aprovada'
         else 'compra_rejeitada' end,
    case when p_decision = 'aprovada'
      then format('Compra aprovada; despesa prevista de R$ %s lançada no financeiro.',
                  v_purchase.estimated_value)
      else 'Compra rejeitada; a necessidade volta a ficar aberta para nova decisão.'
    end);
  return public.op_store_idempotency(p_idempotency_key, jsonb_build_object(
    'purchase', to_jsonb(v_purchase),
    'financial', case when v_financial_id is null then null
                      else to_jsonb(v_financial) end));
end;
$$;

-- 9.7 Comprada → financeiro realizado pelo valor real (ou estimado)
create or replace function public.op_mark_purchase_bought(
  p_purchase_id uuid,
  p_actual_value numeric,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_replay jsonb;
  v_purchase public.purchase_requests%rowtype;
  v_financial public.financial_transactions%rowtype;
begin
  if auth.uid() is null or not public.has_permission('purchases.approve') then
    raise exception 'Sem permissão para marcar compra como comprada (purchases.approve).';
  end if;
  v_replay := public.op_claim_idempotency(p_idempotency_key, 'op_mark_purchase_bought');
  if v_replay is not null then return v_replay; end if;
  if p_actual_value is not null and p_actual_value < 0 then
    raise exception 'Valor real não pode ser negativo.';
  end if;

  select * into v_purchase from public.purchase_requests
   where id = p_purchase_id for update;
  if not found then raise exception 'Compra não encontrada.'; end if;
  if v_purchase.status <> 'aprovada' then
    raise exception 'Só compra aprovada pode ser marcada como comprada (atual: %).',
      v_purchase.status;
  end if;

  perform set_config('app.op_rpc', 'on', true);
  update public.purchase_requests
     set status = 'comprada', purchased_at = now(), updated_at = now()
   where id = p_purchase_id
  returning * into v_purchase;

  update public.financial_transactions
     set status = 'realizado',
         amount = coalesce(p_actual_value, amount),
         paid_at = now(), updated_at = now()
   where purchase_request_id = p_purchase_id and status = 'previsto'
  returning * into v_financial;
  if v_financial.id is null then
    -- Aprovada antes da 0020 (sem previsto ligado): nasce realizado aqui.
    insert into public.financial_transactions
      (description, category, type, amount, status, paid_at, subsystem_id,
       created_by, purchase_request_id)
    values
      (format('Compra realizada: %s', v_purchase.title), 'Peças', 'despesa',
       coalesce(p_actual_value, v_purchase.estimated_value), 'realizado',
       now(), v_purchase.subsystem_id, auth.uid(), p_purchase_id)
    on conflict (purchase_request_id)
      where purchase_request_id is not null and status <> 'cancelado'
      do nothing
    returning * into v_financial;
    if v_financial.id is null then
      select * into v_financial from public.financial_transactions
       where purchase_request_id = p_purchase_id and status <> 'cancelado';
    end if;
  end if;

  perform public.op_log_event(v_purchase.material_need_id, p_purchase_id,
    v_purchase.inventory_item_id, v_purchase.task_id, 'compra_realizada',
    format('Compra realizada; despesa de R$ %s no financeiro realizado.',
           v_financial.amount));
  return public.op_store_idempotency(p_idempotency_key, jsonb_build_object(
    'purchase', to_jsonb(v_purchase),
    'financial', to_jsonb(v_financial)));
end;
$$;

-- 9.8 Recebimento (parcial) → entrada no estoque + reserva automática
--     para a necessidade + revisão de desbloqueio no retorno
create or replace function public.op_receive_purchase(
  p_purchase_id uuid,
  p_item_id uuid,
  p_quantity numeric,
  p_unit_cost numeric,
  p_mark_complete boolean,
  p_notes text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_replay jsonb;
  v_purchase public.purchase_requests%rowtype;
  v_need public.material_needs%rowtype;
  v_has_need boolean := false;
  v_item public.inventory_items%rowtype;
  v_received_before numeric;
  v_remaining numeric;
  v_balance numeric;
  v_tx public.inventory_transactions%rowtype;
  v_receipt public.purchase_receipts%rowtype;
  v_progress record;
  v_reserve_qty numeric := 0;
  v_complete boolean;
  v_need_status text;
begin
  if auth.uid() is null or not public.has_permission('inventory.move') then
    raise exception 'Sem permissão para receber no estoque (inventory.move).';
  end if;
  v_replay := public.op_claim_idempotency(p_idempotency_key, 'op_receive_purchase');
  if v_replay is not null then return v_replay; end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantidade recebida deve ser maior que zero.';
  end if;
  if p_unit_cost is not null and p_unit_cost < 0 then
    raise exception 'Custo unitário não pode ser negativo.';
  end if;

  select * into v_purchase from public.purchase_requests
   where id = p_purchase_id for update;
  if not found then raise exception 'Compra não encontrada.'; end if;
  if v_purchase.status <> 'comprada' then
    raise exception 'Recebimento só de compra comprada (atual: %).',
      v_purchase.status;
  end if;
  select coalesce(sum(quantity_received), 0) into v_received_before
    from public.purchase_receipts
   where purchase_request_id = p_purchase_id;
  if v_purchase.quantity_requested is not null then
    v_remaining := v_purchase.quantity_requested - v_received_before;
    if p_quantity > v_remaining then
      raise exception 'Recebimento excede o restante da compra (% de %).',
        greatest(v_remaining, 0), v_purchase.quantity_requested;
    end if;
  end if;

  if v_purchase.material_need_id is not null then
    select * into v_need from public.material_needs
     where id = v_purchase.material_need_id for update;
    v_has_need := found;
  end if;
  select * into v_item from public.inventory_items where id = p_item_id for update;
  if not found then raise exception 'Item de estoque não encontrado.'; end if;

  -- Entrada no estoque (físico sobe; histórico com quem/quando).
  v_balance := v_item.quantity + p_quantity;
  perform set_config('app.inventory_rpc', 'on', true);
  update public.inventory_items
     set quantity = v_balance, updated_at = now()
   where id = p_item_id;
  insert into public.inventory_transactions
    (item_id, type, quantity, balance_after, reason, performed_by, material_need_id)
  values (p_item_id, 'entrada', p_quantity, v_balance,
          format('Recebimento da compra "%s"', v_purchase.title),
          auth.uid(), v_purchase.material_need_id)
  returning * into v_tx;

  insert into public.purchase_receipts
    (purchase_request_id, material_need_id, item_id, quantity_received,
     unit_cost, inventory_transaction_id, received_by, notes, idempotency_key)
  values (p_purchase_id, v_purchase.material_need_id, p_item_id, p_quantity,
          p_unit_cost, v_tx.id, auth.uid(),
          nullif(trim(coalesce(p_notes, '')), ''), p_idempotency_key)
  returning * into v_receipt;

  -- Reserva automática para a necessidade (até a falta): o material que
  -- chegou para a atividade não fica disponível para outra retirada.
  if v_has_need and v_need.status <> 'cancelada' then
    select * into v_progress from public.op_need_progress(v_need.id);
    v_reserve_qty := least(p_quantity, greatest(
      v_need.quantity_needed - v_progress.fulfilled
        - v_progress.reserved_active, 0));
    if v_reserve_qty > 0 then
      insert into public.inventory_reservations
        (material_need_id, item_id, quantity, reserved_by)
      values (v_need.id, p_item_id, v_reserve_qty, auth.uid());
      insert into public.inventory_transactions
        (item_id, type, quantity, balance_after, reason, performed_by,
         material_need_id)
      values (p_item_id, 'reserva', v_reserve_qty, v_balance,
              format('Reserva automática do recebimento para "%s"', v_need.title),
              auth.uid(), v_need.id);
    end if;
  end if;

  v_complete := coalesce(p_mark_complete, false)
    or (v_purchase.quantity_requested is not null
        and v_received_before + p_quantity >= v_purchase.quantity_requested);
  if v_complete then
    perform set_config('app.op_rpc', 'on', true);
    update public.purchase_requests
       set status = 'recebida', updated_at = now()
     where id = p_purchase_id
    returning * into v_purchase;
  end if;

  if v_has_need then
    v_need_status := public.op_refresh_need_status(v_need.id);
  end if;
  perform public.op_log_event(v_purchase.material_need_id, p_purchase_id,
    p_item_id, v_purchase.task_id, 'recebimento',
    format('Recebidos %s %s de "%s" → estoque %s (físico %s).%s%s',
           p_quantity, v_item.unit, v_item.name, v_item.location, v_balance,
           case when v_reserve_qty > 0
             then format(' %s reservados para a necessidade.', v_reserve_qty)
             else '' end,
           case when v_complete then ' Compra completa: recebida.'
             else ' Recebimento parcial: compra segue aberta.' end));
  return public.op_store_idempotency(p_idempotency_key, jsonb_build_object(
    'receipt', to_jsonb(v_receipt),
    'purchase', to_jsonb(v_purchase),
    'purchase_complete', v_complete,
    'received_total', v_received_before + p_quantity,
    'reserved_for_need', v_reserve_qty,
    'need_status', v_need_status,
    'unlock_review', case when v_purchase.task_id is null then null
                          else public.op_unlock_review(v_purchase.task_id) end));
end;
$$;

-- 9.9 Cancelar necessidade (libera reservas; compra aberta NÃO é
--     cancelada sozinha — decisão de quem aprova, avisada no histórico)
create or replace function public.op_cancel_material_need(
  p_need_id uuid,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_replay jsonb;
  v_need public.material_needs%rowtype;
  v_released integer;
  v_open_purchases integer;
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'Sessão de membro ativo necessária.';
  end if;
  v_replay := public.op_claim_idempotency(p_idempotency_key, 'op_cancel_material_need');
  if v_replay is not null then return v_replay; end if;

  select * into v_need from public.material_needs where id = p_need_id for update;
  if not found then raise exception 'Necessidade não encontrada.'; end if;
  if not (v_need.created_by = auth.uid()
          or public.has_permission('tasks.manage')) then
    raise exception 'Só quem registrou ou quem gerencia tarefas cancela a necessidade.';
  end if;
  if v_need.status = 'cancelada' then
    raise exception 'Necessidade já está cancelada.';
  end if;

  update public.inventory_reservations
     set status = 'liberada', released_by = auth.uid(),
         released_at = now(), updated_at = now()
   where material_need_id = p_need_id and status = 'ativa';
  get diagnostics v_released = row_count;
  select count(*) into v_open_purchases from public.purchase_requests
   where material_need_id = p_need_id
     and status in ('solicitada', 'em_cotacao', 'aprovada', 'comprada');

  update public.material_needs
     set status = 'cancelada', updated_at = now()
   where id = p_need_id
  returning * into v_need;
  perform public.op_log_event(p_need_id, null, v_need.inventory_item_id,
    v_need.task_id, 'necessidade_cancelada',
    format('Necessidade cancelada; %s reserva(s) liberada(s).%s',
           v_released,
           case when v_open_purchases > 0
             then format(' Atenção: %s compra(s) ligada(s) seguem abertas e precisam de decisão de quem aprova.',
                         v_open_purchases)
             else '' end));
  return public.op_store_idempotency(p_idempotency_key, jsonb_build_object(
    'need', to_jsonb(v_need),
    'reservations_released', v_released,
    'open_purchases', v_open_purchases));
end;
$$;

revoke execute on function public.op_create_material_need(uuid, text, uuid, numeric, text, text, text) from anon, public;
revoke execute on function public.op_reserve_material(uuid, uuid, numeric, text) from anon, public;
revoke execute on function public.op_release_reservation(uuid, text) from anon, public;
revoke execute on function public.op_consume_reservation(uuid, numeric, text) from anon, public;
revoke execute on function public.op_request_purchase_for_need(uuid, text, numeric, numeric, text, text) from anon, public;
revoke execute on function public.op_decide_purchase(uuid, text, text) from anon, public;
revoke execute on function public.op_mark_purchase_bought(uuid, numeric, text) from anon, public;
revoke execute on function public.op_receive_purchase(uuid, uuid, numeric, numeric, boolean, text, text) from anon, public;
revoke execute on function public.op_cancel_material_need(uuid, text) from anon, public;
grant execute on function public.op_create_material_need(uuid, text, uuid, numeric, text, text, text) to authenticated;
grant execute on function public.op_reserve_material(uuid, uuid, numeric, text) to authenticated;
grant execute on function public.op_release_reservation(uuid, text) to authenticated;
grant execute on function public.op_consume_reservation(uuid, numeric, text) to authenticated;
grant execute on function public.op_request_purchase_for_need(uuid, text, numeric, numeric, text, text) to authenticated;
grant execute on function public.op_decide_purchase(uuid, text, text) to authenticated;
grant execute on function public.op_mark_purchase_bought(uuid, numeric, text) to authenticated;
grant execute on function public.op_receive_purchase(uuid, uuid, numeric, numeric, boolean, text, text) to authenticated;
grant execute on function public.op_cancel_material_need(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 10. RLS: leitura por permissão existente; escrita NENHUMA direta
--     (só as RPCs security definer acima gravam)
-- ---------------------------------------------------------------------------
alter table public.material_needs enable row level security;
alter table public.inventory_reservations enable row level security;
alter table public.purchase_receipts enable row level security;
alter table public.operational_events enable row level security;
alter table public.operational_idempotency_keys enable row level security;

create policy material_needs_select on public.material_needs
  for select to authenticated
  using (public.has_permission('projects.view') or created_by = auth.uid());
create policy inventory_reservations_select on public.inventory_reservations
  for select to authenticated
  using (public.has_permission('inventory.view') or reserved_by = auth.uid());
create policy purchase_receipts_select on public.purchase_receipts
  for select to authenticated
  using (public.has_permission('purchases.view')
         or public.has_permission('inventory.view')
         or received_by = auth.uid());
create policy operational_events_select on public.operational_events
  for select to authenticated
  using (public.has_permission('projects.view') or actor_id = auth.uid());
-- operational_idempotency_keys: nenhuma policy = nenhum acesso do cliente.

revoke insert, update, delete on public.material_needs from authenticated, anon;
revoke insert, update, delete on public.inventory_reservations from authenticated, anon;
revoke insert, update, delete on public.purchase_receipts from authenticated, anon;
revoke insert, update, delete on public.operational_events from authenticated, anon;
revoke all on public.operational_idempotency_keys from authenticated, anon;
grant select on public.material_needs to authenticated;
grant select on public.inventory_reservations to authenticated;
grant select on public.purchase_receipts to authenticated;
grant select on public.operational_events to authenticated;

comment on table public.material_needs is
  'Necessidade de material de uma atividade (0020). Status mantido pelas '
  'RPCs op_* a partir do progresso derivado; escrita só por RPC.';
comment on table public.inventory_reservations is
  'Reserva real de estoque para necessidade (0020). Reservado = '
  'quantity − consumed_quantity das ativas; disponível = físico − reservado.';
comment on table public.purchase_receipts is
  'Recebimentos parciais de compra (0020), cada um com entrada no estoque '
  'e chave de idempotência única.';
comment on table public.operational_events is
  'Histórico quem/quando do fluxo operacional (0020); só RPC grava.';
comment on view public.inventory_stock_balances is
  'Saldos derivados por item: físico, reservado (reservas ativas) e '
  'disponível (físico − reservado).';

-- ===== 0021_cad_associacoes.sql =====
-- Calangoverso — 0021: associações de componente do Modelo CAD (Fase 4
-- restante do P2). Liga um componente (peça) de uma versão do modelo CAD a
-- registros que já existem na plataforma: tarefa, compra, documento, item
-- de estoque ou subsistema. Aditiva: só cria a tabela
-- public.cad_component_links, índices, RLS e trigger de auditoria.
-- Nenhuma permissão nova:
--   ver associações    = engineering.view
--   criar/remover      = engineering.manage
-- (as mesmas do Modelo CAD desde a 0008).
--
-- Identidade do componente: component_key é a chave estável derivada no
-- cliente do caminho de montagem + nome da peça no arquivo
-- (lib/cad-tree.ts, cadComponentKey), porque o arquivo CAD não traz id de
-- peça no banco. A associação pertence a UMA versão (cad_model_id): trocar
-- o modelo atual não reaponta associação por adivinhação — peça renomeada
-- numa versão nova nasce sem associação até alguém ligar de novo.
-- component_name/subsystem_slug são retrato do rótulo no momento do
-- vínculo, para a lista continuar legível mesmo sem carregar o 3D.
--
-- Integridade: exatamente UM alvo preenchido, o do link_type (check);
-- FKs com on delete cascade (apagar o registro apaga a associação, nunca
-- o contrário); unicidade por (versão, componente, tipo, alvo) — ligar o
-- mesmo registro duas vezes na mesma peça é recusado pelo banco.
-- Sem a migration, o código degrada: árvore/modos visuais funcionam e a
-- tela avisa que falta rodar esta 0021 para associar.

create table if not exists public.cad_component_links (
  id uuid primary key default gen_random_uuid(),
  cad_model_id uuid not null
    references public.cad_models (id) on delete cascade,
  component_key text not null
    check (char_length(component_key) between 1 and 500),
  component_name text not null
    check (char_length(component_name) between 1 and 300),
  subsystem_slug text
    check (subsystem_slug is null or subsystem_slug in (
      'powertrain', 'suspensao-direcao', 'freios', 'eletronica',
      'estrutura', 'ergonomia', 'gestao', 'completo'
    )),
  link_type text not null
    check (link_type in ('tarefa', 'compra', 'documento', 'estoque', 'subsistema')),
  task_id uuid references public.tasks (id) on delete cascade,
  purchase_request_id uuid
    references public.purchase_requests (id) on delete cascade,
  document_id uuid references public.documents (id) on delete cascade,
  inventory_item_id uuid
    references public.inventory_items (id) on delete cascade,
  subsystem_id uuid references public.subsystems (id) on delete cascade,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  -- Exatamente um alvo, e ele é o do tipo declarado.
  check (
    (link_type = 'tarefa' and task_id is not null
      and purchase_request_id is null and document_id is null
      and inventory_item_id is null and subsystem_id is null)
    or (link_type = 'compra' and purchase_request_id is not null
      and task_id is null and document_id is null
      and inventory_item_id is null and subsystem_id is null)
    or (link_type = 'documento' and document_id is not null
      and task_id is null and purchase_request_id is null
      and inventory_item_id is null and subsystem_id is null)
    or (link_type = 'estoque' and inventory_item_id is not null
      and task_id is null and purchase_request_id is null
      and document_id is null and subsystem_id is null)
    or (link_type = 'subsistema' and subsystem_id is not null
      and task_id is null and purchase_request_id is null
      and document_id is null and inventory_item_id is null)
  )
);

-- Leitura da tela: todas as associações de uma versão, e as de um
-- componente dela.
create index if not exists cad_component_links_model_idx
  on public.cad_component_links (cad_model_id, component_key);

-- A mesma associação não entra duas vezes (um índice único parcial por
-- tipo de alvo; o check acima garante que só um alvo está preenchido).
create unique index if not exists cad_component_links_unique_task
  on public.cad_component_links (cad_model_id, component_key, task_id)
  where task_id is not null;
create unique index if not exists cad_component_links_unique_purchase
  on public.cad_component_links (cad_model_id, component_key, purchase_request_id)
  where purchase_request_id is not null;
create unique index if not exists cad_component_links_unique_document
  on public.cad_component_links (cad_model_id, component_key, document_id)
  where document_id is not null;
create unique index if not exists cad_component_links_unique_inventory
  on public.cad_component_links (cad_model_id, component_key, inventory_item_id)
  where inventory_item_id is not null;
create unique index if not exists cad_component_links_unique_subsystem
  on public.cad_component_links (cad_model_id, component_key, subsystem_id)
  where subsystem_id is not null;

-- ---------------------------------------------------------------------------
-- RLS (sessão nula negada explicitamente) + auditoria pelo log_audit()
-- existente (0004). Delete é permitido a quem gerencia engenharia:
-- remover associação é função da tela (diferente do histórico de versões
-- do cad_models, que não se apaga pela aplicação).
-- ---------------------------------------------------------------------------
alter table public.cad_component_links enable row level security;

drop policy if exists cad_component_links_select on public.cad_component_links;
create policy cad_component_links_select on public.cad_component_links
  for select to authenticated
  using (auth.uid() is not null and public.has_permission('engineering.view'));

drop policy if exists cad_component_links_insert on public.cad_component_links;
create policy cad_component_links_insert on public.cad_component_links
  for insert to authenticated
  with check (
    auth.uid() is not null
    and public.has_permission('engineering.manage')
    and created_by = auth.uid()
  );

drop policy if exists cad_component_links_delete on public.cad_component_links;
create policy cad_component_links_delete on public.cad_component_links
  for delete to authenticated
  using (auth.uid() is not null and public.has_permission('engineering.manage'));

-- Sem policy de update de propósito: associação não se edita, remove-se e
-- cria-se outra (o retrato component_name não fica dessincronizado).
revoke all on public.cad_component_links from anon;
grant select, insert, delete on public.cad_component_links to authenticated;

drop trigger if exists audit_cad_component_links on public.cad_component_links;
create trigger audit_cad_component_links
  after insert or update or delete on public.cad_component_links
  for each row execute function public.log_audit();

comment on table public.cad_component_links is
  'Associação componente do Modelo CAD (component_key de lib/cad-tree.ts, '
  'por versão cad_model_id) ↔ tarefa/compra/documento/estoque/subsistema. '
  'Ver = engineering.view; criar/remover = engineering.manage (0021).';

-- ===== 0023_membros_lgpd.sql =====
-- Calangoverso — 0023: Membros/LGPD, Fase 7 (2026-12-24).
-- Aditiva. Fecha três lacunas reais do módulo de Membros sem enfraquecer
-- nada da 0012/0018:
--
-- 1. Solicitações do titular com fluxo completo e decisão registrada:
--    member_data_requests ganha status 'em_analise' e os campos de decisão
--    (decision_note/decided_by/decided_at). Um trigger impõe as transições
--    no banco (espelho de canTransitionDataRequest em lib/members.ts):
--    decidida é imutável; o titular só conclui a própria solicitação de
--    ATUALIZAÇÃO (nunca decide a própria correção/exclusão — a policy de
--    update da 0012 permitia isso); decisão de EXCLUSÃO é só da Capitania
--    (guardiã dos dados sensíveis; nem Administrador/Gerente); decisão da
--    gestão exige justificativa. Nada é apagado pela solicitação: atender
--    uma exclusão registra a DECISÃO; a remoção é ato separado.
--    Sem policy de delete (como na 0012): solicitação não se apaga.
--
-- 2. Política de privacidade declarada e configurável:
--    member_privacy_policy (linha única) com finalidade, retenção e base
--    legal VISÍVEIS para qualquer membro ativo e editáveis só pela
--    Capitania. O texto semeado NÃO inventa prazo nem base legal: declara
--    "ainda não definido" até a equipe decidir (pendência registrada).
--
-- Sem permissão nova: tratativa usa members.manage (0012) e a decisão de
-- exclusão/política usa o cargo capitania, como a guarda de saúde já faz.

-- ---------------------------------------------------------------------------
-- 1. Decisão registrada nas solicitações do titular
-- ---------------------------------------------------------------------------
alter table public.member_data_requests
  add column if not exists decision_note text,
  add column if not exists decided_by uuid
    references public.profiles (id) on delete set null,
  add column if not exists decided_at timestamptz;

alter table public.member_data_requests
  drop constraint if exists member_data_requests_status_check;
alter table public.member_data_requests
  add constraint member_data_requests_status_check
    check (status in ('aberta', 'em_analise', 'atendida', 'recusada'));

create or replace function public.guard_member_data_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_is_self boolean;
  v_can_manage boolean;
  v_is_capitania boolean;
begin
  if tg_op = 'INSERT' then
    -- Solicitação nasce aberta e sem decisão, venha de onde vier.
    if new.status <> 'aberta'
       or new.decision_note is not null
       or new.decided_by is not null
       or new.decided_at is not null then
      raise exception 'Solicitação de dados nasce aberta e sem decisão.';
    end if;
    return new;
  end if;

  -- Identidade da solicitação é imutável.
  if new.member_id is distinct from old.member_id
     or new.requested_by is distinct from old.requested_by
     or new.kind is distinct from old.kind
     or new.message is distinct from old.message
     or new.created_at is distinct from old.created_at then
    raise exception 'Solicitação de dados: titular, tipo e mensagem são imutáveis.';
  end if;

  -- Decidida não muda mais (histórico da decisão é permanente).
  if old.status in ('atendida', 'recusada') then
    raise exception 'Solicitação já decidida (%) é imutável.', old.status;
  end if;
  if new.status = 'aberta' or new.status = old.status then
    raise exception 'Transição de solicitação inválida: % -> %.',
      old.status, new.status;
  end if;

  -- Sessão nula = service_role/manutenção: transições acima valem, o
  -- recorte por ator abaixo é de usuário autenticado.
  if v_actor is not null then
    v_is_self := v_actor = old.member_id;
    v_can_manage := public.has_permission('members.manage');
    select exists (
      select 1
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      join public.profiles p on p.id = ur.user_id
      where ur.user_id = v_actor and r.slug = 'capitania'
        and p.status = 'ativo'
    ) into v_is_capitania;

    if v_is_self and not v_can_manage then
      -- Titular só conclui a própria atualização de cadastro.
      if not (old.kind = 'atualizacao' and new.status = 'atendida') then
        raise exception
          'O titular não decide a própria solicitação de correção/exclusão.';
      end if;
    elsif not v_can_manage then
      raise exception 'Sem permissão para tratar solicitações de dados.';
    elsif old.kind = 'exclusao' and new.status <> 'em_analise'
          and not v_is_capitania then
      raise exception 'Decisão de exclusão de dados é só da Capitania.';
    end if;

    -- Decisão da gestão exige justificativa registrada (sem valor de dado).
    if new.status in ('atendida', 'recusada') and not v_is_self
       and coalesce(btrim(new.decision_note), '') = '' then
      raise exception 'Decisão de solicitação exige justificativa registrada.';
    end if;
  end if;

  if new.status in ('atendida', 'recusada') then
    -- Autor/data da decisão são do servidor, nunca do cliente.
    new.decided_by := coalesce(v_actor, new.decided_by);
    new.decided_at := now();
  else
    new.decision_note := null;
    new.decided_by := null;
    new.decided_at := null;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

revoke execute on function public.guard_member_data_request()
  from anon, public;

drop trigger if exists guard_member_data_request_trg
  on public.member_data_requests;
create trigger guard_member_data_request_trg
  before insert or update on public.member_data_requests
  for each row execute function public.guard_member_data_request();

comment on column public.member_data_requests.decision_note is
  'Justificativa da decisão (0023). Nunca contém o valor de nenhum dado.';
comment on column public.member_data_requests.decided_by is
  'Quem decidiu (gravado pelo trigger a partir de auth.uid()).';
comment on column public.member_data_requests.decided_at is
  'Quando foi decidida (gravado pelo trigger).';

-- ---------------------------------------------------------------------------
-- 2. Política de privacidade declarada (linha única, só Capitania edita)
-- ---------------------------------------------------------------------------
create table if not exists public.member_privacy_policy (
  id boolean primary key default true check (id),
  purpose_text text not null,
  retention_text text not null,
  legal_basis_text text not null,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

-- Texto inicial honesto: finalidade real do módulo; retenção e base legal
-- declaradas como NÃO definidas (a equipe decide e a Capitania registra).
insert into public.member_privacy_policy
  (id, purpose_text, retention_text, legal_basis_text)
values (
  true,
  'Gestão interna da equipe e segurança em oficina, viagem e competição: '
  || 'identificação, contato, e — só com permissão própria — documentos, '
  || 'saúde autodeclarada e contato de emergência.',
  'Prazo de retenção ainda não definido pela equipe. Até a definição, '
  || 'nenhum dado é apagado automaticamente e toda exclusão exige decisão '
  || 'registrada da Capitania.',
  'Base legal ainda não definida pela equipe (a registrar aqui após a '
  || 'decisão, sem presumir enquadramento).'
)
on conflict (id) do nothing;

alter table public.member_privacy_policy enable row level security;

-- Política é para ser lida: qualquer membro autenticado vê o texto vigente.
drop policy if exists member_privacy_policy_select
  on public.member_privacy_policy;
create policy member_privacy_policy_select on public.member_privacy_policy
  for select to authenticated
  using (auth.uid() is not null);

-- Só a Capitania (cargo ativo) cria/edita. Sem policy de delete.
drop policy if exists member_privacy_policy_insert
  on public.member_privacy_policy;
create policy member_privacy_policy_insert on public.member_privacy_policy
  for insert to authenticated
  with check (auth.uid() is not null and exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = auth.uid() and r.slug = 'capitania'
      and p.status = 'ativo'));

drop policy if exists member_privacy_policy_update
  on public.member_privacy_policy;
create policy member_privacy_policy_update on public.member_privacy_policy
  for update to authenticated
  using (auth.uid() is not null and exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = auth.uid() and r.slug = 'capitania'
      and p.status = 'ativo'))
  with check (auth.uid() is not null and exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = auth.uid() and r.slug = 'capitania'
      and p.status = 'ativo'));

-- Grants explícitos (a 0014 já cobre via default privileges; aqui fica
-- declarado e sem delete para authenticated).
revoke all on public.member_privacy_policy from anon;
grant select, insert, update on public.member_privacy_policy
  to authenticated;
grant all on public.member_privacy_policy to service_role;

comment on table public.member_privacy_policy is
  'Política de privacidade declarada dos dados de membros (0023): '
  'finalidade, retenção e base legal visíveis à equipe; só a Capitania '
  'edita. Texto inicial declara retenção/base legal como não definidas.';

-- ===== 0024_calangogpt_base_conhecimento.sql =====
-- Calangoverso — 0024: base de conhecimento do CalangoGPT (Fase 8).
--
-- Problema: ai_knowledge_chunks é um retrato gravado. Sem invalidação no
-- banco, despublicar um artigo / tirar um documento de "Aprovado" /
-- editar o texto deixava o trecho antigo legível por quem tem a
-- permissão gravada (RLS de 0013) e embeddável até alguém reindexar.
-- Quem não vê (mais) o documento não pode receber o trecho.
--
-- Esta migration é aditiva e não cria tabela/coluna/permissão nova:
-- 1. Guard de trecho reforçado (substitui a função da 0018 mantendo as
--    checagens dela): required_permission precisa ser EXATAMENTE a
--    permissão da fonte (artigo=knowledge.view,
--    documento=engineering.view, comunicado=announcements.view) — trecho
--    com permissão mais fraca ou nula é recusado — e a fonte precisa
--    estar PUBLICADA (artigo is_published, documento status 'Aprovado',
--    comunicado fora da categoria 'Rascunho CalangoGPT').
-- 2. Invalidação automática: editar/despublicar/excluir a fonte apaga os
--    trechos dela no ato (trigger security definer, pois quem despublica
--    pode não ter ai.manage_knowledge para apagar o retrato). Republicar
--    não recria trecho sozinho: a busca derivada já enxerga o publicado
--    na hora e o retrato converge na reindexação manual/automática da
--    aba Base indexada (plano por diferença em lib/cali.ts).
-- 3. Limpeza única dos trechos já órfãos/inválidos existentes (fonte
--    ausente, despublicada ou permissão divergente): são retrato
--    derivado, recriável pela reindexação — nenhum registro oficial é
--    apagado.
--
-- Rollback: dropar os triggers/funções de invalidação abaixo e restaurar
-- guard_ai_knowledge_chunk() da 0018 (texto integral naquela migration);
-- trechos apagados pela limpeza/invalidação voltam com uma reindexação
-- na aba Base indexada (ai.manage_knowledge).

-- ---------------------------------------------------------------------------
-- 1. Guard reforçado do trecho (0018 + publicação + permissão exata)
-- ---------------------------------------------------------------------------
create or replace function public.guard_ai_knowledge_chunk()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_expected_permission text;
begin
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
  if new.required_permission is distinct from v_expected_permission then
    raise exception
      'Trecho de % exige required_permission = % (permissão da fonte).',
      new.source_type, v_expected_permission;
  end if;
  if new.source_type = 'artigo' and not exists (
    select 1 from public.knowledge_articles a
     where a.id = new.source_id and a.is_published) then
    raise exception 'Fonte do trecho (artigo) não existe ou não está publicada.';
  end if;
  if new.source_type = 'documento' and not exists (
    select 1 from public.documents d
     where d.id = new.source_id and d.status = 'Aprovado') then
    raise exception 'Fonte do trecho (documento) não existe ou não está Aprovado.';
  end if;
  if new.source_type = 'comunicado' and not exists (
    select 1 from public.announcements an
     where an.id = new.source_id
       and an.category <> 'Rascunho CalangoGPT') then
    raise exception 'Fonte do trecho (comunicado) não existe ou é rascunho.';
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

-- ---------------------------------------------------------------------------
-- 2. Invalidação automática ao editar/despublicar/excluir a fonte
-- ---------------------------------------------------------------------------
create or replace function public.invalidate_ai_knowledge_chunks()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_source_type text := tg_argv[0];
begin
  -- Qualquer mudança relevante na fonte torna o retrato desatualizado;
  -- apagar é o lado seguro (a busca derivada continua correta na hora e
  -- o retrato é recriado na reindexação). DELETE idem.
  delete from public.ai_knowledge_chunks
   where source_type = v_source_type
     and source_id = old.id;
  return old;
end;
$$;

drop trigger if exists invalidate_ai_chunks_article on public.knowledge_articles;
create trigger invalidate_ai_chunks_article
  after update of title, body, category, subsystem_id, is_published
     or delete on public.knowledge_articles
  for each row execute function public.invalidate_ai_knowledge_chunks('artigo');

drop trigger if exists invalidate_ai_chunks_document on public.documents;
create trigger invalidate_ai_chunks_document
  after update of title, doc_type, subsystem_id, version, status, notes
     or delete on public.documents
  for each row execute function public.invalidate_ai_knowledge_chunks('documento');

drop trigger if exists invalidate_ai_chunks_announcement on public.announcements;
create trigger invalidate_ai_chunks_announcement
  after update of title, body, category
     or delete on public.announcements
  for each row execute function public.invalidate_ai_knowledge_chunks('comunicado');

-- ---------------------------------------------------------------------------
-- 3. Limpeza única de trechos órfãos/inválidos já gravados
-- ---------------------------------------------------------------------------
delete from public.ai_knowledge_chunks c
 where (c.source_type = 'artigo' and (
          c.required_permission is distinct from 'knowledge.view'
          or not exists (select 1 from public.knowledge_articles a
                          where a.id = c.source_id and a.is_published)))
    or (c.source_type = 'documento' and (
          c.required_permission is distinct from 'engineering.view'
          or not exists (select 1 from public.documents d
                          where d.id = c.source_id and d.status = 'Aprovado')))
    or (c.source_type = 'comunicado' and (
          c.required_permission is distinct from 'announcements.view'
          or not exists (select 1 from public.announcements an
                          where an.id = c.source_id
                            and an.category <> 'Rascunho CalangoGPT')));

comment on function public.invalidate_ai_knowledge_chunks() is
  'Apaga os trechos RAG da fonte editada/despublicada/excluída (0024): '
  'quem não vê mais o documento não recebe o trecho; retrato recriável '
  'pela reindexação da aba Base indexada.';
comment on function public.guard_ai_knowledge_chunk() is
  'Trecho RAG só de fonte publicada e com required_permission exata da '
  'fonte (0024, reforça a 0018).';

-- ===== 0025_excluir_item_estoque.sql =====
-- Calangoverso — 0025: excluir item do estoque pela tela (2026-12-24).
-- Pedido de Marcelo após apagar um item de teste via SQL: botão Excluir
-- na aba Estoque. Como inventory_transactions, inventory_reservations e
-- purchase_receipts referenciam o item com on delete restrict, a exclusão
-- é uma RPC transacional única (security definer, mesmo padrão das op_*
-- da 0020): exige inventory.manage, trava a linha do item, apaga as
-- dependências restritivas na ordem certa e só então o item — tudo ou
-- nada. Sem permissão nova.
--
-- O que acontece com cada ligação (FKs conferidas nas migrations):
--   inventory_transactions  (restrict)  apagadas junto (histórico do item)
--   inventory_reservations  (restrict)  apagadas junto (0020)
--   purchase_receipts       (restrict)  apagados junto (0020)
--   material_needs.inventory_item_id    on delete set null (necessidade
--                                       sobrevive, desvinculada)
--   purchase_requests.inventory_item_id on delete set null (compra
--                                       sobrevive, desvinculada)
--   bom_items.inventory_item_id         on delete set null
--   operational_events.item_id          on delete set null (histórico do
--                                       fluxo preservado)
--   cad_component_links (0021)          on delete cascade (associação da
--                                       peça some com o item)
--   entity_relationships/graph_node_positions: trigger
--     cleanup_graph_entity da 0010 já limpa no delete do item.
-- Auditoria: insert em audit_logs (actor, item, nome/sku/saldo e contagens
-- apagadas) — a exclusão fica registrada mesmo sem o item existir mais.
-- Retorna jsonb com as contagens para a tela confirmar o que saiu.
-- Rollback: drop function public.delete_inventory_item(uuid); (dados
-- apagados não voltam — é exclusão de verdade, com confirmação na tela).

create or replace function public.delete_inventory_item(p_item_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item public.inventory_items%rowtype;
  v_transactions integer;
  v_reservations integer;
  v_receipts integer;
begin
  if auth.uid() is null or not public.has_permission('inventory.manage') then
    raise exception 'Sem permissão para excluir item do estoque (inventory.manage).'
      using errcode = '42501';
  end if;

  select * into v_item
    from public.inventory_items
   where id = p_item_id
   for update;
  if not found then
    raise exception 'Item não encontrado (pode já ter sido excluído).'
      using errcode = 'P0002';
  end if;

  delete from public.inventory_reservations where item_id = p_item_id;
  get diagnostics v_reservations = row_count;
  delete from public.purchase_receipts where item_id = p_item_id;
  get diagnostics v_receipts = row_count;
  delete from public.inventory_transactions where item_id = p_item_id;
  get diagnostics v_transactions = row_count;

  -- FKs set null/cascade e o trigger do mapa cuidam do restante.
  delete from public.inventory_items where id = p_item_id;

  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (
    auth.uid(), 'inventory_items', p_item_id::text, 'DELETE',
    jsonb_build_object(
      'name', v_item.name,
      'sku', v_item.sku,
      'quantity', v_item.quantity,
      'unit', v_item.unit,
      'location', v_item.location,
      'transactions_deleted', v_transactions,
      'reservations_deleted', v_reservations,
      'receipts_deleted', v_receipts
    )
  );

  return jsonb_build_object(
    'transactions_deleted', v_transactions,
    'reservations_deleted', v_reservations,
    'receipts_deleted', v_receipts
  );
end;
$$;

revoke all on function public.delete_inventory_item(uuid) from public, anon;
grant execute on function public.delete_inventory_item(uuid) to authenticated;

comment on function public.delete_inventory_item(uuid) is
  'Exclui item do estoque com movimentações/reservas/recebimentos ligados '
  '(0025), exigindo inventory.manage, em transação única e com auditoria.';

-- Calangoverso — 0026: data de nascimento e aniversários (2026-12-24).
-- Pedido de Marcelo: ficha com data de nascimento e idade ao lado,
-- aniversário no Calendário e aniversariantes do mês no dashboard.
--
-- PRIVACIDADE (decisão declarada):
-- * A data COMPLETA vive em member_personal_data, sob a RLS que já existe
--   (própria pessoa, Capitania e Gerente). Nenhuma policy nova, nenhuma
--   permissão nova; saúde/emergência seguem Capitania/Orientador e o
--   Administrador geral continua fora do sensível.
-- * Calendário e dashboard leem a view member_birthdays, que expõe só
--   member_id, dia e mês — NUNCA o ano de nascimento de terceiros.
--   Leitura da view exige members.view_directory (ou ser a própria
--   pessoa); sem essa permissão a view devolve zero linhas.
-- * Idade calculada só aparece na ficha para quem já pode ver dados
--   pessoais (ou para a própria pessoa), derivada na tela.
-- * Só membros ativos aparecem nos aniversários da equipe (filtro na
--   view e também na tela).
--
-- Regra do 29/02: em ano não bissexto o aniversário é comemorado em
-- 28/02 (lib/birthdays.ts). A view guarda o dia real (29); quem observa
-- a data no ano é a tela.

alter table public.member_personal_data
  add column if not exists birth_date date
    check (birth_date is null
      or (birth_date <= current_date
        and birth_date >= current_date - interval '120 years'));

comment on column public.member_personal_data.birth_date is
  'Data de nascimento completa (0026). Dado pessoal: RLS da tabela '
  '(propria pessoa, Capitania, Gerente). Calendario/dashboard leem so '
  'dia/mes pela view member_birthdays, nunca o ano.';

-- View roda com os direitos do dono (padrão do Postgres, mesmo desenho de
-- member_directory_completeness da 0012) e por isso enxerga a tabela
-- sensível; a cláusula where é a fronteira: sem members.view_directory
-- (e não sendo a própria pessoa) nenhuma linha sai. security_barrier
-- impede que funções do cliente empurrem predicados para dentro da view.
create or replace view public.member_birthdays
with (security_barrier = true) as
select
  pd.member_id,
  extract(day from pd.birth_date)::int as birth_day,
  extract(month from pd.birth_date)::int as birth_month
from public.member_personal_data pd
join public.profiles p on p.id = pd.member_id
where pd.birth_date is not null
  and p.status = 'ativo'
  and (pd.member_id = auth.uid()
    or public.has_permission('members.view_directory'));

comment on view public.member_birthdays is
  'Aniversarios da equipe (0026): member_id, dia e mes, nunca o ano. '
  'Leitura exige members.view_directory ou ser a propria pessoa; so '
  'membros ativos.';

revoke all on public.member_birthdays from anon;
grant select on public.member_birthdays to authenticated;

-- Rollback: drop view public.member_birthdays;
--           alter table public.member_personal_data drop column birth_date;
-- (o rollback da coluna apaga as datas cadastradas; a view sozinha pode
-- cair sem perda, a tela degrada sem aniversários no calendário/dashboard).
-- Calangoverso: 0027, subsistema Ergonomia vira Cálculo Estrutural
-- (2026-12-24). Correção de Marcelo: a CalangoTec não tem subsistema de
-- Ergonomia; tem Cálculo Estrutural. Renomeia a linha existente em
-- subsystems preservando id, cor roxa #A855F7 e todos os vínculos
-- (membros, tarefas, itens, projetos e demais FKs apontam para o id).
--
-- Idempotente e segura:
-- * Se só existe Ergonomia, ela vira Cálculo Estrutural (nome e slug).
-- * Se já existe Cálculo Estrutural (slug calculo-estrutural) e também
--   Ergonomia, nada é apagado nem fundido: a Ergonomia permanece para
--   Marcelo decidir a fusão manualmente, e o aviso aparece no log.
-- * Rodar de novo depois da troca não faz nada.
-- Também atualiza a categoria de estoque 'Ergonomia' e as associações
-- CAD gravadas com subsystem_slug 'ergonomia' (0021), trocando a check
-- constraint para aceitar o slug novo.

do $$
begin
  if exists (select 1 from public.subsystems where slug = 'calculo-estrutural')
     and exists (select 1 from public.subsystems where slug = 'ergonomia') then
    raise notice '0027: ja existe Calculo Estrutural e tambem Ergonomia. Nada foi fundido nem apagado; decida a fusao manualmente.';
  else
    update public.subsystems
       set name = 'Cálculo Estrutural',
           slug = 'calculo-estrutural',
           color = coalesce(nullif(color, ''), '#A855F7'),
           updated_at = now()
     where slug = 'ergonomia';
  end if;
end;
$$;

update public.inventory_items
   set category = 'Cálculo Estrutural'
 where category = 'Ergonomia';

-- Associações CAD (0021): slug gravado acompanha a troca.
alter table public.cad_component_links
  drop constraint if exists cad_component_links_subsystem_slug_check;

update public.cad_component_links
   set subsystem_slug = 'calculo-estrutural'
 where subsystem_slug = 'ergonomia';

alter table public.cad_component_links
  add constraint cad_component_links_subsystem_slug_check
  check (subsystem_slug is null or subsystem_slug in (
    'powertrain', 'suspensao-direcao', 'freios', 'eletronica',
    'estrutura', 'calculo-estrutural', 'gestao', 'completo'
  ));

-- Rollback: renomear de volta com update inverso em subsystems,
-- inventory_items.category e cad_component_links.subsystem_slug,
-- restaurando a check constraint anterior. Nenhum dado é apagado aqui.

-- ===== 0028_memoria_auditoria_calangogpt.sql =====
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

-- ===== 0029_cargos_ultimo_gestor.sql =====
-- Calangoverso: 0029, cargos com hierarquia e último gestor, aprovação
-- refeita, arquivamento protegido e temporada atual transacional
-- (2026-12-25). Aditiva e idempotente: create or replace, drop trigger
-- if exists e revokes repetíveis. Não apaga dado.
--
-- Fecha a mesma classe do defeito de auto-remoção de cargos já corrigido
-- no cliente (diffAssignment), agora no servidor, onde a RLS sozinha
-- não enxerga o estado resultante:
-- 1. assign_member_roles_subsystems: cargos/subsistemas/principal numa
--    transação só, por diferença, com hierarquia (administrador só por
--    administrador ativo; capitania só por capitania/administrador
--    ativo), sem autoelevação e sem deixar a equipe sem ativo com
--    members.manage, sem administrador ativo ou sem capitania ativa,
--    nem membro ativo sem nenhum cargo.
-- 2. Trigger em profiles: ativo para arquivado/pendente recusado se
--    deixar a equipe sem gestor/administrador/capitania ativos. Vale
--    para auto-desativação e arquivamento por terceiro.
-- 3. approve_registration refeita: trava a linha pendente, recusa se já
--    existe perfil para o id e aplica a mesma hierarquia de cargo.
-- 4. set_current_season: desmarca e marca na mesma transação
--    (admin.access), sem janela com zero ou duas temporadas atuais.
-- 5. Estrutura protegida: sem delete de authenticated/anon em roles,
--    permissions, role_permissions e profiles; a matriz de cargos é
--    leitura na interface (Administração) e membro não é excluído pela
--    aplicação (arquiva). Insert/update da matriz também saem de
--    authenticated/anon: nenhum fluxo legítimo escreve nela, e mexer
--    em role_permissions por API poderia zerar members.manage.
--    Escrita direta em user_roles/subsystem_members também sai de
--    authenticated/anon (só as RPCs acima escrevem, senão a
--    hierarquia seria só da interface) e seasons só troca a atual
--    pela RPC. Migrations e SQL Editor rodam como dono do banco e
--    não são afetados; service_role também não.

-- ---------------------------------------------------------------------------
-- Helpers internos (sem execute para authenticated/anon/public: só as
-- funções security definer abaixo, que rodam como dono, os chamam)
-- ---------------------------------------------------------------------------

-- Ator da sessão tem algum dos cargos, com perfil ativo?
create or replace function public.governance_actor_has_role(p_slugs text[])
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
    where p.id = auth.uid()
  ), false);
$$;

-- Quantos perfis ativos sustentam cada função de governança hoje.
create or replace function public.governance_counts()
returns table (managers bigint, administradores bigint, capitanias bigint)
language sql
stable
security definer
set search_path = public
as $$
  select
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.role_permissions rp on rp.role_id = ur.role_id
       join public.permissions perm on perm.id = rp.permission_id
      where p.status = 'ativo' and perm.slug = 'members.manage'),
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.roles r on r.id = ur.role_id
      where p.status = 'ativo' and r.slug = 'administrador'),
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.roles r on r.id = ur.role_id
      where p.status = 'ativo' and r.slug = 'capitania');
$$;

revoke execute on function public.governance_actor_has_role(text[])
  from public, anon, authenticated;
revoke execute on function public.governance_counts()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. Cargos/subsistemas de um membro, transacional e por diferença
-- ---------------------------------------------------------------------------
create or replace function public.assign_member_roles_subsystems(
  p_member_id uuid,
  p_role_slugs text[],
  p_subsystem_ids uuid[],
  p_primary_subsystem_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_current_roles text[];
  v_next_roles text[];
  v_added_roles text[];
  v_removed_roles text[];
  v_current_subs uuid[];
  v_next_subs uuid[];
  v_added_subs uuid[];
  v_removed_subs uuid[];
  v_before record;
  v_post_managers bigint;
  v_post_admins bigint;
  v_post_capitanias bigint;
begin
  if v_actor is null or not public.has_permission('members.manage') then
    raise exception 'Sem permissão para alterar cargos e subsistemas.';
  end if;
  if p_member_id is null then
    raise exception 'Membro não informado.';
  end if;

  -- Trava o perfil e serializa mudanças de governança: duas trocas
  -- simultâneas removendo os dois últimos gestores não passam juntas,
  -- porque a segunda só relê as contagens depois da primeira.
  select * into v_profile
  from public.profiles
  where id = p_member_id
  for update;
  if not found then
    raise exception 'Perfil do membro não encontrado. Cargo e subsistema só são definidos depois da aprovação do cadastro.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));

  -- Estado desejado validado contra o banco, sem duplicata.
  if exists (
    select 1 from unnest(coalesce(p_role_slugs, '{}'::text[])) as slug
    where slug is null or slug not in (select slug from public.roles)
  ) then
    raise exception 'Cargo inválido na lista enviada.';
  end if;
  if exists (
    select 1 from unnest(coalesce(p_subsystem_ids, '{}'::uuid[])) as sid
    where sid is null or sid not in (select id from public.subsystems)
  ) then
    raise exception 'Subsistema inválido na lista enviada.';
  end if;
  select coalesce(array_agg(distinct slug), '{}'::text[])
    into v_next_roles
    from unnest(coalesce(p_role_slugs, '{}'::text[])) as slug;
  select coalesce(array_agg(distinct sid), '{}'::uuid[])
    into v_next_subs
    from unnest(coalesce(p_subsystem_ids, '{}'::uuid[])) as sid;
  if p_primary_subsystem_id is not null
     and not (p_primary_subsystem_id = any (v_next_subs)) then
    raise exception 'O subsistema principal precisa estar entre os subsistemas selecionados.';
  end if;

  -- Estado atual relido dentro da transação, já com as travas.
  select coalesce(array_agg(r.slug), '{}'::text[])
    into v_current_roles
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
   where ur.user_id = p_member_id;
  select coalesce(array_agg(sm.subsystem_id), '{}'::uuid[])
    into v_current_subs
    from public.subsystem_members sm
   where sm.user_id = p_member_id;

  select coalesce(array_agg(slug), '{}'::text[]) into v_added_roles
    from unnest(v_next_roles) as slug
   where slug <> all (v_current_roles);
  select coalesce(array_agg(slug), '{}'::text[]) into v_removed_roles
    from unnest(v_current_roles) as slug
   where slug <> all (v_next_roles);
  select coalesce(array_agg(sid), '{}'::uuid[]) into v_added_subs
    from unnest(v_next_subs) as sid
   where sid <> all (v_current_subs);
  select coalesce(array_agg(sid), '{}'::uuid[]) into v_removed_subs
    from unnest(v_current_subs) as sid
   where sid <> all (v_next_subs);

  -- Hierarquia: ninguém se eleva; administrador e capitania só mudam
  -- pelas mãos de quem já sustenta o cargo.
  if p_member_id = v_actor and cardinality(v_added_roles) > 0 then
    raise exception 'Você não pode adicionar cargos a si mesmo. Peça a outra pessoa com permissão de gerenciar membros.';
  end if;
  if ('administrador' = any (v_added_roles)
      or 'administrador' = any (v_removed_roles))
     and not public.governance_actor_has_role(array['administrador']) then
    raise exception 'Cargo Administrador só pode ser concedido ou removido por quem já é administrador ativo.';
  end if;
  if ('capitania' = any (v_added_roles)
      or 'capitania' = any (v_removed_roles))
     and not public.governance_actor_has_role(
           array['capitania', 'administrador']) then
    raise exception 'Cargo Capitania só pode ser concedido ou removido por quem já é capitania ou administrador ativo.';
  end if;

  if v_profile.status = 'ativo' and cardinality(v_next_roles) = 0 then
    raise exception 'Membro ativo precisa de ao menos um cargo. Selecione um cargo ou arquive o cadastro.';
  end if;

  -- Último gestor: estado resultante calculado antes de gravar. Só
  -- recusa quando a troca derruba uma função que hoje existe.
  select * into v_before from public.governance_counts();
  v_post_managers := v_before.managers
    - (case when v_profile.status = 'ativo' and exists (
         select 1 from public.roles r
         join public.role_permissions rp on rp.role_id = r.id
         join public.permissions perm on perm.id = rp.permission_id
         where r.slug = any (v_current_roles)
           and perm.slug = 'members.manage') then 1 else 0 end)
    + (case when v_profile.status = 'ativo' and exists (
         select 1 from public.roles r
         join public.role_permissions rp on rp.role_id = r.id
         join public.permissions perm on perm.id = rp.permission_id
         where r.slug = any (v_next_roles)
           and perm.slug = 'members.manage') then 1 else 0 end);
  v_post_admins := v_before.administradores
    - (case when v_profile.status = 'ativo'
              and 'administrador' = any (v_current_roles) then 1 else 0 end)
    + (case when v_profile.status = 'ativo'
              and 'administrador' = any (v_next_roles) then 1 else 0 end);
  v_post_capitanias := v_before.capitanias
    - (case when v_profile.status = 'ativo'
              and 'capitania' = any (v_current_roles) then 1 else 0 end)
    + (case when v_profile.status = 'ativo'
              and 'capitania' = any (v_next_roles) then 1 else 0 end);
  if v_before.managers > 0 and v_post_managers = 0 then
    raise exception 'A equipe ficaria sem ninguém com permissão de gerenciar membros. Atribua um cargo de gestão a outra pessoa ativa antes.';
  end if;
  if v_before.administradores > 0 and v_post_admins = 0 then
    raise exception 'A equipe ficaria sem administrador ativo. Atribua o cargo Administrador a outra pessoa ativa antes.';
  end if;
  if v_before.capitanias > 0 and v_post_capitanias = 0 then
    raise exception 'A equipe ficaria sem capitania ativa. Atribua o cargo Capitania a outra pessoa ativa antes.';
  end if;

  -- Grava por diferença: insere o que entrou antes de remover o que
  -- saiu, tudo na mesma transação. Sem mudança, nada é tocado.
  insert into public.user_roles (user_id, role_id, granted_by)
  select p_member_id, r.id, v_actor
  from public.roles r
  where r.slug = any (v_added_roles)
  on conflict do nothing;
  delete from public.user_roles
  where user_id = p_member_id
    and role_id in (select id from public.roles
                     where slug = any (v_removed_roles));

  insert into public.subsystem_members (user_id, subsystem_id, is_primary)
  select p_member_id, sid, false
  from unnest(v_added_subs) as sid
  on conflict (user_id, subsystem_id) do nothing;
  delete from public.subsystem_members
  where user_id = p_member_id
    and subsystem_id = any (v_removed_subs);

  -- Principal: desmarca o antigo antes de marcar o novo (índice único
  -- parcial de um principal por pessoa) e sincroniza o perfil.
  update public.subsystem_members
     set is_primary = false
   where user_id = p_member_id
     and is_primary
     and subsystem_id is distinct from p_primary_subsystem_id;
  if p_primary_subsystem_id is not null then
    update public.subsystem_members
       set is_primary = true
     where user_id = p_member_id
       and subsystem_id = p_primary_subsystem_id
       and not is_primary;
  end if;
  update public.profiles
     set primary_subsystem_id = p_primary_subsystem_id
   where id = p_member_id
     and primary_subsystem_id is distinct from p_primary_subsystem_id;
end;
$$;

revoke execute on function public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid) from public, anon;
grant execute on function public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid) to authenticated;

comment on function public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid) is
  'Cargos/subsistemas/principal de um membro (0029): transacional, por '
  'diferença, exige members.manage, hierarquia de administrador e '
  'capitania, sem autoelevação e sem zerar gestor/administrador/'
  'capitania ativos nem deixar membro ativo sem cargo.';

-- ---------------------------------------------------------------------------
-- 2. Arquivamento: ativo para fora não zera a governança
-- ---------------------------------------------------------------------------
create or replace function public.guard_last_governance_on_archive()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_others record;
  v_was_manager boolean;
begin
  if old.status <> 'ativo' or new.status = 'ativo' then
    return new;
  end if;
  -- auth.uid() nulo = SQL Editor/service role (dono do banco), como nas
  -- guardas da 0012/0018. Sessão de usuário, própria ou de terceiro,
  -- passa pela trava.
  if auth.uid() is null then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));

  select
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.role_permissions rp on rp.role_id = ur.role_id
       join public.permissions perm on perm.id = rp.permission_id
      where p.status = 'ativo' and p.id <> old.id
        and perm.slug = 'members.manage') as managers,
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.roles r on r.id = ur.role_id
      where p.status = 'ativo' and p.id <> old.id
        and r.slug = 'administrador') as administradores,
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.roles r on r.id = ur.role_id
      where p.status = 'ativo' and p.id <> old.id
        and r.slug = 'capitania') as capitanias
  into v_others;

  select exists (
    select 1
    from public.user_roles ur
    join public.role_permissions rp on rp.role_id = ur.role_id
    join public.permissions perm on perm.id = rp.permission_id
    where ur.user_id = old.id and perm.slug = 'members.manage'
  ) into v_was_manager;

  if v_was_manager and v_others.managers = 0 then
    raise exception 'A equipe ficaria sem ninguém com permissão de gerenciar membros. Atribua um cargo de gestão a outra pessoa ativa antes de arquivar.';
  end if;
  if exists (
       select 1 from public.user_roles ur
       join public.roles r on r.id = ur.role_id
       where ur.user_id = old.id and r.slug = 'administrador')
     and v_others.administradores = 0 then
    raise exception 'A equipe ficaria sem administrador ativo. Atribua o cargo Administrador a outra pessoa ativa antes de arquivar.';
  end if;
  if exists (
       select 1 from public.user_roles ur
       join public.roles r on r.id = ur.role_id
       where ur.user_id = old.id and r.slug = 'capitania')
     and v_others.capitanias = 0 then
    raise exception 'A equipe ficaria sem capitania ativa. Atribua o cargo Capitania a outra pessoa ativa antes de arquivar.';
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_last_governance_on_archive()
  from public, anon, authenticated;

drop trigger if exists profiles_last_governance_guard on public.profiles;
create trigger profiles_last_governance_guard
  before update of status on public.profiles
  for each row execute function public.guard_last_governance_on_archive();

-- ---------------------------------------------------------------------------
-- 3. Aprovação refeita: trava, sem perfil duplicado, com hierarquia
-- ---------------------------------------------------------------------------
create or replace function public.approve_registration(
  p_user_id uuid,
  p_role_slug text,
  p_subsystem_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pending public.pending_registrations%rowtype;
  v_role_id uuid;
begin
  if auth.uid() is null or not public.has_permission('members.manage') then
    raise exception 'Sem permissão para aprovar cadastros.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));

  select * into v_pending
  from public.pending_registrations
  where id = p_user_id
  for update;
  if not found then
    raise exception 'Cadastro pendente não encontrado.';
  end if;
  if exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'Já existe perfil para este cadastro. A aprovação não reativa nem sobrescreve perfil existente.';
  end if;

  select id into v_role_id from public.roles where slug = p_role_slug;
  if v_role_id is null then
    raise exception 'Cargo inválido: %', p_role_slug;
  end if;
  if p_role_slug = 'administrador'
     and not public.governance_actor_has_role(array['administrador']) then
    raise exception 'Cargo Administrador só pode ser concedido por quem já é administrador ativo.';
  end if;
  if p_role_slug = 'capitania'
     and not public.governance_actor_has_role(
           array['capitania', 'administrador']) then
    raise exception 'Cargo Capitania só pode ser concedido por quem já é capitania ou administrador ativo.';
  end if;
  if p_subsystem_id is not null
     and not exists (select 1 from public.subsystems
                      where id = p_subsystem_id) then
    raise exception 'Subsistema inválido.';
  end if;

  insert into public.profiles (id, full_name, email, status, primary_subsystem_id)
  values (v_pending.id, v_pending.full_name, v_pending.email, 'ativo',
          p_subsystem_id);

  insert into public.user_roles (user_id, role_id, granted_by)
  values (p_user_id, v_role_id, auth.uid());

  if p_subsystem_id is not null then
    insert into public.subsystem_members (user_id, subsystem_id, is_primary)
    values (p_user_id, p_subsystem_id, true);
  end if;

  delete from public.pending_registrations where id = p_user_id;
end;
$$;

revoke execute on function public.approve_registration(uuid, text, uuid)
  from public, anon;
grant execute on function public.approve_registration(uuid, text, uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Temporada atual transacional
-- ---------------------------------------------------------------------------
create or replace function public.set_current_season(p_season_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.has_permission('admin.access') then
    raise exception 'Sem permissão para definir a temporada atual.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:temporada-atual'));
  perform 1 from public.seasons where id = p_season_id for update;
  if not found then
    raise exception 'Temporada não encontrada.';
  end if;
  update public.seasons
     set is_current = false
   where is_current and id <> p_season_id;
  update public.seasons
     set is_current = true
   where id = p_season_id and not is_current;
end;
$$;

revoke execute on function public.set_current_season(uuid)
  from public, anon;
grant execute on function public.set_current_season(uuid) to authenticated;

comment on function public.set_current_season(uuid) is
  'Temporada atual (0029): exige admin.access e troca is_current numa '
  'transação só, sem janela com zero ou duas temporadas atuais.';

-- ---------------------------------------------------------------------------
-- 5. Estrutura: matriz e perfis sem exclusão pela API
-- ---------------------------------------------------------------------------
-- Conferido no cliente: ninguém apaga roles/permissions/
-- role_permissions (a matriz em Administração é leitura) nem profiles
-- (membro é arquivado, com histórico preservado). Revogar não quebra
-- fluxo legítimo; migrations/SQL Editor/service_role seguem donos.
revoke insert, update, delete on public.roles
  from authenticated, anon;
revoke insert, update, delete on public.permissions
  from authenticated, anon;
revoke insert, update, delete on public.role_permissions
  from authenticated, anon;
revoke delete on public.profiles from authenticated, anon;
drop policy if exists profiles_delete on public.profiles;

-- Escrita direta em cargos/subsistemas furaria a hierarquia da RPC:
-- quem gerencia membros poderia inserir administrador direto na API.
-- Sem fluxo legítimo de escrita direta no cliente (assignRoles e a
-- aprovação chamam RPC), insert/update/delete saem de authenticated/
-- anon e a escrita fica só nas RPCs security definer acima. Leitura
-- continua, para o diretório montar cargos e subsistemas.
revoke insert, update, delete on public.user_roles
  from authenticated, anon;
revoke insert, update, delete on public.subsystem_members
  from authenticated, anon;

-- Temporada: criar continua pela interface (insert com admin.access
-- na RLS), mas trocar a atual é só pela RPC transacional e excluir
-- temporada não tem fluxo na interface.
revoke update, delete on public.seasons from authenticated, anon;

-- ===== 0030_integracao_travas.sql =====
-- Calangoverso: 0030, travas da integração operacional, estoque e
-- tarefas (2026-12-25). Aditiva e idempotente: create or replace,
-- drop trigger if exists, drop function if exists da assinatura antiga
-- de inventory_move e revokes/grants repetíveis. Não apaga dado.
--
-- Auditoria: o núcleo op_* da 0020 é transacional e idempotente, mas o
-- CRUD genérico e as policies antigas contornavam os guards. Esta
-- migration fecha os contornos no banco, sem permissão nova e sem
-- ampliar acesso:
-- 1. Compra ligada (material_need_id) e financeiro ligado
--    (purchase_request_id) não são excluídos fora das RPCs op_*
--    (flag transacional app.op_rpc da 0020); o caminho é o
--    cancelamento pelo fluxo operacional.
-- 2. Campos estruturais da compra ligada congelam após a aprovação
--    fora da RPC; financeiro ligado não muda valor, status nem tipo
--    fora da RPC.
-- 3. Compra não ligada nasce solicitada e segue máquina de estados por
--    trigger: solicitada/em_cotacao para em_cotacao, aprovada,
--    rejeitada ou cancelada; aprovada para comprada ou cancelada
--    (cancelada genérica só sem financeiro vivo; com financeiro, só
--    op_cancel_purchase estorna); comprada para recebida. Sem saltos,
--    sem reabertura livre, estados finais são finais. O status novo
--    cancelada entra no check da tabela.
-- 4. op_receive_purchase exige quantity_requested (teto sempre),
--    item igual ao da compra ou da necessidade quando definido e
--    unidade igual à da necessidade. op_reserve_material exige o
--    mesmo item e a mesma unidade da necessidade.
-- 5. delete_task (tasks.manage) recusa com necessidade ativa, reserva
--    ativa ou compra aberta ligada, nomeando o que impede; senão
--    apaga numa transação, com auditoria.
-- 6. delete_inventory_item recusa com reserva ativa, recebimento,
--    saldo maior que zero ou compra/necessidade aberta ligada. Item
--    de teste limpo (saldo zero, sem esses vínculos) segue excluível.
-- 7. inventory_move recusa o tipo reserva (reserva é do fluxo
--    operacional) e ganha p_idempotency_key opcional com default
--    null, reutilizando operational_idempotency_keys das op_*.
--    Assinatura: a função antiga de 4 argumentos é removida e entra
--    uma só de 5, com defaults em p_reason e p_idempotency_key.
--    Chamadores antigos por nome (4 argumentos nomeados, como o
--    PostgREST recebe do cliente) resolvem para a nova sem
--    ambiguidade; manter as duas geraria erro de ambiguidade no
--    PostgREST. Quem chama sem chave segue sem idempotência, como
--    antes; o cliente novo manda chave por envio.
-- 8. op_cancel_purchase cancela compra aprovada ou comprada sem
--    recebimento, cancela o financeiro ligado na mesma transação,
--    recalcula a necessidade e grava histórico. Idempotente.
-- 9. Concluir tarefa com necessidade de material não atendida e não
--    cancelada é recusado; dependência é avaliada pela união do
--    array antigo com o novo (remover dependência e concluir no
--    mesmo update não passa); completed_by e completed_at são sempre
--    auth.uid() e now() do servidor na transição.
-- 10. Item de estoque nasce com quantity zero (trigger de insert;
--     saldo só entra por movimentação) e ferramenta fora de em_uso
--     limpa responsible_id no banco, além do null explícito do
--     cliente.
--
-- Ordem: aplicar esta migration ANTES do deploy do cliente novo. O
-- cliente chama delete_task e op_cancel_purchase e manda
-- p_idempotency_key para inventory_move; sem a migration, essas
-- ações recusam declarando a falta, sem fallback inseguro.

-- ---------------------------------------------------------------------------
-- 0. Status cancelada na compra
-- ---------------------------------------------------------------------------
alter table public.purchase_requests
  drop constraint if exists purchase_requests_status_check;
alter table public.purchase_requests
  add constraint purchase_requests_status_check
  check (status in ('solicitada', 'em_cotacao', 'aprovada', 'rejeitada',
                    'comprada', 'recebida', 'cancelada'));

-- ---------------------------------------------------------------------------
-- 1. Guard da compra: ligada só muda pelas RPCs op_*; não ligada segue
--    a máquina de estados e nasce solicitada
-- ---------------------------------------------------------------------------
create or replace function public.guard_linked_purchase()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_has_live_financial boolean;
  v_valid boolean;
begin
  if coalesce(current_setting('app.op_rpc', true), '') = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if tg_op = 'DELETE' then
    if old.material_need_id is not null then
      raise exception 'Compra ligada a necessidade não pode ser excluída. Cancele pelo fluxo operacional (Integração operacional, Cancelar compra) para estornar o financeiro e recalcular a necessidade.';
    end if;
    if exists (select 1 from public.financial_transactions
                where purchase_request_id = old.id
                  and status <> 'cancelado') then
      raise exception 'Compra com lançamento financeiro ligado não pode ser excluída. Cancele pelo fluxo operacional para estornar o financeiro na mesma transação.';
    end if;
    if exists (select 1 from public.purchase_receipts
                where purchase_request_id = old.id) then
      raise exception 'Compra com recebimento registrado não pode ser excluída; o recebimento já entrou no estoque.';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.material_need_id is not null then
      raise exception 'Compra ligada a necessidade nasce pelo fluxo operacional (op_request_purchase_for_need).';
    end if;
    -- Compra avulsa nasce solicitada, sem carimbo de aprovação ou de
    -- compra vindo do cliente.
    new.status := 'solicitada';
    new.approved_by := null;
    new.approved_at := null;
    new.purchased_at := null;
    return new;
  end if;

  -- UPDATE
  -- Set null de chave estrangeira (excluir tarefa, necessidade ou
  -- item desvincula a compra) não é edição do usuário: profundidade
  -- de trigger maior que 1 e só vínculos virando null, sem tocar
  -- status nem campos estruturais.
  if pg_trigger_depth() > 1
     and new.status = old.status
     and new.estimated_value = old.estimated_value
     and new.quantity_requested is not distinct from old.quantity_requested
     and (new.material_need_id is null
          or new.material_need_id = old.material_need_id)
     and (new.task_id is null or new.task_id = old.task_id)
     and (new.inventory_item_id is null
          or new.inventory_item_id = old.inventory_item_id) then
    return new;
  end if;
  if new.material_need_id is distinct from old.material_need_id then
    raise exception 'Vínculo compra e necessidade só muda pelo fluxo operacional.';
  end if;

  if old.material_need_id is not null then
    if new.status is distinct from old.status then
      raise exception 'Compra ligada a necessidade muda de status pelo fluxo operacional (aprovação gera o financeiro; cancelamento estorna; recebimento dá entrada no estoque).';
    end if;
    if old.status in ('aprovada', 'comprada', 'recebida', 'cancelada')
       and (new.estimated_value is distinct from old.estimated_value
         or new.quantity_requested is distinct from old.quantity_requested
         or new.task_id is distinct from old.task_id
         or new.inventory_item_id is distinct from old.inventory_item_id
         or new.unit is distinct from old.unit) then
      raise exception 'Compra ligada já aprovada tem valor, quantidade, tarefa, item e unidade congelados fora do fluxo operacional. Para corrigir, cancele a compra pelo fluxo e solicite de novo.';
    end if;
    return new;
  end if;

  -- Compra não ligada: máquina de estados, sem salto nem reabertura.
  if new.status is distinct from old.status then
    v_valid := case
      when old.status = 'solicitada'
        then new.status in ('em_cotacao', 'aprovada', 'rejeitada', 'cancelada')
      when old.status = 'em_cotacao'
        then new.status in ('aprovada', 'rejeitada', 'cancelada')
      when old.status = 'aprovada'
        then new.status in ('comprada', 'cancelada')
      when old.status = 'comprada'
        then new.status in ('recebida')
      else false
    end;
    if not v_valid then
      if old.status = 'comprada' and new.status = 'cancelada' then
        raise exception 'Compra já comprada só cancela pelo fluxo operacional (op_cancel_purchase), que estorna o financeiro ligado na mesma transação.';
      end if;
      raise exception 'Transição de compra inválida: % para %. O fluxo é solicitada ou em cotação, depois aprovada, rejeitada ou cancelada; aprovada vira comprada ou cancelada; comprada vira recebida no recebimento.',
        old.status, new.status;
    end if;
    if new.status = 'cancelada' then
      select exists (select 1 from public.financial_transactions
                      where purchase_request_id = old.id
                        and status <> 'cancelado')
        into v_has_live_financial;
      if v_has_live_financial then
        raise exception 'Compra com financeiro ligado cancela pelo fluxo operacional (op_cancel_purchase), para estornar o lançamento na mesma transação.';
      end if;
    end if;
    if new.status = 'aprovada' then
      new.approved_by := auth.uid();
      new.approved_at := now();
    end if;
    if new.status = 'comprada' then
      new.purchased_at := coalesce(new.purchased_at, now());
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_linked_purchase on public.purchase_requests;
create trigger guard_linked_purchase
  before insert or update or delete on public.purchase_requests
  for each row execute function public.guard_linked_purchase();

-- ---------------------------------------------------------------------------
-- 2. Guard do financeiro ligado: sem excluir nem mudar valor, status
--    ou tipo fora das RPCs op_*
-- ---------------------------------------------------------------------------
create or replace function public.guard_linked_financial()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(current_setting('app.op_rpc', true), '') = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if tg_op = 'DELETE' then
    if old.purchase_request_id is not null then
      raise exception 'Lançamento ligado a compra não pode ser excluído. Cancele a compra pelo fluxo operacional para estornar este lançamento na mesma transação.';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.purchase_request_id is not null then
      raise exception 'Lançamento ligado a compra nasce na aprovação (op_decide_purchase).';
    end if;
    return new;
  end if;

  -- UPDATE
  -- Set null de chave estrangeira ao excluir a compra (só possível
  -- com o lançamento já cancelado) não é edição do usuário.
  if pg_trigger_depth() > 1
     and new.purchase_request_id is null
     and new.amount = old.amount
     and new.status = old.status
     and new.type = old.type then
    return new;
  end if;
  if new.purchase_request_id is distinct from old.purchase_request_id then
    raise exception 'Vínculo financeiro e compra só muda pelo fluxo operacional.';
  end if;
  if old.purchase_request_id is not null
     and (new.amount is distinct from old.amount
       or new.status is distinct from old.status
       or new.type is distinct from old.type) then
    raise exception 'Lançamento ligado a compra não muda valor, status nem tipo fora do fluxo operacional. Valor real entra ao marcar comprada; estorno entra ao cancelar a compra.';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_linked_financial on public.financial_transactions;
create trigger guard_linked_financial
  before insert or update or delete on public.financial_transactions
  for each row execute function public.guard_linked_financial();

revoke execute on function public.guard_linked_purchase()
  from anon, authenticated, public;
revoke execute on function public.guard_linked_financial()
  from anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- 3. Reserva e recebimento com item e unidade da necessidade
--    (corpos da 0020, mesmas assinaturas, só as travas novas)
-- ---------------------------------------------------------------------------
create or replace function public.op_reserve_material(
  p_need_id uuid,
  p_item_id uuid,
  p_quantity numeric,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_replay jsonb;
  v_need public.material_needs%rowtype;
  v_item public.inventory_items%rowtype;
  v_progress record;
  v_reserved numeric;
  v_available numeric;
  v_shortage numeric;
  v_reservation public.inventory_reservations%rowtype;
begin
  if auth.uid() is null or not public.has_permission('inventory.move') then
    raise exception 'Sem permissão para reservar estoque (inventory.move).';
  end if;
  v_replay := public.op_claim_idempotency(p_idempotency_key, 'op_reserve_material');
  if v_replay is not null then return v_replay; end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantidade a reservar deve ser maior que zero.';
  end if;

  select * into v_need from public.material_needs where id = p_need_id for update;
  if not found then raise exception 'Necessidade não encontrada.'; end if;
  if v_need.status in ('cancelada', 'atendida') then
    raise exception 'Necessidade % não aceita reserva.', v_need.status;
  end if;
  select * into v_item from public.inventory_items where id = p_item_id for update;
  if not found then raise exception 'Item de estoque não encontrado.'; end if;
  -- 0030: necessidade que define item só reserva esse item, e a
  -- unidade do item tem de ser a unidade da necessidade (quantidade
  -- reservada é comparada direto com a quantidade necessária).
  if v_need.inventory_item_id is not null
     and p_item_id <> v_need.inventory_item_id then
    raise exception 'A necessidade define o item de estoque dela; reserve esse item, não outro.';
  end if;
  if lower(trim(v_item.unit)) <> lower(trim(v_need.unit)) then
    raise exception 'Unidade diferente: a necessidade é em % e o item é em %. Reserve item na mesma unidade.',
      v_need.unit, v_item.unit;
  end if;

  select * into v_progress from public.op_need_progress(p_need_id);
  v_shortage := v_need.quantity_needed
    - v_progress.fulfilled - v_progress.reserved_active;
  if p_quantity > v_shortage then
    raise exception 'A necessidade só falta % %; reservar mais criaria sobra presa.',
      greatest(v_shortage, 0), v_need.unit;
  end if;
  select coalesce(sum(quantity - consumed_quantity), 0) into v_reserved
    from public.inventory_reservations
   where item_id = p_item_id and status = 'ativa';
  v_available := v_item.quantity - v_reserved;
  if p_quantity > v_available then
    raise exception 'Disponível insuficiente: físico % %, reservado %, disponível %.',
      v_item.quantity, v_item.unit, v_reserved, v_available;
  end if;

  insert into public.inventory_reservations
    (material_need_id, item_id, quantity, reserved_by)
  values (p_need_id, p_item_id, p_quantity, auth.uid())
  returning * into v_reservation;

  insert into public.inventory_transactions
    (item_id, type, quantity, balance_after, reason, performed_by, material_need_id)
  values (p_item_id, 'reserva', p_quantity, v_item.quantity,
          format('Reserva para a necessidade "%s"', v_need.title),
          auth.uid(), p_need_id);

  perform public.op_log_event(p_need_id, null, p_item_id, v_need.task_id,
    'reserva_criada',
    format('Reservados %s %s de "%s" (%s). Disponível após a reserva: %s.',
           p_quantity, v_item.unit, v_item.name, v_item.location,
           v_available - p_quantity));
  perform public.op_refresh_need_status(p_need_id);
  return public.op_store_idempotency(p_idempotency_key, jsonb_build_object(
    'reservation', to_jsonb(v_reservation),
    'balances', jsonb_build_object(
      'physical', v_item.quantity,
      'reserved', v_reserved + p_quantity,
      'available', v_available - p_quantity)));
end;
$$;


create or replace function public.op_receive_purchase(
  p_purchase_id uuid,
  p_item_id uuid,
  p_quantity numeric,
  p_unit_cost numeric,
  p_mark_complete boolean,
  p_notes text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_replay jsonb;
  v_purchase public.purchase_requests%rowtype;
  v_need public.material_needs%rowtype;
  v_has_need boolean := false;
  v_item public.inventory_items%rowtype;
  v_received_before numeric;
  v_remaining numeric;
  v_balance numeric;
  v_tx public.inventory_transactions%rowtype;
  v_receipt public.purchase_receipts%rowtype;
  v_progress record;
  v_reserve_qty numeric := 0;
  v_complete boolean;
  v_need_status text;
begin
  if auth.uid() is null or not public.has_permission('inventory.move') then
    raise exception 'Sem permissão para receber no estoque (inventory.move).';
  end if;
  v_replay := public.op_claim_idempotency(p_idempotency_key, 'op_receive_purchase');
  if v_replay is not null then return v_replay; end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantidade recebida deve ser maior que zero.';
  end if;
  if p_unit_cost is not null and p_unit_cost < 0 then
    raise exception 'Custo unitário não pode ser negativo.';
  end if;

  select * into v_purchase from public.purchase_requests
   where id = p_purchase_id for update;
  if not found then raise exception 'Compra não encontrada.'; end if;
  if v_purchase.status <> 'comprada' then
    raise exception 'Recebimento só de compra comprada (atual: %).',
      v_purchase.status;
  end if;
  -- 0030: sem quantidade pedida não há teto de recebimento; a compra
  -- legada sem quantidade não recebe até ser cancelada e solicitada
  -- de novo pelo fluxo, com quantidade registrada.
  if v_purchase.quantity_requested is null then
    raise exception 'Compra sem quantidade pedida registrada não aceita recebimento. Cancele a compra pelo fluxo operacional e solicite de novo, com a quantidade.';
  end if;
  select coalesce(sum(quantity_received), 0) into v_received_before
    from public.purchase_receipts
   where purchase_request_id = p_purchase_id;
  v_remaining := v_purchase.quantity_requested - v_received_before;
  if p_quantity > v_remaining then
    raise exception 'Recebimento excede o restante da compra (% de %).',
      greatest(v_remaining, 0), v_purchase.quantity_requested;
  end if;

  if v_purchase.material_need_id is not null then
    select * into v_need from public.material_needs
     where id = v_purchase.material_need_id for update;
    v_has_need := found;
  end if;
  select * into v_item from public.inventory_items where id = p_item_id for update;
  if not found then raise exception 'Item de estoque não encontrado.'; end if;
  -- 0030: o item recebido é o item definido na compra ou na
  -- necessidade, e a unidade é a da necessidade (ou a da compra,
  -- quando não há necessidade).
  if coalesce(v_purchase.inventory_item_id,
              case when v_has_need then v_need.inventory_item_id end)
       is not null
     and p_item_id <> coalesce(v_purchase.inventory_item_id,
                               v_need.inventory_item_id) then
    raise exception 'O recebimento tem de entrar no item definido na compra ou na necessidade, não em outro item.';
  end if;
  if v_has_need and lower(trim(v_item.unit)) <> lower(trim(v_need.unit)) then
    raise exception 'Unidade diferente: a necessidade é em % e o item é em %. Receba em item na mesma unidade.',
      v_need.unit, v_item.unit;
  end if;
  if not v_has_need and v_purchase.unit is not null
     and lower(trim(v_item.unit)) <> lower(trim(v_purchase.unit)) then
    raise exception 'Unidade diferente: a compra é em % e o item é em %. Receba em item na mesma unidade.',
      v_purchase.unit, v_item.unit;
  end if;

  -- Entrada no estoque (físico sobe; histórico com quem/quando).
  v_balance := v_item.quantity + p_quantity;
  perform set_config('app.inventory_rpc', 'on', true);
  update public.inventory_items
     set quantity = v_balance, updated_at = now()
   where id = p_item_id;
  insert into public.inventory_transactions
    (item_id, type, quantity, balance_after, reason, performed_by, material_need_id)
  values (p_item_id, 'entrada', p_quantity, v_balance,
          format('Recebimento da compra "%s"', v_purchase.title),
          auth.uid(), v_purchase.material_need_id)
  returning * into v_tx;

  insert into public.purchase_receipts
    (purchase_request_id, material_need_id, item_id, quantity_received,
     unit_cost, inventory_transaction_id, received_by, notes, idempotency_key)
  values (p_purchase_id, v_purchase.material_need_id, p_item_id, p_quantity,
          p_unit_cost, v_tx.id, auth.uid(),
          nullif(trim(coalesce(p_notes, '')), ''), p_idempotency_key)
  returning * into v_receipt;

  -- Reserva automática para a necessidade (até a falta): o material que
  -- chegou para a atividade não fica disponível para outra retirada.
  if v_has_need and v_need.status <> 'cancelada' then
    select * into v_progress from public.op_need_progress(v_need.id);
    v_reserve_qty := least(p_quantity, greatest(
      v_need.quantity_needed - v_progress.fulfilled
        - v_progress.reserved_active, 0));
    if v_reserve_qty > 0 then
      insert into public.inventory_reservations
        (material_need_id, item_id, quantity, reserved_by)
      values (v_need.id, p_item_id, v_reserve_qty, auth.uid());
      insert into public.inventory_transactions
        (item_id, type, quantity, balance_after, reason, performed_by,
         material_need_id)
      values (p_item_id, 'reserva', v_reserve_qty, v_balance,
              format('Reserva automática do recebimento para "%s"', v_need.title),
              auth.uid(), v_need.id);
    end if;
  end if;

  v_complete := coalesce(p_mark_complete, false)
    or v_received_before + p_quantity >= v_purchase.quantity_requested;
  if v_complete then
    perform set_config('app.op_rpc', 'on', true);
    update public.purchase_requests
       set status = 'recebida', updated_at = now()
     where id = p_purchase_id
    returning * into v_purchase;
  end if;

  if v_has_need then
    v_need_status := public.op_refresh_need_status(v_need.id);
  end if;
  perform public.op_log_event(v_purchase.material_need_id, p_purchase_id,
    p_item_id, v_purchase.task_id, 'recebimento',
    format('Recebidos %s %s de "%s" → estoque %s (físico %s).%s%s',
           p_quantity, v_item.unit, v_item.name, v_item.location, v_balance,
           case when v_reserve_qty > 0
             then format(' %s reservados para a necessidade.', v_reserve_qty)
             else '' end,
           case when v_complete then ' Compra completa: recebida.'
             else ' Recebimento parcial: compra segue aberta.' end));
  return public.op_store_idempotency(p_idempotency_key, jsonb_build_object(
    'receipt', to_jsonb(v_receipt),
    'purchase', to_jsonb(v_purchase),
    'purchase_complete', v_complete,
    'received_total', v_received_before + p_quantity,
    'reserved_for_need', v_reserve_qty,
    'need_status', v_need_status,
    'unlock_review', case when v_purchase.task_id is null then null
                          else public.op_unlock_review(v_purchase.task_id) end));
end;
$$;


-- ---------------------------------------------------------------------------
-- 4. inventory_move: sem tipo reserva e com idempotência opcional.
--    A assinatura antiga de 4 argumentos sai; fica uma só de 5, com
--    defaults, para o PostgREST não ficar ambíguo entre sobrecargas.
-- ---------------------------------------------------------------------------
drop function if exists public.inventory_move(uuid, text, numeric, text);

create or replace function public.inventory_move(
  p_item_id uuid,
  p_type text,
  p_quantity numeric,
  p_reason text default null,
  p_idempotency_key text default null
)
returns public.inventory_transactions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item public.inventory_items%rowtype;
  v_balance numeric;
  v_reserved numeric;
  v_tx public.inventory_transactions%rowtype;
  v_replay jsonb;
begin
  if auth.uid() is null then
    raise exception 'Sessão necessária.';
  end if;
  if p_type = 'reserva' then
    raise exception 'Reserva de estoque é pelo fluxo operacional (necessidade de material da atividade), não por movimentação avulsa.';
  end if;
  if p_type not in ('entrada', 'retirada', 'devolucao', 'ajuste') then
    raise exception 'Tipo de movimentação inválido: %', p_type;
  end if;
  if p_type = 'ajuste' then
    if not public.has_permission('inventory.adjust') then
      raise exception 'Sem permissão para ajuste de estoque.';
    end if;
    if p_quantity is null or p_quantity < 0 then
      raise exception 'Ajuste não pode deixar saldo negativo.';
    end if;
  else
    if not public.has_permission('inventory.move') then
      raise exception 'Sem permissão para movimentar estoque.';
    end if;
    if p_quantity is null or p_quantity <= 0 then
      raise exception 'Quantidade deve ser maior que zero.';
    end if;
  end if;

  -- Idempotência opcional, mesmo mecanismo das op_*: retry com a
  -- mesma chave devolve a movimentação original, sem reaplicar.
  if p_idempotency_key is not null then
    v_replay := public.op_claim_idempotency(p_idempotency_key, 'inventory_move');
    if v_replay is not null then
      select * into v_tx from public.inventory_transactions
       where id = (v_replay ->> 'transaction_id')::uuid;
      return v_tx;
    end if;
  end if;

  select * into v_item from public.inventory_items where id = p_item_id for update;
  if not found then
    raise exception 'Item não encontrado.';
  end if;

  v_balance := case p_type
    when 'entrada' then v_item.quantity + p_quantity
    when 'devolucao' then v_item.quantity + p_quantity
    when 'retirada' then v_item.quantity - p_quantity
    when 'ajuste' then p_quantity
  end;
  if v_balance < 0 then
    raise exception 'Saldo insuficiente: há % % em estoque. O estoque nunca fica negativo.',
      v_item.quantity, v_item.unit;
  end if;
  -- O físico nunca cai abaixo do reservado para necessidades (0020).
  select coalesce(sum(quantity - consumed_quantity), 0) into v_reserved
    from public.inventory_reservations
   where item_id = p_item_id and status = 'ativa';
  if v_balance < v_reserved then
    raise exception 'Saldo reservado: % % estão reservados para atividades (físico %, disponível %). Retire pela reserva da necessidade ou libere a reserva.',
      v_reserved, v_item.unit, v_item.quantity, v_item.quantity - v_reserved;
  end if;

  perform set_config('app.inventory_rpc', 'on', true);
  update public.inventory_items
     set quantity = v_balance, updated_at = now()
   where id = p_item_id;

  insert into public.inventory_transactions
    (item_id, type, quantity, balance_after, reason, performed_by)
  values
    (p_item_id, p_type, p_quantity, v_balance, p_reason, auth.uid())
  returning * into v_tx;

  if p_idempotency_key is not null then
    perform public.op_store_idempotency(p_idempotency_key,
      jsonb_build_object('transaction_id', v_tx.id,
                         'balance_after', v_balance));
  end if;

  return v_tx;
end;
$$;

revoke execute on function public.inventory_move(uuid, text, numeric, text, text)
  from anon, public;
grant execute on function public.inventory_move(uuid, text, numeric, text, text)
  to authenticated;

comment on function public.inventory_move(uuid, text, numeric, text, text) is
  'Movimentação de estoque (0030): sem tipo reserva, saldo nunca '
  'negativo nem abaixo do reservado, idempotência opcional por chave.';

-- ---------------------------------------------------------------------------
-- 5. Excluir tarefa só pela RPC: recusa com fluxo operacional aberto
-- ---------------------------------------------------------------------------
create or replace function public.delete_task(p_task_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_task public.tasks%rowtype;
  v_active_needs integer;
  v_active_reservations integer;
  v_open_purchases integer;
  v_blockers text[] := '{}';
begin
  if auth.uid() is null or not public.has_permission('tasks.manage') then
    raise exception 'Sem permissão para excluir tarefa (tasks.manage).'
      using errcode = '42501';
  end if;

  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then
    raise exception 'Tarefa não encontrada (pode já ter sido excluída).'
      using errcode = 'P0002';
  end if;

  select count(*) into v_active_needs
    from public.material_needs
   where task_id = p_task_id and status in ('aberta', 'aguardando_compra');
  select count(*) into v_active_reservations
    from public.inventory_reservations r
    join public.material_needs n on n.id = r.material_need_id
   where n.task_id = p_task_id and r.status = 'ativa';
  select count(*) into v_open_purchases
    from public.purchase_requests p
   where p.status in ('solicitada', 'em_cotacao', 'aprovada', 'comprada')
     and (p.task_id = p_task_id
          or p.material_need_id in (
            select id from public.material_needs where task_id = p_task_id));

  if v_active_needs > 0 then
    v_blockers := array_append(v_blockers,
      format('%s necessidade(s) de material ativa(s)', v_active_needs));
  end if;
  if v_active_reservations > 0 then
    v_blockers := array_append(v_blockers,
      format('%s reserva(s) de estoque ativa(s)', v_active_reservations));
  end if;
  if v_open_purchases > 0 then
    v_blockers := array_append(v_blockers,
      format('%s compra(s) aberta(s) ligada(s)', v_open_purchases));
  end if;
  if array_length(v_blockers, 1) is not null then
    raise exception 'Tarefa não pode ser excluída: há %. Cancele a necessidade, libere a reserva ou decida a compra no fluxo operacional antes de excluir.',
      array_to_string(v_blockers, ', ');
  end if;

  -- FKs cascade/set null e o trigger de dependências cuidam do resto
  -- (comentários, checklist, links, histórico e dependentes). A flag
  -- do fluxo libera os set null nas compras ligadas já encerradas.
  perform set_config('app.op_rpc', 'on', true);
  delete from public.tasks where id = p_task_id;

  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (
    auth.uid(), 'tasks', p_task_id::text, 'DELETE',
    jsonb_build_object('title', v_task.title, 'status', v_task.status)
  );

  return jsonb_build_object('deleted', true, 'task_id', p_task_id);
end;
$$;

revoke all on function public.delete_task(uuid) from public, anon;
grant execute on function public.delete_task(uuid) to authenticated;

comment on function public.delete_task(uuid) is
  'Exclui tarefa (0030) exigindo tasks.manage; recusa com necessidade '
  'ativa, reserva ativa ou compra aberta ligada, nomeando o impedimento.';

-- ---------------------------------------------------------------------------
-- 6. Excluir item de estoque: recusa com vínculo vivo ou saldo
-- ---------------------------------------------------------------------------
create or replace function public.delete_inventory_item(p_item_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item public.inventory_items%rowtype;
  v_transactions integer;
  v_reservations integer;
  v_receipts integer;
  v_active_reservations integer;
  v_open_purchases integer;
  v_open_needs integer;
  v_blockers text[] := '{}';
begin
  if auth.uid() is null or not public.has_permission('inventory.manage') then
    raise exception 'Sem permissão para excluir item do estoque (inventory.manage).'
      using errcode = '42501';
  end if;

  select * into v_item
    from public.inventory_items
   where id = p_item_id
   for update;
  if not found then
    raise exception 'Item não encontrado (pode já ter sido excluído).'
      using errcode = 'P0002';
  end if;

  select count(*) into v_active_reservations
    from public.inventory_reservations
   where item_id = p_item_id and status = 'ativa';
  select count(*) into v_receipts
    from public.purchase_receipts where item_id = p_item_id;
  select count(*) into v_open_purchases
    from public.purchase_requests
   where inventory_item_id = p_item_id
     and status in ('solicitada', 'em_cotacao', 'aprovada', 'comprada');
  select count(*) into v_open_needs
    from public.material_needs
   where inventory_item_id = p_item_id
     and status in ('aberta', 'aguardando_compra');

  if v_item.quantity > 0 then
    v_blockers := array_append(v_blockers,
      format('saldo de %s %s em estoque', v_item.quantity, v_item.unit));
  end if;
  if v_active_reservations > 0 then
    v_blockers := array_append(v_blockers,
      format('%s reserva(s) ativa(s)', v_active_reservations));
  end if;
  if v_receipts > 0 then
    v_blockers := array_append(v_blockers,
      format('%s recebimento(s) de compra', v_receipts));
  end if;
  if v_open_purchases > 0 then
    v_blockers := array_append(v_blockers,
      format('%s compra(s) aberta(s) ligada(s)', v_open_purchases));
  end if;
  if v_open_needs > 0 then
    v_blockers := array_append(v_blockers,
      format('%s necessidade(s) de material aberta(s)', v_open_needs));
  end if;
  if array_length(v_blockers, 1) is not null then
    raise exception 'Item não pode ser excluído: há %. Zere o saldo por movimentação, libere a reserva e decida compra e necessidade antes de excluir. Item de teste limpo, com saldo zero e sem esses vínculos, continua excluível.',
      array_to_string(v_blockers, ', ');
  end if;

  -- Sem vínculo vivo: reservas encerradas e histórico saem junto, como
  -- na 0025. Recebimento não existe aqui (bloqueou acima). A flag do
  -- fluxo libera os set null nas compras ligadas já encerradas.
  perform set_config('app.op_rpc', 'on', true);
  delete from public.inventory_reservations where item_id = p_item_id;
  get diagnostics v_reservations = row_count;
  delete from public.inventory_transactions where item_id = p_item_id;
  get diagnostics v_transactions = row_count;

  delete from public.inventory_items where id = p_item_id;

  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (
    auth.uid(), 'inventory_items', p_item_id::text, 'DELETE',
    jsonb_build_object(
      'name', v_item.name,
      'sku', v_item.sku,
      'quantity', v_item.quantity,
      'unit', v_item.unit,
      'location', v_item.location,
      'transactions_deleted', v_transactions,
      'reservations_deleted', v_reservations,
      'receipts_deleted', 0
    )
  );

  return jsonb_build_object(
    'transactions_deleted', v_transactions,
    'reservations_deleted', v_reservations,
    'receipts_deleted', 0
  );
end;
$$;

revoke all on function public.delete_inventory_item(uuid) from public, anon;
grant execute on function public.delete_inventory_item(uuid) to authenticated;

comment on function public.delete_inventory_item(uuid) is
  'Exclui item de estoque limpo (0030), exigindo inventory.manage; '
  'recusa com saldo, reserva ativa, recebimento ou compra e '
  'necessidade abertas ligadas.';

-- ---------------------------------------------------------------------------
-- 7. Cancelar compra aprovada ou comprada sem recebimento, com
--    estorno do financeiro e recálculo da necessidade
-- ---------------------------------------------------------------------------
create or replace function public.op_cancel_purchase(
  p_purchase_id uuid,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_replay jsonb;
  v_purchase public.purchase_requests%rowtype;
  v_financial public.financial_transactions%rowtype;
  v_need_status text;
begin
  if auth.uid() is null or not public.has_permission('purchases.approve') then
    raise exception 'Sem permissão para cancelar compra (purchases.approve).';
  end if;
  v_replay := public.op_claim_idempotency(p_idempotency_key, 'op_cancel_purchase');
  if v_replay is not null then return v_replay; end if;

  select * into v_purchase from public.purchase_requests
   where id = p_purchase_id for update;
  if not found then raise exception 'Compra não encontrada.'; end if;
  if v_purchase.status not in ('aprovada', 'comprada') then
    raise exception 'Só compra aprovada ou comprada cancela por aqui (atual: %). Antes da aprovação, rejeite a solicitação.',
      v_purchase.status;
  end if;
  if exists (select 1 from public.purchase_receipts
              where purchase_request_id = p_purchase_id) then
    raise exception 'Compra com recebimento registrado não pode ser cancelada; o material já entrou no estoque.';
  end if;

  perform set_config('app.op_rpc', 'on', true);
  update public.purchase_requests
     set status = 'cancelada', updated_at = now()
   where id = p_purchase_id
  returning * into v_purchase;

  update public.financial_transactions
     set status = 'cancelado', updated_at = now()
   where purchase_request_id = p_purchase_id and status <> 'cancelado'
  returning * into v_financial;

  if v_purchase.material_need_id is not null then
    v_need_status := public.op_refresh_need_status(v_purchase.material_need_id);
  end if;
  perform public.op_log_event(v_purchase.material_need_id, p_purchase_id,
    v_purchase.inventory_item_id, v_purchase.task_id, 'compra_cancelada',
    case when v_financial.id is not null
      then format('Compra cancelada; lançamento financeiro de R$ %s estornado (cancelado) na mesma transação.',
                  v_financial.amount)
      else 'Compra cancelada; não havia lançamento financeiro ligado.'
    end);
  return public.op_store_idempotency(p_idempotency_key, jsonb_build_object(
    'purchase', to_jsonb(v_purchase),
    'financial', case when v_financial.id is null then null
                      else to_jsonb(v_financial) end,
    'need_status', v_need_status));
end;
$$;

revoke execute on function public.op_cancel_purchase(uuid, text) from anon, public;
grant execute on function public.op_cancel_purchase(uuid, text) to authenticated;

comment on function public.op_cancel_purchase(uuid, text) is
  'Cancela compra aprovada ou comprada sem recebimento (0030), '
  'estornando o financeiro ligado e recalculando a necessidade.';

-- ---------------------------------------------------------------------------
-- 8. Conclusão de tarefa: necessidade pendente e dependência antiga
--    bloqueiam; carimbo sempre do servidor
-- ---------------------------------------------------------------------------
create or replace function public.guard_task_completion()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pending_needs integer;
  v_first_need text;
  v_blocked boolean;
begin
  if new.depends_on_ids is null then
    new.depends_on_ids := '{}';
  end if;

  if new.status = 'concluido' then
    if tg_op = 'INSERT' or old.status is distinct from 'concluido' then
      -- Dependência pela união do array antigo com o novo: remover a
      -- dependência e concluir no mesmo update não libera a tarefa.
      select exists (
        select 1
        from unnest(
          coalesce(case when tg_op = 'UPDATE' then old.depends_on_ids end,
                   '{}'::uuid[])
          || new.depends_on_ids
        ) as dep(id)
        where not exists (
          select 1 from public.tasks t
          where t.id = dep.id and t.status = 'concluido'
        )
      ) into v_blocked;
      if coalesce(v_blocked, false) then
        raise exception 'Tarefa bloqueada: conclua antes as dependências (ou o marco) dela. Remover a dependência no mesmo salvamento não libera a conclusão.';
      end if;

      select count(*), min(title) into v_pending_needs, v_first_need
        from public.material_needs
       where task_id = new.id
         and status not in ('atendida', 'cancelada');
      if v_pending_needs > 0 then
        raise exception 'Tarefa com necessidade de material pendente não conclui: % necessidade(s) não atendida(s), começando por "%". Atenda ou cancele a necessidade no fluxo operacional antes de concluir.',
          v_pending_needs, v_first_need;
      end if;

      -- Carimbo sempre do servidor, nunca do cliente.
      new.completed_at := now();
      new.completed_by := auth.uid();
    else
      -- Editar tarefa já concluída não reescreve quem concluiu nem
      -- quando, e dependência nova pendente não entra em tarefa
      -- concluída.
      new.completed_at := old.completed_at;
      new.completed_by := old.completed_by;
      select exists (
        select 1
        from unnest(new.depends_on_ids) as dep(id)
        where not (dep.id = any (coalesce(old.depends_on_ids, '{}'::uuid[])))
          and not exists (
            select 1 from public.tasks t
            where t.id = dep.id and t.status = 'concluido'
          )
      ) into v_blocked;
      if coalesce(v_blocked, false) then
        raise exception 'Tarefa concluída não ganha dependência pendente. Reabra a tarefa antes de ligar a dependência.';
      end if;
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
  before insert or update of status, completed_at, completed_by, depends_on_ids
  on public.tasks
  for each row execute function public.guard_task_completion();

revoke execute on function public.guard_task_completion()
  from anon, authenticated, public;

-- ---------------------------------------------------------------------------
-- 9. Item nasce com saldo zero; ferramenta fora de uso sem responsável
-- ---------------------------------------------------------------------------
create or replace function public.guard_inventory_quantity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    -- Saldo inicial é sempre zero; entrada é movimentação, com
    -- histórico de quem e quando.
    new.quantity := 0;
    return new;
  end if;
  if new.quantity is distinct from old.quantity
     and coalesce(current_setting('app.inventory_rpc', true), '') <> 'on' then
    raise exception 'Saldo só muda por movimentação (inventory_move), para manter o histórico.';
  end if;
  return new;
end;
$$;

drop trigger if exists inventory_quantity_guard on public.inventory_items;
create trigger inventory_quantity_guard
  before insert or update on public.inventory_items
  for each row execute function public.guard_inventory_quantity();

create or replace function public.guard_tool_responsible()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status <> 'em_uso' then
    new.responsible_id := null;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_tool_responsible on public.tools;
create trigger guard_tool_responsible
  before insert or update on public.tools
  for each row execute function public.guard_tool_responsible();

revoke execute on function public.guard_inventory_quantity()
  from anon, authenticated, public;
revoke execute on function public.guard_tool_responsible()
  from anon, authenticated, public;

-- ===== 0031_ficha_completude_essencial.sql =====
-- Calangoverso: 0031, completude da ficha só do essencial operacional.
-- Percentual e categorias faltantes passam a contar apenas telefone,
-- contato de emergência, cargo, subsistema e ingresso. CPF, RG, saúde,
-- e-mail de contato e nome de exibição saem da conta: são opcionais e
-- não pressionam quem preenche. Espelho de computeCompleteness
-- (lib/members.ts). A view continua sem revelar conteúdo sensível e
-- filtrando o chamador (própria pessoa ou members.view_directory).

create or replace view public.member_directory_completeness as
with base as (
  select
    p.id as member_id,
    p.status,
    p.created_at,
    (pd.phone is not null) as has_phone,
    exists (
      select 1 from public.member_emergency_contacts ec
       where ec.member_id = p.id) as has_emergency,
    exists (
      select 1 from public.user_roles ur where ur.user_id = p.id) as has_role,
    exists (
      select 1 from public.subsystem_members sm where sm.user_id = p.id)
      as has_subsystem,
    (p.entry_date is not null or p.entry_season_id is not null
      or p.entry_year is not null) as has_entry,
    greatest(
      coalesce(pd.updated_at, '-infinity'::timestamptz),
      coalesce(p.updated_at, '-infinity'::timestamptz)) as last_updated_at
  from public.profiles p
  left join public.member_personal_data pd on pd.member_id = p.id
),
scored as (
  select
    *,
    (has_phone::int + has_emergency::int + has_role::int
      + has_subsystem::int + has_entry::int) as done_count
  from base
)
select
  member_id as id,
  member_id,
  round(done_count * 100.0 / 5)::int as percent,
  case
    when status = 'pendente' then 'aguardando'
    when done_count = 5
      and last_updated_at >= now() - interval '365 days' then 'completo'
    when last_updated_at < now() - interval '365 days'
      and round(done_count * 100.0 / 5) >= 60 then 'atualizacao_necessaria'
    else 'parcial'
  end as status,
  array_remove(array[
    case when not has_phone then 'contato' end,
    case when not has_emergency then 'contato de emergência' end,
    case when not (has_role and has_subsystem and has_entry)
      then 'dados da equipe' end
  ], null) as missing_categories,
  nullif(last_updated_at, '-infinity'::timestamptz) as last_updated_at,
  created_at
from scored
where auth.uid() is not null
  and (member_id = auth.uid()
    or public.has_permission('members.view_directory'));

revoke all on public.member_directory_completeness from anon;
grant select on public.member_directory_completeness to authenticated;

-- ===== 0032_ficha_obrigatoria.sql =====
-- Calangoverso: 0032, ficha obrigatória (curso, documentos, saúde).
-- Aditiva: nenhuma coluna vira NOT NULL e nenhum dado é apagado ou
-- reescrito, para ficha existente continuar válida. A obrigatoriedade
-- é cobrada na ficha (lib/members.ts) e refletida na completude; o
-- banco só ganha o modelo de identidade e a view nova.
--
-- 1) member_personal_data.identity_model: 'novo' (CIN, RG igual ao
--    CPF) ou 'antigo' (RG com número próprio). Nullable de propósito:
--    ficha anterior à coluna fica sem declaração e o cliente só infere
--    'novo' quando o RG gravado é igual ao CPF, sem presumir 'antigo'.
--    Sem backfill: inferência é leitura, não reescrita de dado.
-- 2) View de completude passa a contar 8 itens: telefone, emergência,
--    cargo, subsistema, ingresso, curso (um dos 8 nomes exatos do
--    CIMATEC), documentos completos e saúde respondida. Da tabela de
--    dados pessoais/saúde saem SOMENTE booleanos agregados
--    (has_documents/has_health) e categorias genéricas faltantes
--    ('documentos'/'saúde'): nenhum valor sensível, nenhum campo
--    nomeado. O filtro do chamador (própria pessoa ou
--    members.view_directory) e os grants são os mesmos da 0031.
--    'prefiro_nao_informar'/'prefere_nao_informar' legados não contam
--    como saúde respondida; 'nao_sei'/'nao_sabe' contam.
-- Curso sem check constraint de propósito: texto livre legado em
-- profiles.course quebraria qualquer update do perfil se a constraint
-- fosse criada agora; a lista é imposta no select, no CSV e na
-- completude (curso fora da lista = pendência, não erro de banco).

alter table public.member_personal_data
  add column if not exists identity_model text
    check (identity_model is null
      or identity_model in ('novo', 'antigo'));

comment on column public.member_personal_data.identity_model is
  'Modelo de identidade declarado: novo (CIN, RG igual ao CPF) ou '
  'antigo (RG com número próprio). Nulo = não declarado; inferir novo '
  'só quando RG gravado é igual ao CPF.';

create or replace view public.member_directory_completeness
with (security_barrier = true) as
with base as (
  select
    p.id as member_id,
    p.status,
    p.created_at,
    (pd.phone is not null) as has_phone,
    exists (
      select 1 from public.member_emergency_contacts ec
       where ec.member_id = p.id) as has_emergency,
    exists (
      select 1 from public.user_roles ur where ur.user_id = p.id) as has_role,
    exists (
      select 1 from public.subsystem_members sm where sm.user_id = p.id)
      as has_subsystem,
    (p.entry_date is not null or p.entry_season_id is not null
      or p.entry_year is not null) as has_entry,
    coalesce(p.course in (
      'Arquitetura e Urbanismo',
      'Engenharia Civil',
      'Engenharia de Computação',
      'Engenharia de Controle e Automação',
      'Engenharia Elétrica',
      'Engenharia Mecânica',
      'Engenharia de Produção',
      'Engenharia Química'), false) as has_course,
    -- Booleano agregado: presença/formato já garantidos pelos checks
    -- das colunas (CPF válido, UF, e-mail, nascimento plausível).
    coalesce(pd.cpf is not null
      and nullif(trim(pd.rg), '') is not null
      and nullif(trim(pd.rg_issuer), '') is not null
      and pd.rg_uf is not null
      and pd.birth_date is not null
      and pd.contact_email is not null
      and (pd.identity_model is distinct from 'novo'
        or regexp_replace(pd.rg, '\D', '', 'g') = pd.cpf), false)
      as has_documents,
    coalesce(hd.blood_type in (
        'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'nao_sei')
      and hd.allergy_status in (
        'possui', 'nao_possui_conhecidas', 'nao_sabe'), false)
      as has_health,
    greatest(
      coalesce(pd.updated_at, '-infinity'::timestamptz),
      coalesce(hd.updated_at, '-infinity'::timestamptz),
      coalesce(p.updated_at, '-infinity'::timestamptz)) as last_updated_at
  from public.profiles p
  left join public.member_personal_data pd on pd.member_id = p.id
  left join public.member_health_data hd on hd.member_id = p.id
),
scored as (
  select
    *,
    (has_phone::int + has_emergency::int + has_role::int
      + has_subsystem::int + has_entry::int + has_course::int
      + has_documents::int + has_health::int) as done_count
  from base
)
select
  member_id as id,
  member_id,
  round(done_count * 100.0 / 8)::int as percent,
  case
    when status = 'pendente' then 'aguardando'
    when done_count = 8
      and last_updated_at >= now() - interval '365 days' then 'completo'
    when last_updated_at < now() - interval '365 days'
      and round(done_count * 100.0 / 8) >= 60 then 'atualizacao_necessaria'
    else 'parcial'
  end as status,
  array_remove(array[
    case when not has_phone then 'contato' end,
    case when not has_emergency then 'contato de emergência' end,
    case when not (has_role and has_subsystem and has_entry and has_course)
      then 'dados da equipe' end,
    case when not has_documents then 'documentos' end,
    case when not has_health then 'saúde' end
  ], null) as missing_categories,
  nullif(last_updated_at, '-infinity'::timestamptz) as last_updated_at,
  created_at
from scored
where auth.uid() is not null
  and (member_id = auth.uid()
    or public.has_permission('members.view_directory'));

revoke all on public.member_directory_completeness from anon;
grant select on public.member_directory_completeness to authenticated;

-- Reversão manual (se precisar): recriar a view da 0031 e, só depois,
-- alter table public.member_personal_data drop column identity_model;
-- (apaga o modelo declarado; por isso não é automática).

-- ===== 0033_hierarquia_matriz_transicao.sql =====
-- Calangoverso: 0033, hierarquia H1+H2 (matriz, cargos, selo técnico,
-- função Piloto, núcleos de Gestão e transição) — 2026-12-25.
-- Aprovada item a item por Marcelo (16 recomendações da proposta de
-- hierarquia). Aplicar 0033 e 0034 em sequência, nesta ordem, antes do
-- deploy do código novo. A cerca de escrita por subsistema/núcleo é a
-- onda H3 e NÃO entra aqui: muda quem tem a permissão, não o escopo.
--
-- Cargos de hierarquia (7): capitania, vice-capitania (novo), gerente,
-- lider_subsistema (slug mantido, rótulo Líder), membro, trainee,
-- orientador. Saem como cargo: administrador (vira selo técnico em
-- system_admins), piloto (vira função profiles.is_pilot) e conselheiro
-- (transição para membro, ver bloco de transição).
--
-- admin.access e settings.manage derivam SÓ do selo técnico, nunca de
-- cargo: nenhum cargo concede os dois (has_permission e
-- lib/permissions.ts fazem a mesma derivação). Aprovação de cadastro e
-- concessão de cargo ganham permissão própria, members.approve, só de
-- Capitania e Vice-capitania; members.manage também fica só com as
-- duas. Gerente perde members.manage/approve e o financeiro global
-- (finance.view/manage) e mantém purchases.approve do fluxo.
--
-- Ordem segura para ninguém perder acesso no meio: estruturas novas e
-- cargo/permissão novos nascem primeiro, a transição concede selo,
-- função e cargo de hierarquia a quem tinha os cargos antigos, a
-- matriz é reescrita, e só então os três cargos antigos são removidos.
-- Transição + matriz + remoção rodam num bloco DO único (transação).

-- ---------------------------------------------------------------------------
-- 1. Função Piloto: atributo da ficha, somado ao cargo
-- ---------------------------------------------------------------------------
alter table public.profiles
  add column if not exists is_pilot boolean not null default false;

comment on column public.profiles.is_pilot is
  'Função Piloto (0033): atributo somado ao cargo, não degrau. Libera '
  'ver/editar a própria ficha de piloto; lista completa é drivers.view '
  '(Capitania, Vice-capitania, Orientador). Concede/remove Capitania '
  'ou Vice, auditado (RPC set_member_pilot na 0034).';

-- ---------------------------------------------------------------------------
-- 2. Selo técnico de Administrador (independente de cargo)
-- ---------------------------------------------------------------------------
create table if not exists public.system_admins (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  granted_by uuid references public.profiles (id) on delete set null,
  approved_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

comment on table public.system_admins is
  'Selo técnico de Administrador do sistema (0033): independente de '
  'cargo, qualquer pessoa designada exceto trainee, aprovado por outro '
  'administrador. Única fonte de admin.access/settings.manage. Não dá '
  'comando, não aprova cadastro/cargo e não abre dado sensível. Cai se '
  'a pessoa virar trainee ou for arquivada (0034). granted_by designou, '
  'approved_by aprovou; na transição da 0033 approved_by pode ser null '
  '(selo herdado do cargo Administrador, sem aprovação inventada).';

-- ---------------------------------------------------------------------------
-- 3. Núcleos de Gestão (subdivisão de Gestão, não subsistema novo)
-- ---------------------------------------------------------------------------
create table if not exists public.gestao_nucleos (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  sort_order integer not null default 0,
  is_active boolean not null default true
);

create table if not exists public.nucleo_members (
  user_id uuid not null references public.profiles (id) on delete cascade,
  nucleo_id uuid not null references public.gestao_nucleos (id) on delete cascade,
  is_primary boolean not null default false,
  is_leader boolean not null default false,
  primary key (user_id, nucleo_id)
);

create unique index if not exists nucleo_members_one_primary
  on public.nucleo_members (user_id) where is_primary;
create index if not exists nucleo_members_nucleo_idx
  on public.nucleo_members (nucleo_id);

comment on table public.gestao_nucleos is
  'Núcleos de Gestão (0033): seis núcleos sob o gerente de Gestão, cada '
  'um com seu líder. Subdivisão do subsistema Gestão, não subsistema '
  'novo. Cerca de escrita por núcleo é a onda H3.';
comment on table public.nucleo_members is
  'Vínculo pessoa x núcleo de Gestão (0033): uma pessoa pode estar em '
  'mais de um núcleo, com um principal (índice único parcial) e '
  'liderança marcada. Líder de núcleo é concedido por Capitania, Vice '
  'ou Gerente de Gestão, auditado; núcleo que já teve líder não fica '
  'sem (trigger abaixo e RPCs da 0034).';

insert into public.gestao_nucleos (slug, name, sort_order) values
  ('recursos-humanos', 'Recursos Humanos', 0),
  ('patrocinios-parcerias', 'Patrocínios e Parcerias', 1),
  ('marketing-comunicacao-eventos', 'Marketing, Comunicação e Eventos', 2),
  ('financeiro-compras-logistica', 'Financeiro, Compras e Logística', 3),
  ('planejamento-estrategico-gestao-projetos',
   'Planejamento Estratégico e Gestão de Projetos', 4),
  ('qualidade-processos-gestao-conhecimento',
   'Qualidade, Processos e Gestão do Conhecimento', 5)
on conflict (slug) do update
  set name = excluded.name, sort_order = excluded.sort_order;

-- ---------------------------------------------------------------------------
-- 4. Helpers do selo e dos núcleos (security definer, sessão nula nunca
--    vira acesso). governance_actor_has_role é da 0029 e é reusado.
-- ---------------------------------------------------------------------------

-- A pessoa tem o selo e está ativa, sem ser trainee?
create or replace function public.is_system_admin(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo'
      and exists (select 1 from public.system_admins sa
                   where sa.user_id = p.id)
      and not exists (
        select 1 from public.user_roles ur
        join public.roles r on r.id = ur.role_id
        where ur.user_id = p.id and r.slug = 'trainee')
    from public.profiles p
    where p.id = p_user
  ), false);
$$;

revoke execute on function public.is_system_admin(uuid)
  from public, anon;
grant execute on function public.is_system_admin(uuid) to authenticated;

comment on function public.is_system_admin(uuid) is
  'Selo técnico ativo (0033): perfil ativo, linha em system_admins e '
  'sem cargo trainee.';

-- Quem vincula pessoa a núcleo e nomeia líder: Capitania, Vice ou
-- Gerente do subsistema Gestão (slug gestao).
create or replace function public.actor_can_manage_nucleos()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo' and (
      public.governance_actor_has_role(array['capitania', 'vice-capitania'])
      or (
        public.governance_actor_has_role(array['gerente'])
        and exists (
          select 1
          from public.subsystem_members sm
          join public.subsystems s on s.id = sm.subsystem_id
          where sm.user_id = p.id and s.slug = 'gestao')
      )
    )
    from public.profiles p
    where p.id = auth.uid()
  ), false);
$$;

revoke execute on function public.actor_can_manage_nucleos()
  from public, anon, authenticated;

comment on function public.actor_can_manage_nucleos() is
  'Capitania, Vice-capitania ou Gerente de Gestão ativo (0033). Uso '
  'interno de policies/triggers/RPCs de núcleo.';

-- ---------------------------------------------------------------------------
-- 5. RLS e grants das estruturas novas. Leitura para membro ativo (selo
--    e núcleo são informação institucional, como cargo); escrita só
--    pelos caminhos governados (policy estreita + trigger abaixo, e as
--    RPCs transacionais da 0034). gestao_nucleos não tem escrita pela
--    API: os seis núcleos são semeados aqui e ajustados por SQL.
-- ---------------------------------------------------------------------------
alter table public.system_admins enable row level security;
alter table public.gestao_nucleos enable row level security;
alter table public.nucleo_members enable row level security;

drop policy if exists system_admins_select on public.system_admins;
create policy system_admins_select on public.system_admins
  for select to authenticated
  using (public.is_member() or user_id = auth.uid());
drop policy if exists system_admins_insert on public.system_admins;
create policy system_admins_insert on public.system_admins
  for insert to authenticated
  with check (auth.uid() is not null
    and user_id <> auth.uid()
    and public.is_system_admin(auth.uid()));
drop policy if exists system_admins_delete on public.system_admins;
create policy system_admins_delete on public.system_admins
  for delete to authenticated
  using (auth.uid() is not null
    and user_id <> auth.uid()
    and public.is_system_admin(auth.uid()));

drop policy if exists gestao_nucleos_select on public.gestao_nucleos;
create policy gestao_nucleos_select on public.gestao_nucleos
  for select to authenticated
  using (public.is_member());

drop policy if exists nucleo_members_select on public.nucleo_members;
create policy nucleo_members_select on public.nucleo_members
  for select to authenticated
  using (public.is_member() or user_id = auth.uid());
drop policy if exists nucleo_members_insert on public.nucleo_members;
create policy nucleo_members_insert on public.nucleo_members
  for insert to authenticated
  with check (auth.uid() is not null
    and public.actor_can_manage_nucleos());
drop policy if exists nucleo_members_update on public.nucleo_members;
create policy nucleo_members_update on public.nucleo_members
  for update to authenticated
  using (auth.uid() is not null and public.actor_can_manage_nucleos())
  with check (auth.uid() is not null
    and public.actor_can_manage_nucleos());
drop policy if exists nucleo_members_delete on public.nucleo_members;
create policy nucleo_members_delete on public.nucleo_members
  for delete to authenticated
  using (auth.uid() is not null and public.actor_can_manage_nucleos());

revoke all on public.system_admins from anon;
revoke update on public.system_admins from authenticated;
grant select, insert, delete on public.system_admins to authenticated;
grant all on public.system_admins to service_role;

revoke all on public.gestao_nucleos from anon;
revoke insert, update, delete on public.gestao_nucleos from authenticated;
grant select on public.gestao_nucleos to authenticated;
grant all on public.gestao_nucleos to service_role;

revoke all on public.nucleo_members from anon;
grant select, insert, update, delete on public.nucleo_members
  to authenticated;
grant all on public.nucleo_members to service_role;

-- ---------------------------------------------------------------------------
-- 6. Guardas do selo e do vínculo de núcleo: valem para escrita direta
--    e para as RPCs da 0034. auth.uid() nulo = SQL Editor/service role
--    (dono do banco, como nas guardas da 0012/0018/0029). A flag
--    app.governance_rpc marca a escrita interna de uma RPC que já
--    validou a regra inteira (ex.: selo caindo ao virar trainee numa
--    troca de cargo feita pela Capitania sem selo).
-- ---------------------------------------------------------------------------
create or replace function public.guard_system_admin_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_target public.profiles%rowtype;
  v_others bigint;
begin
  if auth.uid() is null
     or coalesce(current_setting('app.governance_rpc', true), '') = 'on' then
    return coalesce(new, old);
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));
  if not public.is_system_admin(auth.uid()) then
    raise exception 'Selo de Administrador só é concedido ou removido por quem já é administrador ativo.';
  end if;
  if coalesce(new.user_id, old.user_id) = auth.uid() then
    raise exception 'Ninguém concede ou remove o próprio selo de Administrador: outro administrador faz essa troca.';
  end if;
  if tg_op = 'INSERT' then
    select * into v_target from public.profiles where id = new.user_id;
    if not found or v_target.status <> 'ativo' then
      raise exception 'Selo de Administrador só para pessoa ativa na equipe.';
    end if;
    if exists (
      select 1 from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      where ur.user_id = new.user_id and r.slug = 'trainee') then
      raise exception 'Trainee não recebe o selo de Administrador enquanto for trainee.';
    end if;
    -- Quem designou e aprovou é o ator da sessão, nunca o cliente.
    new.granted_by := coalesce(new.granted_by, auth.uid());
    new.approved_by := auth.uid();
    return new;
  end if;
  -- DELETE: último administrador ativo protegido.
  select count(*) into v_others
  from public.system_admins sa
  join public.profiles p on p.id = sa.user_id
  where sa.user_id <> old.user_id and p.status = 'ativo'
    and not exists (
      select 1 from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      where ur.user_id = sa.user_id and r.slug = 'trainee');
  if v_others = 0 then
    raise exception 'A equipe ficaria sem administrador ativo. Aprove o selo de outra pessoa ativa antes de remover este.';
  end if;
  return old;
end;
$$;

revoke execute on function public.guard_system_admin_write()
  from public, anon, authenticated;

drop trigger if exists system_admins_guard on public.system_admins;
create trigger system_admins_guard
  before insert or delete on public.system_admins
  for each row execute function public.guard_system_admin_write();

create or replace function public.guard_nucleo_member_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_others bigint;
begin
  if auth.uid() is null
     or coalesce(current_setting('app.governance_rpc', true), '') = 'on' then
    return coalesce(new, old);
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));
  if not public.actor_can_manage_nucleos() then
    raise exception 'Vínculo e liderança de núcleo só são alterados por Capitania, Vice-capitania ou Gerente de Gestão.';
  end if;
  -- Ninguém se nomeia líder de núcleo.
  if tg_op in ('INSERT', 'UPDATE') and new.is_leader
     and new.user_id = auth.uid()
     and (tg_op = 'INSERT' or not old.is_leader) then
    raise exception 'Você não pode se nomear líder de núcleo. Peça a Capitania, à Vice-capitania ou ao Gerente de Gestão.';
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.is_leader then
    if not exists (
      select 1 from public.profiles p
      where p.id = new.user_id and p.status = 'ativo') then
      raise exception 'Líder de núcleo precisa ser pessoa ativa da equipe.';
    end if;
    if exists (
      select 1 from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      where ur.user_id = new.user_id and r.slug = 'trainee') then
      raise exception 'Trainee não lidera núcleo. Efetive a pessoa antes de nomear a liderança.';
    end if;
  end if;
  -- Núcleo ativo que já teve líder não fica sem: nomear o próximo
  -- antes de tirar o atual (troca pela RPC set_nucleo_leader entra com
  -- a nova liderança primeiro, então esta guarda enxerga o substituto).
  if tg_op = 'DELETE' and old.is_leader then
    select count(*) into v_others
    from public.nucleo_members nm
    join public.profiles p on p.id = nm.user_id
    where nm.nucleo_id = old.nucleo_id and nm.is_leader
      and nm.user_id <> old.user_id and p.status = 'ativo';
    if v_others = 0 and exists (
      select 1 from public.gestao_nucleos gn
      where gn.id = old.nucleo_id and gn.is_active) then
      raise exception 'O núcleo ficaria sem líder. Nomeie a próxima liderança antes de tirar a atual.';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.is_leader
     and (not new.is_leader or new.nucleo_id <> old.nucleo_id
          or new.user_id <> old.user_id) then
    select count(*) into v_others
    from public.nucleo_members nm
    join public.profiles p on p.id = nm.user_id
    where nm.nucleo_id = old.nucleo_id and nm.is_leader
      and nm.user_id <> old.user_id and p.status = 'ativo';
    if v_others = 0 and exists (
      select 1 from public.gestao_nucleos gn
      where gn.id = old.nucleo_id and gn.is_active) then
      raise exception 'O núcleo ficaria sem líder. Nomeie a próxima liderança antes de tirar a atual.';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

revoke execute on function public.guard_nucleo_member_write()
  from public, anon, authenticated;

drop trigger if exists nucleo_members_guard on public.nucleo_members;
create trigger nucleo_members_guard
  before insert or update or delete on public.nucleo_members
  for each row execute function public.guard_nucleo_member_write();

-- Auditoria e histórico institucional do selo, do núcleo e da função
-- piloto (audit_logs pela função genérica da 0004; member_history sem
-- nenhum dado sensível no detalhe).
drop trigger if exists audit_system_admins on public.system_admins;
create trigger audit_system_admins
  after insert or update or delete on public.system_admins
  for each row execute function public.log_audit();
drop trigger if exists audit_nucleo_members on public.nucleo_members;
create trigger audit_nucleo_members
  after insert or update or delete on public.nucleo_members
  for each row execute function public.log_audit();

create or replace function public.log_member_hierarchy_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member uuid := coalesce(new.user_id, old.user_id);
  v_detail text;
  v_name text;
begin
  if not exists (select 1 from public.profiles where id = v_member) then
    return coalesce(new, old); -- exclusão em cascata do perfil
  end if;
  if tg_table_name = 'system_admins' then
    v_detail := case when tg_op = 'INSERT'
      then 'Selo técnico de Administrador concedido.'
      else 'Selo técnico de Administrador removido.' end;
  else
    select name into v_name from public.gestao_nucleos
     where id = coalesce(new.nucleo_id, old.nucleo_id);
    v_detail := case
      when tg_op = 'INSERT' and new.is_leader
        then 'Liderança do núcleo ' || coalesce(v_name, 'de Gestão') || '.'
      when tg_op = 'INSERT'
        then 'Entrou no núcleo ' || coalesce(v_name, 'de Gestão') || '.'
      when tg_op = 'DELETE' and old.is_leader
        then 'Saiu da liderança e do núcleo ' || coalesce(v_name, 'de Gestão') || '.'
      when tg_op = 'DELETE'
        then 'Saiu do núcleo ' || coalesce(v_name, 'de Gestão') || '.'
      when new.is_leader and not old.is_leader
        then 'Liderança do núcleo ' || coalesce(v_name, 'de Gestão') || '.'
      when old.is_leader and not new.is_leader
        then 'Saiu da liderança do núcleo ' || coalesce(v_name, 'de Gestão') || '.'
      when new.is_primary and not old.is_primary
        then 'Núcleo principal: ' || coalesce(v_name, 'de Gestão') || '.'
      else null end;
    if v_detail is null then
      return coalesce(new, old);
    end if;
  end if;
  insert into public.member_history (member_id, event_type, detail, actor_id)
  values (v_member,
    case when tg_table_name = 'system_admins' then 'cargo' else 'subsistema' end,
    v_detail, auth.uid());
  return coalesce(new, old);
end;
$$;

revoke execute on function public.log_member_hierarchy_history()
  from public, anon, authenticated;

drop trigger if exists member_system_admin_history on public.system_admins;
create trigger member_system_admin_history
  after insert or delete on public.system_admins
  for each row execute function public.log_member_hierarchy_history();
drop trigger if exists member_nucleo_history on public.nucleo_members;
create trigger member_nucleo_history
  after insert or update or delete on public.nucleo_members
  for each row execute function public.log_member_hierarchy_history();

create or replace function public.log_member_pilot_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.is_pilot is distinct from old.is_pilot then
    insert into public.member_history (member_id, event_type, detail, actor_id)
    values (new.id, 'cargo',
      case when new.is_pilot
        then 'Função Piloto concedida.'
        else 'Função Piloto removida.' end,
      auth.uid());
  end if;
  return new;
end;
$$;

revoke execute on function public.log_member_pilot_history()
  from public, anon, authenticated;

drop trigger if exists member_pilot_history on public.profiles;
create trigger member_pilot_history
  after update of is_pilot on public.profiles
  for each row execute function public.log_member_pilot_history();

-- ---------------------------------------------------------------------------
-- 7. Cargo e permissão novos; rótulo curto do Líder
-- ---------------------------------------------------------------------------
insert into public.roles (slug, label, description) values
  ('vice-capitania', 'Vice-capitania',
   'Segundo no comando: Capitania no dia a dia, menos conceder '
   'Capitania/Vice/Orientador, exportar dado sensível, editar saúde e '
   'emergência de terceiros e memória institucional.')
on conflict (slug) do update
  set label = excluded.label, description = excluded.description;

update public.roles
   set label = 'Líder',
       description = 'Segundo do subsistema: acompanha o time, move '
         'tarefa e estoque e pede compra, sem aprovar dinheiro nem '
         'mexer em cargo.'
 where slug = 'lider_subsistema';

insert into public.permissions (slug, label) values
  ('members.approve', 'Aprovar cadastros e conceder cargos')
on conflict (slug) do nothing;

-- ---------------------------------------------------------------------------
-- 8. Transição das pessoas + matriz H1 + remoção dos cargos antigos,
--    num bloco transacional só. Idempotente: rodar de novo não duplica
--    selo/função/cargo e a matriz volta ao contrato.
--
--    Transição declarada:
--    * quem tem cargo administrador, está ativo e não é trainee ganha o
--      selo em system_admins (granted_by herdado do cargo, approved_by
--      null: nenhuma aprovação nova é inventada). Administrador
--      arquivado ou trainee não ganha selo: arquivar/trainee derruba o
--      selo pela regra nova, então conceder aqui ressuscitaria acesso
--      sem decisão nomeada. Conferir esses casos em verificacao.sql.
--    * quem tem cargo piloto ganha is_pilot.
--    * quem só tinha administrador/piloto/conselheiro (sem cargo de
--      hierarquia) ganha membro: ninguém fica sem cargo nem perde o
--      nível de execução que tinha. Conselheiro vira membro, NÃO
--      orientador, para não abrir saúde/emergência sem decisão nomeada
--      da Capitania.
--    * depois, os três cargos e suas permissões são removidos.
-- ---------------------------------------------------------------------------
do $$
begin
  -- Selo herdado de quem é administrador hoje.
  insert into public.system_admins (user_id, granted_by, approved_by)
  select ur.user_id, ur.granted_by, null
  from public.user_roles ur
  join public.roles r on r.id = ur.role_id
  join public.profiles p on p.id = ur.user_id
  where r.slug = 'administrador'
    and p.status = 'ativo'
    and not exists (
      select 1 from public.user_roles ur2
      join public.roles r2 on r2.id = ur2.role_id
      where ur2.user_id = ur.user_id and r2.slug = 'trainee')
  on conflict (user_id) do nothing;

  -- Função piloto herdada de quem é piloto hoje.
  update public.profiles p
     set is_pilot = true
   where not p.is_pilot
     and exists (
       select 1 from public.user_roles ur
       join public.roles r on r.id = ur.role_id
       where ur.user_id = p.id and r.slug = 'piloto');

  -- Membro para quem só tinha cargo antigo (administrador, piloto ou
  -- conselheiro) e nenhum cargo de hierarquia.
  insert into public.user_roles (user_id, role_id, granted_by)
  select distinct ur.user_id, membro.id, null::uuid
  from public.user_roles ur
  join public.roles r on r.id = ur.role_id
  cross join (select id from public.roles where slug = 'membro') membro
  where r.slug in ('administrador', 'piloto', 'conselheiro')
    and not exists (
      select 1 from public.user_roles ur2
      join public.roles r2 on r2.id = ur2.role_id
      where ur2.user_id = ur.user_id
        and r2.slug in ('capitania', 'vice-capitania', 'gerente',
                        'lider_subsistema', 'membro', 'trainee',
                        'orientador'))
  on conflict do nothing;

  -- Matriz H1 reescrita por inteiro para os sete cargos (espelho de
  -- lib/permissions.ts). admin.access/settings.manage não entram em
  -- cargo nenhum: derivam do selo em has_permission.
  delete from public.role_permissions
   where role_id in (
     select id from public.roles
      where slug in ('capitania', 'vice-capitania', 'gerente',
                     'lider_subsistema', 'membro', 'trainee',
                     'orientador', 'administrador', 'piloto',
                     'conselheiro'));

  insert into public.role_permissions (role_id, permission_id)
  select r.id, p.id from public.roles r, public.permissions p
  where r.slug = 'capitania' and p.slug in ('dashboard.view', 'announcements.view', 'announcements.manage', 'calendar.view', 'calendar.manage', 'prototypes.view', 'prototypes.manage', 'subsystems.view', 'subsystems.manage', 'projects.view', 'projects.manage', 'tasks.manage', 'engineering.view', 'engineering.manage', 'quality.view', 'quality.manage', 'workshop.view', 'workshop.manage', 'inventory.view', 'inventory.move', 'inventory.manage', 'inventory.adjust', 'tools.view', 'tools.manage', 'purchases.view', 'purchases.request', 'purchases.approve', 'finance.view', 'finance.manage', 'sponsors.view', 'sponsors.manage', 'members.view', 'members.manage', 'members.approve', 'members.view_directory', 'members.view_access_logs', 'members.view_personal_data', 'members.edit_personal_data', 'members.view_health_data', 'members.edit_health_data', 'members.view_emergency_contacts', 'members.edit_emergency_contacts', 'members.export_sensitive_data', 'drivers.view', 'drivers.manage', 'recruitment.view', 'recruitment.manage', 'competitions.view', 'competitions.manage', 'knowledge.view', 'knowledge.manage', 'reports.view', 'ai.use', 'ai.use_internal_tools', 'ai.use_external_search', 'ai.execute_actions', 'ai.manage_knowledge', 'ai.approve_memories', 'ai.manage_models', 'ai.view_usage', 'ai.manage_settings')
  on conflict do nothing;

  insert into public.role_permissions (role_id, permission_id)
  select r.id, p.id from public.roles r, public.permissions p
  where r.slug = 'vice-capitania' and p.slug in ('dashboard.view', 'announcements.view', 'announcements.manage', 'calendar.view', 'calendar.manage', 'prototypes.view', 'prototypes.manage', 'subsystems.view', 'subsystems.manage', 'projects.view', 'projects.manage', 'tasks.manage', 'engineering.view', 'engineering.manage', 'quality.view', 'quality.manage', 'workshop.view', 'workshop.manage', 'inventory.view', 'inventory.move', 'inventory.manage', 'inventory.adjust', 'tools.view', 'tools.manage', 'purchases.view', 'purchases.request', 'purchases.approve', 'finance.view', 'finance.manage', 'sponsors.view', 'sponsors.manage', 'members.view', 'members.manage', 'members.approve', 'members.view_directory', 'members.view_access_logs', 'members.view_personal_data', 'members.edit_personal_data', 'members.view_health_data', 'members.view_emergency_contacts', 'drivers.view', 'drivers.manage', 'recruitment.view', 'recruitment.manage', 'competitions.view', 'competitions.manage', 'knowledge.view', 'knowledge.manage', 'reports.view', 'ai.use', 'ai.use_internal_tools', 'ai.use_external_search', 'ai.execute_actions', 'ai.manage_knowledge', 'ai.approve_memories', 'ai.view_usage')
  on conflict do nothing;

  insert into public.role_permissions (role_id, permission_id)
  select r.id, p.id from public.roles r, public.permissions p
  where r.slug = 'gerente' and p.slug in ('dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view', 'subsystems.view', 'projects.view', 'engineering.view', 'quality.view', 'workshop.view', 'inventory.view', 'tools.view', 'members.view', 'members.view_directory', 'competitions.view', 'knowledge.view', 'ai.use', 'ai.use_internal_tools', 'announcements.manage', 'calendar.manage', 'prototypes.manage', 'subsystems.manage', 'projects.manage', 'tasks.manage', 'engineering.manage', 'quality.manage', 'workshop.manage', 'inventory.move', 'inventory.manage', 'inventory.adjust', 'tools.manage', 'purchases.view', 'purchases.request', 'purchases.approve', 'sponsors.view', 'sponsors.manage', 'members.view_personal_data', 'members.edit_personal_data', 'recruitment.view', 'recruitment.manage', 'competitions.manage', 'knowledge.manage', 'reports.view', 'ai.execute_actions', 'ai.use_external_search', 'ai.manage_knowledge', 'ai.approve_memories', 'ai.view_usage')
  on conflict do nothing;

  insert into public.role_permissions (role_id, permission_id)
  select r.id, p.id from public.roles r, public.permissions p
  where r.slug = 'lider_subsistema' and p.slug in ('dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view', 'subsystems.view', 'projects.view', 'engineering.view', 'quality.view', 'workshop.view', 'inventory.view', 'tools.view', 'members.view', 'members.view_directory', 'competitions.view', 'knowledge.view', 'ai.use', 'ai.use_internal_tools', 'announcements.manage', 'calendar.manage', 'projects.manage', 'tasks.manage', 'engineering.manage', 'quality.manage', 'workshop.manage', 'inventory.move', 'inventory.manage', 'tools.manage', 'purchases.view', 'purchases.request', 'sponsors.view', 'recruitment.view', 'knowledge.manage', 'reports.view', 'ai.execute_actions', 'ai.use_external_search', 'ai.manage_knowledge', 'ai.approve_memories')
  on conflict do nothing;

  insert into public.role_permissions (role_id, permission_id)
  select r.id, p.id from public.roles r, public.permissions p
  where r.slug = 'membro' and p.slug in ('dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view', 'subsystems.view', 'projects.view', 'engineering.view', 'quality.view', 'workshop.view', 'inventory.view', 'tools.view', 'members.view', 'members.view_directory', 'competitions.view', 'knowledge.view', 'ai.use', 'ai.use_internal_tools', 'tasks.manage', 'inventory.move', 'purchases.request', 'knowledge.manage', 'ai.execute_actions')
  on conflict do nothing;

  insert into public.role_permissions (role_id, permission_id)
  select r.id, p.id from public.roles r, public.permissions p
  where r.slug = 'orientador' and p.slug in ('dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view', 'subsystems.view', 'projects.view', 'engineering.view', 'quality.view', 'workshop.view', 'inventory.view', 'tools.view', 'members.view', 'members.view_directory', 'competitions.view', 'knowledge.view', 'ai.use', 'ai.use_internal_tools', 'announcements.manage', 'calendar.manage', 'reports.view', 'finance.view', 'sponsors.view', 'purchases.view', 'recruitment.view', 'drivers.view', 'members.view_health_data', 'members.view_emergency_contacts')
  on conflict do nothing;

  insert into public.role_permissions (role_id, permission_id)
  select r.id, p.id from public.roles r, public.permissions p
  where r.slug = 'trainee' and p.slug in ('dashboard.view', 'announcements.view', 'calendar.view', 'prototypes.view', 'subsystems.view', 'projects.view', 'members.view', 'members.view_directory', 'knowledge.view', 'competitions.view', 'ai.use', 'ai.use_internal_tools')
  on conflict do nothing;

  -- Cargos antigos removidos por último, já com selo/função/membro
  -- concedidos acima. O histórico institucional registra a remoção
  -- pelos triggers da 0012.
  delete from public.user_roles
   where role_id in (
     select id from public.roles
      where slug in ('administrador', 'piloto', 'conselheiro'));
  delete from public.role_permissions
   where role_id in (
     select id from public.roles
      where slug in ('administrador', 'piloto', 'conselheiro'));
  delete from public.roles
   where slug in ('administrador', 'piloto', 'conselheiro');
end;
$$;

-- ---------------------------------------------------------------------------
-- 9. has_permission: admin.access/settings.manage só pelo selo; o resto
--    pela matriz de cargos. ai_user_has_permission (ator do servidor,
--    0028) faz a mesma derivação.
-- ---------------------------------------------------------------------------
create or replace function public.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo' and (
      case
        when p_permission in ('admin.access', 'settings.manage')
          then public.is_system_admin(p.id)
        else exists (
          select 1
          from public.user_roles ur
          join public.role_permissions rp on rp.role_id = ur.role_id
          join public.permissions perm on perm.id = rp.permission_id
          where ur.user_id = p.id and perm.slug = p_permission
        )
      end
    )
    from public.profiles p
    where p.id = auth.uid()
  ), false);
$$;

revoke execute on function public.has_permission(text) from anon;
grant execute on function public.has_permission(text) to authenticated;

comment on function public.has_permission(text) is
  'Permissão da sessão (0033): admin.access/settings.manage derivam só '
  'do selo técnico (system_admins), nenhum cargo os concede; as demais '
  'vêm da matriz cargo x permissão. Sem sessão/perfil ativo: false.';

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
    select p.status = 'ativo' and (
      case
        when p_permission in ('admin.access', 'settings.manage')
          then public.is_system_admin(p.id)
        else exists (
          select 1
          from public.user_roles ur
          join public.role_permissions rp on rp.role_id = ur.role_id
          join public.permissions perm on perm.id = rp.permission_id
          where ur.user_id = p.id and perm.slug = p_permission
        )
      end
    )
    from public.profiles p
    where p.id = p_user
  ), false);
$$;

revoke execute on function public.ai_user_has_permission(uuid, text)
  from anon, authenticated, public;
grant execute on function public.ai_user_has_permission(uuid, text)
  to service_role;

-- ---------------------------------------------------------------------------
-- 10. Policies e funções que mudam de dono na hierarquia
-- ---------------------------------------------------------------------------

-- Fila de aprovação: members.approve (Capitania/Vice), não mais
-- members.manage genérico nem o selo.
drop policy if exists pending_registrations_select
  on public.pending_registrations;
create policy pending_registrations_select on public.pending_registrations
  for select to authenticated
  using (id = auth.uid() or public.has_permission('members.approve'));

-- Temporadas: comando (members.approve) ou selo (admin.access).
drop policy if exists seasons_insert on public.seasons;
create policy seasons_insert on public.seasons
  for insert to authenticated
  with check (public.has_permission('members.approve')
    or public.has_permission('admin.access'));
drop policy if exists seasons_update on public.seasons;
create policy seasons_update on public.seasons
  for update to authenticated
  using (public.has_permission('members.approve')
    or public.has_permission('admin.access'))
  with check (public.has_permission('members.approve')
    or public.has_permission('admin.access'));
drop policy if exists seasons_delete on public.seasons;
create policy seasons_delete on public.seasons
  for delete to authenticated
  using (public.has_permission('members.approve')
    or public.has_permission('admin.access'));

-- Logs do sistema: selo técnico e comando em leitura
-- (members.view_access_logs é só Capitania/Vice; o selo entra por
-- admin.access). Logs de acesso a dado sensível seguem só
-- Capitania/Vice pela policy da 0012, sem o selo.
drop policy if exists audit_select on public.audit_logs;
create policy audit_select on public.audit_logs
  for select to authenticated
  using (public.has_permission('admin.access')
    or public.has_permission('members.view_access_logs'));

-- Ficha de piloto: lista completa em drivers.view (Capitania, Vice,
-- Orientador em consulta); função Piloto vê e edita só a própria
-- ficha; drivers.manage (Capitania/Vice) edita todas.
drop policy if exists driver_records_select on public.driver_records;
create policy driver_records_select on public.driver_records
  for select to authenticated
  using (public.has_permission('drivers.view')
    or (member_id = auth.uid() and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.status = 'ativo' and p.is_pilot)));
drop policy if exists driver_records_insert on public.driver_records;
create policy driver_records_insert on public.driver_records
  for insert to authenticated
  with check (public.has_permission('drivers.manage')
    or (member_id = auth.uid() and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.status = 'ativo' and p.is_pilot)));
drop policy if exists driver_records_update on public.driver_records;
create policy driver_records_update on public.driver_records
  for update to authenticated
  using (public.has_permission('drivers.manage')
    or (member_id = auth.uid() and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.status = 'ativo' and p.is_pilot)))
  with check (public.has_permission('drivers.manage')
    or (member_id = auth.uid() and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.status = 'ativo' and p.is_pilot)));
drop policy if exists driver_records_delete on public.driver_records;
create policy driver_records_delete on public.driver_records
  for delete to authenticated
  using (public.has_permission('drivers.manage'));

-- Trainee e Orientador não movem tarefa: a escrita de tarefa é de quem
-- tem tasks.manage (Capitania, Vice, Gerente, Líder, Membro). Ser
-- responsável sem tasks.manage não escreve mais (antes a policy da
-- 0004 e can_write_task da 0009 deixavam o responsável atualizar).
-- Comentário de tarefa continua de membro ativo: comunicação, não
-- escrita operacional.
drop policy if exists tasks_update on public.tasks;
create policy tasks_update on public.tasks
  for update to authenticated
  using (public.has_permission('tasks.manage'))
  with check (public.has_permission('tasks.manage'));

create or replace function public.can_write_task(p_task_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
    and public.has_permission('tasks.manage')
    and exists (select 1 from public.tasks t where t.id = p_task_id);
$$;

revoke execute on function public.can_write_task(uuid) from anon;
grant execute on function public.can_write_task(uuid) to authenticated;

comment on function public.can_write_task(uuid) is
  'Escrita de tarefa/checklist/link (0033): só tasks.manage. Trainee e '
  'Orientador acompanham sem mover tarefa, mesmo como responsáveis.';

-- Perfil: dono edita exibição/foto/curso/competências e pode arquivar a
-- própria conta; institucional é de members.manage (Capitania/Vice) e
-- a função Piloto só muda por Capitania/Vice, nunca pela própria
-- pessoa (RPC set_member_pilot na 0034 ou escrita direta do comando,
-- sempre auditada pelo trigger de histórico).
create or replace function public.guard_profile_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Sem bypass de sessão nula, como na guarda vigente da baseline:
  -- campo institucional e função Piloto só mudam pelos caminhos
  -- governados (members.manage, comando ou RPC com a flag).
  if new.is_pilot is distinct from old.is_pilot
     and coalesce(current_setting('app.governance_rpc', true), '') <> 'on' then
    if old.id = auth.uid() then
      raise exception 'Função Piloto não é concedida nem removida pela própria pessoa. Peça a Capitania ou à Vice-capitania.';
    end if;
    if not public.governance_actor_has_role(
         array['capitania', 'vice-capitania']) then
      raise exception 'Função Piloto só é concedida ou removida pela Capitania ou pela Vice-capitania.';
    end if;
  end if;
  if not public.has_permission('members.manage') then
    if new.email is distinct from old.email
       or new.id is distinct from old.id
       or new.entry_date is distinct from old.entry_date
       or new.entry_season_id is distinct from old.entry_season_id
       or new.primary_subsystem_id is distinct from old.primary_subsystem_id
       or (new.status is distinct from old.status
           and new.status <> 'arquivado') then
      raise exception 'Sem permissão para alterar dados institucionais do perfil.';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- Exportação sensível: só members.export_sensitive_data (Capitania) ou
-- a própria pessoa. members.manage sozinho não exporta mais: a Vice
-- consulta sensível, mas não exporta.
create or replace function public.log_sensitive_access(
  p_target_member_id uuid,
  p_category text,
  p_action text,
  p_purpose text default null
)
returns public.sensitive_data_access_logs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.sensitive_data_access_logs%rowtype;
  v_allowed boolean := false;
begin
  if auth.uid() is null then
    raise exception 'Sessão necessária.';
  end if;
  if p_action in ('revelacao', 'exportacao', 'modo_emergencia')
     and coalesce(trim(p_purpose), '') = '' then
    raise exception 'Finalidade obrigatória para este acesso.';
  end if;
  v_allowed := case
    when p_category = 'exportacao' then
      public.has_permission('members.export_sensitive_data')
      or p_target_member_id = auth.uid()
    when p_action = 'modo_emergencia' then
      public.has_permission('members.view_health_data')
      and public.has_permission('members.view_emergency_contacts')
    when p_category = 'dados_pessoais' then
      p_target_member_id = auth.uid()
      or public.has_permission('members.view_personal_data')
    when p_category = 'saude' then
      p_target_member_id = auth.uid()
      or public.has_permission('members.view_health_data')
    when p_category = 'emergencia' then
      p_target_member_id = auth.uid()
      or public.has_permission('members.view_emergency_contacts')
    else false
  end;
  if not coalesce(v_allowed, false) then
    raise exception 'Sem permissão para este acesso a dado sensível.';
  end if;
  insert into public.sensitive_data_access_logs
    (actor_id, target_member_id, category, action, purpose)
  values (auth.uid(), p_target_member_id, p_category, p_action, p_purpose)
  returning * into v_row;
  return v_row;
end;
$$;

revoke execute on function public.log_sensitive_access(uuid, text, text, text)
  from anon;
grant execute on function public.log_sensitive_access(uuid, text, text, text)
  to authenticated;

-- Temporada atual: comando (members.approve) ou selo (admin.access),
-- transacional como na 0029.
create or replace function public.set_current_season(p_season_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null
     or not (public.has_permission('members.approve')
             or public.has_permission('admin.access')) then
    raise exception 'Sem permissão para definir a temporada atual. Temporadas são do comando e do selo técnico.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:temporada-atual'));
  perform 1 from public.seasons where id = p_season_id for update;
  if not found then
    raise exception 'Temporada não encontrada.';
  end if;
  update public.seasons
     set is_current = false
   where is_current and id <> p_season_id;
  update public.seasons
     set is_current = true
   where id = p_season_id and not is_current;
end;
$$;

revoke execute on function public.set_current_season(uuid)
  from public, anon;
grant execute on function public.set_current_season(uuid) to authenticated;

comment on function public.set_current_season(uuid) is
  'Temporada atual (0033): exige members.approve (Capitania/Vice) ou '
  'admin.access (selo técnico) e troca is_current numa transação só.';

-- Memória institucional do CalangoGPT: só a Capitania aprova (Vice e
-- selo não), estendendo a guarda da 0028 sem afrouxar o resto.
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

  if new.owner_id is distinct from old.owner_id
     or new.proposed_by is distinct from old.proposed_by
     or new.scope is distinct from old.scope
     or new.scope_id is distinct from old.scope_id
     or new.origin is distinct from old.origin then
    raise exception 'Dono, proponente, escopo e origem da memória são imutáveis.';
  end if;

  if old.status = 'aprovada'
     and (new.content is distinct from old.content
          or new.valid_until is distinct from old.valid_until) then
    raise exception 'Memória aprovada não é editável: arquive e proponha uma nova.';
  end if;

  if new.status is distinct from old.status then
    if new.status in ('aprovada', 'rejeitada') then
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
           auth.uid(), array['capitania']) then
        raise exception 'Memória institucional só a Capitania aprova.';
      end if;
      new.approved_by := case when new.status = 'aprovada'
                              then auth.uid() else null end;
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
    else
      raise exception 'Transição de status de memória não permitida: % -> %.',
        old.status, new.status;
    end if;
  elsif new.approved_by is distinct from old.approved_by then
    raise exception 'approved_by só muda na aprovação.';
  end if;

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
  'Memórias do CalangoGPT (0033): nascem pendentes; aprovar/rejeitar '
  'exige ai.approve_memories de outra pessoa em qualquer escopo '
  '(institucional só a Capitania). Pendente individual é visível para '
  'aprovadores até a decisão. Aprovada não é editável.';

-- ===== 0034_hierarquia_governanca.sql =====
-- Calangoverso: 0034, governança da hierarquia H1+H2 (2026-12-25).
-- Estende a 0029 com as regras aprovadas da proposta de hierarquia.
-- Aplicar depois da 0033, nesta ordem, antes do deploy do código novo.
--
-- Quem concede cada cargo (conceder e remover, mesma autoridade):
--   Capitania, Vice-capitania, Orientador -> só a Capitania
--   Gerente, Membro, Trainee              -> Capitania ou Vice
--   Líder                                 -> Capitania, Vice ou Gerente
--                                            do subsistema (subsistema
--                                            comum entre gerente e pessoa)
--   Selo de Administrador                 -> outro administrador aprova;
--                                            pessoa designada não pode
--                                            ser trainee nem o próprio ator
--   Líder de núcleo de Gestão             -> Capitania, Vice ou Gerente
--                                            de Gestão
--   Função Piloto                         -> Capitania ou Vice
-- Ninguém adiciona cargo a si mesmo, ninguém se autoaprova na fila e
-- ninguém se nomeia líder de núcleo nem concede selo/piloto a si.
--
-- Últimos protegidos (recusa no banco, nomeie o próximo antes):
-- última Capitania, última Vice depois de ocupada, último ativo com
-- members.approve/manage, último administrador (selo), gerente de
-- subsistema ativo que já teve um e líder de núcleo que já teve um.
-- Selo cai se a pessoa virar trainee ou for arquivada, auditado; se
-- for o último selo, a troca/arquivamento é recusado antes.
--
-- RPCs transacionais e auditadas: assign_member_roles_subsystems
-- (refeita), approve_registration/reject_registration (members.approve),
-- grant_system_admin, revoke_system_admin, set_member_pilot,
-- set_nucleo_member e set_nucleo_leader. Escrita direta em
-- system_admins/nucleo_members/profiles.is_pilot continua possível só
-- pelos caminhos estreitos da 0033 (policy + trigger de governança +
-- auditoria), para a interface atual não quebrar; as RPCs são o
-- caminho preferido e registram a ação em audit_logs.
--
-- Slug de interface: a interface canoniza o Líder como
-- 'lider-subsistema' (hífen) e a Vice pode chegar como
-- 'vice_capitania'; as RPCs aceitam os aliases e gravam o slug do
-- banco (lider_subsistema, vice-capitania).

-- ---------------------------------------------------------------------------
-- Helpers internos (sem execute para authenticated/anon/public)
-- ---------------------------------------------------------------------------

create or replace function public.governance_normalize_role_slug(
  p_slug text
)
returns text
language sql
immutable
as $$
  select case lower(btrim(coalesce(p_slug, '')))
    when 'lider-subsistema' then 'lider_subsistema'
    when 'lider' then 'lider_subsistema'
    when 'vice_capitania' then 'vice-capitania'
    else lower(btrim(coalesce(p_slug, '')))
  end;
$$;

revoke execute on function public.governance_normalize_role_slug(text)
  from public, anon, authenticated;

-- O ator da sessão pode conceder/remover este cargo? (Gerente concedendo
-- Líder passa aqui; o subsistema comum é conferido na RPC de cargos.)
create or replace function public.governance_actor_can_grant(p_slug text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case public.governance_normalize_role_slug(p_slug)
    when 'capitania' then
      public.governance_actor_has_role(array['capitania'])
    when 'vice-capitania' then
      public.governance_actor_has_role(array['capitania'])
    when 'orientador' then
      public.governance_actor_has_role(array['capitania'])
    when 'lider_subsistema' then
      public.governance_actor_has_role(
        array['capitania', 'vice-capitania', 'gerente'])
    when 'gerente' then
      public.governance_actor_has_role(array['capitania', 'vice-capitania'])
    when 'membro' then
      public.governance_actor_has_role(array['capitania', 'vice-capitania'])
    when 'trainee' then
      public.governance_actor_has_role(array['capitania', 'vice-capitania'])
    else false
  end;
$$;

revoke execute on function public.governance_actor_can_grant(text)
  from public, anon, authenticated;

-- Contagens de governança (assinatura nova: a da 0029 sai).
drop function if exists public.governance_counts();
create function public.governance_counts()
returns table (
  managers bigint,
  approvers bigint,
  administradores bigint,
  capitanias bigint,
  vices bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.role_permissions rp on rp.role_id = ur.role_id
       join public.permissions perm on perm.id = rp.permission_id
      where p.status = 'ativo' and perm.slug = 'members.manage'),
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.role_permissions rp on rp.role_id = ur.role_id
       join public.permissions perm on perm.id = rp.permission_id
      where p.status = 'ativo' and perm.slug = 'members.approve'),
    (select count(*)
       from public.system_admins sa
       join public.profiles p on p.id = sa.user_id
      where p.status = 'ativo'
        and not exists (
          select 1 from public.user_roles ur
          join public.roles r on r.id = ur.role_id
          where ur.user_id = sa.user_id and r.slug = 'trainee')),
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.roles r on r.id = ur.role_id
      where p.status = 'ativo' and r.slug = 'capitania'),
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.roles r on r.id = ur.role_id
      where p.status = 'ativo' and r.slug = 'vice-capitania');
$$;

revoke execute on function public.governance_counts()
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. Cargos/subsistemas de um membro, transacional e por diferença
-- ---------------------------------------------------------------------------
create or replace function public.assign_member_roles_subsystems(
  p_member_id uuid,
  p_role_slugs text[],
  p_subsystem_ids uuid[],
  p_primary_subsystem_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_actor_is_command boolean;
  v_actor_is_gerente boolean;
  v_current_roles text[];
  v_next_roles text[];
  v_added_roles text[];
  v_removed_roles text[];
  v_changed_roles text[];
  v_current_subs uuid[];
  v_next_subs uuid[];
  v_added_subs uuid[];
  v_removed_subs uuid[];
  v_before record;
  v_post record;
  v_slug text;
  v_sub uuid;
  v_has_seal boolean;
  v_seal_falls boolean;
begin
  if v_actor is null then
    raise exception 'Sessão necessária.';
  end if;
  v_actor_is_command := public.has_permission('members.approve');
  v_actor_is_gerente :=
    public.governance_actor_has_role(array['gerente']);
  if not v_actor_is_command and not v_actor_is_gerente then
    raise exception 'Sem permissão para alterar cargos. Aprovação e concessão de cargo são de Capitania e Vice-capitania; Gerente só concede Líder do subsistema dele.';
  end if;
  if p_member_id is null then
    raise exception 'Membro não informado.';
  end if;

  select * into v_profile
  from public.profiles
  where id = p_member_id
  for update;
  if not found then
    raise exception 'Perfil do membro não encontrado. Cargo e subsistema só são definidos depois da aprovação do cadastro.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));

  -- Estado desejado validado contra o banco, com alias de interface
  -- canonizado e sem duplicata.
  if exists (
    select 1
    from unnest(coalesce(p_role_slugs, '{}'::text[])) as raw
    where raw is null
       or public.governance_normalize_role_slug(raw)
          not in (select slug from public.roles)
  ) then
    raise exception 'Cargo inválido na lista enviada.';
  end if;
  if exists (
    select 1 from unnest(coalesce(p_subsystem_ids, '{}'::uuid[])) as sid
    where sid is null or sid not in (select id from public.subsystems)
  ) then
    raise exception 'Subsistema inválido na lista enviada.';
  end if;
  select coalesce(array_agg(distinct slug), '{}'::text[])
    into v_next_roles
    from (
      select public.governance_normalize_role_slug(raw) as slug
      from unnest(coalesce(p_role_slugs, '{}'::text[])) as raw
    ) normalized;
  select coalesce(array_agg(distinct sid), '{}'::uuid[])
    into v_next_subs
    from unnest(coalesce(p_subsystem_ids, '{}'::uuid[])) as sid;
  if p_primary_subsystem_id is not null
     and not (p_primary_subsystem_id = any (v_next_subs)) then
    raise exception 'O subsistema principal precisa estar entre os subsistemas selecionados.';
  end if;

  select coalesce(array_agg(r.slug), '{}'::text[])
    into v_current_roles
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
   where ur.user_id = p_member_id;
  select coalesce(array_agg(sm.subsystem_id), '{}'::uuid[])
    into v_current_subs
    from public.subsystem_members sm
   where sm.user_id = p_member_id;

  select coalesce(array_agg(slug), '{}'::text[]) into v_added_roles
    from unnest(v_next_roles) as slug
   where slug <> all (v_current_roles);
  select coalesce(array_agg(slug), '{}'::text[]) into v_removed_roles
    from unnest(v_current_roles) as slug
   where slug <> all (v_next_roles);
  v_changed_roles := v_added_roles || v_removed_roles;
  select coalesce(array_agg(sid), '{}'::uuid[]) into v_added_subs
    from unnest(v_next_subs) as sid
   where sid <> all (v_current_subs);
  select coalesce(array_agg(sid), '{}'::uuid[]) into v_removed_subs
    from unnest(v_current_subs) as sid
   where sid <> all (v_next_subs);

  -- Ninguém se eleva.
  if p_member_id = v_actor and cardinality(v_added_roles) > 0 then
    raise exception 'Você não pode adicionar cargos a si mesmo. Peça a Capitania ou à Vice-capitania.';
  end if;

  if not v_actor_is_command then
    -- Gerente sem comando: só Líder, de outra pessoa, do subsistema
    -- dele, sem mexer em subsistema nem principal.
    if cardinality(v_changed_roles) = 0
       and cardinality(v_added_subs) = 0
       and cardinality(v_removed_subs) = 0
       and p_primary_subsystem_id is not distinct from
           v_profile.primary_subsystem_id then
      return; -- nada a fazer
    end if;
    if exists (
      select 1 from unnest(v_changed_roles) as slug
      where slug <> 'lider_subsistema') then
      raise exception 'Gerente só concede ou remove o cargo Líder. Os demais cargos são decisão de Capitania e Vice-capitania.';
    end if;
    if cardinality(v_added_subs) > 0 or cardinality(v_removed_subs) > 0 then
      raise exception 'Gerente não altera subsistemas nesta operação. Peça a Capitania ou à Vice-capitania.';
    end if;
    -- Principal é preservado como está: a interface manda o primeiro
    -- subsistema como principal padrão e isso não pode travar a
    -- concessão de Líder nem trocar o principal pelas mãos do Gerente.
    p_primary_subsystem_id := v_profile.primary_subsystem_id;
    if p_member_id = v_actor then
      raise exception 'Você não pode alterar o próprio cargo de Líder. Peça a Capitania ou à Vice-capitania.';
    end if;
    if not exists (
      select 1
      from public.subsystem_members actor_sm
      join public.subsystem_members target_sm
        on target_sm.subsystem_id = actor_sm.subsystem_id
      where actor_sm.user_id = v_actor
        and target_sm.user_id = p_member_id) then
      raise exception 'Gerente só concede ou remove Líder dentro do próprio subsistema.';
    end if;
  end if;

  -- Autoridade por cargo alterado (conceder e remover).
  foreach v_slug in array v_changed_roles loop
    if not public.governance_actor_can_grant(v_slug) then
      raise exception 'Cargo % só pode ser concedido ou removido por quem tem autoridade sobre ele na hierarquia.',
        (select label from public.roles where slug = v_slug);
    end if;
  end loop;

  if v_profile.status = 'ativo' and cardinality(v_next_roles) = 0 then
    raise exception 'Membro ativo precisa de ao menos um cargo. Selecione um cargo ou arquive o cadastro.';
  end if;

  -- Trainee não lidera núcleo: remover a liderança antes (nomeando o
  -- próximo líder se for o único).
  if 'trainee' = any (v_next_roles)
     and not ('trainee' = any (v_current_roles))
     and exists (
       select 1 from public.nucleo_members nm
       where nm.user_id = p_member_id and nm.is_leader) then
    raise exception 'Esta pessoa lidera um núcleo de Gestão. Nomeie a próxima liderança do núcleo antes de torná-la trainee.';
  end if;

  -- Últimos protegidos: estado resultante calculado antes de gravar.
  -- Só recusa quando a troca derruba uma função que hoje existe.
  select * into v_before from public.governance_counts();
  v_has_seal := exists (
    select 1 from public.system_admins where user_id = p_member_id);
  v_seal_falls := v_has_seal and 'trainee' = any (v_next_roles);
  select
    v_before.capitanias
      - (case when v_profile.status = 'ativo'
                and 'capitania' = any (v_current_roles) then 1 else 0 end)
      + (case when v_profile.status = 'ativo'
                and 'capitania' = any (v_next_roles) then 1 else 0 end)
      as capitanias,
    v_before.vices
      - (case when v_profile.status = 'ativo'
                and 'vice-capitania' = any (v_current_roles) then 1 else 0 end)
      + (case when v_profile.status = 'ativo'
                and 'vice-capitania' = any (v_next_roles) then 1 else 0 end)
      as vices,
    v_before.approvers
      - (case when v_profile.status = 'ativo' and exists (
           select 1 from public.roles r
           join public.role_permissions rp on rp.role_id = r.id
           join public.permissions perm on perm.id = rp.permission_id
           where r.slug = any (v_current_roles)
             and perm.slug = 'members.approve') then 1 else 0 end)
      + (case when v_profile.status = 'ativo' and exists (
           select 1 from public.roles r
           join public.role_permissions rp on rp.role_id = r.id
           join public.permissions perm on perm.id = rp.permission_id
           where r.slug = any (v_next_roles)
             and perm.slug = 'members.approve') then 1 else 0 end)
      as approvers,
    v_before.managers
      - (case when v_profile.status = 'ativo' and exists (
           select 1 from public.roles r
           join public.role_permissions rp on rp.role_id = r.id
           join public.permissions perm on perm.id = rp.permission_id
           where r.slug = any (v_current_roles)
             and perm.slug = 'members.manage') then 1 else 0 end)
      + (case when v_profile.status = 'ativo' and exists (
           select 1 from public.roles r
           join public.role_permissions rp on rp.role_id = r.id
           join public.permissions perm on perm.id = rp.permission_id
           where r.slug = any (v_next_roles)
             and perm.slug = 'members.manage') then 1 else 0 end)
      as managers,
    v_before.administradores
      - (case when v_seal_falls and v_profile.status = 'ativo'
                and not ('trainee' = any (v_current_roles))
              then 1 else 0 end)
      as administradores
  into v_post;

  if v_before.capitanias > 0 and v_post.capitanias = 0 then
    raise exception 'A equipe ficaria sem capitania ativa. Atribua o cargo Capitania a outra pessoa ativa antes.';
  end if;
  if v_before.vices > 0 and v_post.vices = 0 then
    raise exception 'A equipe ficaria sem vice-capitania ativa. Atribua o cargo Vice-capitania a outra pessoa ativa antes.';
  end if;
  if v_before.approvers > 0 and v_post.approvers = 0 then
    raise exception 'A equipe ficaria sem ninguém com permissão de aprovar cadastros. Atribua Capitania ou Vice-capitania a outra pessoa ativa antes.';
  end if;
  if v_before.managers > 0 and v_post.managers = 0 then
    raise exception 'A equipe ficaria sem ninguém com permissão de gerenciar membros. Atribua Capitania ou Vice-capitania a outra pessoa ativa antes.';
  end if;
  if v_before.administradores > 0 and v_post.administradores = 0 then
    raise exception 'A equipe ficaria sem administrador ativo (selo técnico). Aprove o selo de outra pessoa ativa antes.';
  end if;

  -- Gerente de subsistema ativo que já teve um: tirar o cargo ou o
  -- vínculo do último gerente ativo daquele subsistema é recusado.
  if v_profile.status = 'ativo' and 'gerente' = any (v_current_roles) then
    foreach v_sub in array v_current_subs loop
      if 'gerente' = any (v_next_roles) and v_sub = any (v_next_subs) then
        continue;
      end if;
      if exists (
        select 1 from public.subsystems s
        where s.id = v_sub and s.is_active)
         and not exists (
        select 1
        from public.subsystem_members sm
        join public.profiles p on p.id = sm.user_id
        join public.user_roles ur on ur.user_id = sm.user_id
        join public.roles r on r.id = ur.role_id
        where sm.subsystem_id = v_sub
          and sm.user_id <> p_member_id
          and p.status = 'ativo' and r.slug = 'gerente') then
        raise exception 'Um subsistema ativo ficaria sem gerente. Nomeie o próximo gerente do subsistema antes de tirar o atual.';
      end if;
    end loop;
  end if;

  -- Grava por diferença, tudo na mesma transação.
  insert into public.user_roles (user_id, role_id, granted_by)
  select p_member_id, r.id, v_actor
  from public.roles r
  where r.slug = any (v_added_roles)
  on conflict do nothing;
  delete from public.user_roles
  where user_id = p_member_id
    and role_id in (select id from public.roles
                     where slug = any (v_removed_roles));

  insert into public.subsystem_members (user_id, subsystem_id, is_primary)
  select p_member_id, sid, false
  from unnest(v_added_subs) as sid
  on conflict (user_id, subsystem_id) do nothing;
  delete from public.subsystem_members
  where user_id = p_member_id
    and subsystem_id = any (v_removed_subs);

  update public.subsystem_members
     set is_primary = false
   where user_id = p_member_id
     and is_primary
     and subsystem_id is distinct from p_primary_subsystem_id;
  if p_primary_subsystem_id is not null then
    update public.subsystem_members
       set is_primary = true
     where user_id = p_member_id
       and subsystem_id = p_primary_subsystem_id
       and not is_primary;
  end if;
  update public.profiles
     set primary_subsystem_id = p_primary_subsystem_id
   where id = p_member_id
     and primary_subsystem_id is distinct from p_primary_subsystem_id;

  -- Selo cai ao virar trainee, auditado pelos triggers da 0033. A flag
  -- marca que esta RPC já validou o último administrador acima.
  if v_seal_falls then
    perform set_config('app.governance_rpc', 'on', true);
    delete from public.system_admins where user_id = p_member_id;
    perform set_config('app.governance_rpc', 'off', true);
  end if;
end;
$$;

revoke execute on function public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid) from public, anon;
grant execute on function public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid) to authenticated;

comment on function public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid) is
  'Cargos/subsistemas/principal (0034): transacional, por diferença. '
  'Capitania/Vice por members.approve com autoridade por cargo; Gerente '
  'só Líder do próprio subsistema. Sem autoelevação, últimos '
  'protegidos (Capitania, Vice, aprovador, gestor, selo, gerente de '
  'subsistema) e selo caindo ao virar trainee.';

-- ---------------------------------------------------------------------------
-- 2. Arquivamento: ativo para fora não zera a governança e derruba o selo
-- ---------------------------------------------------------------------------
create or replace function public.guard_last_governance_on_archive()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_others record;
  v_roles text[];
  v_sub uuid;
  v_nucleo uuid;
begin
  if old.status <> 'ativo' or new.status = 'ativo' then
    return new;
  end if;
  if auth.uid() is null then
    return new; -- SQL Editor/service role, dono do banco
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));

  select coalesce(array_agg(r.slug), '{}'::text[]) into v_roles
  from public.user_roles ur
  join public.roles r on r.id = ur.role_id
  where ur.user_id = old.id;

  select
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.roles r on r.id = ur.role_id
      where p.status = 'ativo' and p.id <> old.id
        and r.slug = 'capitania') as capitanias,
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.roles r on r.id = ur.role_id
      where p.status = 'ativo' and p.id <> old.id
        and r.slug = 'vice-capitania') as vices,
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.role_permissions rp on rp.role_id = ur.role_id
       join public.permissions perm on perm.id = rp.permission_id
      where p.status = 'ativo' and p.id <> old.id
        and perm.slug = 'members.approve') as approvers,
    (select count(distinct p.id)
       from public.profiles p
       join public.user_roles ur on ur.user_id = p.id
       join public.role_permissions rp on rp.role_id = ur.role_id
       join public.permissions perm on perm.id = rp.permission_id
      where p.status = 'ativo' and p.id <> old.id
        and perm.slug = 'members.manage') as managers,
    (select count(*)
       from public.system_admins sa
       join public.profiles p on p.id = sa.user_id
      where sa.user_id <> old.id and p.status = 'ativo'
        and not exists (
          select 1 from public.user_roles ur
          join public.roles r on r.id = ur.role_id
          where ur.user_id = sa.user_id and r.slug = 'trainee'))
      as administradores
  into v_others;

  if 'capitania' = any (v_roles) and v_others.capitanias = 0 then
    raise exception 'A equipe ficaria sem capitania ativa. Atribua o cargo Capitania a outra pessoa ativa antes de arquivar.';
  end if;
  if 'vice-capitania' = any (v_roles) and v_others.vices = 0 then
    raise exception 'A equipe ficaria sem vice-capitania ativa. Atribua o cargo Vice-capitania a outra pessoa ativa antes de arquivar.';
  end if;
  if exists (
       select 1 from public.roles r
       join public.role_permissions rp on rp.role_id = r.id
       join public.permissions perm on perm.id = rp.permission_id
       where r.slug = any (v_roles) and perm.slug = 'members.approve')
     and v_others.approvers = 0 then
    raise exception 'A equipe ficaria sem ninguém com permissão de aprovar cadastros. Atribua Capitania ou Vice-capitania a outra pessoa ativa antes de arquivar.';
  end if;
  if exists (
       select 1 from public.roles r
       join public.role_permissions rp on rp.role_id = r.id
       join public.permissions perm on perm.id = rp.permission_id
       where r.slug = any (v_roles) and perm.slug = 'members.manage')
     and v_others.managers = 0 then
    raise exception 'A equipe ficaria sem ninguém com permissão de gerenciar membros. Atribua Capitania ou Vice-capitania a outra pessoa ativa antes de arquivar.';
  end if;
  if exists (select 1 from public.system_admins where user_id = old.id)
     and not ('trainee' = any (v_roles))
     and v_others.administradores = 0 then
    raise exception 'A equipe ficaria sem administrador ativo (selo técnico). Aprove o selo de outra pessoa ativa antes de arquivar.';
  end if;

  -- Último gerente ativo de subsistema ativo que já teve um.
  if 'gerente' = any (v_roles) then
    for v_sub in
      select sm.subsystem_id
      from public.subsystem_members sm
      join public.subsystems s on s.id = sm.subsystem_id
      where sm.user_id = old.id and s.is_active
    loop
      if not exists (
        select 1
        from public.subsystem_members sm
        join public.profiles p on p.id = sm.user_id
        join public.user_roles ur on ur.user_id = sm.user_id
        join public.roles r on r.id = ur.role_id
        where sm.subsystem_id = v_sub
          and sm.user_id <> old.id
          and p.status = 'ativo' and r.slug = 'gerente') then
        raise exception 'Um subsistema ativo ficaria sem gerente. Nomeie o próximo gerente do subsistema antes de arquivar o atual.';
      end if;
    end loop;
  end if;

  -- Último líder ativo de núcleo ativo que já teve um.
  for v_nucleo in
    select nm.nucleo_id
    from public.nucleo_members nm
    join public.gestao_nucleos gn on gn.id = nm.nucleo_id
    where nm.user_id = old.id and nm.is_leader and gn.is_active
  loop
    if not exists (
      select 1
      from public.nucleo_members nm
      join public.profiles p on p.id = nm.user_id
      where nm.nucleo_id = v_nucleo and nm.is_leader
        and nm.user_id <> old.id and p.status = 'ativo') then
      raise exception 'Um núcleo de Gestão ficaria sem líder. Nomeie a próxima liderança do núcleo antes de arquivar a atual.';
    end if;
  end loop;

  -- Selo cai ao arquivar, auditado pelos triggers da 0033.
  perform set_config('app.governance_rpc', 'on', true);
  delete from public.system_admins where user_id = old.id;
  perform set_config('app.governance_rpc', 'off', true);
  return new;
end;
$$;

revoke execute on function public.guard_last_governance_on_archive()
  from public, anon, authenticated;

drop trigger if exists profiles_last_governance_guard on public.profiles;
create trigger profiles_last_governance_guard
  before update of status on public.profiles
  for each row execute function public.guard_last_governance_on_archive();

-- ---------------------------------------------------------------------------
-- 3. Aprovação e recusa de cadastro: members.approve, autoridade por
--    cargo concedido, sem autoaprovação
-- ---------------------------------------------------------------------------
create or replace function public.approve_registration(
  p_user_id uuid,
  p_role_slug text,
  p_subsystem_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pending public.pending_registrations%rowtype;
  v_role_id uuid;
  v_slug text := public.governance_normalize_role_slug(p_role_slug);
begin
  if auth.uid() is null or not public.has_permission('members.approve') then
    raise exception 'Sem permissão para aprovar cadastros. Aprovação é poder da Capitania e da Vice-capitania; o selo de Administrador não aprova cadastro.';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Ninguém aprova o próprio cadastro. Peça a Capitania ou à Vice-capitania.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));

  select * into v_pending
  from public.pending_registrations
  where id = p_user_id
  for update;
  if not found then
    raise exception 'Cadastro pendente não encontrado.';
  end if;
  if exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'Já existe perfil para este cadastro. A aprovação não reativa nem sobrescreve perfil existente.';
  end if;

  select id into v_role_id from public.roles where slug = v_slug;
  if v_role_id is null then
    raise exception 'Cargo inválido: %', p_role_slug;
  end if;
  if not public.governance_actor_can_grant(v_slug) then
    raise exception 'Cargo % só pode ser concedido por quem tem autoridade sobre ele na hierarquia.',
      (select label from public.roles where slug = v_slug);
  end if;
  if p_subsystem_id is not null
     and not exists (select 1 from public.subsystems
                      where id = p_subsystem_id) then
    raise exception 'Subsistema inválido.';
  end if;

  insert into public.profiles (id, full_name, email, status, primary_subsystem_id)
  values (v_pending.id, v_pending.full_name, v_pending.email, 'ativo',
          p_subsystem_id);

  insert into public.user_roles (user_id, role_id, granted_by)
  values (p_user_id, v_role_id, auth.uid());

  if p_subsystem_id is not null then
    insert into public.subsystem_members (user_id, subsystem_id, is_primary)
    values (p_user_id, p_subsystem_id, true);
  end if;

  delete from public.pending_registrations where id = p_user_id;

  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (auth.uid(), 'pending_registrations', p_user_id::text,
    'approve_registration',
    jsonb_build_object('role', v_slug, 'subsystem_id', p_subsystem_id));
end;
$$;

revoke execute on function public.approve_registration(uuid, text, uuid)
  from public, anon;
grant execute on function public.approve_registration(uuid, text, uuid)
  to authenticated;

comment on function public.approve_registration(uuid, text, uuid) is
  'Aprovação de cadastro (0034): exige members.approve (Capitania/Vice), '
  'autoridade sobre o cargo concedido, sem autoaprovação; cria perfil '
  'ativo com cargo e subsistema numa transação.';

create or replace function public.reject_registration(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.has_permission('members.approve') then
    raise exception 'Sem permissão para recusar cadastros. Recusa é poder da Capitania e da Vice-capitania.';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Ninguém recusa o próprio cadastro nesta fila.';
  end if;
  delete from public.pending_registrations where id = p_user_id;
  if not found then
    raise exception 'Cadastro pendente não encontrado.';
  end if;
  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (auth.uid(), 'pending_registrations', p_user_id::text,
    'reject_registration', null);
end;
$$;

revoke execute on function public.reject_registration(uuid)
  from public, anon;
grant execute on function public.reject_registration(uuid)
  to authenticated;

comment on function public.reject_registration(uuid) is
  'Recusa de cadastro (0034): exige members.approve (Capitania/Vice) e '
  'registra a decisão em audit_logs.';

-- ---------------------------------------------------------------------------
-- 4. Selo técnico: conceder e remover por RPC auditada
-- ---------------------------------------------------------------------------
create or replace function public.grant_system_admin(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_system_admin(auth.uid()) then
    raise exception 'Selo de Administrador só é concedido por quem já é administrador ativo.';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Ninguém concede o selo de Administrador a si mesmo: outro administrador precisa aprovar.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));
  if exists (select 1 from public.system_admins where user_id = p_user_id) then
    raise exception 'Esta pessoa já tem o selo de Administrador.';
  end if;
  -- A guarda da 0033 confere pessoa ativa e não trainee e grava
  -- granted_by/approved_by a partir do ator.
  insert into public.system_admins (user_id, granted_by, approved_by)
  values (p_user_id, auth.uid(), auth.uid());
  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (auth.uid(), 'system_admins', p_user_id::text,
    'grant_system_admin', null);
end;
$$;

revoke execute on function public.grant_system_admin(uuid)
  from public, anon;
grant execute on function public.grant_system_admin(uuid) to authenticated;

comment on function public.grant_system_admin(uuid) is
  'Concede o selo técnico (0034): outro administrador aprova, pessoa '
  'ativa e não trainee, sem autoconcessão, auditado.';

create or replace function public.revoke_system_admin(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_system_admin(auth.uid()) then
    raise exception 'Selo de Administrador só é removido por quem já é administrador ativo.';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Você não remove o próprio selo de Administrador: outro administrador faz essa troca.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));
  -- A guarda da 0033 protege o último administrador ativo.
  delete from public.system_admins where user_id = p_user_id;
  if not found then
    raise exception 'Esta pessoa não tem o selo de Administrador.';
  end if;
  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (auth.uid(), 'system_admins', p_user_id::text,
    'revoke_system_admin', null);
end;
$$;

revoke execute on function public.revoke_system_admin(uuid)
  from public, anon;
grant execute on function public.revoke_system_admin(uuid) to authenticated;

comment on function public.revoke_system_admin(uuid) is
  'Remove o selo técnico (0034): outro administrador, último '
  'administrador protegido, auditado. O cargo da pessoa não muda.';

-- ---------------------------------------------------------------------------
-- 5. Função Piloto por RPC auditada
-- ---------------------------------------------------------------------------
create or replace function public.set_member_pilot(
  p_user_id uuid,
  p_is_pilot boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.profiles%rowtype;
begin
  if auth.uid() is null
     or not public.governance_actor_has_role(
          array['capitania', 'vice-capitania']) then
    raise exception 'Função Piloto só é concedida ou removida pela Capitania ou pela Vice-capitania.';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Função Piloto não é concedida nem removida pela própria pessoa. Peça a Capitania ou à Vice-capitania.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));
  select * into v_profile from public.profiles
  where id = p_user_id for update;
  if not found then
    raise exception 'Perfil do membro não encontrado.';
  end if;
  if v_profile.status <> 'ativo' then
    raise exception 'Função Piloto só para pessoa ativa na equipe.';
  end if;
  if v_profile.is_pilot = p_is_pilot then
    raise exception '%',
      case when p_is_pilot
        then 'Esta pessoa já tem a função Piloto.'
        else 'Esta pessoa não tem a função Piloto.' end;
  end if;
  perform set_config('app.governance_rpc', 'on', true);
  update public.profiles set is_pilot = p_is_pilot where id = p_user_id;
  perform set_config('app.governance_rpc', 'off', true);
  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (auth.uid(), 'profiles', p_user_id::text, 'set_member_pilot',
    jsonb_build_object('is_pilot', p_is_pilot));
end;
$$;

revoke execute on function public.set_member_pilot(uuid, boolean)
  from public, anon;
grant execute on function public.set_member_pilot(uuid, boolean)
  to authenticated;

comment on function public.set_member_pilot(uuid, boolean) is
  'Função Piloto (0034): Capitania/Vice concede e remove, pessoa ativa, '
  'sem autoconcessão, auditado. O cargo da pessoa não muda.';

-- ---------------------------------------------------------------------------
-- 6. Núcleos de Gestão: vínculo e liderança por RPC auditada
-- ---------------------------------------------------------------------------
create or replace function public.set_nucleo_member(
  p_user_id uuid,
  p_nucleo_id uuid,
  p_is_member boolean,
  p_is_primary boolean default false,
  p_is_leader boolean default false
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.actor_can_manage_nucleos() then
    raise exception 'Vínculo e liderança de núcleo só são alterados por Capitania, Vice-capitania ou Gerente de Gestão.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'Perfil do membro não encontrado.';
  end if;
  if not exists (
    select 1 from public.gestao_nucleos where id = p_nucleo_id) then
    raise exception 'Núcleo de Gestão não encontrado.';
  end if;

  if not p_is_member then
    -- A guarda da 0033 protege o último líder do núcleo.
    delete from public.nucleo_members
    where user_id = p_user_id and nucleo_id = p_nucleo_id;
    if not found then
      raise exception 'Esta pessoa não está neste núcleo.';
    end if;
  else
    -- Principal único: desmarca o anterior antes de marcar o novo.
    if p_is_primary then
      update public.nucleo_members
         set is_primary = false
       where user_id = p_user_id and is_primary
         and nucleo_id <> p_nucleo_id;
    end if;
    insert into public.nucleo_members
      (user_id, nucleo_id, is_primary, is_leader)
    values (p_user_id, p_nucleo_id, p_is_primary, p_is_leader)
    on conflict (user_id, nucleo_id) do update
      set is_primary = excluded.is_primary,
          is_leader = excluded.is_leader;
  end if;

  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (auth.uid(), 'nucleo_members', p_user_id::text, 'set_nucleo_member',
    jsonb_build_object('nucleo_id', p_nucleo_id, 'is_member', p_is_member,
      'is_primary', p_is_primary, 'is_leader', p_is_leader));
end;
$$;

revoke execute on function public.set_nucleo_member(
  uuid, uuid, boolean, boolean, boolean) from public, anon;
grant execute on function public.set_nucleo_member(
  uuid, uuid, boolean, boolean, boolean) to authenticated;

comment on function public.set_nucleo_member(uuid, uuid, boolean, boolean, boolean) is
  'Vínculo de núcleo (0034): Capitania, Vice ou Gerente de Gestão; '
  'principal único, liderança com travas da 0033, auditado.';

create or replace function public.set_nucleo_leader(
  p_nucleo_id uuid,
  p_user_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_has_primary boolean;
begin
  if auth.uid() is null or not public.actor_can_manage_nucleos() then
    raise exception 'Liderança de núcleo só é nomeada por Capitania, Vice-capitania ou Gerente de Gestão.';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Você não pode se nomear líder de núcleo. Peça a Capitania, à Vice-capitania ou ao Gerente de Gestão.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));
  if not exists (
    select 1 from public.gestao_nucleos
    where id = p_nucleo_id and is_active) then
    raise exception 'Núcleo de Gestão ativo não encontrado.';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = p_user_id and status = 'ativo') then
    raise exception 'Nomeie uma pessoa ativa da equipe para liderar o núcleo.';
  end if;

  -- Nova liderança entra primeiro; a anterior sai depois, sem o núcleo
  -- passar por um estado sem líder. A guarda da 0033 confere trainee e
  -- pessoa ativa na escrita.
  select exists (
    select 1 from public.nucleo_members
    where user_id = p_user_id and is_primary) into v_has_primary;
  insert into public.nucleo_members
    (user_id, nucleo_id, is_primary, is_leader)
  values (p_user_id, p_nucleo_id, not v_has_primary, true)
  on conflict (user_id, nucleo_id) do update set is_leader = true;

  update public.nucleo_members
     set is_leader = false
   where nucleo_id = p_nucleo_id and is_leader and user_id <> p_user_id;

  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (auth.uid(), 'nucleo_members', p_user_id::text, 'set_nucleo_leader',
    jsonb_build_object('nucleo_id', p_nucleo_id));
end;
$$;

revoke execute on function public.set_nucleo_leader(uuid, uuid)
  from public, anon;
grant execute on function public.set_nucleo_leader(uuid, uuid)
  to authenticated;

comment on function public.set_nucleo_leader(uuid, uuid) is
  'Liderança de núcleo (0034): Capitania, Vice ou Gerente de Gestão '
  'nomeia pessoa ativa, sem autonomeação; troca sem deixar o núcleo '
  'sem líder, auditado.';

-- ===== 0035_cerca_escopo_base.sql =====
-- Calangoverso: 0035, cerca de escrita por subsistema e núcleo (H3).
-- Base da cerca: configuração de modo, tabela de avisos, função de
-- escopo reutilizável e escrita dos núcleos de Gestão nas áreas deles.
-- Os gatilhos por tabela vêm na 0036. Aplicar depois da 0034.
--
-- Desenho aprovado (proposta de hierarquia, seção 3 item 6): a cerca
-- entra primeiro em MODO AVISO. Escrita fora do escopo é permitida e
-- registrada em scope_fence_warnings (quem, quando, área, ação,
-- registro, subsistema do registro, subsistemas e núcleos da pessoa).
-- A chave scope_fence_settings.mode troca para 'trava' (recusa) sem
-- nova migration; só Capitania com o selo técnico troca, auditado.
--
-- Leitura não ganha cerca nova: segue a matriz vigente (financeiro e
-- dado sensível continuam fechados como já estavam; a cerca não abre
-- leitura nem afrouxa permissão de cargo). A cerca só decide escrita
-- de quem já passou pela permissão do cargo na RLS.
--
-- Escopo de escrita:
--   Capitania e Vice-capitania: equipe toda.
--   Gerente e Líder: próprio subsistema.
--   Membro: próprio subsistema e próprias tarefas.
--   Orientador e Trainee: sem escrita operacional (a matriz já nega;
--     a cerca não afrouxa). Orientador publica comunicado e calendário.
--   Gestão: Financeiro e Recursos Humanos fechados, Marketing aberto;
--     líder de núcleo escreve no núcleo, Gerente de Gestão em todos,
--     membro de Gestão nos núcleos dele.
-- Exceções sem aviso: dependência entre subsistemas, tarefa atribuída
-- à pessoa, compra ligada ao fluxo operacional, emergência detectável
-- (não conformidade crítica), próprio registro e retirada/devolução
-- de estoque. Detalhe por tabela na 0036 e em docs/CERCA-H3.md.
--
-- Contrato com a interface (lib/escopo.ts): scope_fence_settings
-- (linha única legível por pessoa autenticada), scope_fence_warnings
-- (leitura só Capitania e Vice-capitania, escrita só pelo banco) e
-- set_scope_fence_mode(p_mode).

-- ---------------------------------------------------------------------------
-- 1. Colunas de núcleo e de subsistema onde faltavam
-- ---------------------------------------------------------------------------
-- Projeto e tarefa de Gestão nascem ligados a um núcleo (opcional).
alter table public.projects
  add column if not exists nucleo_id uuid
    references public.gestao_nucleos (id) on delete set null;
alter table public.tasks
  add column if not exists nucleo_id uuid
    references public.gestao_nucleos (id) on delete set null;
-- Ferramenta pode pertencer a um subsistema; sem subsistema, a oficina
-- fica fora da cerca (cerca só onde há subsistema do item).
alter table public.tools
  add column if not exists subsystem_id uuid
    references public.subsystems (id) on delete set null;

create index if not exists projects_nucleo_idx
  on public.projects (nucleo_id) where nucleo_id is not null;
create index if not exists tasks_nucleo_idx
  on public.tasks (nucleo_id) where nucleo_id is not null;
create index if not exists tools_subsystem_idx
  on public.tools (subsystem_id) where subsystem_id is not null;

-- ---------------------------------------------------------------------------
-- 2. Configuração do modo (linha única, nasce em aviso)
-- ---------------------------------------------------------------------------
create table if not exists public.scope_fence_settings (
  id boolean primary key default true check (id),
  mode text not null default 'aviso' check (mode in ('aviso', 'trava')),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.scope_fence_settings (id, mode)
values (true, 'aviso')
on conflict (id) do nothing;

alter table public.scope_fence_settings enable row level security;

drop policy if exists scope_fence_settings_select
  on public.scope_fence_settings;
create policy scope_fence_settings_select on public.scope_fence_settings for select to authenticated
  using (auth.uid() is not null);
-- Sem policy de escrita: o modo só muda pela RPC auditada abaixo.

revoke all on public.scope_fence_settings from public, anon;
revoke insert, update, delete on public.scope_fence_settings
  from authenticated;
grant select on public.scope_fence_settings to authenticated;

comment on table public.scope_fence_settings is
  'Modo da cerca de escopo H3 (0035): aviso registra, trava recusa. '
  'Linha única; troca só por set_scope_fence_mode, auditada.';

-- ---------------------------------------------------------------------------
-- 3. Avisos de cerca (escrita fora do escopo em modo aviso)
-- ---------------------------------------------------------------------------
create table if not exists public.scope_fence_warnings (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  area text not null,
  action text not null
    check (action in ('criar', 'editar', 'excluir', 'aprovar')),
  table_name text not null,
  record_id text,
  record_label text,
  subsystem_id uuid references public.subsystems (id) on delete set null,
  nucleo_id uuid references public.gestao_nucleos (id) on delete set null,
  actor_subsystem_ids uuid[] not null default '{}',
  actor_nucleo_ids uuid[] not null default '{}',
  mode text not null default 'aviso' check (mode in ('aviso', 'trava')),
  created_at timestamptz not null default now()
);

create index if not exists scope_fence_warnings_created_idx
  on public.scope_fence_warnings (created_at desc);
create index if not exists scope_fence_warnings_actor_idx
  on public.scope_fence_warnings (actor_id, created_at desc);

alter table public.scope_fence_warnings enable row level security;

-- A policy de leitura dos avisos chama governance_actor_has_role:
-- quem consulta precisa de execute nela (ela só revela os cargos da
-- própria sessão). Sem o grant, a leitura dos avisos quebra com
-- permission denied mesmo para Capitania e Vice.
grant execute on function public.governance_actor_has_role(text[])
  to authenticated;

drop policy if exists scope_fence_warnings_select
  on public.scope_fence_warnings;
create policy scope_fence_warnings_select on public.scope_fence_warnings for select to authenticated
  using (public.governance_actor_has_role(
    array['capitania', 'vice-capitania']));
-- Sem policy de escrita: aviso nasce só do gatilho da cerca (0036),
-- na mesma transação da ação. Aviso não se edita nem se apaga pela API.

revoke all on public.scope_fence_warnings from public, anon;
revoke insert, update, delete on public.scope_fence_warnings
  from authenticated;
grant select on public.scope_fence_warnings to authenticated;

comment on table public.scope_fence_warnings is
  'Avisos da cerca de escopo H3 (0035): escrita fora do escopo em '
  'modo aviso. Leitura só Capitania e Vice-capitania.';

-- ---------------------------------------------------------------------------
-- 4. Helpers de escopo da pessoa da sessão
-- ---------------------------------------------------------------------------
create or replace function public.scope_fence_mode()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select mode from public.scope_fence_settings where id), 'aviso');
$$;

revoke execute on function public.scope_fence_mode() from public, anon;
grant execute on function public.scope_fence_mode() to authenticated;

-- Subsistemas da pessoa: vínculos + subsistema principal da ficha.
create or replace function public.actor_subsystem_ids(p_user uuid)
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(distinct sid), '{}'::uuid[])
  from (
    select sm.subsystem_id as sid
      from public.subsystem_members sm
     where sm.user_id = p_user
    union
    select p.primary_subsystem_id
      from public.profiles p
     where p.id = p_user and p.primary_subsystem_id is not null
  ) s;
$$;

revoke execute on function public.actor_subsystem_ids(uuid)
  from public, anon;
grant execute on function public.actor_subsystem_ids(uuid)
  to authenticated;

create or replace function public.actor_nucleo_ids(p_user uuid)
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(distinct nm.nucleo_id), '{}'::uuid[])
    from public.nucleo_members nm
   where nm.user_id = p_user;
$$;

revoke execute on function public.actor_nucleo_ids(uuid) from public, anon;
grant execute on function public.actor_nucleo_ids(uuid) to authenticated;

-- Gerente do subsistema Gestão comanda os seis núcleos.
create or replace function public.actor_is_gestao_gerente()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.governance_actor_has_role(array['gerente'])
    and exists (
      select 1
        from public.subsystems s
       where s.slug = 'gestao'
         and s.id = any (public.actor_subsystem_ids(auth.uid())));
$$;

revoke execute on function public.actor_is_gestao_gerente()
  from public, anon;
grant execute on function public.actor_is_gestao_gerente()
  to authenticated;

-- A pessoa da sessão escreve neste núcleo de Gestão? Vale vínculo de
-- membro ou de líder do núcleo; Gerente de Gestão vale para todos.
-- Trainee nunca escreve por núcleo, mesmo vinculado para treinar.
create or replace function public.actor_in_nucleo(p_slug text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo'
      and not exists (
        select 1 from public.user_roles ur
        join public.roles r on r.id = ur.role_id
        where ur.user_id = p.id and r.slug = 'trainee')
      and (
        public.actor_is_gestao_gerente()
        or exists (
          select 1
            from public.nucleo_members nm
            join public.gestao_nucleos gn on gn.id = nm.nucleo_id
           where nm.user_id = p.id and gn.slug = p_slug
             and gn.is_active))
    from public.profiles p
    where p.id = auth.uid()
  ), false);
$$;

revoke execute on function public.actor_in_nucleo(text) from public, anon;
grant execute on function public.actor_in_nucleo(text) to authenticated;

comment on function public.actor_in_nucleo(text) is
  'Escrita por núcleo de Gestão (0035): vínculo no núcleo ou Gerente '
  'de Gestão; trainee nunca escreve por núcleo.';

-- Líder deste núcleo específico (registro ligado a núcleo).
create or replace function public.actor_leads_nucleo(p_nucleo_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_nucleo_id is not null
    and coalesce((
      select p.status = 'ativo'
        and not exists (
          select 1 from public.user_roles ur
          join public.roles r on r.id = ur.role_id
          where ur.user_id = p.id and r.slug = 'trainee')
        and (
          public.actor_is_gestao_gerente()
          or exists (
            select 1 from public.nucleo_members nm
             where nm.user_id = p.id
               and nm.nucleo_id = p_nucleo_id
               and nm.is_leader))
      from public.profiles p
      where p.id = auth.uid()
    ), false);
$$;

revoke execute on function public.actor_leads_nucleo(uuid)
  from public, anon;
grant execute on function public.actor_leads_nucleo(uuid)
  to authenticated;

-- Núcleo dono de cada área fechada de Gestão (null = área sem núcleo).
create or replace function public.scope_area_nucleo_slug(p_area text)
returns text
language sql
immutable
as $$
  select case p_area
    when 'financeiro' then 'financeiro-compras-logistica'
    when 'compra' then 'financeiro-compras-logistica'
    when 'patrocinio' then 'patrocinios-parcerias'
    when 'comunicado' then 'marketing-comunicacao-eventos'
    when 'calendario' then 'marketing-comunicacao-eventos'
    when 'membros' then 'recursos-humanos'
    when 'seletivo' then 'recursos-humanos'
    when 'qualidade' then 'qualidade-processos-gestao-conhecimento'
    when 'conhecimento' then 'qualidade-processos-gestao-conhecimento'
    else null
  end;
$$;

revoke execute on function public.scope_area_nucleo_slug(text)
  from public, anon;
grant execute on function public.scope_area_nucleo_slug(text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Função de escopo reutilizável (espelho de lib/escopo.ts)
-- ---------------------------------------------------------------------------
-- Decide se a escrita da sessão está dentro do escopo. Permissão de
-- cargo é outra camada (RLS/matriz): aqui só entra a cerca. Sessão
-- nula (SQL direto, service role, migration) não é cercada, como nos
-- demais caminhos de sistema; a cerca vale para pessoa autenticada.
create or replace function public.scope_actor_in_scope(
  p_area text,
  p_action text,
  p_subsystem_id uuid,
  p_nucleo_id uuid,
  p_owner_id uuid,
  p_assignee_ids uuid[],
  p_linked_subsystem_id uuid,
  p_target_subsystem_ids uuid[]
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_roles text[];
  v_own_subs uuid[];
  v_gestao_id uuid;
  v_area_nucleo text := public.scope_area_nucleo_slug(p_area);
  v_operational boolean;
begin
  if v_actor is null then
    return true;
  end if;

  select coalesce(array_agg(r.slug), '{}')
    into v_roles
    from public.profiles p
    join public.user_roles ur on ur.user_id = p.id
    join public.roles r on r.id = ur.role_id
   where p.id = v_actor and p.status = 'ativo';
  if v_roles is null or cardinality(v_roles) = 0 then
    return false;
  end if;

  -- Comando escreve na equipe toda, em qualquer área.
  if v_roles && array['capitania', 'vice-capitania'] then
    return true;
  end if;

  -- Próprio registro: editar ou excluir o que é seu não gera aviso.
  -- Criar registro novo em outro subsistema não vira próprio só
  -- porque a pessoa é a autora. Na área de membros, a própria ficha
  -- é exceção em qualquer ação.
  if p_owner_id is not null and p_owner_id = v_actor
     and (p_action <> 'criar' or p_area = 'membros') then
    return true;
  end if;

  v_operational := v_roles && array['gerente', 'lider_subsistema', 'membro'];

  -- Tarefa atribuída à pessoa, mesmo de outro subsistema: mover e
  -- concluir a própria tarefa é exceção. Criar tarefa nova em outro
  -- subsistema se atribuindo não é.
  if p_area = 'tarefa' and v_operational and p_action <> 'criar'
     and p_assignee_ids is not null and v_actor = any (p_assignee_ids) then
    return true;
  end if;

  -- Compra ligada: compra da tarefa ou do projeto do subsistema da
  -- pessoa, ou da tarefa atribuída a ela, acompanha o trabalho dela.
  -- Aprovar compra continua cercado pelo subsistema da compra.
  if p_area = 'compra' and v_operational and p_action <> 'aprovar' then
    v_own_subs := public.actor_subsystem_ids(v_actor);
    if (p_linked_subsystem_id is not null
          and p_linked_subsystem_id = any (v_own_subs))
       or (p_assignee_ids is not null
          and v_actor = any (p_assignee_ids)) then
      return true;
    end if;
  end if;

  -- Orientador publica comunicado e calendário, sem escrita
  -- operacional. Trainee aprende e não escreve nestas áreas.
  if 'orientador' = any (v_roles)
     and p_area in ('comunicado', 'calendario') then
    return true;
  end if;
  if not v_operational then
    return false;
  end if;

  v_own_subs := public.actor_subsystem_ids(v_actor);
  select id into v_gestao_id from public.subsystems where slug = 'gestao';

  -- Gerente de Gestão comanda os seis núcleos: área fechada de Gestão,
  -- registro do subsistema Gestão ou de qualquer núcleo estão no
  -- escopo dele. Registro operacional de outro subsistema, não.
  if public.actor_is_gestao_gerente()
     and (v_area_nucleo is not null
          or (v_gestao_id is not null and p_subsystem_id = v_gestao_id)
          or p_nucleo_id is not null) then
    return true;
  end if;

  -- Núcleo da área fechada: Financeiro lança e aprova, Recursos
  -- Humanos cuida de pessoas e seletivos, Patrocínios cuida de
  -- patrocínio, Marketing publica, Qualidade cuida de qualidade e
  -- conhecimento. A área é da equipe: vale também para registro
  -- ligado a outro subsistema (lançamento do caixa, ficha de membro
  -- de Freios pelo RH), porque quem cuida da área é o núcleo.
  -- Compra é a exceção parcial: núcleo Financeiro aprova e acompanha
  -- compra de qualquer subsistema; pedir compra continua sendo do
  -- subsistema que pede (criar fora do próprio subsistema avisa).
  if v_area_nucleo is not null
     and public.actor_in_nucleo(v_area_nucleo)
     and not (p_area = 'compra' and p_action = 'criar'
              and p_subsystem_id is not null
              and not (p_subsystem_id = any (v_own_subs))) then
    return true;
  end if;

  -- Marketing aberto: comunicado e calendário da equipe também são de
  -- qualquer pessoa de Gestão, não só do núcleo de Marketing.
  if p_area in ('comunicado', 'calendario')
     and v_gestao_id is not null
     and v_gestao_id = any (v_own_subs) then
    return true;
  end if;

  -- Planejamento organiza projeto e tarefa de integração: registro
  -- sem subsistema ou de Gestão. Excluir projeto de outro subsistema
  -- continua fora.
  if p_area in ('projeto', 'tarefa') and p_action <> 'excluir'
     and public.actor_in_nucleo(
       'planejamento-estrategico-gestao-projetos')
     and (p_subsystem_id is null
          or (v_gestao_id is not null and p_subsystem_id = v_gestao_id)) then
    return true;
  end if;

  -- Registro ligado a núcleo: quem é do núcleo escreve nele.
  if p_nucleo_id is not null
     and p_nucleo_id = any (public.actor_nucleo_ids(v_actor)) then
    return true;
  end if;

  -- Conhecimento é escrita da equipe para quem já escreve: artigo de
  -- outro subsistema continua aberto, como a proposta prevê.
  if p_area = 'conhecimento' then
    return true;
  end if;

  -- Oficina sem subsistema do item fica fora da cerca.
  if p_area = 'oficina' and p_subsystem_id is null then
    return true;
  end if;

  -- Próprio subsistema: Gerente, Líder e Membro no subsistema deles.
  -- Na área de membros, basta a pessoa alvo ser de um subsistema do
  -- ator (Gerente acompanha o time dele).
  if p_subsystem_id is not null and p_subsystem_id = any (v_own_subs) then
    return true;
  end if;
  if p_area = 'membros' and p_target_subsystem_ids is not null
     and p_target_subsystem_ids && v_own_subs then
    return true;
  end if;

  return false;
end;
$$;

revoke execute on function public.scope_actor_in_scope(
  text, text, uuid, uuid, uuid, uuid[], uuid, uuid[])
  from public, anon;
grant execute on function public.scope_actor_in_scope(
  text, text, uuid, uuid, uuid, uuid[], uuid, uuid[])
  to authenticated;

comment on function public.scope_actor_in_scope(
  text, text, uuid, uuid, uuid, uuid[], uuid, uuid[]) is
  'Cerca de escopo H3 (0035): a escrita da sessão está dentro do '
  'escopo? Espelho de lib/escopo.ts; permissão de cargo é a RLS.';

-- ---------------------------------------------------------------------------
-- 6. Troca de modo: só Capitania com o selo técnico, auditada
-- ---------------------------------------------------------------------------
create or replace function public.set_scope_fence_mode(p_mode text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_before text;
begin
  if v_actor is null then
    raise exception 'Sessão necessária para trocar o modo.';
  end if;
  if p_mode not in ('aviso', 'trava') then
    raise exception 'Modo inválido. Use aviso ou trava.';
  end if;
  if not public.governance_actor_has_role(array['capitania'])
     or not public.is_system_admin(v_actor) then
    raise exception
      'Só a Capitania com o selo técnico de Administrador troca o modo.';
  end if;

  select mode into v_before
    from public.scope_fence_settings where id for update;
  if v_before is null then
    insert into public.scope_fence_settings (id, mode, updated_by)
    values (true, p_mode, v_actor);
    v_before := 'aviso';
  else
    update public.scope_fence_settings
       set mode = p_mode, updated_by = v_actor, updated_at = now()
     where id;
  end if;

  insert into public.audit_logs
    (actor_id, table_name, record_id, action, details)
  values (
    v_actor, 'scope_fence_settings', 'mode', 'set_scope_fence_mode',
    jsonb_build_object('antes', v_before, 'depois', p_mode));

  return p_mode;
end;
$$;

revoke execute on function public.set_scope_fence_mode(text)
  from public, anon;
grant execute on function public.set_scope_fence_mode(text)
  to authenticated;

comment on function public.set_scope_fence_mode(text) is
  'Troca o modo da cerca H3 (0035): só Capitania com selo técnico, '
  'auditado. aviso registra, trava recusa.';

-- ---------------------------------------------------------------------------
-- 7. Escrita dos núcleos nas áreas deles (políticas adicionais)
-- ---------------------------------------------------------------------------
-- A matriz por cargo não expressa núcleo: sem estas políticas, membro
-- do núcleo Financeiro não lançaria financeiro e o de Patrocínios não
-- gerenciaria patrocínio. São políticas permissivas ADICIONAIS, só
-- para quem é do núcleo dono da área (ou Gerente de Gestão). Não
-- afrouxam sensível: saúde, emergência e documentos seguem a matriz.
-- A cerca (0036) continua registrando/recusando escrita fora do
-- escopo de quem escreve por cargo.

-- Financeiro fechado: núcleo Financeiro, Compras e Logística.
drop policy if exists financial_transactions_nucleo_select
  on public.financial_transactions;
create policy financial_transactions_nucleo_select on public.financial_transactions for select to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists financial_transactions_nucleo_insert
  on public.financial_transactions;
create policy financial_transactions_nucleo_insert on public.financial_transactions for insert to authenticated
  with check (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists financial_transactions_nucleo_update
  on public.financial_transactions;
create policy financial_transactions_nucleo_update on public.financial_transactions for update to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'))
  with check (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists financial_transactions_nucleo_delete
  on public.financial_transactions;
create policy financial_transactions_nucleo_delete on public.financial_transactions for delete to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'));

drop policy if exists budgets_nucleo_select on public.budgets;
create policy budgets_nucleo_select on public.budgets for select to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists budgets_nucleo_insert on public.budgets;
create policy budgets_nucleo_insert on public.budgets for insert to authenticated
  with check (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists budgets_nucleo_update on public.budgets;
create policy budgets_nucleo_update on public.budgets for update to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'))
  with check (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists budgets_nucleo_delete on public.budgets;
create policy budgets_nucleo_delete on public.budgets for delete to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'));

-- Compras: núcleo Financeiro vê e decide (aprovar/rejeitar pelo fluxo
-- ou pela escrita direta); excluir compra continua de quem aprova
-- por cargo.
drop policy if exists purchase_requests_nucleo_select
  on public.purchase_requests;
create policy purchase_requests_nucleo_select on public.purchase_requests for select to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists purchase_requests_nucleo_update
  on public.purchase_requests;
create policy purchase_requests_nucleo_update on public.purchase_requests for update to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'))
  with check (public.actor_in_nucleo('financeiro-compras-logistica'));

drop policy if exists suppliers_nucleo_select on public.suppliers;
create policy suppliers_nucleo_select on public.suppliers for select to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists suppliers_nucleo_insert on public.suppliers;
create policy suppliers_nucleo_insert on public.suppliers for insert to authenticated
  with check (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists suppliers_nucleo_update on public.suppliers;
create policy suppliers_nucleo_update on public.suppliers for update to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'))
  with check (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists suppliers_nucleo_delete on public.suppliers;
create policy suppliers_nucleo_delete on public.suppliers for delete to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'));

drop policy if exists quotations_nucleo_select on public.quotations;
create policy quotations_nucleo_select on public.quotations for select to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists quotations_nucleo_insert on public.quotations;
create policy quotations_nucleo_insert on public.quotations for insert to authenticated
  with check (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists quotations_nucleo_update on public.quotations;
create policy quotations_nucleo_update on public.quotations for update to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'))
  with check (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists quotations_nucleo_delete on public.quotations;
create policy quotations_nucleo_delete on public.quotations for delete to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'));

-- Patrocínios: núcleo Patrocínios e Parcerias, sem lançar financeiro.
drop policy if exists sponsors_nucleo_select on public.sponsors;
create policy sponsors_nucleo_select on public.sponsors for select to authenticated
  using (public.actor_in_nucleo('patrocinios-parcerias'));
drop policy if exists sponsors_nucleo_insert on public.sponsors;
create policy sponsors_nucleo_insert on public.sponsors for insert to authenticated
  with check (public.actor_in_nucleo('patrocinios-parcerias'));
drop policy if exists sponsors_nucleo_update on public.sponsors;
create policy sponsors_nucleo_update on public.sponsors for update to authenticated
  using (public.actor_in_nucleo('patrocinios-parcerias'))
  with check (public.actor_in_nucleo('patrocinios-parcerias'));
drop policy if exists sponsors_nucleo_delete on public.sponsors;
create policy sponsors_nucleo_delete on public.sponsors for delete to authenticated
  using (public.actor_in_nucleo('patrocinios-parcerias'));

drop policy if exists sponsorship_interactions_nucleo_select
  on public.sponsorship_interactions;
create policy sponsorship_interactions_nucleo_select on public.sponsorship_interactions for select to authenticated
  using (public.actor_in_nucleo('patrocinios-parcerias'));
drop policy if exists sponsorship_interactions_nucleo_insert
  on public.sponsorship_interactions;
create policy sponsorship_interactions_nucleo_insert on public.sponsorship_interactions for insert to authenticated
  with check (public.actor_in_nucleo('patrocinios-parcerias'));
drop policy if exists sponsorship_interactions_nucleo_update
  on public.sponsorship_interactions;
create policy sponsorship_interactions_nucleo_update on public.sponsorship_interactions for update to authenticated
  using (public.actor_in_nucleo('patrocinios-parcerias'))
  with check (public.actor_in_nucleo('patrocinios-parcerias'));
drop policy if exists sponsorship_interactions_nucleo_delete
  on public.sponsorship_interactions;
create policy sponsorship_interactions_nucleo_delete on public.sponsorship_interactions for delete to authenticated
  using (public.actor_in_nucleo('patrocinios-parcerias'));

-- Marketing aberto: núcleo Marketing publica comunicado e calendário.
drop policy if exists announcements_nucleo_insert
  on public.announcements;
create policy announcements_nucleo_insert on public.announcements for insert to authenticated
  with check (public.actor_in_nucleo('marketing-comunicacao-eventos'));
drop policy if exists announcements_nucleo_update
  on public.announcements;
create policy announcements_nucleo_update on public.announcements for update to authenticated
  using (public.actor_in_nucleo('marketing-comunicacao-eventos'))
  with check (public.actor_in_nucleo('marketing-comunicacao-eventos'));
drop policy if exists announcements_nucleo_delete
  on public.announcements;
create policy announcements_nucleo_delete on public.announcements for delete to authenticated
  using (public.actor_in_nucleo('marketing-comunicacao-eventos'));

drop policy if exists events_nucleo_insert on public.events;
create policy events_nucleo_insert on public.events for insert to authenticated
  with check (public.actor_in_nucleo('marketing-comunicacao-eventos'));
drop policy if exists events_nucleo_update on public.events;
create policy events_nucleo_update on public.events for update to authenticated
  using (public.actor_in_nucleo('marketing-comunicacao-eventos'))
  with check (public.actor_in_nucleo('marketing-comunicacao-eventos'));
drop policy if exists events_nucleo_delete on public.events;
create policy events_nucleo_delete on public.events for delete to authenticated
  using (public.actor_in_nucleo('marketing-comunicacao-eventos'));

drop policy if exists meetings_nucleo_insert on public.meetings;
create policy meetings_nucleo_insert on public.meetings for insert to authenticated
  with check (public.actor_in_nucleo('marketing-comunicacao-eventos'));
drop policy if exists meetings_nucleo_update on public.meetings;
create policy meetings_nucleo_update on public.meetings for update to authenticated
  using (public.actor_in_nucleo('marketing-comunicacao-eventos'))
  with check (public.actor_in_nucleo('marketing-comunicacao-eventos'));
drop policy if exists meetings_nucleo_delete on public.meetings;
create policy meetings_nucleo_delete on public.meetings for delete to authenticated
  using (public.actor_in_nucleo('marketing-comunicacao-eventos'));

-- RH fechado: núcleo Recursos Humanos acompanha seletivos e edita a
-- ficha institucional, sem saúde, emergência nem documentos de
-- terceiros (essas policies não mudam).
drop policy if exists recruitment_processes_nucleo_select
  on public.recruitment_processes;
create policy recruitment_processes_nucleo_select on public.recruitment_processes for select to authenticated
  using (public.actor_in_nucleo('recursos-humanos'));
drop policy if exists recruitment_processes_nucleo_insert
  on public.recruitment_processes;
create policy recruitment_processes_nucleo_insert on public.recruitment_processes for insert to authenticated
  with check (public.actor_in_nucleo('recursos-humanos'));
drop policy if exists recruitment_processes_nucleo_update
  on public.recruitment_processes;
create policy recruitment_processes_nucleo_update on public.recruitment_processes for update to authenticated
  using (public.actor_in_nucleo('recursos-humanos'))
  with check (public.actor_in_nucleo('recursos-humanos'));
drop policy if exists recruitment_processes_nucleo_delete
  on public.recruitment_processes;
create policy recruitment_processes_nucleo_delete on public.recruitment_processes for delete to authenticated
  using (public.actor_in_nucleo('recursos-humanos'));

drop policy if exists candidates_nucleo_select on public.candidates;
create policy candidates_nucleo_select on public.candidates for select to authenticated
  using (public.actor_in_nucleo('recursos-humanos'));
drop policy if exists candidates_nucleo_insert on public.candidates;
create policy candidates_nucleo_insert on public.candidates for insert to authenticated
  with check (public.actor_in_nucleo('recursos-humanos'));
drop policy if exists candidates_nucleo_update on public.candidates;
create policy candidates_nucleo_update on public.candidates for update to authenticated
  using (public.actor_in_nucleo('recursos-humanos'))
  with check (public.actor_in_nucleo('recursos-humanos'));
drop policy if exists candidates_nucleo_delete on public.candidates;
create policy candidates_nucleo_delete on public.candidates for delete to authenticated
  using (public.actor_in_nucleo('recursos-humanos'));

drop policy if exists profiles_nucleo_rh_update on public.profiles;
create policy profiles_nucleo_rh_update on public.profiles for update to authenticated
  using (public.actor_in_nucleo('recursos-humanos'))
  with check (public.actor_in_nucleo('recursos-humanos'));

-- Qualidade: núcleo Qualidade, Processos e Gestão do Conhecimento
-- cuida de não conformidades, requisitos, validações e base de
-- conhecimento.
drop policy if exists nonconformities_nucleo_insert
  on public.nonconformities;
create policy nonconformities_nucleo_insert on public.nonconformities for insert to authenticated
  with check (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'));
drop policy if exists nonconformities_nucleo_update
  on public.nonconformities;
create policy nonconformities_nucleo_update on public.nonconformities for update to authenticated
  using (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'))
  with check (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'));
drop policy if exists nonconformities_nucleo_delete
  on public.nonconformities;
create policy nonconformities_nucleo_delete on public.nonconformities for delete to authenticated
  using (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'));

drop policy if exists requirements_nucleo_insert on public.requirements;
create policy requirements_nucleo_insert on public.requirements for insert to authenticated
  with check (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'));
drop policy if exists requirements_nucleo_update on public.requirements;
create policy requirements_nucleo_update on public.requirements for update to authenticated
  using (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'))
  with check (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'));
drop policy if exists requirements_nucleo_delete on public.requirements;
create policy requirements_nucleo_delete on public.requirements for delete to authenticated
  using (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'));

drop policy if exists validation_records_nucleo_insert
  on public.validation_records;
create policy validation_records_nucleo_insert on public.validation_records for insert to authenticated
  with check (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'));
drop policy if exists validation_records_nucleo_update
  on public.validation_records;
create policy validation_records_nucleo_update on public.validation_records for update to authenticated
  using (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'))
  with check (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'));
drop policy if exists validation_records_nucleo_delete
  on public.validation_records;
create policy validation_records_nucleo_delete on public.validation_records for delete to authenticated
  using (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'));

drop policy if exists knowledge_articles_nucleo_insert
  on public.knowledge_articles;
create policy knowledge_articles_nucleo_insert on public.knowledge_articles for insert to authenticated
  with check (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'));
drop policy if exists knowledge_articles_nucleo_update
  on public.knowledge_articles;
create policy knowledge_articles_nucleo_update on public.knowledge_articles for update to authenticated
  using (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'))
  with check (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'));
drop policy if exists knowledge_articles_nucleo_delete
  on public.knowledge_articles;
create policy knowledge_articles_nucleo_delete on public.knowledge_articles for delete to authenticated
  using (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'));

-- Projetos e tarefas de núcleo: líder do núcleo escreve no projeto do
-- núcleo dele; Planejamento organiza projeto de integração (sem
-- subsistema ou de Gestão). Excluir projeto não ganha política nova.
drop policy if exists projects_nucleo_insert on public.projects;
create policy projects_nucleo_insert on public.projects for insert to authenticated
  with check (
    public.actor_leads_nucleo(nucleo_id)
    or (public.actor_in_nucleo(
          'planejamento-estrategico-gestao-projetos')
        and (subsystem_id is null
             or subsystem_id = (
               select id from public.subsystems where slug = 'gestao'))));
drop policy if exists projects_nucleo_update on public.projects;
create policy projects_nucleo_update on public.projects for update to authenticated
  using (
    public.actor_leads_nucleo(nucleo_id)
    or (public.actor_in_nucleo(
          'planejamento-estrategico-gestao-projetos')
        and (subsystem_id is null
             or subsystem_id = (
               select id from public.subsystems where slug = 'gestao'))))
  with check (
    public.actor_leads_nucleo(nucleo_id)
    or (public.actor_in_nucleo(
          'planejamento-estrategico-gestao-projetos')
        and (subsystem_id is null
             or subsystem_id = (
               select id from public.subsystems where slug = 'gestao'))));

drop policy if exists tasks_nucleo_insert on public.tasks;
create policy tasks_nucleo_insert on public.tasks for insert to authenticated
  with check (
    nucleo_id is not null
    and nucleo_id = any (public.actor_nucleo_ids(auth.uid()))
    and public.has_permission('tasks.manage'));
drop policy if exists tasks_nucleo_update on public.tasks;
create policy tasks_nucleo_update on public.tasks for update to authenticated
  using (
    nucleo_id is not null
    and nucleo_id = any (public.actor_nucleo_ids(auth.uid()))
    and public.has_permission('tasks.manage'))
  with check (
    nucleo_id is not null
    and nucleo_id = any (public.actor_nucleo_ids(auth.uid()))
    and public.has_permission('tasks.manage'));

-- Ficha institucional pelo núcleo de Recursos Humanos (0035): RH edita
-- entrada, temporada e subsistema principal de terceiros, mas não
-- e-mail, status (arquivar é comando) nem função Piloto. Sem
-- members.manage e sem RH, a guarda continua a da 0033.
create or replace function public.guard_profile_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.is_pilot is distinct from old.is_pilot
     and coalesce(current_setting('app.governance_rpc', true), '') <> 'on' then
    if old.id = auth.uid() then
      raise exception 'Função Piloto não é concedida nem removida pela própria pessoa. Peça a Capitania ou à Vice-capitania.';
    end if;
    if not public.governance_actor_has_role(
         array['capitania', 'vice-capitania']) then
      raise exception 'Função Piloto só é concedida ou removida pela Capitania ou pela Vice-capitania.';
    end if;
  end if;
  if not public.has_permission('members.manage') then
    if public.actor_in_nucleo('recursos-humanos')
       and old.id <> auth.uid() then
      -- RH em ficha de terceiro: institucional sim, identidade e
      -- status não.
      if new.email is distinct from old.email
         or new.id is distinct from old.id
         or new.status is distinct from old.status then
        raise exception 'Recursos Humanos edita a ficha institucional, mas não e-mail nem status do membro. Arquivar é decisão da Capitania ou da Vice-capitania.';
      end if;
    elsif new.email is distinct from old.email
       or new.id is distinct from old.id
       or new.entry_date is distinct from old.entry_date
       or new.entry_season_id is distinct from old.entry_season_id
       or new.primary_subsystem_id is distinct from old.primary_subsystem_id
       or (new.status is distinct from old.status
           and new.status <> 'arquivado')
       or (new.status is distinct from old.status
           and old.id <> auth.uid()) then
      raise exception 'Sem permissão para alterar dados institucionais do perfil.';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- ===== 0036_cerca_escopo_gatilhos.sql =====
-- Calangoverso: 0036, gatilhos da cerca de escopo H3 por tabela.
-- Aplicar depois da 0035 (base: configuração, avisos, função de
-- escopo e políticas de núcleo).
--
-- Enforcement: gatilho BEFORE INSERT/UPDATE/DELETE em cada tabela
-- cercada, chamando scope_actor_in_scope (0035). Gatilho, e não só
-- RLS, porque em modo aviso a escrita fora do escopo precisa ser
-- PERMITIDA e REGISTRADA na mesma transação: política de RLS só sabe
-- permitir ou negar, não grava aviso. Em modo trava o mesmo gatilho
-- recusa com mensagem em português, sem nome de tabela.
--
-- RPCs operacionais (op_*, inventory_move, delete_inventory_item,
-- delete_task, set_current_cad_model e as do CalangoGPT que escrevem
-- com a sessão da pessoa) passam pelos mesmos gatilhos: a ação
-- principal é cercada com o escopo de quem chamou, e o efeito
-- colateral do sistema não gera aviso duplicado (lançamento ligado à
-- compra aprovada, saldo de estoque movimentado, status da
-- necessidade refrescado pelo fluxo).
--
-- Áreas cercadas: projeto, tarefa (com checklist, link e
-- dependência), compra (pedido, cotação, fornecedor, necessidade de
-- material), financeiro (lançamento e orçamento), estoque (cadastro,
-- ajuste e exclusão de item), oficina (ferramenta com subsistema),
-- engenharia (documento, versão, mudança, CAD, BOM), qualidade
-- (requisito, validação, não conformidade), membros (ficha
-- institucional e dado pessoal/sensível, sem afrouxar o que já era
-- fechado), patrocínio, comunicado, calendário (evento e reunião),
-- conhecimento e seletivo. Fora da cerca, com motivo, em
-- docs/CERCA-H3.md.
--
-- Exceções sem aviso: dependência entre subsistemas, tarefa atribuída
-- à pessoa, compra ligada à tarefa/projeto do subsistema dela ou à
-- tarefa atribuída (aprovar continua cercado), não conformidade
-- crítica (emergência detectável), próprio registro ao editar/excluir
-- e movimentação de estoque (retirada, devolução, entrada: só o saldo
-- muda). Orientador publica comunicado e calendário.

create or replace function public.scope_fence_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_area text := tg_argv[0];
  v_actor uuid := auth.uid();
  v_row jsonb;
  v_old jsonb;
  v_action text;
  v_record_id text;
  v_label text;
  v_subsystem_id uuid;
  v_old_subsystem_id uuid;
  v_nucleo_id uuid;
  v_owner_id uuid;
  v_assignees uuid[];
  v_linked_subsystem_id uuid;
  v_target_subs uuid[];
  v_in_scope boolean;
  v_mode text;
  v_subsystem_name text;
  v_area_label text;
begin
  -- Sessão nula é caminho de sistema (SQL direto, service role,
  -- migration, seed): a cerca vale para pessoa autenticada.
  if v_actor is null then
    return coalesce(new, old);
  end if;

  v_row := to_jsonb(coalesce(new, old));
  v_old := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  v_action := case tg_op
    when 'INSERT' then 'criar'
    when 'DELETE' then 'excluir'
    else 'editar'
  end;
  v_record_id := v_row ->> 'id';
  v_label := coalesce(
    v_row ->> 'title', v_row ->> 'name', v_row ->> 'full_name',
    v_row ->> 'code', v_row ->> 'description');

  -- Exceções de efeito colateral e de emergência, antes do escopo.
  if tg_table_name = 'inventory_items' and tg_op = 'UPDATE'
     and (v_row - 'quantity' - 'updated_at')
         = (v_old - 'quantity' - 'updated_at') then
    -- Retirada, devolução e entrada mudam só o saldo: livres entre
    -- subsistemas. Cadastro, ajuste e exclusão seguem a cerca.
    return new;
  end if;
  if tg_table_name = 'tasks' and tg_op = 'UPDATE'
     and (v_row - 'depends_on_ids' - 'updated_at')
         = (v_old - 'depends_on_ids' - 'updated_at') then
    -- Sincronização de dependências pelo sistema.
    return new;
  end if;
  if tg_table_name = 'material_needs' and tg_op = 'UPDATE'
     and coalesce(current_setting('app.op_rpc', true), '') = 'on'
     and (v_row - 'status' - 'updated_at')
         = (v_old - 'status' - 'updated_at') then
    -- Status da necessidade refrescado pelo fluxo operacional.
    return new;
  end if;
  if tg_table_name = 'financial_transactions'
     and (v_row ->> 'purchase_request_id') is not null
     and coalesce(current_setting('app.op_rpc', true), '') = 'on' then
    -- Lançamento nascido da aprovação da compra: compra ligada ao
    -- fluxo operacional. A decisão da compra em si é cercada.
    return coalesce(new, old);
  end if;
  if tg_table_name = 'cad_models' and tg_op = 'UPDATE'
     and (v_row ->> 'is_current') = 'false'
     and (v_row - 'is_current' - 'updated_at')
         = (v_old - 'is_current' - 'updated_at') then
    -- Desativar o modelo anterior ao trocar o atual: a ativação do
    -- novo é a ação cercada, sem aviso duplicado.
    return new;
  end if;
  if tg_table_name = 'nonconformities' and tg_op <> 'DELETE'
     and (v_row ->> 'severity') = 'critica' then
    -- Emergência detectável: não conformidade crítica se registra
    -- primeiro e se confere depois.
    return new;
  end if;

  -- Subsistema, núcleo, dono e vínculos do registro.
  v_subsystem_id := nullif(v_row ->> 'subsystem_id', '')::uuid;
  v_nucleo_id := nullif(v_row ->> 'nucleo_id', '')::uuid;
  v_owner_id := coalesce(
    nullif(v_row ->> 'owner_id', '')::uuid,
    nullif(v_row ->> 'author_id', '')::uuid,
    nullif(v_row ->> 'requested_by', '')::uuid,
    nullif(v_row ->> 'member_id', '')::uuid,
    nullif(v_row ->> 'uploaded_by', '')::uuid,
    nullif(v_row ->> 'responsible_id', '')::uuid,
    nullif(v_row ->> 'created_by', '')::uuid);

  if tg_table_name = 'tasks' then
    select coalesce(array_agg(x::uuid), '{}')
      into v_assignees
      from jsonb_array_elements_text(
        coalesce(v_row -> 'assignee_ids', '[]'::jsonb)) as x;
    if tg_op = 'UPDATE' then
      select coalesce(array_agg(distinct x::uuid), '{}')
        into v_assignees
        from (
          select jsonb_array_elements_text(
            coalesce(v_row -> 'assignee_ids', '[]'::jsonb)) as x
          union
          select jsonb_array_elements_text(
            coalesce(v_old -> 'assignee_ids', '[]'::jsonb))
        ) s;
    end if;
  elsif tg_table_name in ('task_checklist_items', 'task_links') then
    select t.subsystem_id, t.nucleo_id, t.assignee_ids
      into v_subsystem_id, v_nucleo_id, v_assignees
      from public.tasks t
     where t.id = nullif(v_row ->> 'task_id', '')::uuid;
  elsif tg_table_name = 'task_dependencies' then
    declare
      v_pred_sub uuid;
      v_succ_sub uuid;
    begin
      select subsystem_id into v_pred_sub from public.tasks
       where id = nullif(v_row ->> 'predecessor_id', '')::uuid;
      select subsystem_id into v_succ_sub from public.tasks
       where id = nullif(v_row ->> 'successor_id', '')::uuid;
      if v_pred_sub is not null and v_succ_sub is not null
         and v_pred_sub <> v_succ_sub then
        -- Dependência entre subsistemas é integração, sem aviso.
        return coalesce(new, old);
      end if;
      v_subsystem_id := coalesce(v_pred_sub, v_succ_sub);
    end;
  elsif tg_table_name = 'document_versions' then
    select d.subsystem_id into v_subsystem_id
      from public.documents d
     where d.id = nullif(v_row ->> 'document_id', '')::uuid;
  elsif tg_table_name = 'quotations' then
    select pr.subsystem_id into v_subsystem_id
      from public.purchase_requests pr
     where pr.id = nullif(v_row ->> 'purchase_request_id', '')::uuid;
  elsif tg_table_name = 'purchase_requests' then
    if tg_op = 'UPDATE'
       and (v_row ->> 'status') in ('aprovada', 'rejeitada')
       and (v_old ->> 'status') is distinct from (v_row ->> 'status')
    then
      v_action := 'aprovar';
    end if;
    select t.subsystem_id, t.assignee_ids
      into v_linked_subsystem_id, v_assignees
      from public.tasks t
     where t.id = nullif(v_row ->> 'task_id', '')::uuid;
    if v_linked_subsystem_id is null then
      select pr.subsystem_id into v_linked_subsystem_id
        from public.projects pr
       where pr.id = nullif(v_row ->> 'project_id', '')::uuid;
    end if;
    if v_linked_subsystem_id is null
       and (v_row ->> 'material_need_id') is not null then
      select t.subsystem_id, t.assignee_ids
        into v_linked_subsystem_id, v_assignees
        from public.material_needs mn
        join public.tasks t on t.id = mn.task_id
       where mn.id = nullif(v_row ->> 'material_need_id', '')::uuid;
    end if;
  elsif tg_table_name = 'material_needs' then
    select t.subsystem_id, t.assignee_ids
      into v_linked_subsystem_id, v_assignees
      from public.tasks t
     where t.id = nullif(v_row ->> 'task_id', '')::uuid;
    v_subsystem_id := coalesce(v_subsystem_id, v_linked_subsystem_id);
  elsif tg_table_name = 'candidates' then
    select s.id into v_subsystem_id
      from public.subsystems s
     where lower(s.name) = lower(coalesce(v_row ->> 'subsystem_interest', ''))
        or s.slug = (v_row ->> 'subsystem_interest')
     limit 1;
  elsif tg_table_name = 'cad_component_links'
        and v_subsystem_id is null then
    select s.id into v_subsystem_id
      from public.subsystems s
     where s.slug = (v_row ->> 'subsystem_slug')
     limit 1;
  elsif tg_table_name = 'profiles' then
    v_owner_id := nullif(v_row ->> 'id', '')::uuid;
    v_target_subs := public.actor_subsystem_ids(v_owner_id);
    v_subsystem_id := nullif(v_row ->> 'primary_subsystem_id', '')::uuid;
  elsif tg_table_name in (
      'member_personal_data', 'member_health_data',
      'member_emergency_contacts') then
    v_target_subs := public.actor_subsystem_ids(v_owner_id);
    select p.primary_subsystem_id into v_subsystem_id
      from public.profiles p where p.id = v_owner_id;
  end if;

  v_in_scope := public.scope_actor_in_scope(
    v_area, v_action, v_subsystem_id, v_nucleo_id, v_owner_id,
    v_assignees, v_linked_subsystem_id, v_target_subs);

  -- Mover o registro para outro subsistema confere os dois lados:
  -- tirar do subsistema alheio também é escrita fora do escopo.
  if v_in_scope and tg_op = 'UPDATE' then
    v_old_subsystem_id := nullif(v_old ->> 'subsystem_id', '')::uuid;
    if v_old_subsystem_id is not null
       and v_old_subsystem_id is distinct from v_subsystem_id
       and not public.scope_actor_in_scope(
         v_area, v_action, v_old_subsystem_id, v_nucleo_id, v_owner_id,
         v_assignees, v_linked_subsystem_id, v_target_subs) then
      v_in_scope := false;
      v_subsystem_id := v_old_subsystem_id;
    end if;
  end if;

  if v_in_scope then
    return coalesce(new, old);
  end if;

  v_mode := public.scope_fence_mode();
  if v_mode = 'trava' then
    select name into v_subsystem_name
      from public.subsystems where id = v_subsystem_id;
    v_area_label := case v_area
      when 'projeto' then 'projeto'
      when 'tarefa' then 'tarefa'
      when 'compra' then 'compra'
      when 'financeiro' then 'financeiro'
      when 'estoque' then 'estoque'
      when 'oficina' then 'oficina'
      when 'engenharia' then 'engenharia'
      when 'qualidade' then 'qualidade'
      when 'membros' then 'membros'
      when 'patrocinio' then 'patrocínio'
      when 'comunicado' then 'comunicado'
      when 'calendario' then 'calendário'
      when 'conhecimento' then 'conhecimento'
      when 'seletivo' then 'processo seletivo'
      else 'registro'
    end;
    raise exception
      'Ação recusada pela cerca de escopo: este registro de % %fora do seu escopo. Peça a quem é do subsistema ou à Capitania.',
      v_area_label,
      case when v_subsystem_name is not null
        then 'é do subsistema ' || v_subsystem_name || ', '
        else 'está ' end;
  end if;

  insert into public.scope_fence_warnings (
    actor_id, area, action, table_name, record_id, record_label,
    subsystem_id, nucleo_id, actor_subsystem_ids, actor_nucleo_ids,
    mode)
  values (
    v_actor, v_area, v_action, tg_table_name, v_record_id,
    left(v_label, 200), v_subsystem_id, v_nucleo_id,
    public.actor_subsystem_ids(v_actor),
    public.actor_nucleo_ids(v_actor), 'aviso');

  return coalesce(new, old);
end;
$$;

revoke execute on function public.scope_fence_trigger()
  from public, anon, authenticated;

comment on function public.scope_fence_trigger() is
  'Gatilho da cerca de escopo H3 (0036): modo aviso registra em '
  'scope_fence_warnings, modo trava recusa em português.';

-- Gatilhos por tabela cercada (área no argumento).
drop trigger if exists scope_fence_projects on public.projects;
create trigger scope_fence_projects
  before insert or update or delete on public.projects
  for each row execute function public.scope_fence_trigger('projeto');
drop trigger if exists scope_fence_tasks on public.tasks;
create trigger scope_fence_tasks
  before insert or update or delete on public.tasks
  for each row execute function public.scope_fence_trigger('tarefa');
drop trigger if exists scope_fence_task_checklist_items on public.task_checklist_items;
create trigger scope_fence_task_checklist_items
  before insert or update or delete on public.task_checklist_items
  for each row execute function public.scope_fence_trigger('tarefa');
drop trigger if exists scope_fence_task_links on public.task_links;
create trigger scope_fence_task_links
  before insert or update or delete on public.task_links
  for each row execute function public.scope_fence_trigger('tarefa');
drop trigger if exists scope_fence_task_dependencies on public.task_dependencies;
create trigger scope_fence_task_dependencies
  before insert or update or delete on public.task_dependencies
  for each row execute function public.scope_fence_trigger('tarefa');
drop trigger if exists scope_fence_purchase_requests on public.purchase_requests;
create trigger scope_fence_purchase_requests
  before insert or update or delete on public.purchase_requests
  for each row execute function public.scope_fence_trigger('compra');
drop trigger if exists scope_fence_quotations on public.quotations;
create trigger scope_fence_quotations
  before insert or update or delete on public.quotations
  for each row execute function public.scope_fence_trigger('compra');
drop trigger if exists scope_fence_suppliers on public.suppliers;
create trigger scope_fence_suppliers
  before insert or update or delete on public.suppliers
  for each row execute function public.scope_fence_trigger('compra');
drop trigger if exists scope_fence_material_needs on public.material_needs;
create trigger scope_fence_material_needs
  before insert or update or delete on public.material_needs
  for each row execute function public.scope_fence_trigger('compra');
drop trigger if exists scope_fence_financial_transactions on public.financial_transactions;
create trigger scope_fence_financial_transactions
  before insert or update or delete on public.financial_transactions
  for each row execute function public.scope_fence_trigger('financeiro');
drop trigger if exists scope_fence_budgets on public.budgets;
create trigger scope_fence_budgets
  before insert or update or delete on public.budgets
  for each row execute function public.scope_fence_trigger('financeiro');
drop trigger if exists scope_fence_inventory_items on public.inventory_items;
create trigger scope_fence_inventory_items
  before insert or update or delete on public.inventory_items
  for each row execute function public.scope_fence_trigger('estoque');
drop trigger if exists scope_fence_tools on public.tools;
create trigger scope_fence_tools
  before insert or update or delete on public.tools
  for each row execute function public.scope_fence_trigger('oficina');
drop trigger if exists scope_fence_bom_items on public.bom_items;
create trigger scope_fence_bom_items
  before insert or update or delete on public.bom_items
  for each row execute function public.scope_fence_trigger('engenharia');
drop trigger if exists scope_fence_documents on public.documents;
create trigger scope_fence_documents
  before insert or update or delete on public.documents
  for each row execute function public.scope_fence_trigger('engenharia');
drop trigger if exists scope_fence_document_versions on public.document_versions;
create trigger scope_fence_document_versions
  before insert or update or delete on public.document_versions
  for each row execute function public.scope_fence_trigger('engenharia');
drop trigger if exists scope_fence_engineering_changes on public.engineering_changes;
create trigger scope_fence_engineering_changes
  before insert or update or delete on public.engineering_changes
  for each row execute function public.scope_fence_trigger('engenharia');
drop trigger if exists scope_fence_cad_models on public.cad_models;
create trigger scope_fence_cad_models
  before insert or update or delete on public.cad_models
  for each row execute function public.scope_fence_trigger('engenharia');
drop trigger if exists scope_fence_cad_component_links on public.cad_component_links;
create trigger scope_fence_cad_component_links
  before insert or update or delete on public.cad_component_links
  for each row execute function public.scope_fence_trigger('engenharia');
drop trigger if exists scope_fence_requirements on public.requirements;
create trigger scope_fence_requirements
  before insert or update or delete on public.requirements
  for each row execute function public.scope_fence_trigger('qualidade');
drop trigger if exists scope_fence_validation_records on public.validation_records;
create trigger scope_fence_validation_records
  before insert or update or delete on public.validation_records
  for each row execute function public.scope_fence_trigger('qualidade');
drop trigger if exists scope_fence_nonconformities on public.nonconformities;
create trigger scope_fence_nonconformities
  before insert or update or delete on public.nonconformities
  for each row execute function public.scope_fence_trigger('qualidade');
drop trigger if exists scope_fence_profiles on public.profiles;
create trigger scope_fence_profiles
  before insert or update or delete on public.profiles
  for each row execute function public.scope_fence_trigger('membros');
drop trigger if exists scope_fence_member_personal_data on public.member_personal_data;
create trigger scope_fence_member_personal_data
  before insert or update or delete on public.member_personal_data
  for each row execute function public.scope_fence_trigger('membros');
drop trigger if exists scope_fence_member_health_data on public.member_health_data;
create trigger scope_fence_member_health_data
  before insert or update or delete on public.member_health_data
  for each row execute function public.scope_fence_trigger('membros');
drop trigger if exists scope_fence_member_emergency_contacts on public.member_emergency_contacts;
create trigger scope_fence_member_emergency_contacts
  before insert or update or delete on public.member_emergency_contacts
  for each row execute function public.scope_fence_trigger('membros');
drop trigger if exists scope_fence_sponsors on public.sponsors;
create trigger scope_fence_sponsors
  before insert or update or delete on public.sponsors
  for each row execute function public.scope_fence_trigger('patrocinio');
drop trigger if exists scope_fence_sponsorship_interactions on public.sponsorship_interactions;
create trigger scope_fence_sponsorship_interactions
  before insert or update or delete on public.sponsorship_interactions
  for each row execute function public.scope_fence_trigger('patrocinio');
drop trigger if exists scope_fence_announcements on public.announcements;
create trigger scope_fence_announcements
  before insert or update or delete on public.announcements
  for each row execute function public.scope_fence_trigger('comunicado');
drop trigger if exists scope_fence_events on public.events;
create trigger scope_fence_events
  before insert or update or delete on public.events
  for each row execute function public.scope_fence_trigger('calendario');
drop trigger if exists scope_fence_meetings on public.meetings;
create trigger scope_fence_meetings
  before insert or update or delete on public.meetings
  for each row execute function public.scope_fence_trigger('calendario');
drop trigger if exists scope_fence_knowledge_articles on public.knowledge_articles;
create trigger scope_fence_knowledge_articles
  before insert or update or delete on public.knowledge_articles
  for each row execute function public.scope_fence_trigger('conhecimento');
drop trigger if exists scope_fence_candidates on public.candidates;
create trigger scope_fence_candidates
  before insert or update or delete on public.candidates
  for each row execute function public.scope_fence_trigger('seletivo');
drop trigger if exists scope_fence_recruitment_processes on public.recruitment_processes;
create trigger scope_fence_recruitment_processes
  before insert or update or delete on public.recruitment_processes
  for each row execute function public.scope_fence_trigger('seletivo');

-- ===== 0037_solicitacoes_cargo.sql =====
-- Calangoverso: 0037, solicitações de mudança de cargo e edição direta
-- do administrador (2026-12-25). Aditiva e idempotente. Aplicar depois
-- da 0036. Não apaga dado e não muda a concessão direta H2.
--
-- Regra nova de Marcelo:
-- 1. Administrador ativo (selo em system_admins, perfil ativo, sem ser
--    trainee) edita cargo e subsistemas de qualquer pessoa, inclusive
--    o próprio cargo, direto pela RPC assign_member_roles_subsystems,
--    sem autoridade por cargo e sem trava de autoelevação. Continuam
--    valendo: validação de cargo/subsistema/principal, membro ativo
--    com ao menos um cargo, trainee não lidera núcleo, últimos
--    protegidos (Capitania, Vice ocupada, aprovador, gestor, selo e
--    gerente de subsistema) e selo caindo ao virar trainee. A edição
--    direta do administrador com mudança real grava auditoria
--    explícita em audit_logs (ator, alvo, antes e depois).
-- 2. Quem não é administrador e não tem autoridade direta H2 sobre a
--    mudança solicita por request_role_change e aguarda um
--    administrador autorizar em decide_role_change_request. A
--    concessão direta H2 de Capitania, Vice e Gerente continua igual:
--    solicitação é o caminho de quem não tem autoridade direta, não
--    substitui a concessão de quem tem. Administrador não solicita:
--    a RPC recusa e orienta a edição direta.
-- 3. Solicitar para si: qualquer pessoa ativa. Solicitar para outra
--    pessoa: só Capitania, Vice-capitania, Gerente ou Líder. Alvo
--    precisa estar ativo, cargo pedido válido e ao menos um,
--    justificativa obrigatória, mudança real em relação ao estado
--    atual e no máximo uma solicitação pendente por alvo.
-- 4. Decidir: só administrador ativo, nunca a própria solicitação e
--    nunca solicitação sobre si mesmo (nesse caso edita direto ou
--    outro administrador decide). Recusa exige nota; aprovação aceita
--    nota opcional. Na aprovação, se os cargos atuais do alvo mudaram
--    desde o snapshot da solicitação, a aprovação é recusada com
--    erro pedindo nova solicitação e nada é sobrescrito; a
--    solicitação continua pendente para o administrador recusar com
--    nota ou o solicitante cancelar. A aplicação aprovada usa as
--    mesmas proteções de últimos e de selo da edição direta.
-- 5. Cancelar: só o solicitante, só pendente. O cancelamento grava
--    decided_by com o solicitante e decided_at, para a linha não
--    ficar sem desfecho registrado.
--
-- Semântica de subsistemas no pedido: requested_subsystem_ids nulo
-- significa manter os subsistemas atuais do alvo na aprovação;
-- lista enviada (inclusive vazia) é o conjunto desejado exato.
-- requested_primary_subsystem_id só acompanha lista enviada e precisa
-- estar nela; lista enviada com principal nulo remove o principal.
-- O snapshot conferido na aprovação é o de cargos, como pedido; não
-- há snapshot de subsistemas na tabela.
--
-- Refatoração: o corpo da assign_member_roles_subsystems da 0034 foi
-- extraído para a função interna
-- governance_apply_member_roles_subsystems, com dois parâmetros a
-- mais: p_bypass_authority (verdadeiro só na edição direta do
-- administrador e na aplicação de solicitação aprovada, pulando
-- autoridade por cargo, autoelevação e a cerca do Gerente, sem pular
-- validação nem últimos protegidos) e p_audit_action (auditoria
-- explícita quando informada e houve mudança). A RPC pública mantém
-- a assinatura e, para quem não é administrador, o comportamento H2
-- exato da 0034. A função interna não tem execute para
-- authenticated, anon nem public.
--
-- Notificações usam o schema real da 0001: notifications(user_id,
-- title, body, href, is_read). href aponta para /administracao, rota
-- existente. Auditoria usa audit_logs(actor_id, table_name,
-- record_id, action, details), também da 0001.

-- ---------------------------------------------------------------------------
-- 1. Helper do selo ativo, com a sessão como padrão
-- ---------------------------------------------------------------------------
-- is_system_admin(uuid) da 0033 já exige perfil ativo, linha em
-- system_admins e ausência do cargo trainee. Este helper só dá o nome
-- claro e o padrão auth.uid() para policy e RPCs desta migration.
create or replace function public.is_active_system_admin(
  p_user uuid default auth.uid()
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_system_admin(p_user);
$$;

revoke execute on function public.is_active_system_admin(uuid)
  from public, anon;
grant execute on function public.is_active_system_admin(uuid)
  to authenticated;

comment on function public.is_active_system_admin(uuid) is
  'Administrador ativo (0037): selo em system_admins, perfil ativo e '
  'sem cargo trainee. Sem argumento, avalia a pessoa da sessão.';

-- ---------------------------------------------------------------------------
-- 2. Tabela de solicitações: leitura estreita, escrita só pelas RPCs
-- ---------------------------------------------------------------------------
create table if not exists public.role_change_requests (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null
    references public.profiles (id) on delete cascade,
  requested_by uuid not null
    references public.profiles (id) on delete cascade,
  current_role_slugs text[] not null default '{}'::text[],
  requested_role_slugs text[] not null
    check (cardinality(requested_role_slugs) > 0),
  requested_subsystem_ids uuid[],
  requested_primary_subsystem_id uuid,
  justification text not null check (btrim(justification) <> ''),
  status text not null default 'pendente'
    check (status in ('pendente', 'aprovada', 'recusada', 'cancelada')),
  decided_by uuid references public.profiles (id) on delete set null,
  decision_note text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  check ((status = 'pendente') = (decided_at is null)),
  check (
    requested_primary_subsystem_id is null
    or (
      requested_subsystem_ids is not null
      and requested_primary_subsystem_id = any (requested_subsystem_ids)
    )
  )
);

comment on table public.role_change_requests is
  'Solicitações de mudança de cargo (0037): quem não tem autoridade '
  'direta H2 pede e um administrador ativo autoriza ou recusa. '
  'current_role_slugs é o snapshot dos cargos do alvo no pedido, '
  'conferido de novo na aprovação. requested_subsystem_ids nulo '
  'mantém os subsistemas atuais na aprovação; lista enviada é o '
  'conjunto desejado exato. Escrita só pelas RPCs '
  'request_role_change, decide_role_change_request e '
  'cancel_role_change_request; leitura só solicitante, alvo ou '
  'administrador ativo.';

create index if not exists role_change_requests_member_status_idx
  on public.role_change_requests (member_id, status);
create index if not exists role_change_requests_requester_status_idx
  on public.role_change_requests (requested_by, status);
create index if not exists role_change_requests_status_created_idx
  on public.role_change_requests (status, created_at desc);
-- Uma pendente por alvo, também no índice: a RPC confere antes com
-- mensagem clara e este índice fecha a corrida entre pedidos.
create unique index if not exists role_change_requests_one_pending_idx
  on public.role_change_requests (member_id)
  where status = 'pendente';

alter table public.role_change_requests enable row level security;

drop policy if exists role_change_requests_select
  on public.role_change_requests;
create policy role_change_requests_select
  on public.role_change_requests
  for select to authenticated
  using (
    requested_by = auth.uid()
    or member_id = auth.uid()
    or public.is_active_system_admin(auth.uid())
  );
-- Sem policy de insert, update ou delete: escrita direta não existe,
-- nem para administrador. As RPCs security definer são o único caminho.

revoke all on public.role_change_requests from public, anon, authenticated;
revoke insert, update, delete on public.role_change_requests
  from authenticated, anon;
grant select on public.role_change_requests to authenticated;
grant all on public.role_change_requests to service_role;

-- ---------------------------------------------------------------------------
-- 3. Aplicação de cargos e subsistemas: corpo da 0034 extraído
-- ---------------------------------------------------------------------------
-- p_bypass_authority verdadeiro pula somente a autoridade por cargo,
-- a trava de autoelevação e a cerca do Gerente. Validação, membro
-- ativo com cargo, trainee líder de núcleo, últimos protegidos e selo
-- caindo ao virar trainee valem nos dois modos. Com bypass, os cargos
-- pedidos ficam restritos aos sete da hierarquia, mesmo se um slug
-- legado ainda existir na tabela roles.
create or replace function public.governance_apply_member_roles_subsystems(
  p_actor_id uuid,
  p_member_id uuid,
  p_role_slugs text[],
  p_subsystem_ids uuid[],
  p_primary_subsystem_id uuid,
  p_bypass_authority boolean,
  p_audit_action text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := p_actor_id;
  v_profile public.profiles%rowtype;
  v_actor_is_command boolean;
  v_actor_is_gerente boolean;
  v_current_roles text[];
  v_next_roles text[];
  v_added_roles text[];
  v_removed_roles text[];
  v_changed_roles text[];
  v_current_subs uuid[];
  v_next_subs uuid[];
  v_added_subs uuid[];
  v_removed_subs uuid[];
  v_primary_before uuid;
  v_before record;
  v_post record;
  v_slug text;
  v_sub uuid;
  v_has_seal boolean;
  v_seal_falls boolean;
begin
  if v_actor is null then
    raise exception 'Sessão necessária.';
  end if;
  v_actor_is_command := public.has_permission('members.approve');
  v_actor_is_gerente :=
    public.governance_actor_has_role(array['gerente']);
  if not p_bypass_authority
     and not v_actor_is_command and not v_actor_is_gerente then
    raise exception 'Sem permissão para alterar cargos. Aprovação e concessão de cargo são de Capitania e Vice-capitania; Gerente só concede Líder do subsistema dele.';
  end if;
  if p_member_id is null then
    raise exception 'Membro não informado.';
  end if;

  select * into v_profile
  from public.profiles
  where id = p_member_id
  for update;
  if not found then
    raise exception 'Perfil do membro não encontrado. Cargo e subsistema só são definidos depois da aprovação do cadastro.';
  end if;
  v_primary_before := v_profile.primary_subsystem_id;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));

  -- Estado desejado validado contra o banco, com alias de interface
  -- canonizado e sem duplicata.
  if exists (
    select 1
    from unnest(coalesce(p_role_slugs, '{}'::text[])) as raw
    where raw is null
       or public.governance_normalize_role_slug(raw)
          not in (select slug from public.roles)
  ) then
    raise exception 'Cargo inválido na lista enviada.';
  end if;
  if exists (
    select 1 from unnest(coalesce(p_subsystem_ids, '{}'::uuid[])) as sid
    where sid is null or sid not in (select id from public.subsystems)
  ) then
    raise exception 'Subsistema inválido na lista enviada.';
  end if;
  select coalesce(array_agg(distinct slug order by slug), '{}'::text[])
    into v_next_roles
    from (
      select public.governance_normalize_role_slug(raw) as slug
      from unnest(coalesce(p_role_slugs, '{}'::text[])) as raw
    ) normalized;
  if p_bypass_authority and exists (
    select 1 from unnest(v_next_roles) as slug
    where slug not in (
      'capitania', 'vice-capitania', 'gerente', 'lider_subsistema',
      'membro', 'trainee', 'orientador')
  ) then
    raise exception 'Cargo inválido na lista enviada.';
  end if;
  select coalesce(array_agg(distinct sid order by sid), '{}'::uuid[])
    into v_next_subs
    from unnest(coalesce(p_subsystem_ids, '{}'::uuid[])) as sid;
  if p_primary_subsystem_id is not null
     and not (p_primary_subsystem_id = any (v_next_subs)) then
    raise exception 'O subsistema principal precisa estar entre os subsistemas selecionados.';
  end if;

  select coalesce(array_agg(r.slug order by r.slug), '{}'::text[])
    into v_current_roles
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
   where ur.user_id = p_member_id;
  select coalesce(array_agg(sm.subsystem_id order by sm.subsystem_id),
           '{}'::uuid[])
    into v_current_subs
    from public.subsystem_members sm
   where sm.user_id = p_member_id;

  select coalesce(array_agg(slug), '{}'::text[]) into v_added_roles
    from unnest(v_next_roles) as slug
   where slug <> all (v_current_roles);
  select coalesce(array_agg(slug), '{}'::text[]) into v_removed_roles
    from unnest(v_current_roles) as slug
   where slug <> all (v_next_roles);
  v_changed_roles := v_added_roles || v_removed_roles;
  select coalesce(array_agg(sid), '{}'::uuid[]) into v_added_subs
    from unnest(v_next_subs) as sid
   where sid <> all (v_current_subs);
  select coalesce(array_agg(sid), '{}'::uuid[]) into v_removed_subs
    from unnest(v_current_subs) as sid
   where sid <> all (v_next_subs);

  -- Ninguém se eleva, exceto o administrador na edição direta e a
  -- aplicação de solicitação aprovada por outro administrador.
  if not p_bypass_authority
     and p_member_id = v_actor and cardinality(v_added_roles) > 0 then
    raise exception 'Você não pode adicionar cargos a si mesmo. Peça a Capitania ou à Vice-capitania.';
  end if;

  if not p_bypass_authority and not v_actor_is_command then
    -- Gerente sem comando: só Líder, de outra pessoa, do subsistema
    -- dele, sem mexer em subsistema nem principal.
    if cardinality(v_changed_roles) = 0
       and cardinality(v_added_subs) = 0
       and cardinality(v_removed_subs) = 0
       and p_primary_subsystem_id is not distinct from
           v_profile.primary_subsystem_id then
      return; -- nada a fazer
    end if;
    if exists (
      select 1 from unnest(v_changed_roles) as slug
      where slug <> 'lider_subsistema') then
      raise exception 'Gerente só concede ou remove o cargo Líder. Os demais cargos são decisão de Capitania e Vice-capitania.';
    end if;
    if cardinality(v_added_subs) > 0 or cardinality(v_removed_subs) > 0 then
      raise exception 'Gerente não altera subsistemas nesta operação. Peça a Capitania ou à Vice-capitania.';
    end if;
    -- Principal é preservado como está: a interface manda o primeiro
    -- subsistema como principal padrão e isso não pode travar a
    -- concessão de Líder nem trocar o principal pelas mãos do Gerente.
    p_primary_subsystem_id := v_profile.primary_subsystem_id;
    if p_member_id = v_actor then
      raise exception 'Você não pode alterar o próprio cargo de Líder. Peça a Capitania ou à Vice-capitania.';
    end if;
    if not exists (
      select 1
      from public.subsystem_members actor_sm
      join public.subsystem_members target_sm
        on target_sm.subsystem_id = actor_sm.subsystem_id
      where actor_sm.user_id = v_actor
        and target_sm.user_id = p_member_id) then
      raise exception 'Gerente só concede ou remove Líder dentro do próprio subsistema.';
    end if;
  end if;

  -- Autoridade por cargo alterado (conceder e remover), só no caminho
  -- direto H2. Administrador e solicitação aprovada já passaram pela
  -- autorização própria deles.
  if not p_bypass_authority then
    foreach v_slug in array v_changed_roles loop
      if not public.governance_actor_can_grant(v_slug) then
        raise exception 'Cargo % só pode ser concedido ou removido por quem tem autoridade sobre ele na hierarquia.',
          (select label from public.roles where slug = v_slug);
      end if;
    end loop;
  end if;

  if v_profile.status = 'ativo' and cardinality(v_next_roles) = 0 then
    raise exception 'Membro ativo precisa de ao menos um cargo. Selecione um cargo ou arquive o cadastro.';
  end if;

  -- Trainee não lidera núcleo: remover a liderança antes (nomeando o
  -- próximo líder se for o único).
  if 'trainee' = any (v_next_roles)
     and not ('trainee' = any (v_current_roles))
     and exists (
       select 1 from public.nucleo_members nm
       where nm.user_id = p_member_id and nm.is_leader) then
    raise exception 'Esta pessoa lidera um núcleo de Gestão. Nomeie a próxima liderança do núcleo antes de torná-la trainee.';
  end if;

  -- Últimos protegidos: estado resultante calculado antes de gravar.
  -- Só recusa quando a troca derruba uma função que hoje existe.
  -- Vale também para o administrador e para a solicitação aprovada.
  select * into v_before from public.governance_counts();
  v_has_seal := exists (
    select 1 from public.system_admins where user_id = p_member_id);
  v_seal_falls := v_has_seal and 'trainee' = any (v_next_roles);
  select
    v_before.capitanias
      - (case when v_profile.status = 'ativo'
                and 'capitania' = any (v_current_roles) then 1 else 0 end)
      + (case when v_profile.status = 'ativo'
                and 'capitania' = any (v_next_roles) then 1 else 0 end)
      as capitanias,
    v_before.vices
      - (case when v_profile.status = 'ativo'
                and 'vice-capitania' = any (v_current_roles) then 1 else 0 end)
      + (case when v_profile.status = 'ativo'
                and 'vice-capitania' = any (v_next_roles) then 1 else 0 end)
      as vices,
    v_before.approvers
      - (case when v_profile.status = 'ativo' and exists (
           select 1 from public.roles r
           join public.role_permissions rp on rp.role_id = r.id
           join public.permissions perm on perm.id = rp.permission_id
           where r.slug = any (v_current_roles)
             and perm.slug = 'members.approve') then 1 else 0 end)
      + (case when v_profile.status = 'ativo' and exists (
           select 1 from public.roles r
           join public.role_permissions rp on rp.role_id = r.id
           join public.permissions perm on perm.id = rp.permission_id
           where r.slug = any (v_next_roles)
             and perm.slug = 'members.approve') then 1 else 0 end)
      as approvers,
    v_before.managers
      - (case when v_profile.status = 'ativo' and exists (
           select 1 from public.roles r
           join public.role_permissions rp on rp.role_id = r.id
           join public.permissions perm on perm.id = rp.permission_id
           where r.slug = any (v_current_roles)
             and perm.slug = 'members.manage') then 1 else 0 end)
      + (case when v_profile.status = 'ativo' and exists (
           select 1 from public.roles r
           join public.role_permissions rp on rp.role_id = r.id
           join public.permissions perm on perm.id = rp.permission_id
           where r.slug = any (v_next_roles)
             and perm.slug = 'members.manage') then 1 else 0 end)
      as managers,
    v_before.administradores
      - (case when v_seal_falls and v_profile.status = 'ativo'
                and not ('trainee' = any (v_current_roles))
              then 1 else 0 end)
      as administradores
  into v_post;

  if v_before.capitanias > 0 and v_post.capitanias = 0 then
    raise exception 'A equipe ficaria sem capitania ativa. Atribua o cargo Capitania a outra pessoa ativa antes.';
  end if;
  if v_before.vices > 0 and v_post.vices = 0 then
    raise exception 'A equipe ficaria sem vice-capitania ativa. Atribua o cargo Vice-capitania a outra pessoa ativa antes.';
  end if;
  if v_before.approvers > 0 and v_post.approvers = 0 then
    raise exception 'A equipe ficaria sem ninguém com permissão de aprovar cadastros. Atribua Capitania ou Vice-capitania a outra pessoa ativa antes.';
  end if;
  if v_before.managers > 0 and v_post.managers = 0 then
    raise exception 'A equipe ficaria sem ninguém com permissão de gerenciar membros. Atribua Capitania ou Vice-capitania a outra pessoa ativa antes.';
  end if;
  if v_before.administradores > 0 and v_post.administradores = 0 then
    raise exception 'A equipe ficaria sem administrador ativo (selo técnico). Aprove o selo de outra pessoa ativa antes.';
  end if;

  -- Gerente de subsistema ativo que já teve um: tirar o cargo ou o
  -- vínculo do último gerente ativo daquele subsistema é recusado.
  if v_profile.status = 'ativo' and 'gerente' = any (v_current_roles) then
    foreach v_sub in array v_current_subs loop
      if 'gerente' = any (v_next_roles) and v_sub = any (v_next_subs) then
        continue;
      end if;
      if exists (
        select 1 from public.subsystems s
        where s.id = v_sub and s.is_active)
         and not exists (
        select 1
        from public.subsystem_members sm
        join public.profiles p on p.id = sm.user_id
        join public.user_roles ur on ur.user_id = sm.user_id
        join public.roles r on r.id = ur.role_id
        where sm.subsystem_id = v_sub
          and sm.user_id <> p_member_id
          and p.status = 'ativo' and r.slug = 'gerente') then
        raise exception 'Um subsistema ativo ficaria sem gerente. Nomeie o próximo gerente do subsistema antes de tirar o atual.';
      end if;
    end loop;
  end if;

  -- Grava por diferença, tudo na mesma transação.
  insert into public.user_roles (user_id, role_id, granted_by)
  select p_member_id, r.id, v_actor
  from public.roles r
  where r.slug = any (v_added_roles)
  on conflict do nothing;
  delete from public.user_roles
  where user_id = p_member_id
    and role_id in (select id from public.roles
                     where slug = any (v_removed_roles));

  insert into public.subsystem_members (user_id, subsystem_id, is_primary)
  select p_member_id, sid, false
  from unnest(v_added_subs) as sid
  on conflict (user_id, subsystem_id) do nothing;
  delete from public.subsystem_members
  where user_id = p_member_id
    and subsystem_id = any (v_removed_subs);

  update public.subsystem_members
     set is_primary = false
   where user_id = p_member_id
     and is_primary
     and subsystem_id is distinct from p_primary_subsystem_id;
  if p_primary_subsystem_id is not null then
    update public.subsystem_members
       set is_primary = true
     where user_id = p_member_id
       and subsystem_id = p_primary_subsystem_id
       and not is_primary;
  end if;
  update public.profiles
     set primary_subsystem_id = p_primary_subsystem_id
   where id = p_member_id
     and primary_subsystem_id is distinct from p_primary_subsystem_id;

  -- Selo cai ao virar trainee, auditado pelos triggers da 0033. A flag
  -- marca que esta aplicação já validou o último administrador acima.
  if v_seal_falls then
    perform set_config('app.governance_rpc', 'on', true);
    delete from public.system_admins where user_id = p_member_id;
    perform set_config('app.governance_rpc', 'off', true);
  end if;

  -- Auditoria explícita pedida pelo chamador (edição direta do
  -- administrador), só quando houve mudança real de cargo,
  -- subsistema, principal ou queda do selo.
  if p_audit_action is not null
     and (
       cardinality(v_changed_roles) > 0
       or cardinality(v_added_subs) > 0
       or cardinality(v_removed_subs) > 0
       or p_primary_subsystem_id is distinct from v_primary_before
       or v_seal_falls
     ) then
    insert into public.audit_logs
      (actor_id, table_name, record_id, action, details)
    values (
      v_actor, 'profiles', p_member_id::text, p_audit_action,
      jsonb_build_object(
        'actor_id', v_actor,
        'member_id', p_member_id,
        'antes', jsonb_build_object(
          'role_slugs', to_jsonb(v_current_roles),
          'subsystem_ids', to_jsonb(v_current_subs),
          'primary_subsystem_id', v_primary_before),
        'depois', jsonb_build_object(
          'role_slugs', to_jsonb(v_next_roles),
          'subsystem_ids', to_jsonb(v_next_subs),
          'primary_subsystem_id', p_primary_subsystem_id),
        'selo_caiu', v_seal_falls));
  end if;
end;
$$;

revoke execute on function public.governance_apply_member_roles_subsystems(
  uuid, uuid, text[], uuid[], uuid, boolean, text)
  from public, anon, authenticated;

comment on function public.governance_apply_member_roles_subsystems(
  uuid, uuid, text[], uuid[], uuid, boolean, text) is
  'Aplicação interna de cargos e subsistemas (0037): corpo da 0034 '
  'extraído. Sem bypass, autoridade H2 exata; com bypass, só edição '
  'direta do administrador e solicitação aprovada, mantendo validação '
  'e últimos protegidos. Sem execute para a API.';

-- RPC pública de sempre, mesma assinatura: administrador ativo edita
-- direto qualquer pessoa, inclusive si mesmo, com auditoria explícita;
-- quem não é administrador segue exatamente a governança H2 da 0034.
create or replace function public.assign_member_roles_subsystems(
  p_member_id uuid,
  p_role_slugs text[],
  p_subsystem_ids uuid[],
  p_primary_subsystem_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_is_admin boolean;
begin
  if v_actor is null then
    raise exception 'Sessão necessária.';
  end if;
  v_is_admin := public.is_active_system_admin(v_actor);
  if not v_is_admin
     and not public.has_permission('members.approve')
     and not public.governance_actor_has_role(array['gerente']) then
    raise exception 'Sem permissão para alterar cargos. Aprovação e concessão de cargo são de Capitania e Vice-capitania; Gerente só concede Líder do subsistema dele.';
  end if;
  perform public.governance_apply_member_roles_subsystems(
    v_actor, p_member_id, p_role_slugs, p_subsystem_ids,
    p_primary_subsystem_id, v_is_admin,
    case when v_is_admin then 'admin_direct_role_edit' end);
end;
$$;

revoke execute on function public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid) from public, anon;
grant execute on function public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid) to authenticated;

comment on function public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid) is
  'Cargos, subsistemas e principal (0037): transacional, por '
  'diferença. Administrador ativo edita direto qualquer pessoa, '
  'inclusive o próprio cargo, com auditoria explícita e últimos '
  'protegidos. Sem o selo, vale a governança H2 da 0034: Capitania e '
  'Vice com autoridade por cargo, Gerente só Líder do próprio '
  'subsistema, sem autoelevação.';

-- ---------------------------------------------------------------------------
-- 4. Solicitar mudança de cargo: não aplica nada, aguarda administrador
-- ---------------------------------------------------------------------------
create or replace function public.request_role_change(
  p_member_id uuid,
  p_role_slugs text[],
  p_subsystem_ids uuid[],
  p_primary_subsystem_id uuid,
  p_justification text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_actor_profile public.profiles%rowtype;
  v_target public.profiles%rowtype;
  v_current_roles text[];
  v_requested_roles text[];
  v_current_subs uuid[];
  v_requested_subs uuid[];
  v_request_id uuid;
  v_actor_name text;
  v_target_name text;
  v_requested_labels text;
begin
  if v_actor is null then
    raise exception 'Sessão necessária.';
  end if;
  select * into v_actor_profile
  from public.profiles
  where id = v_actor;
  if not found or v_actor_profile.status <> 'ativo' then
    raise exception 'Solicitação de cargo só para pessoa ativa na equipe.';
  end if;
  if public.is_active_system_admin(v_actor) then
    raise exception 'Administrador não solicita mudança de cargo: edite o cargo diretamente na ficha da pessoa.';
  end if;
  if p_member_id is null then
    raise exception 'Membro não informado.';
  end if;
  if p_member_id <> v_actor
     and not public.governance_actor_has_role(
       array['capitania', 'vice-capitania', 'gerente',
             'lider_subsistema']) then
    raise exception 'Solicitação para outra pessoa só pode ser feita por Capitania, Vice-capitania, Gerente ou Líder. Para o seu próprio cargo, você pode solicitar.';
  end if;
  if p_justification is null or btrim(p_justification) = '' then
    raise exception 'Justificativa obrigatória: explique o motivo da mudança de cargo solicitada.';
  end if;

  select * into v_target
  from public.profiles
  where id = p_member_id
  for update;
  if not found then
    raise exception 'Perfil do membro não encontrado.';
  end if;
  if v_target.status <> 'ativo' then
    raise exception 'Solicitação de cargo só para pessoa ativa na equipe.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));

  -- Cargos pedidos: válidos, dos sete da hierarquia, ao menos um, com
  -- alias de interface canonizado e sem duplicata.
  if p_role_slugs is null or cardinality(p_role_slugs) = 0 then
    raise exception 'Selecione ao menos um cargo para a solicitação.';
  end if;
  if exists (
    select 1
    from unnest(p_role_slugs) as raw
    where raw is null
       or public.governance_normalize_role_slug(raw) not in (
         'capitania', 'vice-capitania', 'gerente', 'lider_subsistema',
         'membro', 'trainee', 'orientador')
       or public.governance_normalize_role_slug(raw)
          not in (select slug from public.roles)
  ) then
    raise exception 'Cargo inválido na lista enviada.';
  end if;
  select coalesce(array_agg(distinct slug order by slug), '{}'::text[])
    into v_requested_roles
    from (
      select public.governance_normalize_role_slug(raw) as slug
      from unnest(p_role_slugs) as raw
    ) normalized;

  -- Subsistemas pedidos: nulo mantém os atuais na aprovação; lista
  -- enviada é o conjunto desejado exato e o principal precisa estar
  -- nela.
  if p_subsystem_ids is not null then
    if exists (
      select 1 from unnest(p_subsystem_ids) as sid
      where sid is null or sid not in (select id from public.subsystems)
    ) then
      raise exception 'Subsistema inválido na lista enviada.';
    end if;
    select coalesce(array_agg(distinct sid order by sid), '{}'::uuid[])
      into v_requested_subs
      from unnest(p_subsystem_ids) as sid;
    if p_primary_subsystem_id is not null
       and not (p_primary_subsystem_id = any (v_requested_subs)) then
      raise exception 'O subsistema principal precisa estar entre os subsistemas selecionados.';
    end if;
  elsif p_primary_subsystem_id is not null then
    raise exception 'Subsistema principal só pode ser solicitado junto com a lista de subsistemas.';
  end if;

  select coalesce(array_agg(r.slug order by r.slug), '{}'::text[])
    into v_current_roles
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
   where ur.user_id = p_member_id;
  select coalesce(array_agg(sm.subsystem_id order by sm.subsystem_id),
           '{}'::uuid[])
    into v_current_subs
    from public.subsystem_members sm
   where sm.user_id = p_member_id;

  -- Mudança real: cargo diferente, ou subsistemas e principal
  -- diferentes quando a lista foi enviada.
  if v_requested_roles = v_current_roles
     and (
       p_subsystem_ids is null
       or (
         v_requested_subs = v_current_subs
         and p_primary_subsystem_id is not distinct from
             v_target.primary_subsystem_id
       )
     ) then
    raise exception 'A solicitação não muda nada: os cargos pedidos já são os cargos atuais desta pessoa.';
  end if;

  if exists (
    select 1 from public.role_change_requests
    where member_id = p_member_id and status = 'pendente'
  ) then
    raise exception 'Já existe uma solicitação de cargo pendente para esta pessoa. Aguarde a decisão do administrador ou cancele a anterior.';
  end if;

  insert into public.role_change_requests (
    member_id, requested_by, current_role_slugs, requested_role_slugs,
    requested_subsystem_ids, requested_primary_subsystem_id,
    justification)
  values (
    p_member_id, v_actor, v_current_roles, v_requested_roles,
    v_requested_subs, p_primary_subsystem_id, btrim(p_justification))
  returning id into v_request_id;

  insert into public.audit_logs
    (actor_id, table_name, record_id, action, details)
  values (
    v_actor, 'role_change_requests', v_request_id::text,
    'request_role_change',
    jsonb_build_object(
      'member_id', p_member_id,
      'requested_by', v_actor,
      'current_role_slugs', to_jsonb(v_current_roles),
      'requested_role_slugs', to_jsonb(v_requested_roles),
      'requested_subsystem_ids', to_jsonb(v_requested_subs),
      'requested_primary_subsystem_id', p_primary_subsystem_id));

  -- Notifica todos os administradores ativos. O solicitante nunca é
  -- administrador aqui, mas a exclusão fica explícita.
  v_actor_name := coalesce(
    nullif(btrim(v_actor_profile.full_name), ''), 'Membro da equipe');
  v_target_name := coalesce(
    nullif(btrim(v_target.full_name), ''), 'Membro da equipe');
  select string_agg(label, ', ' order by label)
    into v_requested_labels
    from public.roles
   where slug = any (v_requested_roles);
  insert into public.notifications (user_id, title, body, href)
  select sa.user_id,
    'Solicitação de mudança de cargo',
    format('%s solicitou mudança de cargo para %s: %s. Justificativa: %s',
      v_actor_name, v_target_name,
      coalesce(v_requested_labels, 'cargo solicitado'),
      btrim(p_justification)),
    '/administracao'
  from public.system_admins sa
  where sa.user_id <> v_actor
    and public.is_active_system_admin(sa.user_id);

  return v_request_id;
end;
$$;

revoke execute on function public.request_role_change(
  uuid, text[], uuid[], uuid, text) from public, anon;
grant execute on function public.request_role_change(
  uuid, text[], uuid[], uuid, text) to authenticated;

comment on function public.request_role_change(
  uuid, text[], uuid[], uuid, text) is
  'Solicita mudança de cargo (0037): pessoa ativa pede para si sempre '
  'e para outra pessoa só Capitania, Vice, Gerente ou Líder. '
  'Administrador é recusado e orientado a editar direto. Grava '
  'snapshot dos cargos atuais, uma pendente por alvo, notifica os '
  'administradores ativos e audita. Não aplica cargo nenhum.';

-- ---------------------------------------------------------------------------
-- 5. Decidir a solicitação: só administrador ativo, sem decidir a si
-- ---------------------------------------------------------------------------
create or replace function public.decide_role_change_request(
  p_request_id uuid,
  p_approve boolean,
  p_decision_note text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_request public.role_change_requests%rowtype;
  v_target public.profiles%rowtype;
  v_current_roles text[];
  v_snapshot_roles text[];
  v_current_subs uuid[];
  v_next_subs uuid[];
  v_next_primary uuid;
  v_note text := nullif(btrim(coalesce(p_decision_note, '')), '');
  v_target_name text;
begin
  if v_actor is null then
    raise exception 'Sessão necessária.';
  end if;
  if not public.is_active_system_admin(v_actor) then
    raise exception 'Solicitação de cargo só é decidida por administrador ativo.';
  end if;
  if p_request_id is null then
    raise exception 'Solicitação não informada.';
  end if;
  if p_approve is null then
    raise exception 'Informe se a solicitação é aprovada ou recusada.';
  end if;
  if not p_approve and v_note is null then
    raise exception 'Recusa exige nota: registre o motivo para quem solicitou.';
  end if;

  select * into v_request
  from public.role_change_requests
  where id = p_request_id
  for update;
  if not found then
    raise exception 'Solicitação de cargo não encontrada.';
  end if;
  if v_request.status <> 'pendente' then
    raise exception 'Esta solicitação já foi decidida ou cancelada.';
  end if;
  if v_request.requested_by = v_actor then
    raise exception 'Você não decide a própria solicitação. Edite o cargo diretamente ou cancele a solicitação.';
  end if;
  if v_request.member_id = v_actor then
    raise exception 'Você não decide solicitação sobre o seu próprio cargo. Edite o cargo diretamente ou peça a outro administrador.';
  end if;

  select * into v_target
  from public.profiles
  where id = v_request.member_id
  for update;
  if not found then
    raise exception 'Perfil do membro não encontrado.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));

  if p_approve then
    if v_target.status <> 'ativo' then
      raise exception 'Esta pessoa não está ativa na equipe. Recuse a solicitação com nota ou aguarde a reativação.';
    end if;
    -- Snapshot: cargo atual diferente do pedido significa que alguém
    -- já mexeu no meio do caminho. Não sobrescreve: a solicitação
    -- continua pendente e o caminho é recusar com nota ou cancelar
    -- para solicitar de novo sobre o estado atual.
    select coalesce(array_agg(r.slug order by r.slug), '{}'::text[])
      into v_current_roles
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
     where ur.user_id = v_request.member_id;
    select coalesce(array_agg(slug order by slug), '{}'::text[])
      into v_snapshot_roles
      from unnest(v_request.current_role_slugs) as slug;
    if v_current_roles <> v_snapshot_roles then
      raise exception 'Os cargos atuais desta pessoa mudaram desde a solicitação. Recuse esta solicitação com nota ou peça o cancelamento e uma nova solicitação sobre os cargos atuais.';
    end if;

    select coalesce(array_agg(sm.subsystem_id order by sm.subsystem_id),
             '{}'::uuid[])
      into v_current_subs
      from public.subsystem_members sm
     where sm.user_id = v_request.member_id;
    v_next_subs := coalesce(
      v_request.requested_subsystem_ids, v_current_subs);
    v_next_primary := case
      when v_request.requested_subsystem_ids is null
        then v_target.primary_subsystem_id
      else v_request.requested_primary_subsystem_id
    end;

    -- Mesmas proteções de últimos e de selo da edição direta do
    -- administrador, na mesma transação da decisão.
    perform public.governance_apply_member_roles_subsystems(
      v_actor, v_request.member_id, v_request.requested_role_slugs,
      v_next_subs, v_next_primary, true, null);
  end if;

  update public.role_change_requests
     set status = case when p_approve then 'aprovada' else 'recusada' end,
         decided_by = v_actor,
         decision_note = v_note,
         decided_at = now()
   where id = p_request_id;

  insert into public.audit_logs
    (actor_id, table_name, record_id, action, details)
  values (
    v_actor, 'role_change_requests', p_request_id::text,
    case when p_approve
      then 'approve_role_change_request'
      else 'reject_role_change_request' end,
    jsonb_build_object(
      'member_id', v_request.member_id,
      'requested_by', v_request.requested_by,
      'decided_by', v_actor,
      'current_role_slugs', to_jsonb(v_request.current_role_slugs),
      'requested_role_slugs', to_jsonb(v_request.requested_role_slugs),
      'requested_subsystem_ids',
        to_jsonb(v_request.requested_subsystem_ids),
      'requested_primary_subsystem_id',
        v_request.requested_primary_subsystem_id,
      'decision_note', v_note));

  v_target_name := coalesce(
    nullif(btrim(v_target.full_name), ''), 'Membro da equipe');
  insert into public.notifications (user_id, title, body, href)
  select distinct recipient.user_id,
    case when p_approve
      then 'Solicitação de cargo aprovada'
      else 'Solicitação de cargo recusada' end,
    format('A solicitação de mudança de cargo de %s foi %s.%s',
      v_target_name,
      case when p_approve then 'aprovada' else 'recusada' end,
      case when v_note is not null
        then format(' Nota do administrador: %s', v_note)
        else '' end),
    '/administracao'
  from (
    values (v_request.requested_by), (v_request.member_id)
  ) as recipient (user_id);
end;
$$;

revoke execute on function public.decide_role_change_request(
  uuid, boolean, text) from public, anon;
grant execute on function public.decide_role_change_request(
  uuid, boolean, text) to authenticated;

comment on function public.decide_role_change_request(
  uuid, boolean, text) is
  'Decide solicitação de cargo (0037): só administrador ativo, nunca '
  'a própria solicitação nem solicitação sobre si. Recusa exige nota. '
  'Aprovação confere o snapshot de cargos e aplica com as proteções '
  'de últimos e de selo, notifica solicitante e alvo e audita.';

-- ---------------------------------------------------------------------------
-- 6. Cancelar a própria solicitação pendente
-- ---------------------------------------------------------------------------
create or replace function public.cancel_role_change_request(
  p_request_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_request public.role_change_requests%rowtype;
begin
  if v_actor is null then
    raise exception 'Sessão necessária.';
  end if;
  if p_request_id is null then
    raise exception 'Solicitação não informada.';
  end if;
  select * into v_request
  from public.role_change_requests
  where id = p_request_id
  for update;
  if not found then
    raise exception 'Solicitação de cargo não encontrada.';
  end if;
  if v_request.requested_by <> v_actor then
    raise exception 'Só quem solicitou pode cancelar esta solicitação.';
  end if;
  if v_request.status <> 'pendente' then
    raise exception 'Esta solicitação já foi decidida ou cancelada.';
  end if;

  update public.role_change_requests
     set status = 'cancelada',
         decided_by = v_actor,
         decided_at = now()
   where id = p_request_id;

  insert into public.audit_logs
    (actor_id, table_name, record_id, action, details)
  values (
    v_actor, 'role_change_requests', p_request_id::text,
    'cancel_role_change_request',
    jsonb_build_object(
      'member_id', v_request.member_id,
      'requested_by', v_request.requested_by,
      'current_role_slugs', to_jsonb(v_request.current_role_slugs),
      'requested_role_slugs', to_jsonb(v_request.requested_role_slugs)));
end;
$$;

revoke execute on function public.cancel_role_change_request(uuid)
  from public, anon;
grant execute on function public.cancel_role_change_request(uuid)
  to authenticated;

comment on function public.cancel_role_change_request(uuid) is
  'Cancela solicitação de cargo pendente (0037): só o solicitante, '
  'com decided_by e decided_at registrados e auditoria.';

-- ===== 0038_cargo_unico_nucleo_principal.sql =====
-- Calangoverso: 0038, cargo único e núcleo principal obrigatório de
-- Gestão (2026-12-25). Aditiva e idempotente. Aplicar depois da 0037,
-- antes do deploy da interface nova. Não apaga dado além dos cargos
-- excedentes da transição declarada abaixo e não toca no selo
-- (system_admins) nem na função Piloto (profiles.is_pilot).
--
-- Regra nova de Marcelo:
-- 1. Cada pessoa tem apenas UM cargo. Na transição, quem tem mais de
--    um mantém o maior na hierarquia capitania > vice-capitania >
--    gerente > lider_subsistema > orientador > membro > trainee
--    (orientador acima de membro para não perder a consulta sensível;
--    slug desconhecido/legado fica abaixo de todos e só é mantido se
--    for o único cargo da pessoa). Os cargos removidos são declarados
--    em audit_logs (ação cargo_unico_transicao_0038) e em
--    member_history, além dos triggers de histórico/auditoria que já
--    registram cada remoção em user_roles. Pessoa ativa sem nenhum
--    cargo recebe membro, também declarado: ninguém ativo fica sem
--    cargo. O selo técnico é preservado como está, mesmo se a pessoa
--    mantiver trainee (selo continua existindo, inativo enquanto for
--    trainee, como já era). Depois da transição, índice único em
--    user_roles(user_id) barra um segundo cargo no banco.
-- 2. Pessoa do subsistema Gestão (slug gestao) cujo cargo não é
--    gerente, capitania nem vice-capitania precisa de um núcleo
--    principal ativo (um dos seis gestao_nucleos, em nucleo_members
--    com is_primary). Gerente de qualquer subsistema, capitania e
--    vice-capitania são isentos. Quem já está em Gestão sem núcleo
--    principal NÃO tem o acesso travado: vira pendência declarada na
--    view member_nucleo_pendency. Mas toda nova gravação pelas RPCs
--    que coloque ou mantenha a pessoa em Gestão com cargo não isento
--    exige núcleo principal já existente ou p_nucleo_id na chamada.
--    Remover ou desmarcar o último núcleo principal de quem precisa
--    dele é recusado (trigger em nucleo_members e RPC
--    set_nucleo_member); sair de Gestão ou virar cargo isento libera.
--
-- Assinaturas (parâmetro novo sempre opcional, no fim; chamada antiga
-- sem p_nucleo_id continua resolvendo para a função nova, e a
-- assinatura antiga é dropada explicitamente para não gerar
-- ambiguidade de overload no Postgres/PostgREST):
--   approve_registration(p_user_id uuid, p_role_slug text,
--     p_subsystem_id uuid default null, p_nucleo_id uuid default null)
--   assign_member_roles_subsystems(p_member_id uuid,
--     p_role_slugs text[], p_subsystem_ids uuid[],
--     p_primary_subsystem_id uuid, p_nucleo_id uuid default null)
--   governance_apply_member_roles_subsystems(p_actor_id uuid,
--     p_member_id uuid, p_role_slugs text[], p_subsystem_ids uuid[],
--     p_primary_subsystem_id uuid, p_bypass_authority boolean,
--     p_audit_action text, p_nucleo_id uuid default null) [interna]
--   request_role_change(p_member_id uuid, p_role_slugs text[],
--     p_subsystem_ids uuid[], p_primary_subsystem_id uuid,
--     p_justification text, p_nucleo_id uuid default null)
--   decide_role_change_request(p_request_id uuid, p_approve boolean,
--     p_decision_note text) [inalterada; aplica o núcleo guardado na
--     solicitação via governance_apply]
--   set_nucleo_member(p_user_id uuid, p_nucleo_id uuid,
--     p_is_member boolean, p_is_primary boolean default false,
--     p_is_leader boolean default false) [inalterada]
--
-- p_nucleo_id informado é validado (núcleo ativo) e gravado como
-- principal mesmo se a pessoa for isenta ou não estiver em Gestão:
-- é instrução explícita de quem chama, e a pendência só é cobrada de
-- quem precisa. Na governança sem bypass, trocar o núcleo principal
-- continua sendo ato de Capitania, Vice-capitania ou Gerente de
-- Gestão (actor_can_manage_nucleos); administrador na edição direta
-- e solicitação aprovada aplicam pelo bypass já autorizado na 0037.
-- Com cargo único, o Gerente conceder Líder vira a troca Membro ->
-- Líder (e remover vira Líder -> Membro) no subsistema dele; tirar
-- trainee, gerente, orientador, capitania ou vice de alguém continua
-- exigindo a autoridade de Capitania/Vice sobre o cargo que sai.
-- Na solicitação, o núcleo pedido fica em
-- role_change_requests.requested_nucleo_id e só é gravado na
-- aprovação. Solicitação pendente antiga com dois cargos não é
-- apagada nem convertida: a aprovação reaplica as validações e é
-- recusada, e o caminho é recusar com nota ou cancelar e solicitar
-- de novo com um cargo só.

-- ---------------------------------------------------------------------------
-- 1. Helpers internos da regra (sem execute para a API)
-- ---------------------------------------------------------------------------

-- Rank de transição: maior vence. Slug desconhecido vale 0.
create or replace function public.governance_role_rank(p_slug text)
returns integer
language sql
immutable
as $$
  select case public.governance_normalize_role_slug(p_slug)
    when 'capitania' then 7
    when 'vice-capitania' then 6
    when 'gerente' then 5
    when 'lider_subsistema' then 4
    when 'orientador' then 3
    when 'membro' then 2
    when 'trainee' then 1
    else 0
  end;
$$;

revoke execute on function public.governance_role_rank(text)
  from public, anon, authenticated;

-- Cargo isento da exigência de núcleo principal em Gestão.
create or replace function public.governance_role_is_nucleo_exempt(
  p_slug text
)
returns boolean
language sql
immutable
as $$
  select public.governance_normalize_role_slug(p_slug)
    in ('capitania', 'vice-capitania', 'gerente');
$$;

revoke execute on function public.governance_role_is_nucleo_exempt(text)
  from public, anon, authenticated;

-- A pessoa, no estado atual, precisa de núcleo principal? Está em
-- Gestão e o maior cargo dela (o único, depois da transição) não é
-- isento. Sem cargo em Gestão também precisa: isento é só os três.
-- Status não entra: arquivar não libera, sair de Gestão ou virar
-- isento libera. A pendência de acesso (view) é só de quem está ativo.
create or replace function public.governance_member_needs_primary_nucleo(
  p_user uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
      select 1 from public.profiles p where p.id = p_user)
    and exists (
      select 1
      from public.subsystem_members sm
      join public.subsystems s on s.id = sm.subsystem_id
      where sm.user_id = p_user and s.slug = 'gestao')
    and coalesce((
      select not public.governance_role_is_nucleo_exempt(r.slug)
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      where ur.user_id = p_user
      order by public.governance_role_rank(r.slug) desc, r.slug
      limit 1
    ), true);
$$;

revoke execute on function public.governance_member_needs_primary_nucleo(uuid)
  from public, anon, authenticated;

-- Já tem núcleo principal ativo?
create or replace function public.governance_has_primary_nucleo(
  p_user uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.nucleo_members nm
    join public.gestao_nucleos gn on gn.id = nm.nucleo_id
    where nm.user_id = p_user and nm.is_primary and gn.is_active);
$$;

revoke execute on function public.governance_has_primary_nucleo(uuid)
  from public, anon, authenticated;

-- Grava p_nucleo_id como principal da pessoa, preservando vínculo e
-- liderança dos núcleos em que ela já está. A troca desmarca o
-- principal anterior sob a flag app.governance_rpc (a mesma da 0033):
-- sem ela, o trigger de guarda recusaria o estado intermediário sem
-- principal, mesmo com o novo principal entrando na mesma transação.
-- Quem chama já validou autoridade e a exigência; aqui só valida que
-- o núcleo existe e está ativo. Erro no meio desfaz a transação
-- inteira da RPC chamadora, nunca sobra pessoa sem principal por
-- causa desta troca.
create or replace function public.governance_apply_primary_nucleo(
  p_user uuid,
  p_nucleo_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_nucleo_id is null then
    return;
  end if;
  if not exists (
    select 1 from public.gestao_nucleos
    where id = p_nucleo_id and is_active) then
    raise exception 'Núcleo de Gestão inválido ou inativo. Selecione um dos núcleos de Gestão ativos.';
  end if;
  perform set_config('app.governance_rpc', 'on', true);
  update public.nucleo_members
     set is_primary = false
   where user_id = p_user and is_primary and nucleo_id <> p_nucleo_id;
  insert into public.nucleo_members
    (user_id, nucleo_id, is_primary, is_leader)
  values (p_user, p_nucleo_id, true, false)
  on conflict (user_id, nucleo_id) do update set is_primary = true;
  perform set_config('app.governance_rpc', 'off', true);
end;
$$;

revoke execute on function public.governance_apply_primary_nucleo(uuid, uuid)
  from public, anon, authenticated;

comment on function public.governance_apply_primary_nucleo(uuid, uuid) is
  'Grava o núcleo principal (0038): valida núcleo ativo, desmarca o '
  'anterior e marca o novo na mesma transação, preservando vínculo e '
  'liderança. Uso interno das RPCs de governança, sem execute na API.';

-- ---------------------------------------------------------------------------
-- 2. Guarda do vínculo de núcleo: a da 0033 mais o último principal
-- ---------------------------------------------------------------------------
-- Corpo da 0033 preservado (autoridade, autonomeação de líder, trainee
-- líder, núcleo sem líder) e acréscimo: remover ou desmarcar o último
-- núcleo principal de quem precisa dele (Gestão com cargo não isento)
-- é recusado. Trocar o principal é pela RPC set_nucleo_member com
-- p_is_primary no núcleo novo, que desmarca o anterior sob a flag
-- interna; sair de Gestão ou virar gerente/capitania/vice libera.
create or replace function public.guard_nucleo_member_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_others bigint;
begin
  if auth.uid() is null
     or coalesce(current_setting('app.governance_rpc', true), '') = 'on' then
    return coalesce(new, old);
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));
  if not public.actor_can_manage_nucleos() then
    raise exception 'Vínculo e liderança de núcleo só são alterados por Capitania, Vice-capitania ou Gerente de Gestão.';
  end if;
  -- Ninguém se nomeia líder de núcleo.
  if tg_op in ('INSERT', 'UPDATE') and new.is_leader
     and new.user_id = auth.uid()
     and (tg_op = 'INSERT' or not old.is_leader) then
    raise exception 'Você não pode se nomear líder de núcleo. Peça a Capitania, à Vice-capitania ou ao Gerente de Gestão.';
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.is_leader then
    if not exists (
      select 1 from public.profiles p
      where p.id = new.user_id and p.status = 'ativo') then
      raise exception 'Líder de núcleo precisa ser pessoa ativa da equipe.';
    end if;
    if exists (
      select 1 from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      where ur.user_id = new.user_id and r.slug = 'trainee') then
      raise exception 'Trainee não lidera núcleo. Efetive a pessoa antes de nomear a liderança.';
    end if;
  end if;
  -- Último núcleo principal de quem precisa dele (0038): pessoa de
  -- Gestão com cargo não isento não fica sem principal por remoção
  -- nem por desmarcação. Definir outro principal antes, sair de
  -- Gestão ou virar gerente, capitania ou vice-capitania libera.
  if tg_op = 'DELETE' and old.is_primary
     and public.governance_member_needs_primary_nucleo(old.user_id)
     and not exists (
       select 1 from public.nucleo_members nm
       where nm.user_id = old.user_id and nm.is_primary
         and nm.nucleo_id <> old.nucleo_id) then
    raise exception 'Esta pessoa é de Gestão e precisa de um núcleo principal. Defina outro núcleo principal antes de remover este, ou tire a pessoa de Gestão ou mude o cargo para Gerente, Capitania ou Vice-capitania.';
  end if;
  if tg_op = 'UPDATE' and old.is_primary
     and (not new.is_primary or new.user_id <> old.user_id)
     and public.governance_member_needs_primary_nucleo(old.user_id)
     and not exists (
       select 1 from public.nucleo_members nm
       where nm.user_id = old.user_id and nm.is_primary
         and nm.nucleo_id <> old.nucleo_id) then
    raise exception 'Esta pessoa é de Gestão e precisa de um núcleo principal. Defina outro núcleo principal antes de desmarcar este, ou tire a pessoa de Gestão ou mude o cargo para Gerente, Capitania ou Vice-capitania.';
  end if;
  -- Núcleo ativo que já teve líder não fica sem: nomear o próximo
  -- antes de tirar o atual (troca pela RPC set_nucleo_leader entra com
  -- a nova liderança primeiro, então esta guarda enxerga o substituto).
  if tg_op = 'DELETE' and old.is_leader then
    select count(*) into v_others
    from public.nucleo_members nm
    join public.profiles p on p.id = nm.user_id
    where nm.nucleo_id = old.nucleo_id and nm.is_leader
      and nm.user_id <> old.user_id and p.status = 'ativo';
    if v_others = 0 and exists (
      select 1 from public.gestao_nucleos gn
      where gn.id = old.nucleo_id and gn.is_active) then
      raise exception 'O núcleo ficaria sem líder. Nomeie a próxima liderança antes de tirar a atual.';
    end if;
  end if;
  if tg_op = 'UPDATE' and old.is_leader
     and (not new.is_leader or new.nucleo_id <> old.nucleo_id
          or new.user_id <> old.user_id) then
    select count(*) into v_others
    from public.nucleo_members nm
    join public.profiles p on p.id = nm.user_id
    where nm.nucleo_id = old.nucleo_id and nm.is_leader
      and nm.user_id <> old.user_id and p.status = 'ativo';
    if v_others = 0 and exists (
      select 1 from public.gestao_nucleos gn
      where gn.id = old.nucleo_id and gn.is_active) then
      raise exception 'O núcleo ficaria sem líder. Nomeie a próxima liderança antes de tirar a atual.';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

revoke execute on function public.guard_nucleo_member_write()
  from public, anon, authenticated;

drop trigger if exists nucleo_members_guard on public.nucleo_members;
create trigger nucleo_members_guard
  before insert or update or delete on public.nucleo_members
  for each row execute function public.guard_nucleo_member_write();

-- As policies de escrita direta em nucleo_members (0033) chamam
-- actor_can_manage_nucleos() como a pessoa da sessão, mas a função
-- não tinha execute para authenticated: escrita direta morria com
-- permission denied antes de chegar à guarda, em vez da recusa em
-- português. A função só diz se a própria sessão pode gerenciar
-- núcleos; conceder execute não abre dado nenhum.
grant execute on function public.actor_can_manage_nucleos()
  to authenticated;

-- Guarda do perfil: a da 0035 (RH edita ficha institucional) mais a
-- flag interna das RPCs de governança. Sem ela, administrador sem
-- members.manage decidindo solicitação (ou editando direto) que troca
-- o subsistema principal esbarrava na guarda ao gravar
-- profiles.primary_subsystem_id, mesmo com a troca já autorizada e
-- validada na RPC. A flag só é ligada dentro das RPCs security
-- definer, depois da validação, como já valia para selo, núcleo e
-- função Piloto; escrita direta continua com a guarda inteira.
create or replace function public.guard_profile_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.is_pilot is distinct from old.is_pilot
     and coalesce(current_setting('app.governance_rpc', true), '') <> 'on' then
    if old.id = auth.uid() then
      raise exception 'Função Piloto não é concedida nem removida pela própria pessoa. Peça a Capitania ou à Vice-capitania.';
    end if;
    if not public.governance_actor_has_role(
         array['capitania', 'vice-capitania']) then
      raise exception 'Função Piloto só é concedida ou removida pela Capitania ou pela Vice-capitania.';
    end if;
  end if;
  if coalesce(current_setting('app.governance_rpc', true), '') <> 'on'
     and not public.has_permission('members.manage') then
    if public.actor_in_nucleo('recursos-humanos')
       and old.id <> auth.uid() then
      -- RH em ficha de terceiro: institucional sim, identidade e
      -- status não.
      if new.email is distinct from old.email
         or new.id is distinct from old.id
         or new.status is distinct from old.status then
        raise exception 'Recursos Humanos edita a ficha institucional, mas não e-mail nem status do membro. Arquivar é decisão da Capitania ou da Vice-capitania.';
      end if;
    elsif new.email is distinct from old.email
       or new.id is distinct from old.id
       or new.entry_date is distinct from old.entry_date
       or new.entry_season_id is distinct from old.entry_season_id
       or new.primary_subsystem_id is distinct from old.primary_subsystem_id
       or (new.status is distinct from old.status
           and new.status <> 'arquivado')
       or (new.status is distinct from old.status
           and old.id <> auth.uid()) then
      raise exception 'Sem permissão para alterar dados institucionais do perfil.';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Transição para cargo único + índice único
-- ---------------------------------------------------------------------------
-- Idempotente: reaplicar não encontra ninguém com dois cargos nem
-- ativo sem cargo e não duplica auditoria. O selo não é tocado.
do $$
declare
  v_user uuid;
  v_slugs text[];
  v_labels text[];
  v_kept text;
  v_removed text[];
begin
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));

  for v_user in
    select user_id from public.user_roles
    group by user_id having count(*) > 1
  loop
    select array_agg(r.slug
             order by public.governance_role_rank(r.slug) desc, r.slug),
           array_agg(r.label
             order by public.governance_role_rank(r.slug) desc, r.slug)
      into v_slugs, v_labels
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
     where ur.user_id = v_user;
    v_kept := v_slugs[1];
    v_removed := v_slugs[2:];

    insert into public.audit_logs
      (actor_id, table_name, record_id, action, details)
    values (
      auth.uid(), 'profiles', v_user::text,
      'cargo_unico_transicao_0038',
      jsonb_build_object(
        'regra', 'cargo_unico_0038',
        'member_id', v_user,
        'kept_role_slug', v_kept,
        'removed_role_slugs', to_jsonb(v_removed),
        'selo_preservado', exists (
          select 1 from public.system_admins where user_id = v_user)));
    insert into public.member_history
      (member_id, event_type, detail, actor_id)
    values (
      v_user, 'cargo',
      'Cargo único (0038): mantido ' || v_labels[1]
        || '; removido(s): '
        || array_to_string(v_labels[2:], ', ') || '.',
      auth.uid());

    -- Os triggers de user_roles registram cada remoção também em
    -- member_history (Cargo removido: ...) e em audit_logs.
    delete from public.user_roles
    where user_id = v_user
      and role_id in (select id from public.roles
                       where slug = any (v_removed));
  end loop;

  -- Pessoa ativa sem cargo recebe membro, declarado. Arquivado sem
  -- cargo fica como está: reativação é decisão nomeada, não daqui.
  for v_user in
    select p.id from public.profiles p
    where p.status = 'ativo'
      and not exists (
        select 1 from public.user_roles ur where ur.user_id = p.id)
  loop
    insert into public.user_roles (user_id, role_id, granted_by)
    select v_user, id, null from public.roles where slug = 'membro'
    on conflict do nothing;
    if found then
      insert into public.audit_logs
        (actor_id, table_name, record_id, action, details)
      values (
        auth.uid(), 'profiles', v_user::text,
        'cargo_unico_transicao_0038',
        jsonb_build_object(
          'regra', 'cargo_unico_0038',
          'member_id', v_user,
          'kept_role_slug', 'membro',
          'removed_role_slugs', '[]'::jsonb,
          'motivo', 'pessoa ativa sem cargo',
          'selo_preservado', exists (
            select 1 from public.system_admins where user_id = v_user)));
      insert into public.member_history
        (member_id, event_type, detail, actor_id)
      values (
        v_user, 'cargo',
        'Cargo único (0038): pessoa ativa sem cargo recebeu Membro.',
        auth.uid());
    end if;
  end loop;
end;
$$;

create unique index if not exists user_roles_one_role_per_user
  on public.user_roles (user_id);

comment on index public.user_roles_one_role_per_user is
  'Cargo único por pessoa (0038): um segundo cargo em user_roles é '
  'recusado pelo banco, inclusive por escrita direta. Troca de cargo '
  'apaga o anterior e insere o novo na mesma transação.';

-- ---------------------------------------------------------------------------
-- 4. Núcleo pedido na solicitação de cargo
-- ---------------------------------------------------------------------------
alter table public.role_change_requests
  add column if not exists requested_nucleo_id uuid
    references public.gestao_nucleos (id) on delete set null;

comment on column public.role_change_requests.requested_nucleo_id is
  'Núcleo principal de Gestão pedido na solicitação (0038): guardado '
  'no pedido e gravado como principal só na aprovação, via '
  'governance_apply. Nulo mantém o principal atual; se o pedido '
  'coloca ou mantém a pessoa em Gestão com cargo não isento e ela '
  'não tem principal, o pedido sem núcleo é recusado.';

-- ---------------------------------------------------------------------------
-- 5. Aplicação de cargos e subsistemas: corpo da 0037 mais a regra nova
-- ---------------------------------------------------------------------------
-- Mudanças sobre a 0037: recusa mais de um cargo distinto, exige
-- núcleo principal quando o estado final é Gestão com cargo não
-- isento (já existente ou p_nucleo_id), grava p_nucleo_id como
-- principal e troca de cargo apaga antes de inserir, para não violar
-- o índice único. Autoridade, últimos protegidos e selo caindo ao
-- virar trainee continuam exatamente como na 0037.
drop function if exists public.governance_apply_member_roles_subsystems(
  uuid, uuid, text[], uuid[], uuid, boolean, text);

create or replace function public.governance_apply_member_roles_subsystems(
  p_actor_id uuid,
  p_member_id uuid,
  p_role_slugs text[],
  p_subsystem_ids uuid[],
  p_primary_subsystem_id uuid,
  p_bypass_authority boolean,
  p_audit_action text,
  p_nucleo_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := p_actor_id;
  v_profile public.profiles%rowtype;
  v_actor_is_command boolean;
  v_actor_is_gerente boolean;
  v_current_roles text[];
  v_next_roles text[];
  v_added_roles text[];
  v_removed_roles text[];
  v_changed_roles text[];
  v_current_subs uuid[];
  v_next_subs uuid[];
  v_added_subs uuid[];
  v_removed_subs uuid[];
  v_primary_before uuid;
  v_primary_nucleo_before uuid;
  v_has_primary_nucleo boolean;
  v_gestao_id uuid;
  v_needs_nucleo boolean;
  v_before record;
  v_post record;
  v_slug text;
  v_sub uuid;
  v_has_seal boolean;
  v_seal_falls boolean;
begin
  if v_actor is null then
    raise exception 'Sessão necessária.';
  end if;
  v_actor_is_command := public.has_permission('members.approve');
  v_actor_is_gerente :=
    public.governance_actor_has_role(array['gerente']);
  if not p_bypass_authority
     and not v_actor_is_command and not v_actor_is_gerente then
    raise exception 'Sem permissão para alterar cargos. Aprovação e concessão de cargo são de Capitania e Vice-capitania; Gerente só concede Líder do subsistema dele.';
  end if;
  if p_member_id is null then
    raise exception 'Membro não informado.';
  end if;

  select * into v_profile
  from public.profiles
  where id = p_member_id
  for update;
  if not found then
    raise exception 'Perfil do membro não encontrado. Cargo e subsistema só são definidos depois da aprovação do cadastro.';
  end if;
  v_primary_before := v_profile.primary_subsystem_id;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));

  -- Estado desejado validado contra o banco, com alias de interface
  -- canonizado e sem duplicata.
  if exists (
    select 1
    from unnest(coalesce(p_role_slugs, '{}'::text[])) as raw
    where raw is null
       or public.governance_normalize_role_slug(raw)
          not in (select slug from public.roles)
  ) then
    raise exception 'Cargo inválido na lista enviada.';
  end if;
  if exists (
    select 1 from unnest(coalesce(p_subsystem_ids, '{}'::uuid[])) as sid
    where sid is null or sid not in (select id from public.subsystems)
  ) then
    raise exception 'Subsistema inválido na lista enviada.';
  end if;
  select coalesce(array_agg(distinct slug order by slug), '{}'::text[])
    into v_next_roles
    from (
      select public.governance_normalize_role_slug(raw) as slug
      from unnest(coalesce(p_role_slugs, '{}'::text[])) as raw
    ) normalized;
  if p_bypass_authority and exists (
    select 1 from unnest(v_next_roles) as slug
    where slug not in (
      'capitania', 'vice-capitania', 'gerente', 'lider_subsistema',
      'membro', 'trainee', 'orientador')
  ) then
    raise exception 'Cargo inválido na lista enviada.';
  end if;
  -- Cargo único (0038): mais de um cargo distinto é recusado antes de
  -- qualquer outra conferência de autoridade sobre a troca.
  if cardinality(v_next_roles) > 1 then
    raise exception 'Cada pessoa tem apenas um cargo. Selecione um único cargo para esta pessoa.';
  end if;
  select coalesce(array_agg(distinct sid order by sid), '{}'::uuid[])
    into v_next_subs
    from unnest(coalesce(p_subsystem_ids, '{}'::uuid[])) as sid;
  if p_primary_subsystem_id is not null
     and not (p_primary_subsystem_id = any (v_next_subs)) then
    raise exception 'O subsistema principal precisa estar entre os subsistemas selecionados.';
  end if;

  select coalesce(array_agg(r.slug order by r.slug), '{}'::text[])
    into v_current_roles
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
   where ur.user_id = p_member_id;
  select coalesce(array_agg(sm.subsystem_id order by sm.subsystem_id),
           '{}'::uuid[])
    into v_current_subs
    from public.subsystem_members sm
   where sm.user_id = p_member_id;

  select coalesce(array_agg(slug), '{}'::text[]) into v_added_roles
    from unnest(v_next_roles) as slug
   where slug <> all (v_current_roles);
  select coalesce(array_agg(slug), '{}'::text[]) into v_removed_roles
    from unnest(v_current_roles) as slug
   where slug <> all (v_next_roles);
  v_changed_roles := v_added_roles || v_removed_roles;
  select coalesce(array_agg(sid), '{}'::uuid[]) into v_added_subs
    from unnest(v_next_subs) as sid
   where sid <> all (v_current_subs);
  select coalesce(array_agg(sid), '{}'::uuid[]) into v_removed_subs
    from unnest(v_current_subs) as sid
   where sid <> all (v_next_subs);

  -- Núcleo principal (0038): estado final em Gestão com cargo não
  -- isento exige principal ativo já existente ou p_nucleo_id válido.
  select nm.nucleo_id into v_primary_nucleo_before
  from public.nucleo_members nm
  where nm.user_id = p_member_id and nm.is_primary;
  v_has_primary_nucleo :=
    public.governance_has_primary_nucleo(p_member_id);
  select id into v_gestao_id from public.subsystems where slug = 'gestao';
  v_needs_nucleo := v_gestao_id is not null
    and v_gestao_id = any (v_next_subs)
    and not (cardinality(v_next_roles) = 1
      and public.governance_role_is_nucleo_exempt(v_next_roles[1]));
  if p_nucleo_id is not null then
    if not exists (
      select 1 from public.gestao_nucleos
      where id = p_nucleo_id and is_active) then
      raise exception 'Núcleo de Gestão inválido ou inativo. Selecione um dos núcleos de Gestão ativos.';
    end if;
    if not p_bypass_authority
       and p_nucleo_id is distinct from v_primary_nucleo_before
       and not public.actor_can_manage_nucleos() then
      raise exception 'Núcleo principal só é definido por Capitania, Vice-capitania ou Gerente de Gestão.';
    end if;
  end if;

  -- Ninguém se eleva, exceto o administrador na edição direta e a
  -- aplicação de solicitação aprovada por outro administrador.
  if not p_bypass_authority
     and p_member_id = v_actor and cardinality(v_added_roles) > 0 then
    raise exception 'Você não pode adicionar cargos a si mesmo. Peça a Capitania ou à Vice-capitania.';
  end if;

  if not p_bypass_authority and not v_actor_is_command then
    -- Gerente sem comando: só Líder, de outra pessoa, do subsistema
    -- dele, sem mexer em subsistema nem principal. Trocar o núcleo
    -- principal junto só se ele for Gerente de Gestão (conferido
    -- acima); operação sem mudança nenhuma só retorna sem gravar se
    -- também não houver pendência de núcleo a resolver.
    if cardinality(v_changed_roles) = 0
       and cardinality(v_added_subs) = 0
       and cardinality(v_removed_subs) = 0
       and p_primary_subsystem_id is not distinct from
           v_profile.primary_subsystem_id
       and (p_nucleo_id is null
            or p_nucleo_id is not distinct from v_primary_nucleo_before)
       and not (v_needs_nucleo and p_nucleo_id is null
                and not v_has_primary_nucleo) then
      return; -- nada a fazer
    end if;
    -- Com cargo único, conceder Líder é trocar Membro por Líder e
    -- remover Líder é voltar a Membro: o Gerente faz essa troca no
    -- subsistema dele. Tirar trainee, gerente, orientador, capitania
    -- ou vice de alguém continua decisão de Capitania/Vice, e
    -- operação só de núcleo (sem troca de cargo) também passa aqui.
    if cardinality(v_changed_roles) > 0
       and not (
         (v_next_roles = array['lider_subsistema']
          and (cardinality(v_current_roles) = 0
               or v_current_roles = array['membro']
               or v_current_roles = array['lider_subsistema']))
         or (v_next_roles = array['membro']
             and v_current_roles = array['lider_subsistema'])) then
      raise exception 'Gerente só concede ou remove o cargo Líder, trocando entre Membro e Líder. Os demais cargos são decisão de Capitania e Vice-capitania.';
    end if;
    if cardinality(v_added_subs) > 0 or cardinality(v_removed_subs) > 0 then
      raise exception 'Gerente não altera subsistemas nesta operação. Peça a Capitania ou à Vice-capitania.';
    end if;
    -- Principal é preservado como está: a interface manda o primeiro
    -- subsistema como principal padrão e isso não pode travar a
    -- concessão de Líder nem trocar o principal pelas mãos do Gerente.
    p_primary_subsystem_id := v_profile.primary_subsystem_id;
    if p_member_id = v_actor then
      raise exception 'Você não pode alterar o próprio cargo de Líder nem o próprio núcleo principal nesta operação. Peça a Capitania ou à Vice-capitania.';
    end if;
    if not exists (
      select 1
      from public.subsystem_members actor_sm
      join public.subsystem_members target_sm
        on target_sm.subsystem_id = actor_sm.subsystem_id
      where actor_sm.user_id = v_actor
        and target_sm.user_id = p_member_id) then
      raise exception 'Gerente só concede ou remove Líder dentro do próprio subsistema.';
    end if;
  end if;

  -- Autoridade por cargo alterado (conceder e remover), só no caminho
  -- direto H2. Administrador e solicitação aprovada já passaram pela
  -- autorização própria deles.
  if not p_bypass_authority then
    foreach v_slug in array v_changed_roles loop
      -- Troca Membro <-> Líder do Gerente, já validada acima: o
      -- Membro que sai ou volta nessa troca não exige a autoridade
      -- de Capitania/Vice sobre o cargo Membro.
      if not v_actor_is_command and v_slug = 'membro'
         and ((v_next_roles = array['lider_subsistema']
               and v_current_roles = array['membro'])
              or (v_next_roles = array['membro']
                  and v_current_roles = array['lider_subsistema'])) then
        continue;
      end if;
      if not public.governance_actor_can_grant(v_slug) then
        raise exception 'Cargo % só pode ser concedido ou removido por quem tem autoridade sobre ele na hierarquia.',
          (select label from public.roles where slug = v_slug);
      end if;
    end loop;
  end if;

  if v_profile.status = 'ativo' and cardinality(v_next_roles) = 0 then
    raise exception 'Membro ativo precisa de um cargo. Selecione um cargo ou arquive o cadastro.';
  end if;

  -- Exigência do núcleo principal no estado final (0038). Vale
  -- também quando a gravação só mantém a pessoa em Gestão: pendência
  -- antiga se resolve nesta gravação, com p_nucleo_id, ou a gravação
  -- é recusada. O acesso da pessoa, sem gravação, não é travado.
  if v_needs_nucleo and p_nucleo_id is null
     and not v_has_primary_nucleo then
    raise exception 'Pessoa de Gestão com este cargo precisa de um núcleo principal. Selecione o núcleo principal de Gestão para salvar.';
  end if;

  -- Trainee não lidera núcleo: remover a liderança antes (nomeando o
  -- próximo líder se for o único).
  if 'trainee' = any (v_next_roles)
     and not ('trainee' = any (v_current_roles))
     and exists (
       select 1 from public.nucleo_members nm
       where nm.user_id = p_member_id and nm.is_leader) then
    raise exception 'Esta pessoa lidera um núcleo de Gestão. Nomeie a próxima liderança do núcleo antes de torná-la trainee.';
  end if;

  -- Últimos protegidos: estado resultante calculado antes de gravar.
  -- Só recusa quando a troca derruba uma função que hoje existe.
  -- Vale também para o administrador e para a solicitação aprovada.
  select * into v_before from public.governance_counts();
  v_has_seal := exists (
    select 1 from public.system_admins where user_id = p_member_id);
  v_seal_falls := v_has_seal and 'trainee' = any (v_next_roles);
  select
    v_before.capitanias
      - (case when v_profile.status = 'ativo'
                and 'capitania' = any (v_current_roles) then 1 else 0 end)
      + (case when v_profile.status = 'ativo'
                and 'capitania' = any (v_next_roles) then 1 else 0 end)
      as capitanias,
    v_before.vices
      - (case when v_profile.status = 'ativo'
                and 'vice-capitania' = any (v_current_roles) then 1 else 0 end)
      + (case when v_profile.status = 'ativo'
                and 'vice-capitania' = any (v_next_roles) then 1 else 0 end)
      as vices,
    v_before.approvers
      - (case when v_profile.status = 'ativo' and exists (
           select 1 from public.roles r
           join public.role_permissions rp on rp.role_id = r.id
           join public.permissions perm on perm.id = rp.permission_id
           where r.slug = any (v_current_roles)
             and perm.slug = 'members.approve') then 1 else 0 end)
      + (case when v_profile.status = 'ativo' and exists (
           select 1 from public.roles r
           join public.role_permissions rp on rp.role_id = r.id
           join public.permissions perm on perm.id = rp.permission_id
           where r.slug = any (v_next_roles)
             and perm.slug = 'members.approve') then 1 else 0 end)
      as approvers,
    v_before.managers
      - (case when v_profile.status = 'ativo' and exists (
           select 1 from public.roles r
           join public.role_permissions rp on rp.role_id = r.id
           join public.permissions perm on perm.id = rp.permission_id
           where r.slug = any (v_current_roles)
             and perm.slug = 'members.manage') then 1 else 0 end)
      + (case when v_profile.status = 'ativo' and exists (
           select 1 from public.roles r
           join public.role_permissions rp on rp.role_id = r.id
           join public.permissions perm on perm.id = rp.permission_id
           where r.slug = any (v_next_roles)
             and perm.slug = 'members.manage') then 1 else 0 end)
      as managers,
    v_before.administradores
      - (case when v_seal_falls and v_profile.status = 'ativo'
                and not ('trainee' = any (v_current_roles))
              then 1 else 0 end)
      as administradores
  into v_post;

  if v_before.capitanias > 0 and v_post.capitanias = 0 then
    raise exception 'A equipe ficaria sem capitania ativa. Atribua o cargo Capitania a outra pessoa ativa antes.';
  end if;
  if v_before.vices > 0 and v_post.vices = 0 then
    raise exception 'A equipe ficaria sem vice-capitania ativa. Atribua o cargo Vice-capitania a outra pessoa ativa antes.';
  end if;
  if v_before.approvers > 0 and v_post.approvers = 0 then
    raise exception 'A equipe ficaria sem ninguém com permissão de aprovar cadastros. Atribua Capitania ou Vice-capitania a outra pessoa ativa antes.';
  end if;
  if v_before.managers > 0 and v_post.managers = 0 then
    raise exception 'A equipe ficaria sem ninguém com permissão de gerenciar membros. Atribua Capitania ou Vice-capitania a outra pessoa ativa antes.';
  end if;
  if v_before.administradores > 0 and v_post.administradores = 0 then
    raise exception 'A equipe ficaria sem administrador ativo (selo técnico). Aprove o selo de outra pessoa ativa antes.';
  end if;

  -- Gerente de subsistema ativo que já teve um: tirar o cargo ou o
  -- vínculo do último gerente ativo daquele subsistema é recusado.
  if v_profile.status = 'ativo' and 'gerente' = any (v_current_roles) then
    foreach v_sub in array v_current_subs loop
      if 'gerente' = any (v_next_roles) and v_sub = any (v_next_subs) then
        continue;
      end if;
      if exists (
        select 1 from public.subsystems s
        where s.id = v_sub and s.is_active)
         and not exists (
        select 1
        from public.subsystem_members sm
        join public.profiles p on p.id = sm.user_id
        join public.user_roles ur on ur.user_id = sm.user_id
        join public.roles r on r.id = ur.role_id
        where sm.subsystem_id = v_sub
          and sm.user_id <> p_member_id
          and p.status = 'ativo' and r.slug = 'gerente') then
        raise exception 'Um subsistema ativo ficaria sem gerente. Nomeie o próximo gerente do subsistema antes de tirar o atual.';
      end if;
    end loop;
  end if;

  -- Grava por diferença, tudo na mesma transação. Cargo troca
  -- apagando o anterior antes de inserir o novo: com o índice único
  -- da 0038, inserir primeiro violaria o cargo único no meio da troca.
  delete from public.user_roles
  where user_id = p_member_id
    and role_id in (select id from public.roles
                     where slug = any (v_removed_roles));
  insert into public.user_roles (user_id, role_id, granted_by)
  select p_member_id, r.id, v_actor
  from public.roles r
  where r.slug = any (v_added_roles)
  on conflict do nothing;

  insert into public.subsystem_members (user_id, subsystem_id, is_primary)
  select p_member_id, sid, false
  from unnest(v_added_subs) as sid
  on conflict (user_id, subsystem_id) do nothing;
  delete from public.subsystem_members
  where user_id = p_member_id
    and subsystem_id = any (v_removed_subs);

  update public.subsystem_members
     set is_primary = false
   where user_id = p_member_id
     and is_primary
     and subsystem_id is distinct from p_primary_subsystem_id;
  if p_primary_subsystem_id is not null then
    update public.subsystem_members
       set is_primary = true
     where user_id = p_member_id
       and subsystem_id = p_primary_subsystem_id
       and not is_primary;
  end if;
  -- Subsistema principal no perfil sob a flag interna: a troca já
  -- foi autorizada e validada acima, e administrador sem
  -- members.manage não pode esbarrar na guarda do perfil aqui.
  perform set_config('app.governance_rpc', 'on', true);
  update public.profiles
     set primary_subsystem_id = p_primary_subsystem_id
   where id = p_member_id
     and primary_subsystem_id is distinct from p_primary_subsystem_id;
  perform set_config('app.governance_rpc', 'off', true);

  -- Núcleo principal informado vira o principal, preservando vínculo
  -- e liderança. Sem p_nucleo_id, o principal atual fica como está.
  if p_nucleo_id is not null then
    perform public.governance_apply_primary_nucleo(
      p_member_id, p_nucleo_id);
  end if;

  -- Selo cai ao virar trainee, auditado pelos triggers da 0033. A flag
  -- marca que esta aplicação já validou o último administrador acima.
  if v_seal_falls then
    perform set_config('app.governance_rpc', 'on', true);
    delete from public.system_admins where user_id = p_member_id;
    perform set_config('app.governance_rpc', 'off', true);
  end if;

  -- Auditoria explícita pedida pelo chamador (edição direta do
  -- administrador), só quando houve mudança real de cargo,
  -- subsistema, principal, núcleo principal ou queda do selo.
  if p_audit_action is not null
     and (
       cardinality(v_changed_roles) > 0
       or cardinality(v_added_subs) > 0
       or cardinality(v_removed_subs) > 0
       or p_primary_subsystem_id is distinct from v_primary_before
       or (p_nucleo_id is not null
           and p_nucleo_id is distinct from v_primary_nucleo_before)
       or v_seal_falls
     ) then
    insert into public.audit_logs
      (actor_id, table_name, record_id, action, details)
    values (
      v_actor, 'profiles', p_member_id::text, p_audit_action,
      jsonb_build_object(
        'actor_id', v_actor,
        'member_id', p_member_id,
        'antes', jsonb_build_object(
          'role_slugs', to_jsonb(v_current_roles),
          'subsystem_ids', to_jsonb(v_current_subs),
          'primary_subsystem_id', v_primary_before,
          'nucleo_id', v_primary_nucleo_before),
        'depois', jsonb_build_object(
          'role_slugs', to_jsonb(v_next_roles),
          'subsystem_ids', to_jsonb(v_next_subs),
          'primary_subsystem_id', p_primary_subsystem_id,
          'nucleo_id', coalesce(p_nucleo_id, v_primary_nucleo_before)),
        'selo_caiu', v_seal_falls));
  end if;
end;
$$;

revoke execute on function public.governance_apply_member_roles_subsystems(
  uuid, uuid, text[], uuid[], uuid, boolean, text, uuid)
  from public, anon, authenticated;

comment on function public.governance_apply_member_roles_subsystems(
  uuid, uuid, text[], uuid[], uuid, boolean, text, uuid) is
  'Aplicação interna de cargo único, subsistemas e núcleo principal '
  '(0038): corpo da 0037 mais recusa de mais de um cargo, exigência '
  'de núcleo principal em Gestão para cargo não isento (existente ou '
  'p_nucleo_id) e troca de cargo apagando antes de inserir. Sem '
  'bypass, autoridade H2; com bypass, só edição direta do '
  'administrador e solicitação aprovada. Sem execute para a API.';

-- RPC pública, p_nucleo_id opcional no fim: administrador ativo edita
-- direto qualquer pessoa, inclusive si mesmo, com auditoria explícita;
-- quem não é administrador segue a governança H2 da 0034/0037.
drop function if exists public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid);

create or replace function public.assign_member_roles_subsystems(
  p_member_id uuid,
  p_role_slugs text[],
  p_subsystem_ids uuid[],
  p_primary_subsystem_id uuid,
  p_nucleo_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_is_admin boolean;
begin
  if v_actor is null then
    raise exception 'Sessão necessária.';
  end if;
  v_is_admin := public.is_active_system_admin(v_actor);
  if not v_is_admin
     and not public.has_permission('members.approve')
     and not public.governance_actor_has_role(array['gerente']) then
    raise exception 'Sem permissão para alterar cargos. Aprovação e concessão de cargo são de Capitania e Vice-capitania; Gerente só concede Líder do subsistema dele.';
  end if;
  perform public.governance_apply_member_roles_subsystems(
    v_actor, p_member_id, p_role_slugs, p_subsystem_ids,
    p_primary_subsystem_id, v_is_admin,
    case when v_is_admin then 'admin_direct_role_edit' end,
    p_nucleo_id);
end;
$$;

revoke execute on function public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid, uuid) from public, anon;
grant execute on function public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid, uuid) to authenticated;

comment on function public.assign_member_roles_subsystems(
  uuid, text[], uuid[], uuid, uuid) is
  'Cargo único, subsistemas, principal e núcleo principal (0038): '
  'transacional, por diferença. Mais de um cargo distinto é '
  'recusado; Gestão com cargo não isento (gerente, capitania e vice '
  'são isentos) exige núcleo principal existente ou p_nucleo_id, que '
  'é gravado como principal. Administrador ativo edita direto '
  'qualquer pessoa, inclusive o próprio cargo, com auditoria '
  'explícita e últimos protegidos. Sem o selo, vale a governança H2.';

-- ---------------------------------------------------------------------------
-- 6. Solicitar mudança de cargo: um cargo só, núcleo guardado no pedido
-- ---------------------------------------------------------------------------
drop function if exists public.request_role_change(
  uuid, text[], uuid[], uuid, text);

create or replace function public.request_role_change(
  p_member_id uuid,
  p_role_slugs text[],
  p_subsystem_ids uuid[],
  p_primary_subsystem_id uuid,
  p_justification text,
  p_nucleo_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_actor_profile public.profiles%rowtype;
  v_target public.profiles%rowtype;
  v_current_roles text[];
  v_requested_roles text[];
  v_current_subs uuid[];
  v_requested_subs uuid[];
  v_final_subs uuid[];
  v_primary_nucleo_before uuid;
  v_gestao_id uuid;
  v_request_id uuid;
  v_actor_name text;
  v_target_name text;
  v_requested_labels text;
begin
  if v_actor is null then
    raise exception 'Sessão necessária.';
  end if;
  select * into v_actor_profile
  from public.profiles
  where id = v_actor;
  if not found or v_actor_profile.status <> 'ativo' then
    raise exception 'Solicitação de cargo só para pessoa ativa na equipe.';
  end if;
  if public.is_active_system_admin(v_actor) then
    raise exception 'Administrador não solicita mudança de cargo: edite o cargo diretamente na ficha da pessoa.';
  end if;
  if p_member_id is null then
    raise exception 'Membro não informado.';
  end if;
  if p_member_id <> v_actor
     and not public.governance_actor_has_role(
       array['capitania', 'vice-capitania', 'gerente',
             'lider_subsistema']) then
    raise exception 'Solicitação para outra pessoa só pode ser feita por Capitania, Vice-capitania, Gerente ou Líder. Para o seu próprio cargo, você pode solicitar.';
  end if;
  if p_justification is null or btrim(p_justification) = '' then
    raise exception 'Justificativa obrigatória: explique o motivo da mudança de cargo solicitada.';
  end if;

  select * into v_target
  from public.profiles
  where id = p_member_id
  for update;
  if not found then
    raise exception 'Perfil do membro não encontrado.';
  end if;
  if v_target.status <> 'ativo' then
    raise exception 'Solicitação de cargo só para pessoa ativa na equipe.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));

  -- Cargo pedido: válido, dos sete da hierarquia, exatamente um, com
  -- alias de interface canonizado e sem duplicata.
  if p_role_slugs is null or cardinality(p_role_slugs) = 0 then
    raise exception 'Selecione um cargo para a solicitação.';
  end if;
  if exists (
    select 1
    from unnest(p_role_slugs) as raw
    where raw is null
       or public.governance_normalize_role_slug(raw) not in (
         'capitania', 'vice-capitania', 'gerente', 'lider_subsistema',
         'membro', 'trainee', 'orientador')
       or public.governance_normalize_role_slug(raw)
          not in (select slug from public.roles)
  ) then
    raise exception 'Cargo inválido na lista enviada.';
  end if;
  select coalesce(array_agg(distinct slug order by slug), '{}'::text[])
    into v_requested_roles
    from (
      select public.governance_normalize_role_slug(raw) as slug
      from unnest(p_role_slugs) as raw
    ) normalized;
  if cardinality(v_requested_roles) > 1 then
    raise exception 'Cada pessoa tem apenas um cargo. Solicite um único cargo.';
  end if;

  -- Subsistemas pedidos: nulo mantém os atuais na aprovação; lista
  -- enviada é o conjunto desejado exato e o principal precisa estar
  -- nela.
  if p_subsystem_ids is not null then
    if exists (
      select 1 from unnest(p_subsystem_ids) as sid
      where sid is null or sid not in (select id from public.subsystems)
    ) then
      raise exception 'Subsistema inválido na lista enviada.';
    end if;
    select coalesce(array_agg(distinct sid order by sid), '{}'::uuid[])
      into v_requested_subs
      from unnest(p_subsystem_ids) as sid;
    if p_primary_subsystem_id is not null
       and not (p_primary_subsystem_id = any (v_requested_subs)) then
      raise exception 'O subsistema principal precisa estar entre os subsistemas selecionados.';
    end if;
  elsif p_primary_subsystem_id is not null then
    raise exception 'Subsistema principal só pode ser solicitado junto com a lista de subsistemas.';
  end if;

  if p_nucleo_id is not null and not exists (
    select 1 from public.gestao_nucleos
    where id = p_nucleo_id and is_active) then
    raise exception 'Núcleo de Gestão inválido ou inativo. Selecione um dos núcleos de Gestão ativos.';
  end if;

  select coalesce(array_agg(r.slug order by r.slug), '{}'::text[])
    into v_current_roles
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
   where ur.user_id = p_member_id;
  select coalesce(array_agg(sm.subsystem_id order by sm.subsystem_id),
           '{}'::uuid[])
    into v_current_subs
    from public.subsystem_members sm
   where sm.user_id = p_member_id;
  select nm.nucleo_id into v_primary_nucleo_before
  from public.nucleo_members nm
  where nm.user_id = p_member_id and nm.is_primary;

  -- Núcleo principal (0038): pedido que coloca ou mantém a pessoa em
  -- Gestão com cargo não isento exige principal já existente ou
  -- p_nucleo_id na solicitação, guardado para a decisão aplicar.
  v_final_subs := coalesce(v_requested_subs, v_current_subs);
  select id into v_gestao_id from public.subsystems where slug = 'gestao';
  if v_gestao_id is not null
     and v_gestao_id = any (v_final_subs)
     and not public.governance_role_is_nucleo_exempt(
       v_requested_roles[1])
     and p_nucleo_id is null
     and not public.governance_has_primary_nucleo(p_member_id) then
    raise exception 'Pessoa de Gestão com este cargo precisa de um núcleo principal. Selecione o núcleo principal de Gestão na solicitação.';
  end if;

  -- Mudança real: cargo diferente, subsistemas e principal
  -- diferentes quando a lista foi enviada, ou núcleo principal novo.
  if v_requested_roles = v_current_roles
     and (
       p_subsystem_ids is null
       or (
         v_requested_subs = v_current_subs
         and p_primary_subsystem_id is not distinct from
             v_target.primary_subsystem_id
       )
     )
     and (p_nucleo_id is null
          or p_nucleo_id is not distinct from v_primary_nucleo_before) then
    raise exception 'A solicitação não muda nada: o cargo pedido já é o cargo atual desta pessoa.';
  end if;

  if exists (
    select 1 from public.role_change_requests
    where member_id = p_member_id and status = 'pendente'
  ) then
    raise exception 'Já existe uma solicitação de cargo pendente para esta pessoa. Aguarde a decisão do administrador ou cancele a anterior.';
  end if;

  insert into public.role_change_requests (
    member_id, requested_by, current_role_slugs, requested_role_slugs,
    requested_subsystem_ids, requested_primary_subsystem_id,
    requested_nucleo_id, justification)
  values (
    p_member_id, v_actor, v_current_roles, v_requested_roles,
    v_requested_subs, p_primary_subsystem_id, p_nucleo_id,
    btrim(p_justification))
  returning id into v_request_id;

  insert into public.audit_logs
    (actor_id, table_name, record_id, action, details)
  values (
    v_actor, 'role_change_requests', v_request_id::text,
    'request_role_change',
    jsonb_build_object(
      'member_id', p_member_id,
      'requested_by', v_actor,
      'current_role_slugs', to_jsonb(v_current_roles),
      'requested_role_slugs', to_jsonb(v_requested_roles),
      'requested_subsystem_ids', to_jsonb(v_requested_subs),
      'requested_primary_subsystem_id', p_primary_subsystem_id,
      'requested_nucleo_id', p_nucleo_id));

  -- Notifica todos os administradores ativos. O solicitante nunca é
  -- administrador aqui, mas a exclusão fica explícita.
  v_actor_name := coalesce(
    nullif(btrim(v_actor_profile.full_name), ''), 'Membro da equipe');
  v_target_name := coalesce(
    nullif(btrim(v_target.full_name), ''), 'Membro da equipe');
  select string_agg(label, ', ' order by label)
    into v_requested_labels
    from public.roles
   where slug = any (v_requested_roles);
  insert into public.notifications (user_id, title, body, href)
  select sa.user_id,
    'Solicitação de mudança de cargo',
    format('%s solicitou mudança de cargo para %s: %s. Justificativa: %s',
      v_actor_name, v_target_name,
      coalesce(v_requested_labels, 'cargo solicitado'),
      btrim(p_justification)),
    '/administracao'
  from public.system_admins sa
  where sa.user_id <> v_actor
    and public.is_active_system_admin(sa.user_id);

  return v_request_id;
end;
$$;

revoke execute on function public.request_role_change(
  uuid, text[], uuid[], uuid, text, uuid) from public, anon;
grant execute on function public.request_role_change(
  uuid, text[], uuid[], uuid, text, uuid) to authenticated;

comment on function public.request_role_change(
  uuid, text[], uuid[], uuid, text, uuid) is
  'Solicita mudança de cargo (0038): exatamente um cargo; pessoa '
  'ativa pede para si sempre e para outra pessoa só Capitania, Vice, '
  'Gerente ou Líder. Administrador é recusado e orientado a editar '
  'direto. Pedido em Gestão com cargo não isento exige núcleo '
  'principal existente ou p_nucleo_id, guardado em '
  'requested_nucleo_id para a aprovação aplicar. Grava snapshot, uma '
  'pendente por alvo, notifica administradores e audita.';

-- ---------------------------------------------------------------------------
-- 7. Decidir a solicitação: mesma assinatura, reaplica a regra nova
-- ---------------------------------------------------------------------------
-- Corpo da 0037 com o núcleo guardado passado à governance_apply,
-- que reaplica cargo único, núcleo principal, últimos protegidos e
-- selo na mesma transação da decisão. Aprovação recusada por essas
-- validações não muda a solicitação: continua pendente para recusar
-- com nota ou cancelar.
create or replace function public.decide_role_change_request(
  p_request_id uuid,
  p_approve boolean,
  p_decision_note text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_request public.role_change_requests%rowtype;
  v_target public.profiles%rowtype;
  v_current_roles text[];
  v_snapshot_roles text[];
  v_current_subs uuid[];
  v_next_subs uuid[];
  v_next_primary uuid;
  v_note text := nullif(btrim(coalesce(p_decision_note, '')), '');
  v_target_name text;
begin
  if v_actor is null then
    raise exception 'Sessão necessária.';
  end if;
  if not public.is_active_system_admin(v_actor) then
    raise exception 'Solicitação de cargo só é decidida por administrador ativo.';
  end if;
  if p_request_id is null then
    raise exception 'Solicitação não informada.';
  end if;
  if p_approve is null then
    raise exception 'Informe se a solicitação é aprovada ou recusada.';
  end if;
  if not p_approve and v_note is null then
    raise exception 'Recusa exige nota: registre o motivo para quem solicitou.';
  end if;

  select * into v_request
  from public.role_change_requests
  where id = p_request_id
  for update;
  if not found then
    raise exception 'Solicitação de cargo não encontrada.';
  end if;
  if v_request.status <> 'pendente' then
    raise exception 'Esta solicitação já foi decidida ou cancelada.';
  end if;
  if v_request.requested_by = v_actor then
    raise exception 'Você não decide a própria solicitação. Edite o cargo diretamente ou cancele a solicitação.';
  end if;
  if v_request.member_id = v_actor then
    raise exception 'Você não decide solicitação sobre o seu próprio cargo. Edite o cargo diretamente ou peça a outro administrador.';
  end if;

  select * into v_target
  from public.profiles
  where id = v_request.member_id
  for update;
  if not found then
    raise exception 'Perfil do membro não encontrado.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));

  if p_approve then
    if v_target.status <> 'ativo' then
      raise exception 'Esta pessoa não está ativa na equipe. Recuse a solicitação com nota ou aguarde a reativação.';
    end if;
    -- Snapshot: cargo atual diferente do pedido significa que alguém
    -- já mexeu no meio do caminho. Não sobrescreve: a solicitação
    -- continua pendente e o caminho é recusar com nota ou cancelar
    -- para solicitar de novo sobre o estado atual.
    select coalesce(array_agg(r.slug order by r.slug), '{}'::text[])
      into v_current_roles
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
     where ur.user_id = v_request.member_id;
    select coalesce(array_agg(slug order by slug), '{}'::text[])
      into v_snapshot_roles
      from unnest(v_request.current_role_slugs) as slug;
    if v_current_roles <> v_snapshot_roles then
      raise exception 'Os cargos atuais desta pessoa mudaram desde a solicitação. Recuse esta solicitação com nota ou peça o cancelamento e uma nova solicitação sobre os cargos atuais.';
    end if;

    select coalesce(array_agg(sm.subsystem_id order by sm.subsystem_id),
             '{}'::uuid[])
      into v_current_subs
      from public.subsystem_members sm
     where sm.user_id = v_request.member_id;
    v_next_subs := coalesce(
      v_request.requested_subsystem_ids, v_current_subs);
    v_next_primary := case
      when v_request.requested_subsystem_ids is null
        then v_target.primary_subsystem_id
      else v_request.requested_primary_subsystem_id
    end;

    -- Mesmas proteções da edição direta do administrador, incluindo
    -- cargo único e núcleo principal, na mesma transação da decisão.
    perform public.governance_apply_member_roles_subsystems(
      v_actor, v_request.member_id, v_request.requested_role_slugs,
      v_next_subs, v_next_primary, true, null,
      v_request.requested_nucleo_id);
  end if;

  update public.role_change_requests
     set status = case when p_approve then 'aprovada' else 'recusada' end,
         decided_by = v_actor,
         decision_note = v_note,
         decided_at = now()
   where id = p_request_id;

  insert into public.audit_logs
    (actor_id, table_name, record_id, action, details)
  values (
    v_actor, 'role_change_requests', p_request_id::text,
    case when p_approve
      then 'approve_role_change_request'
      else 'reject_role_change_request' end,
    jsonb_build_object(
      'member_id', v_request.member_id,
      'requested_by', v_request.requested_by,
      'decided_by', v_actor,
      'current_role_slugs', to_jsonb(v_request.current_role_slugs),
      'requested_role_slugs', to_jsonb(v_request.requested_role_slugs),
      'requested_subsystem_ids',
        to_jsonb(v_request.requested_subsystem_ids),
      'requested_primary_subsystem_id',
        v_request.requested_primary_subsystem_id,
      'requested_nucleo_id', v_request.requested_nucleo_id,
      'decision_note', v_note));

  v_target_name := coalesce(
    nullif(btrim(v_target.full_name), ''), 'Membro da equipe');
  insert into public.notifications (user_id, title, body, href)
  select distinct recipient.user_id,
    case when p_approve
      then 'Solicitação de cargo aprovada'
      else 'Solicitação de cargo recusada' end,
    format('A solicitação de mudança de cargo de %s foi %s.%s',
      v_target_name,
      case when p_approve then 'aprovada' else 'recusada' end,
      case when v_note is not null
        then format(' Nota do administrador: %s', v_note)
        else '' end),
    '/administracao'
  from (
    values (v_request.requested_by), (v_request.member_id)
  ) as recipient (user_id);
end;
$$;

revoke execute on function public.decide_role_change_request(
  uuid, boolean, text) from public, anon;
grant execute on function public.decide_role_change_request(
  uuid, boolean, text) to authenticated;

comment on function public.decide_role_change_request(
  uuid, boolean, text) is
  'Decide solicitação de cargo (0038): só administrador ativo, nunca '
  'a própria solicitação nem solicitação sobre si. Recusa exige nota. '
  'Aprovação confere o snapshot e reaplica cargo único, núcleo '
  'principal (requested_nucleo_id), últimos protegidos e selo via '
  'governance_apply, notifica solicitante e alvo e audita.';

-- ---------------------------------------------------------------------------
-- 8. Aprovação de cadastro: núcleo principal quando Gestão exige
-- ---------------------------------------------------------------------------
drop function if exists public.approve_registration(uuid, text, uuid);

create or replace function public.approve_registration(
  p_user_id uuid,
  p_role_slug text,
  p_subsystem_id uuid default null,
  p_nucleo_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pending public.pending_registrations%rowtype;
  v_role_id uuid;
  v_slug text := public.governance_normalize_role_slug(p_role_slug);
  v_gestao_id uuid;
begin
  if auth.uid() is null or not public.has_permission('members.approve') then
    raise exception 'Sem permissão para aprovar cadastros. Aprovação é poder da Capitania e da Vice-capitania; o selo de Administrador não aprova cadastro.';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'Ninguém aprova o próprio cadastro. Peça a Capitania ou à Vice-capitania.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));

  select * into v_pending
  from public.pending_registrations
  where id = p_user_id
  for update;
  if not found then
    raise exception 'Cadastro pendente não encontrado.';
  end if;
  if exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'Já existe perfil para este cadastro. A aprovação não reativa nem sobrescreve perfil existente.';
  end if;

  select id into v_role_id from public.roles where slug = v_slug;
  if v_role_id is null then
    raise exception 'Cargo inválido: %', p_role_slug;
  end if;
  if not public.governance_actor_can_grant(v_slug) then
    raise exception 'Cargo % só pode ser concedido por quem tem autoridade sobre ele na hierarquia.',
      (select label from public.roles where slug = v_slug);
  end if;
  if p_subsystem_id is not null
     and not exists (select 1 from public.subsystems
                      where id = p_subsystem_id) then
    raise exception 'Subsistema inválido.';
  end if;
  if p_nucleo_id is not null and not exists (
    select 1 from public.gestao_nucleos
    where id = p_nucleo_id and is_active) then
    raise exception 'Núcleo de Gestão inválido ou inativo. Selecione um dos núcleos de Gestão ativos.';
  end if;

  -- Gestão com cargo não isento nasce com núcleo principal (0038).
  -- Gerente, capitania e vice-capitania são isentos e aprovam sem.
  select id into v_gestao_id from public.subsystems where slug = 'gestao';
  if p_subsystem_id is not null
     and p_subsystem_id = v_gestao_id
     and not public.governance_role_is_nucleo_exempt(v_slug)
     and p_nucleo_id is null then
    raise exception 'Pessoa de Gestão com o cargo % precisa de um núcleo principal. Selecione o núcleo principal de Gestão para aprovar o cadastro.',
      (select label from public.roles where slug = v_slug);
  end if;

  insert into public.profiles (id, full_name, email, status, primary_subsystem_id)
  values (v_pending.id, v_pending.full_name, v_pending.email, 'ativo',
          p_subsystem_id);

  insert into public.user_roles (user_id, role_id, granted_by)
  values (p_user_id, v_role_id, auth.uid());

  if p_subsystem_id is not null then
    insert into public.subsystem_members (user_id, subsystem_id, is_primary)
    values (p_user_id, p_subsystem_id, true);
  end if;

  if p_nucleo_id is not null then
    perform public.governance_apply_primary_nucleo(
      p_user_id, p_nucleo_id);
  end if;

  delete from public.pending_registrations where id = p_user_id;

  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (auth.uid(), 'pending_registrations', p_user_id::text,
    'approve_registration',
    jsonb_build_object('role', v_slug, 'subsystem_id', p_subsystem_id,
      'nucleo_id', p_nucleo_id));
end;
$$;

revoke execute on function public.approve_registration(
  uuid, text, uuid, uuid) from public, anon;
grant execute on function public.approve_registration(
  uuid, text, uuid, uuid) to authenticated;

comment on function public.approve_registration(uuid, text, uuid, uuid) is
  'Aprovação de cadastro (0038): exige members.approve '
  '(Capitania/Vice), autoridade sobre o cargo concedido, sem '
  'autoaprovação; cria perfil ativo com um cargo e subsistema numa '
  'transação. Gestão com cargo não isento exige p_nucleo_id e grava '
  'o núcleo principal; gerente, capitania e vice são isentos.';

-- ---------------------------------------------------------------------------
-- 9. Vínculo de núcleo: mesma assinatura, último principal protegido
-- ---------------------------------------------------------------------------
-- Corpo da 0034 com: recusar remover/desmarcar o último principal de
-- quem precisa dele com mensagem própria (o trigger da seção 2 é a
-- rede para escrita direta), recusar núcleo inativo como principal e
-- desmarcar o principal anterior da troca sob a flag interna, para a
-- troca de principal não esbarrar na guarda do estado intermediário.
create or replace function public.set_nucleo_member(
  p_user_id uuid,
  p_nucleo_id uuid,
  p_is_member boolean,
  p_is_primary boolean default false,
  p_is_leader boolean default false
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.nucleo_members%rowtype;
begin
  if auth.uid() is null or not public.actor_can_manage_nucleos() then
    raise exception 'Vínculo e liderança de núcleo só são alterados por Capitania, Vice-capitania ou Gerente de Gestão.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:governanca-cargos'));
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'Perfil do membro não encontrado.';
  end if;
  if not exists (
    select 1 from public.gestao_nucleos where id = p_nucleo_id) then
    raise exception 'Núcleo de Gestão não encontrado.';
  end if;

  select * into v_existing
  from public.nucleo_members
  where user_id = p_user_id and nucleo_id = p_nucleo_id;

  if not p_is_member then
    if found and v_existing.is_primary
       and public.governance_member_needs_primary_nucleo(p_user_id) then
      raise exception 'Esta pessoa é de Gestão e precisa de um núcleo principal. Defina outro núcleo principal antes de remover este, ou tire a pessoa de Gestão ou mude o cargo para Gerente, Capitania ou Vice-capitania.';
    end if;
    -- A guarda protege também o último líder do núcleo.
    delete from public.nucleo_members
    where user_id = p_user_id and nucleo_id = p_nucleo_id;
    if not found then
      raise exception 'Esta pessoa não está neste núcleo.';
    end if;
  else
    if p_is_primary and not exists (
      select 1 from public.gestao_nucleos
      where id = p_nucleo_id and is_active) then
      raise exception 'Núcleo de Gestão inativo não pode ser o núcleo principal. Selecione um dos núcleos de Gestão ativos.';
    end if;
    if not p_is_primary and v_existing.is_primary
       and public.governance_member_needs_primary_nucleo(p_user_id) then
      raise exception 'Esta pessoa é de Gestão e precisa de um núcleo principal. Defina outro núcleo principal antes de desmarcar este, ou tire a pessoa de Gestão ou mude o cargo para Gerente, Capitania ou Vice-capitania.';
    end if;
    -- Principal único: desmarca o anterior antes de marcar o novo,
    -- sob a flag interna para a guarda não recusar o estado
    -- intermediário da troca. A escrita do vínculo em si continua
    -- guardada (líder, trainee, autonomeação) logo abaixo.
    if p_is_primary then
      perform set_config('app.governance_rpc', 'on', true);
      update public.nucleo_members
         set is_primary = false
       where user_id = p_user_id and is_primary
         and nucleo_id <> p_nucleo_id;
      perform set_config('app.governance_rpc', 'off', true);
    end if;
    insert into public.nucleo_members
      (user_id, nucleo_id, is_primary, is_leader)
    values (p_user_id, p_nucleo_id, p_is_primary, p_is_leader)
    on conflict (user_id, nucleo_id) do update
      set is_primary = excluded.is_primary,
          is_leader = excluded.is_leader;
  end if;

  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (auth.uid(), 'nucleo_members', p_user_id::text, 'set_nucleo_member',
    jsonb_build_object('nucleo_id', p_nucleo_id, 'is_member', p_is_member,
      'is_primary', p_is_primary, 'is_leader', p_is_leader));
end;
$$;

revoke execute on function public.set_nucleo_member(
  uuid, uuid, boolean, boolean, boolean) from public, anon;
grant execute on function public.set_nucleo_member(
  uuid, uuid, boolean, boolean, boolean) to authenticated;

comment on function public.set_nucleo_member(uuid, uuid, boolean, boolean, boolean) is
  'Vínculo de núcleo (0038): Capitania, Vice ou Gerente de Gestão; '
  'principal único e ativo, liderança com travas da 0033, auditado. '
  'Remover ou desmarcar o último núcleo principal de pessoa de '
  'Gestão com cargo não isento é recusado; trocar o principal é '
  'marcar o núcleo novo como principal nesta RPC.';

-- ---------------------------------------------------------------------------
-- 10. Pendência de núcleo principal para a interface consultar
-- ---------------------------------------------------------------------------
-- Só quem está ativo, em Gestão, com cargo não isento (ou sem cargo)
-- e sem núcleo principal ativo. Acesso não é travado por estar aqui:
-- a view declara a pendência para a interface mostrar e resolver
-- (assign com p_nucleo_id ou set_nucleo_member com principal).
-- Leitura de diretório: própria pessoa, members.view_directory ou
-- administrador ativo. primary_nucleo_id mostra um principal inativo
-- se existir; has_active_primary_nucleo é sempre false nesta view.
create or replace view public.member_nucleo_pendency
with (security_barrier = true) as
select
  p.id as member_id,
  p.full_name,
  r.slug as role_slug,
  r.label as role_label,
  s.id as gestao_subsystem_id,
  (select count(*)::int from public.nucleo_members nm
    where nm.user_id = p.id) as nucleo_count,
  (select nm.nucleo_id from public.nucleo_members nm
    where nm.user_id = p.id and nm.is_primary) as primary_nucleo_id,
  false as has_active_primary_nucleo
from public.profiles p
join public.subsystem_members sm on sm.user_id = p.id
join public.subsystems s on s.id = sm.subsystem_id and s.slug = 'gestao'
left join public.user_roles ur on ur.user_id = p.id
left join public.roles r on r.id = ur.role_id
where p.status = 'ativo'
  and (r.slug is null
       or r.slug not in ('capitania', 'vice-capitania', 'gerente'))
  and not exists (
    select 1
    from public.nucleo_members nm
    join public.gestao_nucleos gn
      on gn.id = nm.nucleo_id and gn.is_active
    where nm.user_id = p.id and nm.is_primary)
  and (p.id = auth.uid()
       or public.has_permission('members.view_directory')
       or public.is_active_system_admin(auth.uid()));

comment on view public.member_nucleo_pendency is
  'Pendência de núcleo principal (0038): pessoa ativa de Gestão com '
  'cargo não isento (gerente, capitania e vice são isentos) e sem '
  'núcleo principal ativo. Estar aqui não trava acesso; novas '
  'gravações pelas RPCs exigem resolver com p_nucleo_id. Colunas: '
  'member_id, full_name, role_slug, role_label, '
  'gestao_subsystem_id, nucleo_count, primary_nucleo_id (inativo, se '
  'houver) e has_active_primary_nucleo (sempre false). Leitura: '
  'própria pessoa, members.view_directory ou administrador ativo.';

revoke all on public.member_nucleo_pendency from public, anon;
grant select on public.member_nucleo_pendency to authenticated;

-- ===== 0039_participacao_competicao_prototipo.sql =====
-- Calangoverso: 0039, participacao competicao x prototipo e foto de
-- capa do prototipo (CP1, 2026-12-25). Aditiva e idempotente. Aplicar
-- depois da 0038, antes do deploy da interface CP1. Nao apaga dado,
-- nao cria permissao nova e nao muda a matriz: leitura segue
-- competitions.view/prototypes.view, escrita segue competitions.manage
-- (participacao) e prototypes.manage (capa). Fora da cerca H3, como
-- competicoes e prototipos ja eram (docs/CERCA-H3.md): resultado e
-- registro institucional da equipe, sem subsistema do registro.
-- SCHEMA_MIGRATION continua 0038 ate Marcelo aplicar em producao.
--
-- Desenho (REVISAO-COMPETICOES-PROTOTIPOS.md, aprovada por Marcelo):
-- * Participacao e muitos-para-muitos: um prototipo corre varias
--   competicoes e uma competicao pode ter mais de um prototipo no
--   modelo (a interface sugere um, o do ano da competicao).
-- * Excluir a competicao apaga a participacao (cascade); excluir
--   prototipo com participacao e recusado (restrict): historico nao
--   some em silencio.
-- * Colocacao, pontos e equipes sao o resultado oficial como a
--   organizacao publicou, nulos enquanto nao saiu. Nada derivado.
-- * Capa: coluna cover_photo_path em prototypes (segue a RLS da
--   tabela: leitura prototypes.view, escrita prototypes.manage) e
--   bucket privado novo prototipos, leitura prototypes.view, escrita
--   prototypes.manage so no prefixo do proprio prototipo:
--   <prototype_id>/capa.<ext>. Limite e mimes de imagem como a 0018
--   fez em avatars (2 MB; png, jpeg, webp). A otimizacao no navegador
--   (recorte 16:9, teto em torno de 500 KB) e da interface.
-- * Bucket competicoes (0005/0018, sem tela ate aqui): escrita passa
--   a ser so no prefixo reservado de premiacao
--   premiacoes/<competition_id>/<arquivo>, que a CP2 usa na foto do
--   trofeu/certificado. Leitura continua competitions.view no bucket
--   todo e limite/mimes da 0018 nao mudam. Outro uso futuro do bucket
--   ganha prefixo proprio em migration nova, nao escrita livre
--   (mesmo desenho da 0018 em documentos).
-- * Valores de status em texto PT, como prototypes.status e
--   competitions.status: 'Inscrita', 'Confirmada', 'Competiu',
--   'Não compareceu' e 'Desclassificada'. A interface usa exatamente
--   esses textos.

-- ---------------------------------------------------------------------------
-- 1. Foto de capa do prototipo (coluna; a RLS de prototypes ja decide)
-- ---------------------------------------------------------------------------
alter table public.prototypes
  add column if not exists cover_photo_path text;

comment on column public.prototypes.cover_photo_path is
  'Caminho da foto de capa no bucket privado prototipos (0039), '
  'convencao <prototype_id>/capa.<ext>. Nulo = sem capa cadastrada. '
  'Leitura prototypes.view, escrita prototypes.manage (RLS da tabela).';

-- ---------------------------------------------------------------------------
-- 2. Participacao competicao x prototipo
-- ---------------------------------------------------------------------------
create table if not exists public.competition_entries (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null
    references public.competitions (id) on delete cascade,
  prototype_id uuid not null
    references public.prototypes (id) on delete restrict,
  car_number text,
  category text,
  overall_position integer
    check (overall_position is null or overall_position > 0),
  total_points numeric
    check (total_points is null or total_points >= 0),
  teams_count integer
    check (teams_count is null or teams_count > 0),
  status text not null default 'Inscrita'
    check (status in ('Inscrita', 'Confirmada', 'Competiu',
                      'Não compareceu', 'Desclassificada')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint competition_entries_pair_unique
    unique (competition_id, prototype_id),
  constraint competition_entries_position_within_teams
    check (overall_position is null or teams_count is null
           or overall_position <= teams_count)
);

create index if not exists competition_entries_competition_idx
  on public.competition_entries (competition_id);
create index if not exists competition_entries_prototype_idx
  on public.competition_entries (prototype_id);

comment on table public.competition_entries is
  'Participacao de um prototipo numa competicao (0039, CP1): numero '
  'do carro, categoria, colocacao geral, pontuacao oficial e total '
  'de equipes para ler "5o de 32". Unico por par competicao x '
  'prototipo. Excluir competicao apaga a participacao; excluir '
  'prototipo com participacao e recusado. Leitura competitions.view '
  'ou prototypes.view; escrita competitions.manage. Fora da cerca H3.';

-- updated_at: nao havia funcao generica no projeto (cada guarda fazia
-- a sua); esta nasce reutilizavel para tabelas novas.
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke execute on function public.touch_updated_at() from public, anon;
grant execute on function public.touch_updated_at() to authenticated;

drop trigger if exists competition_entries_touch_updated_at
  on public.competition_entries;
create trigger competition_entries_touch_updated_at
  before update on public.competition_entries
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- 3. RLS e grants da participacao
-- ---------------------------------------------------------------------------
alter table public.competition_entries enable row level security;

drop policy if exists competition_entries_select
  on public.competition_entries;
create policy competition_entries_select on public.competition_entries
  for select to authenticated
  using (public.has_permission('competitions.view')
         or public.has_permission('prototypes.view'));
drop policy if exists competition_entries_insert
  on public.competition_entries;
create policy competition_entries_insert on public.competition_entries
  for insert to authenticated
  with check (public.has_permission('competitions.manage'));
drop policy if exists competition_entries_update
  on public.competition_entries;
create policy competition_entries_update on public.competition_entries
  for update to authenticated
  using (public.has_permission('competitions.manage'))
  with check (public.has_permission('competitions.manage'));
drop policy if exists competition_entries_delete
  on public.competition_entries;
create policy competition_entries_delete on public.competition_entries
  for delete to authenticated
  using (public.has_permission('competitions.manage'));

revoke all on public.competition_entries from anon;
grant select, insert, update, delete on public.competition_entries
  to authenticated;
grant all on public.competition_entries to service_role;

-- ---------------------------------------------------------------------------
-- 4. Bucket privado prototipos (capa) com prefixo por prototipo
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit,
                             allowed_mime_types)
values ('prototipos', 'prototipos', false, 2097152, array[
  'image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "prototipos_select" on storage.objects;
create policy "prototipos_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'prototipos'
         and public.has_permission('prototypes.view'));
drop policy if exists "prototipos_insert" on storage.objects;
create policy "prototipos_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'prototipos'
              and public.has_permission('prototypes.manage')
              and name like '%/%'
              and exists (select 1 from public.prototypes p
                          where p.id::text
                            = (storage.foldername(name))[1]));
drop policy if exists "prototipos_update" on storage.objects;
create policy "prototipos_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'prototipos'
         and public.has_permission('prototypes.manage')
         and name like '%/%'
         and exists (select 1 from public.prototypes p
                     where p.id::text
                       = (storage.foldername(name))[1]))
  with check (bucket_id = 'prototipos'
              and public.has_permission('prototypes.manage')
              and name like '%/%'
              and exists (select 1 from public.prototypes p
                          where p.id::text
                            = (storage.foldername(name))[1]));
drop policy if exists "prototipos_delete" on storage.objects;
create policy "prototipos_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'prototipos'
         and public.has_permission('prototypes.manage')
         and name like '%/%'
         and exists (select 1 from public.prototypes p
                     where p.id::text
                       = (storage.foldername(name))[1]));

-- ---------------------------------------------------------------------------
-- 5. Bucket competicoes: prefixo de premiacao reservado (CP2)
--    premiacoes/<competition_id>/<arquivo>; leitura inalterada.
-- ---------------------------------------------------------------------------
drop policy if exists "competicoes_select" on storage.objects;
create policy "competicoes_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'competicoes'
         and public.has_permission('competitions.view'));
drop policy if exists "competicoes_insert" on storage.objects;
create policy "competicoes_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'competicoes'
              and public.has_permission('competitions.manage')
              and name like 'premiacoes/%/%'
              and exists (select 1 from public.competitions c
                          where c.id::text
                            = (storage.foldername(name))[2]));
drop policy if exists "competicoes_update" on storage.objects;
create policy "competicoes_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'competicoes'
         and public.has_permission('competitions.manage')
         and name like 'premiacoes/%/%'
         and exists (select 1 from public.competitions c
                     where c.id::text
                       = (storage.foldername(name))[2]))
  with check (bucket_id = 'competicoes'
              and public.has_permission('competitions.manage')
              and name like 'premiacoes/%/%'
              and exists (select 1 from public.competitions c
                          where c.id::text
                            = (storage.foldername(name))[2]));
drop policy if exists "competicoes_delete" on storage.objects;
create policy "competicoes_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'competicoes'
         and public.has_permission('competitions.manage')
         and name like 'premiacoes/%/%'
         and exists (select 1 from public.competitions c
                     where c.id::text
                       = (storage.foldername(name))[2]));

-- Rollback (apaga participacoes e capas cadastradas; bucket e objetos
-- do Storage nao caem por SQL de tabela):
--   drop table public.competition_entries;
--   alter table public.prototypes drop column cover_photo_path;
--   e restaurar as policies competicoes_* da 0005 se o prefixo
--   reservado deixar de valer.

-- ===== 0040_resultados_premiacoes.sql =====
-- Calangoverso: 0040, resultados por prova e premiacoes da
-- participacao (CP2, 2026-12-25). Aditiva e idempotente. Aplicar
-- depois da 0039, antes do deploy da interface CP2. Nao apaga dado,
-- nao cria permissao nova e nao muda a matriz. Fora da cerca H3,
-- como competicoes, prototipos e a participacao da 0039
-- (docs/CERCA-H3.md). SCHEMA_MIGRATION continua 0038 ate Marcelo
-- aplicar 0039 e 0040 em producao.
--
-- Desenho (REVISAO-COMPETICOES-PROTOTIPOS.md, aprovada por Marcelo):
-- * Resultado por prova e premiacao penduram na participacao
--   (competition_entries da 0039), nao na competicao nem no
--   prototipo: cada etapa guarda a propria historia. Excluir a
--   participacao (ou a competicao, em cascata) apaga os dois.
-- * RLS espelha a participacao: leitura competitions.view ou
--   prototypes.view, escrita competitions.manage.
-- * Foto da premiacao vai no bucket competicoes, prefixo reservado
--   na 0039: premiacoes/<competition_id>/<arquivo>. photo_path
--   guarda so o caminho; quem le precisa de competitions.view.
-- * Valores em texto PT com inicial maiuscula, coerente com o status
--   da participacao (0039) e com prototypes.status:
--   event_kind: 'Estática', 'Dinâmica', 'Apresentação', 'Inspeção',
--   'Geral'. status do resultado: 'Pontuou', 'Não pontuou',
--   'Não participou', 'Desclassificado'. award_type: 'Troféu',
--   'Medalha', 'Certificado', 'Menção', 'Prêmio', 'Outro'.
--   A interface usa exatamente esses textos.
-- * Nome da prova e livre (regulamento muda); sugestoes de prova
--   vivem na logica pura (lib/prototypes.ts), nao no banco.
-- * Medida (tempo, distancia, valor) e texto com unidade declarada,
--   como veio do resultado oficial. Nada derivado de pontos.

-- ---------------------------------------------------------------------------
-- 1. Resultado por prova
-- ---------------------------------------------------------------------------
create table if not exists public.competition_results (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null
    references public.competition_entries (id) on delete cascade,
  event_name text not null check (btrim(event_name) <> ''),
  event_kind text not null default 'Geral'
    check (event_kind in ('Estática', 'Dinâmica', 'Apresentação',
                          'Inspeção', 'Geral')),
  position integer check (position is null or position > 0),
  points numeric check (points is null or points >= 0),
  measure text,
  status text not null default 'Pontuou'
    check (status in ('Pontuou', 'Não pontuou', 'Não participou',
                      'Desclassificado')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists competition_results_entry_idx
  on public.competition_results (entry_id);

comment on table public.competition_results is
  'Resultado por prova de uma participacao (0040, CP2): prova livre '
  'com tipo, colocacao, pontos e medida como publicados. Pendura na '
  'participacao e cai com ela. Leitura competitions.view ou '
  'prototypes.view; escrita competitions.manage. Fora da cerca H3.';

drop trigger if exists competition_results_touch_updated_at
  on public.competition_results;
create trigger competition_results_touch_updated_at
  before update on public.competition_results
  for each row execute function public.touch_updated_at();

alter table public.competition_results enable row level security;

drop policy if exists competition_results_select
  on public.competition_results;
create policy competition_results_select on public.competition_results
  for select to authenticated
  using (public.has_permission('competitions.view')
         or public.has_permission('prototypes.view'));
drop policy if exists competition_results_insert
  on public.competition_results;
create policy competition_results_insert on public.competition_results
  for insert to authenticated
  with check (public.has_permission('competitions.manage'));
drop policy if exists competition_results_update
  on public.competition_results;
create policy competition_results_update on public.competition_results
  for update to authenticated
  using (public.has_permission('competitions.manage'))
  with check (public.has_permission('competitions.manage'));
drop policy if exists competition_results_delete
  on public.competition_results;
create policy competition_results_delete on public.competition_results
  for delete to authenticated
  using (public.has_permission('competitions.manage'));

revoke all on public.competition_results from anon;
grant select, insert, update, delete on public.competition_results
  to authenticated;
grant all on public.competition_results to service_role;

-- ---------------------------------------------------------------------------
-- 2. Premiacao
-- ---------------------------------------------------------------------------
create table if not exists public.competition_awards (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null
    references public.competition_entries (id) on delete cascade,
  title text not null check (btrim(title) <> ''),
  award_type text not null default 'Outro'
    check (award_type in ('Troféu', 'Medalha', 'Certificado',
                          'Menção', 'Prêmio', 'Outro')),
  category text,
  position integer check (position is null or position > 0),
  photo_path text,
  received_at date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists competition_awards_entry_idx
  on public.competition_awards (entry_id);

comment on table public.competition_awards is
  'Premiacao de uma participacao (0040, CP2): titulo como anunciado, '
  'tipo, categoria ou prova premiada, colocacao que gerou o premio, '
  'foto no bucket competicoes (prefixo premiacoes/<competition_id>/, '
  'reservado na 0039) e data de recebimento. Pendura na participacao '
  'e cai com ela. Leitura competitions.view ou prototypes.view; '
  'escrita competitions.manage. Fora da cerca H3.';

drop trigger if exists competition_awards_touch_updated_at
  on public.competition_awards;
create trigger competition_awards_touch_updated_at
  before update on public.competition_awards
  for each row execute function public.touch_updated_at();

alter table public.competition_awards enable row level security;

drop policy if exists competition_awards_select
  on public.competition_awards;
create policy competition_awards_select on public.competition_awards
  for select to authenticated
  using (public.has_permission('competitions.view')
         or public.has_permission('prototypes.view'));
drop policy if exists competition_awards_insert
  on public.competition_awards;
create policy competition_awards_insert on public.competition_awards
  for insert to authenticated
  with check (public.has_permission('competitions.manage'));
drop policy if exists competition_awards_update
  on public.competition_awards;
create policy competition_awards_update on public.competition_awards
  for update to authenticated
  using (public.has_permission('competitions.manage'))
  with check (public.has_permission('competitions.manage'));
drop policy if exists competition_awards_delete
  on public.competition_awards;
create policy competition_awards_delete on public.competition_awards
  for delete to authenticated
  using (public.has_permission('competitions.manage'));

revoke all on public.competition_awards from anon;
grant select, insert, update, delete on public.competition_awards
  to authenticated;
grant all on public.competition_awards to service_role;

-- Rollback (apaga resultados e premiacoes cadastrados; objetos do
-- Storage nao caem por SQL de tabela):
--   drop table public.competition_awards;
--   drop table public.competition_results;

-- ---------------------------------------------------------------------------
-- 0041_corrige_policies_fotos.sql (anexada a baseline)
-- ---------------------------------------------------------------------------
-- Calangoverso: 0041, corrige as policies de escrita dos buckets de
-- foto criadas na 0039 (prototipos e competicoes). Aditiva e
-- idempotente: so recria as policies insert/update/delete dos dois
-- buckets com a mesma regra declarada na 0039. Nao apaga dado, nao
-- cria permissao nova e nao muda a matriz. Aplicar depois da 0040,
-- antes do deploy da correcao de interface. SCHEMA_MIGRATION
-- continua 0040 ate Marcelo aplicar em producao.
--
-- Causa provada ao vivo (2026-12-25): Capitania com selo de
-- administrador recebeu "Sem permissao para gravar esta foto com o
-- seu cargo" ao salvar a capa. Reproduzido em Postgres descartavel
-- com a baseline completa: has_permission('prototypes.manage')
-- devolve true para Capitania e mesmo assim o insert em
-- storage.objects viola a RLS.
--
-- O defeito e ambiguidade de coluna dentro do EXISTS da 0039:
--   exists (select 1 from public.prototypes p
--           where p.id::text = (storage.foldername(name))[1])
-- Dentro da subconsulta, o nome solto `name` resolve para
-- prototypes.name (a coluna da tabela da subconsulta), nao para
-- storage.objects.name. A policy comparava o id do prototipo com a
-- primeira pasta do NOME do carro, nunca com a pasta do caminho do
-- arquivo, e recusava todo mundo, inclusive Capitania. O mesmo
-- defeito existia no bucket competicoes, porque competitions tambem
-- tem coluna name: a foto de premiacao estava quebrada do mesmo
-- jeito, ainda sem teste ao vivo.
--
-- Correcao: qualificar objects.name em todas as policies de escrita
-- dos dois buckets. A regra continua a da 0039: capa so com
-- prototypes.manage no prefixo <prototype_id>/ de prototipo
-- existente; premiacao so com competitions.manage no prefixo
-- premiacoes/<competition_id>/ de competicao existente. Leitura
-- nao muda. As policies de avatars (0005/0018) nao tem subconsulta
-- e nao sofrem da ambiguidade.

-- ---------------------------------------------------------------------------
-- 1. Bucket prototipos: escrita qualificada
-- ---------------------------------------------------------------------------
drop policy if exists "prototipos_insert" on storage.objects;
create policy "prototipos_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'prototipos'
              and public.has_permission('prototypes.manage')
              and objects.name like '%/%'
              and exists (select 1 from public.prototypes p
                          where p.id::text
                            = (storage.foldername(objects.name))[1]));
drop policy if exists "prototipos_update" on storage.objects;
create policy "prototipos_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'prototipos'
         and public.has_permission('prototypes.manage')
         and objects.name like '%/%'
         and exists (select 1 from public.prototypes p
                     where p.id::text
                       = (storage.foldername(objects.name))[1]))
  with check (bucket_id = 'prototipos'
              and public.has_permission('prototypes.manage')
              and objects.name like '%/%'
              and exists (select 1 from public.prototypes p
                          where p.id::text
                            = (storage.foldername(objects.name))[1]));
drop policy if exists "prototipos_delete" on storage.objects;
create policy "prototipos_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'prototipos'
         and public.has_permission('prototypes.manage')
         and objects.name like '%/%'
         and exists (select 1 from public.prototypes p
                     where p.id::text
                       = (storage.foldername(objects.name))[1]));

-- ---------------------------------------------------------------------------
-- 2. Bucket competicoes: mesmo defeito, mesma correcao
-- ---------------------------------------------------------------------------
drop policy if exists "competicoes_insert" on storage.objects;
create policy "competicoes_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'competicoes'
              and public.has_permission('competitions.manage')
              and objects.name like 'premiacoes/%/%'
              and exists (select 1 from public.competitions c
                          where c.id::text
                            = (storage.foldername(objects.name))[2]));
drop policy if exists "competicoes_update" on storage.objects;
create policy "competicoes_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'competicoes'
         and public.has_permission('competitions.manage')
         and objects.name like 'premiacoes/%/%'
         and exists (select 1 from public.competitions c
                     where c.id::text
                       = (storage.foldername(objects.name))[2]))
  with check (bucket_id = 'competicoes'
              and public.has_permission('competitions.manage')
              and objects.name like 'premiacoes/%/%'
              and exists (select 1 from public.competitions c
                          where c.id::text
                            = (storage.foldername(objects.name))[2]));
drop policy if exists "competicoes_delete" on storage.objects;
create policy "competicoes_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'competicoes'
         and public.has_permission('competitions.manage')
         and objects.name like 'premiacoes/%/%'
         and exists (select 1 from public.competitions c
                     where c.id::text
                       = (storage.foldername(objects.name))[2]));

-- Rollback: nao ha rollback util, a versao anterior recusava toda
-- escrita nos dois buckets. Recriar as policies da 0039 volta ao
-- defeito descrito acima.

-- ---------------------------------------------------------------------------
-- 0042_acervo_subsistema_fornecedores.sql (anexada a baseline)
-- ---------------------------------------------------------------------------
-- PT1 + modelo comum de página de subsistema (2026-12-25).
--
-- O site antigo de Powertrain vira acervo estruturado sem migration de
-- conteúdo inventado: esta migration só abre os campos que a página
-- comum precisa e semeia o documento oficial do regulamento e os
-- fornecedores levantados na página Lojas, ligados ao Powertrain.
-- Ficha técnica e biblioteca vivem como acervo a confirmar na
-- interface (lib/subsystem-pages.ts) até o gerente validar e virar
-- artigo publicado; livro comercial é só referência, nenhum arquivo
-- de livro entra no banco nem no repositório público.
--
-- Aditiva e idempotente. Rodar antes do deploy do código PT1.

alter table public.documents
  add column if not exists external_url text
    check (external_url is null or external_url ~ '^https://');

alter table public.knowledge_articles
  add column if not exists external_url text
    check (external_url is null or external_url ~ '^https://');

alter table public.suppliers
  add column if not exists subsystem_id uuid
    references public.subsystems (id) on delete set null,
  add column if not exists website_url text
    check (website_url is null or website_url ~ '^https://'),
  add column if not exists updated_at timestamptz not null default now();

create index if not exists suppliers_subsystem_idx
  on public.suppliers (subsystem_id) where subsystem_id is not null;

comment on column public.documents.external_url is
  'Link externo oficial ou de acervo do documento (PT1).';
comment on column public.knowledge_articles.external_url is
  'Link externo do índice da biblioteca do subsistema (PT1).';
comment on column public.suppliers.subsystem_id is
  'Subsistema que recomenda o fornecedor (PT1). Nulo é fornecedor geral.';

-- Regulamento oficial como documento da equipe, leitura livre pela
-- permissão de documentos vigente e citado pela base do CalangoGPT
-- quando indexado. Idempotente pelo título e pela versão.
insert into public.documents (
  title, doc_type, version, status, external_url, notes
)
select
  'Regulamento Administrativo e Técnico Baja SAE Brasil',
  'Regulamento',
  'emenda 06/2025',
  'Aprovado',
  'https://arquivos.saebrasil.org.br/2025/Baja%20Nacional/RATBSB_emenda_06.pdf',
  'Documento oficial vigente levantado no acervo de Powertrain. Conferir a cada emenda nova e atualizar versão e link.'
where not exists (
  select 1 from public.documents d
  where d.title = 'Regulamento Administrativo e Técnico Baja SAE Brasil'
    and d.version = 'emenda 06/2025'
);

-- Fornecedores da página Lojas do site antigo, ligados ao Powertrain.
-- Sem contato, site ou preço inventados: só nome e segmento levantados.
insert into public.suppliers (name, segment, subsystem_id, notes)
select v.name, v.segment, s.id,
  'Levantado na página Lojas do site antigo de Powertrain. Confirmar contato e condições antes de comprar.'
from public.subsystems s
cross join (values
  ('Universitária', 'Impressões'),
  ('Casa da cópia', 'Impressões'),
  ('Wagner parafusos', 'Parafusos'),
  ('CBP parafusos', 'Parafusos'),
  ('Robshow', 'Rolamentos e retentores'),
  ('Cobra rolamentos', 'Rolamentos e retentores'),
  ('BME Retentores', 'Rolamentos e retentores'),
  ('Lumo', 'Tarugos, chapas e blocos'),
  ('H Metais', 'Tarugos, chapas e blocos'),
  ('Distak ferro', 'Tarugos, chapas e blocos'),
  ('Bahia Ferro', 'Tarugos, chapas e blocos'),
  ('Mundo dos retentores', 'Anel travante'),
  ('Talbike', 'Cabo de embreagem de bicicleta, corrugado e conexões'),
  ('Casa eloy', 'Trava capa CVT'),
  ('Fimac soluções', 'Mangueira de combustível'),
  ('Mille autopeças', 'Anilha de borracha para vedação de mangueira')
) as v(name, segment)
where s.slug = 'powertrain'
  and not exists (
    select 1 from public.suppliers existing
    where existing.subsystem_id = s.id
      and lower(existing.name) = lower(v.name)
  );

-- 0043_legado_pt2_cp3.sql (anexada a baseline)
-- PT2 restante + CP3 (2026-12-25): legado sobre o cadastro manual.
--
-- O conteúdo de competições e protótipos já foi cadastrado
-- manualmente. Esta migration não semeia competição, resultado nem
-- protótipo e não sobrescreve dado manual. Ela só abre os campos que
-- faltavam: fonte oficial do resultado, especificações mínimas e
-- galeria do protótipo, gráfico do subsistema como dado de prova,
-- checklist de box reutilizável e prefixo de manuais no bucket
-- privado de documentos.
--
-- Aditiva e idempotente. Rodar antes do deploy do código PT2/CP3.
-- SCHEMA_MIGRATION continua 0042 até Marcelo aplicar e confirmar.

-- Fonte oficial: linkada onde faltar, por ação humana na tela.
-- Campo já preenchido nunca é sobrescrito pela reconciliação.
alter table public.competitions
  add column if not exists source_url text
    check (source_url is null or source_url ~ '^https://'),
  add column if not exists source_label text;

alter table public.competition_entries
  add column if not exists source_url text
    check (source_url is null or source_url ~ '^https://'),
  add column if not exists source_label text;

alter table public.competition_results
  add column if not exists source_url text
    check (source_url is null or source_url ~ '^https://'),
  add column if not exists source_label text,
  add column if not exists measure_value numeric,
  add column if not exists measure_unit text;

comment on column public.competitions.source_url is
  'Fonte oficial do resultado da etapa (PT2). Preenchido só onde faltava, sem sobrescrever cadastro manual.';
comment on column public.competition_results.measure_value is
  'Valor numérico do gráfico do subsistema como dado de prova (PT2), com unidade em measure_unit.';

-- Especificações mínimas do protótipo na página de legado.
alter table public.prototypes
  add column if not exists traction text,
  add column if not exists engine text,
  add column if not exists weight_kg numeric
    check (weight_kg is null or weight_kg > 0),
  add column if not exists dimensions text;

-- Galeria do protótipo: foto no bucket privado prototipos, prefixo
-- do próprio carro como a capa da 0039.
create table if not exists public.prototype_photos (
  id uuid primary key default gen_random_uuid(),
  prototype_id uuid not null
    references public.prototypes (id) on delete cascade,
  photo_path text not null,
  caption text,
  taken_at timestamptz,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists prototype_photos_prototype_idx
  on public.prototype_photos (prototype_id, sort_order, created_at);

comment on table public.prototype_photos is
  'Galeria da página de legado do protótipo (CP3). photo_path no bucket privado prototipos, prefixo do próprio carro.';

alter table public.prototype_photos enable row level security;

drop policy if exists prototype_photos_select on public.prototype_photos;
create policy prototype_photos_select on public.prototype_photos
  for select to authenticated
  using (public.has_permission('prototypes.view')
    or public.has_permission('competitions.view'));

drop policy if exists prototype_photos_insert on public.prototype_photos;
create policy prototype_photos_insert on public.prototype_photos
  for insert to authenticated
  with check (public.has_permission('prototypes.manage'));

drop policy if exists prototype_photos_update on public.prototype_photos;
create policy prototype_photos_update on public.prototype_photos
  for update to authenticated
  using (public.has_permission('prototypes.manage'))
  with check (public.has_permission('prototypes.manage'));

drop policy if exists prototype_photos_delete on public.prototype_photos;
create policy prototype_photos_delete on public.prototype_photos
  for delete to authenticated
  using (public.has_permission('prototypes.manage'));

revoke all on public.prototype_photos from anon;
grant select, insert, update, delete on public.prototype_photos
  to authenticated;
grant all on public.prototype_photos to service_role;

-- Checklist de box: a tabela existe desde a 0003 sem interface.
-- Ganha chave de modelo para aplicar sem duplicar, subsistema dono,
-- ordem, observação e conclusão auditável. RLS vigente continua
-- competitions.view para ler e competitions.manage para escrever.
alter table public.competition_checklists
  add column if not exists template_key text,
  add column if not exists subsystem_id uuid
    references public.subsystems (id) on delete set null,
  add column if not exists sort_order integer not null default 0,
  add column if not exists notes text,
  add column if not exists completed_at timestamptz,
  add column if not exists completed_by uuid
    references public.profiles (id) on delete set null,
  add column if not exists updated_at timestamptz not null default now();

create unique index if not exists competition_checklists_template_unique
  on public.competition_checklists (competition_id, template_key)
  where template_key is not null;

create index if not exists competition_checklists_competition_idx
  on public.competition_checklists (competition_id, sort_order, created_at);

comment on column public.competition_checklists.template_key is
  'Chave do item do modelo de box (CP3). Único por competição para reaplicar sem duplicar.';

-- Manuais de motor e CVT: fluxo de subir o arquivo extraído com
-- login para o bucket privado documentos, prefixo próprio
-- manuais/<subsystem_id>/, e ligar em documents.storage_path.
-- Nenhum arquivo é inventado ou semeado aqui. Leitura continua
-- engineering.view no bucket; escrita engineering.manage só nos
-- prefixos conhecidos, modelo-cad e manuais.
drop policy if exists "documentos_insert" on storage.objects;
create policy "documentos_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'documentos'
              and public.has_permission('engineering.manage')
              and (name like 'modelo-cad/%' or name like 'manuais/%'));

drop policy if exists "documentos_update" on storage.objects;
create policy "documentos_update" on storage.objects for update to authenticated
  using (bucket_id = 'documentos'
         and public.has_permission('engineering.manage')
         and (name like 'modelo-cad/%' or name like 'manuais/%'))
  with check (bucket_id = 'documentos'
              and public.has_permission('engineering.manage')
              and (name like 'modelo-cad/%' or name like 'manuais/%'));

drop policy if exists "documentos_delete" on storage.objects;
create policy "documentos_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'documentos'
         and public.has_permission('engineering.manage')
         and (name like 'modelo-cad/%' or name like 'manuais/%'));

-- Reversão manual, se um dia precisar:
--   drop table public.prototype_photos;
--   alter table public.competitions drop column source_url, drop column source_label;
--   alter table public.competition_entries drop column source_url, drop column source_label;
--   alter table public.competition_results drop column source_url, drop column source_label,
--     drop column measure_value, drop column measure_unit;
--   alter table public.prototypes drop column traction, drop column engine,
--     drop column weight_kg, drop column dimensions;

-- 0044_provas_catalogo.sql (anexada a baseline)
-- Calangoverso: 0044, catálogo fixo das provas da competição
-- (2026-12-25). Marcelo definiu as sete provas, nesta ordem:
-- Aceleração, Velocidade máxima, Tração, Manobrabilidade, Suspensão,
-- Super Prime e Enduro. Cada uma tem colocação própria por
-- participação, além da colocação geral da competição, que continua
-- na participação (competition_entries.overall_position) e nunca
-- vira prova.
--
-- Aditiva e idempotente. Aplicar depois da 0043, antes do deploy da
-- interface das sete provas. Não apaga dado, não cria permissão nova
-- e não muda a matriz: leitura e escrita seguem as policies da 0040.
-- Fora da cerca H3, como competições e protótipos já eram.
-- SCHEMA_MIGRATION continua 0043 até Marcelo aplicar e confirmar.
--
-- Desenho:
-- * event_key guarda a chave do catálogo (lib/provas-competicao.ts);
--   event_name continua existindo e passa a guardar o nome canônico
--   nas linhas do catálogo. Registro fora do catálogo (Projeto,
--   Custo, Geral antigo) fica com event_key nulo e nome intacto:
--   preservado, nunca apagado nem contado como prova.
-- * Nome equivalente já cadastrado manualmente (sem acento, caixa
--   diferente, "Velocidade", "Endurance", "Superprime" e afins) é
--   migrado para a chave e para o nome canônico, sem duplicar.
-- * Se a mesma participação tiver dois registros equivalentes da
--   mesma prova, só o mais completo recebe a chave (colocação,
--   pontos e medida pesam, depois o mais antigo). O outro fica
--   preservado sem chave, visível na tela como duplicado a conferir;
--   excluir é decisão de quem cadastra, nunca desta migration.
-- * Índice único parcial garante uma linha do catálogo por prova e
--   participação daqui em diante.

-- ---------------------------------------------------------------------------
-- 1. Coluna da chave do catálogo
-- ---------------------------------------------------------------------------
alter table public.competition_results
  add column if not exists event_key text;

comment on column public.competition_results.event_key is
  'Chave do catálogo fixo das sete provas (0044): aceleracao, '
  'velocidade-maxima, tracao, manobrabilidade, suspensao, '
  'super-prime, enduro. Nulo = registro fora do catálogo preservado. '
  'Colocação geral mora em competition_entries.overall_position.';

-- ---------------------------------------------------------------------------
-- 2. Migração dos nomes equivalentes já cadastrados
--    Normalização igual à de lib/provas-competicao.ts: minúsculo, sem
--    acento, só letras e números separados por espaço. unaccent não é
--    extensão garantida; translate cobre o português do cadastro.
-- ---------------------------------------------------------------------------
with normalized as (
  select
    r.id,
    r.entry_id,
    r.position,
    r.points,
    r.measure,
    r.measure_value,
    r.created_at,
    trim(regexp_replace(
      translate(lower(r.event_name),
        'áàâãäéèêëíìîïóòôõöúùûüçñ',
        'aaaaaeeeeiiiiooooouuuucn'),
      '[^a-z0-9]+', ' ', 'g')) as folded
  from public.competition_results r
  where r.event_key is null
),
mapped as (
  select
    n.*,
    case n.folded
      when 'aceleracao' then 'aceleracao'
      when 'prova de aceleracao' then 'aceleracao'
      when 'arrancada' then 'aceleracao'
      when 'velocidade maxima' then 'velocidade-maxima'
      when 'velocidade' then 'velocidade-maxima'
      when 'prova de velocidade' then 'velocidade-maxima'
      when 'velocidade final' then 'velocidade-maxima'
      when 'tracao' then 'tracao'
      when 'prova de tracao' then 'tracao'
      when 'puxada' then 'tracao'
      when 'traction' then 'tracao'
      when 'manobrabilidade' then 'manobrabilidade'
      when 'prova de manobrabilidade' then 'manobrabilidade'
      when 'maneuverability' then 'manobrabilidade'
      when 'suspensao' then 'suspensao'
      when 'prova de suspensao' then 'suspensao'
      when 'suspensao e direcao' then 'suspensao'
      when 'suspension' then 'suspensao'
      when 'super prime' then 'super-prime'
      when 'superprime' then 'super-prime'
      when 'super prime baja' then 'super-prime'
      when 'enduro' then 'enduro'
      when 'endurance' then 'enduro'
      when 'prova de enduro' then 'enduro'
      when 'resistencia' then 'enduro'
      else null
    end as mapped_key
  from normalized n
),
ranked as (
  select
    m.id,
    m.mapped_key,
    row_number() over (
      partition by m.entry_id, m.mapped_key
      order by
        (case when m.position is not null then 4 else 0 end
         + case when m.points is not null then 2 else 0 end
         + case when m.measure is not null
                  or m.measure_value is not null then 1 else 0 end) desc,
        m.created_at asc,
        m.id asc
    ) as rn,
    exists (
      select 1 from public.competition_results existing
      where existing.entry_id = m.entry_id
        and existing.event_key = m.mapped_key
    ) as already_keyed
  from mapped m
  where m.mapped_key is not null
)
update public.competition_results r
set
  event_key = ranked.mapped_key,
  event_name = case ranked.mapped_key
    when 'aceleracao' then 'Aceleração'
    when 'velocidade-maxima' then 'Velocidade máxima'
    when 'tracao' then 'Tração'
    when 'manobrabilidade' then 'Manobrabilidade'
    when 'suspensao' then 'Suspensão'
    when 'super-prime' then 'Super Prime'
    when 'enduro' then 'Enduro'
  end,
  event_kind = 'Dinâmica'
from ranked
where r.id = ranked.id
  and ranked.rn = 1
  and not ranked.already_keyed;

-- ---------------------------------------------------------------------------
-- 3. Trava do catálogo: chave conhecida e uma por prova e participação
-- ---------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'competition_results_event_key_check'
      and conrelid = 'public.competition_results'::regclass
  ) then
    alter table public.competition_results
      add constraint competition_results_event_key_check
      check (event_key is null or event_key in (
        'aceleracao', 'velocidade-maxima', 'tracao',
        'manobrabilidade', 'suspensao', 'super-prime', 'enduro'));
  end if;
end $$;

create unique index if not exists competition_results_entry_event_key_unique
  on public.competition_results (entry_id, event_key)
  where event_key is not null;

comment on index public.competition_results_entry_event_key_unique is
  'Uma linha do catálogo por prova e participação (0044). Registro '
  'fora do catálogo ou duplicado equivalente preservado fica sem '
  'chave e fora deste índice.';

-- Rollback (volta ao nome livre da 0040; os nomes canônicos gravados
-- no passo 2 permanecem, porque são o mesmo nome da prova):
--   drop index public.competition_results_entry_event_key_unique;
--   alter table public.competition_results
--     drop constraint competition_results_event_key_check;
--   alter table public.competition_results drop column event_key;

-- ---------------------------------------------------------------------------
-- 0045_participantes_competicao.sql (anexada a baseline)
-- ---------------------------------------------------------------------------
-- Calangoverso: 0045, participantes da etapa (2026-12-26, R4).
-- Quem da equipe foi para cada competição, com a função exercida na
-- etapa. Serve para história da equipe, certificado e currículo
-- interno. Participação do carro continua em competition_entries;
-- esta tabela é de pessoas e não altera resultado nenhum.
--
-- Aditiva e idempotente. Aplicar depois da 0044, antes do deploy da
-- interface R3+R4. Não apaga dado, não cria permissão nova e não
-- muda a matriz: leitura segue competitions.view e escrita segue
-- competitions.manage, como participação, resultado e checklist.
-- Fora da cerca H3, como competições e protótipos já eram.
-- SCHEMA_MIGRATION continua 0044 até Marcelo aplicar e confirmar.
--
-- Desenho:
-- * Uma linha por pessoa e etapa, com função da lista fechada da
--   interface (Capitania, Piloto, Box, Mecânica, Eletrônica,
--   Estratégia, Comunicação, Apoio, Outro).
-- * Excluir a competição apaga os participantes dela. Excluir o
--   perfil apaga o vínculo, sem apagar a etapa.
-- * Observação é interna: não entra na exportação para patrocínio,
--   que só leva história esportiva e ficha do carro.

create table if not exists public.competition_participants (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null
    references public.competitions (id) on delete cascade,
  member_id uuid not null
    references public.profiles (id) on delete cascade,
  role text not null default 'Apoio'
    check (role in (
      'Capitania', 'Piloto', 'Box', 'Mecânica', 'Eletrônica',
      'Estratégia', 'Comunicação', 'Apoio', 'Outro')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (competition_id, member_id)
);

create index if not exists competition_participants_competition_idx
  on public.competition_participants (competition_id, role, created_at);
create index if not exists competition_participants_member_idx
  on public.competition_participants (member_id, created_at);

comment on table public.competition_participants is
  'Pessoas da equipe presentes numa competicao (0045, R4), com a '
  'funcao exercida na etapa. Unico por etapa e pessoa. Leitura '
  'competitions.view; escrita competitions.manage. Observacao '
  'interna, fora da exportacao para patrocinio.';

drop trigger if exists competition_participants_touch_updated_at
  on public.competition_participants;
create trigger competition_participants_touch_updated_at
  before update on public.competition_participants
  for each row execute function public.touch_updated_at();

alter table public.competition_participants enable row level security;

drop policy if exists competition_participants_select
  on public.competition_participants;
create policy competition_participants_select
  on public.competition_participants
  for select to authenticated
  using (public.has_permission('competitions.view'));

drop policy if exists competition_participants_insert
  on public.competition_participants;
create policy competition_participants_insert
  on public.competition_participants
  for insert to authenticated
  with check (public.has_permission('competitions.manage'));

drop policy if exists competition_participants_update
  on public.competition_participants;
create policy competition_participants_update
  on public.competition_participants
  for update to authenticated
  using (public.has_permission('competitions.manage'))
  with check (public.has_permission('competitions.manage'));

drop policy if exists competition_participants_delete
  on public.competition_participants;
create policy competition_participants_delete
  on public.competition_participants
  for delete to authenticated
  using (public.has_permission('competitions.manage'));

revoke all on public.competition_participants from anon;
grant select, insert, update, delete
  on public.competition_participants to authenticated;
grant all on public.competition_participants to service_role;

-- Rollback (apaga só o vínculo pessoa e etapa; resultado do carro,
-- checklist e premiação não são tocados):
--   drop table public.competition_participants;

-- ---------------------------------------------------------------------------
-- 0046_patrocinios_gestao.sql (anexada a baseline)
-- ---------------------------------------------------------------------------
-- Calangoverso: 0046, Patrocínios na Gestão com fonte única.
--
-- A Gestão passa a ser a casa do relacionamento: empresa, status
-- (ativo, em negociação, não renovou, encerrado, recusado), período,
-- contato restrito, o que foi patrocinado por tipo (financeiro,
-- materiais, licenças, mentoria, serviços, equipamentos, outro),
-- contrapartidas e histórico de status.
--
-- O Financeiro não ganha cadastro paralelo: contribuição financeira
-- confirmada ou recebida projeta um único lançamento em
-- financial_transactions, ligado por sponsorship_contribution_id e
-- travado para edição manual. Pipeline em negociação fica só como
-- valor restrito, sem inflar o previsto. Lançamento antigo de
-- categoria Patrocínio sem vínculo é preservado como legado e entra
-- uma vez nos totais; quando o valor migrado casa sem ambiguidade
-- com um lançamento existente, ele é ligado em vez de duplicado.
--
-- Leitura da equipe: empresa, status, período, tipo e descrição.
-- Contato e valor financeiro seguem restritos: contato para quem
-- gerencia patrocínio ou é do núcleo Patrocínios e Parcerias; valor
-- para finance.view, sponsors.manage ou o núcleo. Escrita cercada
-- pela H3 na área patrocinio, como patrocinador já era.
--
-- Aditiva e idempotente. SCHEMA_MIGRATION continua 0045 até Marcelo
-- aplicar e confirmar.

-- ---------------------------------------------------------------------------
-- 1. Patrocinador: status canônico e período
-- ---------------------------------------------------------------------------
alter table public.sponsors
  add column if not exists status text,
  add column if not exists starts_at date,
  add column if not exists ends_at date,
  add column if not exists renewal_at date;

update public.sponsors
   set status = case stage
     when 'fechado' then 'ativo'
     when 'encerrado' then 'encerrado'
     else 'negociacao'
   end
 where status is null;

alter table public.sponsors
  alter column status set default 'negociacao',
  alter column status set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'sponsors_status_check'
       and conrelid = 'public.sponsors'::regclass
  ) then
    alter table public.sponsors
      add constraint sponsors_status_check
      check (status in (
        'ativo', 'negociacao', 'nao_renovou', 'encerrado', 'recusado'));
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'sponsors_period_check'
       and conrelid = 'public.sponsors'::regclass
  ) then
    alter table public.sponsors
      add constraint sponsors_period_check
      check (starts_at is null or ends_at is null or ends_at >= starts_at);
  end if;
end;
$$;

create index if not exists sponsors_status_idx
  on public.sponsors (status, name);

-- ---------------------------------------------------------------------------
-- 2. Contato restrito, contribuições, valor financeiro e histórico
-- ---------------------------------------------------------------------------
create table if not exists public.sponsor_contacts (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid not null unique
    references public.sponsors (id) on delete cascade,
  contact_name text,
  contact_email text,
  contact_phone text,
  private_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sponsorship_contributions (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid not null
    references public.sponsors (id) on delete cascade,
  kind text not null check (kind in (
    'financeiro', 'materiais', 'licencas', 'mentoria',
    'servicos', 'equipamentos', 'outro')),
  description text,
  estimated_value numeric check (
    estimated_value is null or estimated_value >= 0),
  status text not null default 'previsto' check (status in (
    'previsto', 'confirmado', 'entregue', 'cancelado')),
  starts_at date,
  ends_at date,
  received_at date,
  counterparty_promised text,
  counterparty_status text not null default 'nao_aplica' check (
    counterparty_status in ('nao_aplica', 'pendente', 'entregue')),
  counterparty_due_at date,
  counterparty_delivered_at date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (starts_at is null or ends_at is null or ends_at >= starts_at),
  check (kind <> 'financeiro' or estimated_value is null)
);

create index if not exists sponsorship_contributions_sponsor_idx
  on public.sponsorship_contributions (sponsor_id, kind, status);
create index if not exists sponsorship_contributions_counterparty_idx
  on public.sponsorship_contributions (counterparty_status, counterparty_due_at);

create table if not exists public.sponsorship_financial_amounts (
  id uuid primary key default gen_random_uuid(),
  contribution_id uuid not null unique
    references public.sponsorship_contributions (id) on delete cascade,
  amount numeric not null check (amount >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sponsor_status_history (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid not null
    references public.sponsors (id) on delete cascade,
  from_status text,
  to_status text not null check (to_status in (
    'ativo', 'negociacao', 'nao_renovou', 'encerrado', 'recusado')),
  note text,
  changed_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists sponsor_status_history_sponsor_idx
  on public.sponsor_status_history (sponsor_id, created_at desc);

alter table public.financial_transactions
  add column if not exists sponsor_id uuid
    references public.sponsors (id) on delete set null,
  add column if not exists sponsorship_contribution_id uuid
    references public.sponsorship_contributions (id) on delete cascade;

create unique index if not exists financial_sponsorship_contribution_uidx
  on public.financial_transactions (sponsorship_contribution_id)
  where sponsorship_contribution_id is not null;
create index if not exists financial_sponsor_idx
  on public.financial_transactions (sponsor_id)
  where sponsor_id is not null;

comment on table public.sponsorship_contributions is
  'O que cada empresa patrocinou, por tipo (0046). Fonte unica na '
  'Gestao; financeiro confirmado ou recebido projeta um lancamento '
  'ligado no Financeiro, sem cadastro duplicado.';
comment on table public.sponsor_contacts is
  'Contato restrito do patrocinador (0046). Fora da leitura geral '
  'da equipe e fora do CalangoGPT.';
comment on table public.sponsorship_financial_amounts is
  'Valor da contribuicao financeira (0046), com a permissao do '
  'Financeiro, de quem gerencia patrocinio ou do nucleo.';

-- ---------------------------------------------------------------------------
-- 3. Migração do funil existente, sem duplicar lançamento
-- ---------------------------------------------------------------------------
insert into public.sponsor_contacts (
  sponsor_id, contact_name, contact_email, private_notes)
select id, contact_name, contact_email, notes
  from public.sponsors
 where contact_name is not null
    or contact_email is not null
    or notes is not null
on conflict (sponsor_id) do nothing;

insert into public.sponsor_status_history (
  sponsor_id, from_status, to_status, note, created_at)
select s.id, null, s.status,
       'Status migrado da etapa do funil.', s.created_at
  from public.sponsors s
 where not exists (
   select 1 from public.sponsor_status_history h
    where h.sponsor_id = s.id);

-- Valor estimado antigo vira contribuição financeira. Fechado e
-- encerrado entram como entregue; o resto é pipeline previsto.
insert into public.sponsorship_contributions (
  sponsor_id, kind, description, status, created_at)
select s.id, 'financeiro',
       'Valor estimado migrado do funil de patrocínios.',
       case when s.stage in ('fechado', 'encerrado')
         then 'entregue' else 'previsto' end,
       s.created_at
  from public.sponsors s
 where coalesce(s.estimated_value, 0) > 0
   and not exists (
     select 1 from public.sponsorship_contributions c
      where c.sponsor_id = s.id
        and c.description =
          'Valor estimado migrado do funil de patrocínios.');

insert into public.sponsorship_financial_amounts (contribution_id, amount)
select c.id, s.estimated_value
  from public.sponsorship_contributions c
  join public.sponsors s on s.id = c.sponsor_id
 where c.description = 'Valor estimado migrado do funil de patrocínios.'
   and coalesce(s.estimated_value, 0) > 0
on conflict (contribution_id) do nothing;

-- Contribuição entregue projeta lançamento. Se existe um único
-- lançamento antigo de Patrocínio com o mesmo valor realizado e um
-- único patrocinador migrado nesse valor, liga o existente. Sem
-- casamento inequívoco, cria a projeção uma vez.
do $$
declare
  r record;
  v_candidates integer;
  v_sponsors_same_amount integer;
  v_transaction_id uuid;
begin
  for r in
    select c.id as contribution_id, c.sponsor_id, s.name,
           a.amount, s.created_at
      from public.sponsorship_contributions c
      join public.sponsors s on s.id = c.sponsor_id
      join public.sponsorship_financial_amounts a
        on a.contribution_id = c.id
     where c.kind = 'financeiro'
       and c.status = 'entregue'
       and not exists (
         select 1 from public.financial_transactions t
          where t.sponsorship_contribution_id = c.id)
  loop
    select count(*) into v_candidates
      from public.financial_transactions t
     where t.sponsorship_contribution_id is null
       and t.sponsor_id is null
       and t.type = 'receita'
       and lower(translate(t.category,
             'áàâãéêíóôõúçÁÀÂÃÉÊÍÓÔÕÚÇ',
             'aaaaeeioooucAAAAEEIOOOUC')) = 'patrocinio'
       and t.status = 'realizado'
       and t.amount = r.amount;
    select count(*) into v_sponsors_same_amount
      from public.sponsorship_contributions c2
      join public.sponsorship_financial_amounts a2
        on a2.contribution_id = c2.id
     where c2.kind = 'financeiro'
       and c2.status = 'entregue'
       and a2.amount = r.amount;
    if v_candidates = 1 and v_sponsors_same_amount = 1 then
      select t.id into v_transaction_id
        from public.financial_transactions t
       where t.sponsorship_contribution_id is null
         and t.sponsor_id is null
         and t.type = 'receita'
         and lower(translate(t.category,
               'áàâãéêíóôõúçÁÀÂÃÉÊÍÓÔÕÚÇ',
               'aaaaeeioooucAAAAEEIOOOUC')) = 'patrocinio'
         and t.status = 'realizado'
         and t.amount = r.amount;
      update public.financial_transactions
         set sponsor_id = r.sponsor_id,
             sponsorship_contribution_id = r.contribution_id
       where id = v_transaction_id;
    else
      insert into public.financial_transactions (
        description, category, type, amount, status,
        sponsor_id, sponsorship_contribution_id, created_at)
      values (
        'Patrocínio de ' || r.name, 'Patrocínio', 'receita',
        r.amount, 'realizado', r.sponsor_id, r.contribution_id,
        r.created_at);
    end if;
  end loop;
end;
$$;

-- Contato, observação e valor saem da linha pública do patrocinador.
update public.sponsors
   set contact_name = null,
       contact_email = null,
       estimated_value = null,
       notes = null
 where contact_name is not null
    or contact_email is not null
    or estimated_value is not null
    or notes is not null;

-- ---------------------------------------------------------------------------
-- 4. Sincronia status/etapa, histórico e trava do lançamento ligado
-- ---------------------------------------------------------------------------
create or replace function public.sync_sponsor_status_stage()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'UPDATE'
     and new.stage is distinct from old.stage
     and new.status is not distinct from old.status then
    new.status := case new.stage
      when 'fechado' then 'ativo'
      when 'encerrado' then 'encerrado'
      else 'negociacao'
    end;
  end if;
  new.stage := case new.status
    when 'ativo' then 'fechado'
    when 'negociacao' then 'negociacao'
    else 'encerrado'
  end;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists sync_sponsor_status_stage on public.sponsors;
create trigger sync_sponsor_status_stage
  before insert or update on public.sponsors
  for each row execute function public.sync_sponsor_status_stage();

create or replace function public.record_sponsor_status_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.sponsor_status_history (
      sponsor_id, from_status, to_status, changed_by)
    values (new.id, null, new.status, auth.uid());
  elsif new.status is distinct from old.status then
    insert into public.sponsor_status_history (
      sponsor_id, from_status, to_status, changed_by)
    values (new.id, old.status, new.status, auth.uid());
  end if;
  return new;
end;
$$;

drop trigger if exists record_sponsor_status_history on public.sponsors;
create trigger record_sponsor_status_history
  after insert or update of status on public.sponsors
  for each row execute function public.record_sponsor_status_history();

create or replace function public.guard_sponsorship_financial()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if pg_trigger_depth() > 1 then
    return coalesce(new, old);
  end if;
  if coalesce(new.sponsorship_contribution_id,
              old.sponsorship_contribution_id) is not null
     and auth.uid() is not null
     and coalesce(current_setting('app.sponsorship_sync', true), '')
       <> 'on' then
    raise exception
      'Lançamento de patrocínio nasce da Gestão e não edita nem exclui no Financeiro. Ajuste a contribuição em Patrocínios.';
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists guard_sponsorship_financial
  on public.financial_transactions;
create trigger guard_sponsorship_financial
  before insert or update or delete on public.financial_transactions
  for each row execute function public.guard_sponsorship_financial();

drop trigger if exists sponsor_contacts_touch_updated_at
  on public.sponsor_contacts;
create trigger sponsor_contacts_touch_updated_at
  before update on public.sponsor_contacts
  for each row execute function public.touch_updated_at();

drop trigger if exists sponsorship_contributions_touch_updated_at
  on public.sponsorship_contributions;
create trigger sponsorship_contributions_touch_updated_at
  before update on public.sponsorship_contributions
  for each row execute function public.touch_updated_at();

drop trigger if exists sponsorship_financial_amounts_touch_updated_at
  on public.sponsorship_financial_amounts;
create trigger sponsorship_financial_amounts_touch_updated_at
  before update on public.sponsorship_financial_amounts
  for each row execute function public.touch_updated_at();

-- Cerca H3: contribuição e contato são área patrocinio. Valor e
-- histórico nascem só da RPC/gatilho da ação principal já cercada.
drop trigger if exists scope_fence_sponsorship_contributions
  on public.sponsorship_contributions;
create trigger scope_fence_sponsorship_contributions
  before insert or update or delete on public.sponsorship_contributions
  for each row execute function public.scope_fence_trigger('patrocinio');

drop trigger if exists scope_fence_sponsor_contacts
  on public.sponsor_contacts;
create trigger scope_fence_sponsor_contacts
  before insert or update or delete on public.sponsor_contacts
  for each row execute function public.scope_fence_trigger('patrocinio');

-- A projeção financeira é efeito colateral da contribuição cercada:
-- sem esta exceção, o núcleo de Patrocínios geraria aviso de
-- financeiro ou, em trava dura, não conseguiria confirmar a verba.
do $$
declare
  v_def text;
  v_needle text := '  if tg_table_name = ''cad_models''';
  v_exception text :=
    '  if tg_table_name = ''financial_transactions''' || chr(10)
    || '     and (v_row ->> ''sponsorship_contribution_id'') is not null'
    || chr(10)
    || '     and coalesce(current_setting(''app.sponsorship_sync'', true), '''') = ''on'' then'
    || chr(10)
    || '    return coalesce(new, old);' || chr(10)
    || '  end if;' || chr(10);
begin
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname = 'scope_fence_trigger'
     and p.pronargs = 0;
  if v_def is not null
     and position('sponsorship_contribution_id' in v_def) = 0 then
    if position(v_needle in v_def) = 0 then
      raise exception
        'scope_fence_trigger sem o ponto esperado para a exceção de patrocínio.';
    end if;
    execute replace(v_def, v_needle, v_exception || v_needle);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. RPCs de contribuição: escrita única com projeção financeira
-- ---------------------------------------------------------------------------
create or replace function public.save_sponsorship_contribution(
  p_id uuid,
  p_sponsor_id uuid,
  p_kind text,
  p_description text,
  p_estimated_value numeric,
  p_financial_amount numeric,
  p_status text,
  p_starts_at date,
  p_ends_at date,
  p_received_at date,
  p_counterparty_promised text,
  p_counterparty_status text,
  p_counterparty_due_at date,
  p_counterparty_delivered_at date
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := p_id;
  v_sponsor_name text;
  v_amount numeric := p_financial_amount;
  v_tx_status text;
begin
  if auth.uid() is null
     or not (
       public.has_permission('sponsors.manage')
       or public.actor_in_nucleo('patrocinios-parcerias')) then
    raise exception
      'Sem permissão para gerenciar patrocínios.';
  end if;
  select name into v_sponsor_name
    from public.sponsors where id = p_sponsor_id;
  if v_sponsor_name is null then
    raise exception 'Patrocinador não encontrado.';
  end if;
  if p_kind = 'financeiro' and v_amount is null and v_id is not null then
    select amount into v_amount
      from public.sponsorship_financial_amounts
     where contribution_id = v_id;
  end if;
  if p_kind = 'financeiro'
     and (v_amount is null or v_amount < 0) then
    raise exception 'Informe o valor da contribuição financeira.';
  end if;

  if v_id is null then
    insert into public.sponsorship_contributions (
      sponsor_id, kind, description, estimated_value, status,
      starts_at, ends_at, received_at, counterparty_promised,
      counterparty_status, counterparty_due_at,
      counterparty_delivered_at)
    values (
      p_sponsor_id, p_kind, nullif(trim(p_description), ''),
      case when p_kind = 'financeiro' then null
        else p_estimated_value end,
      p_status, p_starts_at, p_ends_at, p_received_at,
      nullif(trim(p_counterparty_promised), ''),
      coalesce(p_counterparty_status, 'nao_aplica'),
      p_counterparty_due_at, p_counterparty_delivered_at)
    returning id into v_id;
  else
    update public.sponsorship_contributions
       set sponsor_id = p_sponsor_id,
           kind = p_kind,
           description = nullif(trim(p_description), ''),
           estimated_value = case when p_kind = 'financeiro'
             then null else p_estimated_value end,
           status = p_status,
           starts_at = p_starts_at,
           ends_at = p_ends_at,
           received_at = p_received_at,
           counterparty_promised =
             nullif(trim(p_counterparty_promised), ''),
           counterparty_status =
             coalesce(p_counterparty_status, 'nao_aplica'),
           counterparty_due_at = p_counterparty_due_at,
           counterparty_delivered_at = p_counterparty_delivered_at
     where id = v_id;
    if not found then
      raise exception 'Contribuição não encontrada.';
    end if;
  end if;

  perform set_config('app.sponsorship_sync', 'on', true);
  if p_kind = 'financeiro' then
    insert into public.sponsorship_financial_amounts (
      contribution_id, amount)
    values (v_id, v_amount)
    on conflict (contribution_id)
    do update set amount = excluded.amount;

    v_tx_status := case p_status
      when 'confirmado' then 'previsto'
      when 'entregue' then 'realizado'
      when 'cancelado' then 'cancelado'
      else null
    end;
    if v_tx_status is null then
      update public.financial_transactions
         set status = 'cancelado'
       where sponsorship_contribution_id = v_id
         and status <> 'cancelado';
    else
      insert into public.financial_transactions (
        description, category, type, amount, status, due_at, paid_at,
        sponsor_id, sponsorship_contribution_id)
      values (
        'Patrocínio de ' || v_sponsor_name
          || case when nullif(trim(p_description), '') is null
               then '' else ': ' || trim(p_description) end,
        'Patrocínio', 'receita', v_amount, v_tx_status,
        case when v_tx_status = 'previsto'
          then coalesce(p_received_at, p_ends_at)::timestamptz end,
        case when v_tx_status = 'realizado'
          then coalesce(p_received_at, current_date)::timestamptz end,
        p_sponsor_id, v_id)
      on conflict (sponsorship_contribution_id)
        where sponsorship_contribution_id is not null
      do update set
        description = excluded.description,
        category = excluded.category,
        type = excluded.type,
        amount = excluded.amount,
        status = excluded.status,
        due_at = excluded.due_at,
        paid_at = excluded.paid_at,
        sponsor_id = excluded.sponsor_id;
    end if;
  else
    delete from public.sponsorship_financial_amounts
     where contribution_id = v_id;
    update public.financial_transactions
       set status = 'cancelado'
     where sponsorship_contribution_id = v_id
       and status <> 'cancelado';
  end if;
  return v_id;
end;
$$;

create or replace function public.delete_sponsorship_contribution(
  p_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null
     or not (
       public.has_permission('sponsors.manage')
       or public.actor_in_nucleo('patrocinios-parcerias')) then
    raise exception
      'Sem permissão para gerenciar patrocínios.';
  end if;
  perform set_config('app.sponsorship_sync', 'on', true);
  delete from public.sponsorship_contributions where id = p_id;
  return found;
end;
$$;

revoke execute on function public.save_sponsorship_contribution(
  uuid, uuid, text, text, numeric, numeric, text, date, date, date,
  text, text, date, date) from public, anon;
grant execute on function public.save_sponsorship_contribution(
  uuid, uuid, text, text, numeric, numeric, text, date, date, date,
  text, text, date, date) to authenticated;
revoke execute on function public.delete_sponsorship_contribution(uuid)
  from public, anon;
grant execute on function public.delete_sponsorship_contribution(uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 6. RLS e grants
-- ---------------------------------------------------------------------------
alter table public.sponsor_contacts enable row level security;
alter table public.sponsorship_contributions enable row level security;
alter table public.sponsorship_financial_amounts enable row level security;
alter table public.sponsor_status_history enable row level security;

-- Leitura da equipe no relacionamento, sem contato e sem valor.
drop policy if exists sponsors_select on public.sponsors;
create policy sponsors_select on public.sponsors
  for select to authenticated
  using (
    public.has_permission('dashboard.view')
    or public.actor_in_nucleo('patrocinios-parcerias'));

drop policy if exists sponsorship_contributions_select
  on public.sponsorship_contributions;
create policy sponsorship_contributions_select
  on public.sponsorship_contributions
  for select to authenticated
  using (
    public.has_permission('dashboard.view')
    or public.actor_in_nucleo('patrocinios-parcerias'));
-- Escrita só pela RPC, que projeta o financeiro na mesma transação.

drop policy if exists sponsor_contacts_select on public.sponsor_contacts;
create policy sponsor_contacts_select on public.sponsor_contacts
  for select to authenticated
  using (
    public.has_permission('sponsors.manage')
    or public.has_permission('finance.view')
    or public.actor_in_nucleo('patrocinios-parcerias'));
drop policy if exists sponsor_contacts_insert on public.sponsor_contacts;
create policy sponsor_contacts_insert on public.sponsor_contacts
  for insert to authenticated
  with check (
    public.has_permission('sponsors.manage')
    or public.actor_in_nucleo('patrocinios-parcerias'));
drop policy if exists sponsor_contacts_update on public.sponsor_contacts;
create policy sponsor_contacts_update on public.sponsor_contacts
  for update to authenticated
  using (
    public.has_permission('sponsors.manage')
    or public.actor_in_nucleo('patrocinios-parcerias'))
  with check (
    public.has_permission('sponsors.manage')
    or public.actor_in_nucleo('patrocinios-parcerias'));
drop policy if exists sponsor_contacts_delete on public.sponsor_contacts;
create policy sponsor_contacts_delete on public.sponsor_contacts
  for delete to authenticated
  using (
    public.has_permission('sponsors.manage')
    or public.actor_in_nucleo('patrocinios-parcerias'));

drop policy if exists sponsorship_financial_amounts_select
  on public.sponsorship_financial_amounts;
create policy sponsorship_financial_amounts_select
  on public.sponsorship_financial_amounts
  for select to authenticated
  using (
    public.has_permission('finance.view')
    or public.has_permission('sponsors.manage')
    or public.actor_in_nucleo('patrocinios-parcerias'));
-- Valor só muda pela RPC da contribuição.

drop policy if exists sponsor_status_history_select
  on public.sponsor_status_history;
create policy sponsor_status_history_select
  on public.sponsor_status_history
  for select to authenticated
  using (
    public.has_permission('dashboard.view')
    or public.actor_in_nucleo('patrocinios-parcerias'));
-- Histórico nasce só do gatilho de status.

revoke all on public.sponsor_contacts from anon;
revoke all on public.sponsorship_contributions from anon;
revoke all on public.sponsorship_financial_amounts from anon;
revoke all on public.sponsor_status_history from anon;
grant select, insert, update, delete
  on public.sponsor_contacts to authenticated;
grant select on public.sponsorship_contributions to authenticated;
revoke insert, update, delete
  on public.sponsorship_contributions from authenticated;
grant select on public.sponsorship_financial_amounts to authenticated;
revoke insert, update, delete
  on public.sponsorship_financial_amounts from authenticated;
grant select on public.sponsor_status_history to authenticated;
revoke insert, update, delete
  on public.sponsor_status_history from authenticated;
grant all on public.sponsor_contacts to service_role;
grant all on public.sponsorship_contributions to service_role;
grant all on public.sponsorship_financial_amounts to service_role;
grant all on public.sponsor_status_history to service_role;

-- Rollback: a projeção financeira ligada continua em
-- financial_transactions se as tabelas novas caírem sem apagar o
-- vínculo antes. Não apagar contribuição com verba sem conferir o
-- lançamento projetado.

-- 0047_financeiro_restrito_dashboard.sql (anexada a baseline)

-- Calangoverso: 0047, Financeiro restrito com dashboard agregado.
--
-- Regra de Marcelo: todos os lançamentos individuais só para
-- Capitania, Vice-capitania e liderança do núcleo Financeiro,
-- Compras e Logística. Decisão registrada sem ampliar acesso:
-- Gerente de Gestão NÃO entra pelo cargo (se a mesma pessoa lidera
-- o núcleo Financeiro, entra pela liderança), Orientador perde o
-- finance.view que tinha, membro do núcleo sem liderança perde o
-- CRUD que a 0035 dava ao núcleo inteiro, e o selo técnico continua
-- sem abrir financeiro. Para os demais, a RPC finance_dashboard
-- devolve só agregados: saldo em caixa, meta de captação do mês com
-- progresso, despesas da semana, contas a pagar agregadas sem
-- credor e gastos por subsistema acumulados no ano.
--
-- finance.view e finance.manage passam a derivar dessa regra em
-- has_permission e ai_user_has_permission, então RLS, CalangoGPT,
-- exportação e busca herdam o mesmo corte sem lista paralela.

-- ---------------------------------------------------------------------------
-- 1. Derivação do acesso completo
-- ---------------------------------------------------------------------------

create or replace function public.finance_full_access(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo' and (
      exists (
        select 1
        from public.user_roles ur
        join public.roles r on r.id = ur.role_id
        where ur.user_id = p.id
          and r.slug in ('capitania', 'vice-capitania')
      )
      or (
        not exists (
          select 1
          from public.user_roles ur
          join public.roles r on r.id = ur.role_id
          where ur.user_id = p.id and r.slug = 'trainee'
        )
        and exists (
          select 1
          from public.nucleo_members nm
          join public.gestao_nucleos gn on gn.id = nm.nucleo_id
          where nm.user_id = p.id
            and gn.slug = 'financeiro-compras-logistica'
            and gn.is_active
            and nm.is_leader
        )
      )
    )
    from public.profiles p
    where p.id = p_user
  ), false);
$$;

revoke execute on function public.finance_full_access(uuid)
  from public, anon;
grant execute on function public.finance_full_access(uuid)
  to authenticated, service_role;

comment on function public.finance_full_access(uuid) is
  'Acesso completo aos lançamentos (0047): Capitania, Vice-capitania '
  'ou liderança do núcleo Financeiro, Compras e Logística. Gerente '
  'de Gestão, Orientador, membro do núcleo sem liderança e selo '
  'técnico não entram.';

create or replace function public.has_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo' and (
      case
        when p_permission in ('admin.access', 'settings.manage')
          then public.is_system_admin(p.id)
        when p_permission in ('finance.view', 'finance.manage')
          then public.finance_full_access(p.id)
        else exists (
          select 1
          from public.user_roles ur
          join public.role_permissions rp on rp.role_id = ur.role_id
          join public.permissions perm on perm.id = rp.permission_id
          where ur.user_id = p.id and perm.slug = p_permission
        )
      end
    )
    from public.profiles p
    where p.id = auth.uid()
  ), false);
$$;

revoke execute on function public.has_permission(text) from anon;
grant execute on function public.has_permission(text) to authenticated;

comment on function public.has_permission(text) is
  'Permissão da sessão (0047): admin.access/settings.manage derivam só '
  'do selo técnico; finance.view/finance.manage derivam só de '
  'Capitania, Vice-capitania ou liderança do núcleo Financeiro; as '
  'demais vêm da matriz cargo x permissão. Sem sessão ativa: false.';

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
    select p.status = 'ativo' and (
      case
        when p_permission in ('admin.access', 'settings.manage')
          then public.is_system_admin(p.id)
        when p_permission in ('finance.view', 'finance.manage')
          then public.finance_full_access(p.id)
        else exists (
          select 1
          from public.user_roles ur
          join public.role_permissions rp on rp.role_id = ur.role_id
          join public.permissions perm on perm.id = rp.permission_id
          where ur.user_id = p.id and perm.slug = p_permission
        )
      end
    )
    from public.profiles p
    where p.id = p_user
  ), false);
$$;

revoke execute on function public.ai_user_has_permission(uuid, text)
  from anon, authenticated, public;
grant execute on function public.ai_user_has_permission(uuid, text)
  to service_role;

-- Matriz limpa: finance.view/manage só restam no comando. A derivação
-- acima já recusaria os demais, isto mantém a matriz honesta.
delete from public.role_permissions rp
using public.roles r, public.permissions perm
where rp.role_id = r.id
  and rp.permission_id = perm.id
  and perm.slug in ('finance.view', 'finance.manage')
  and r.slug not in ('capitania', 'vice-capitania');

-- A 0035 dava CRUD de lançamentos e orçamento ao núcleo Financeiro
-- inteiro, e actor_in_nucleo ainda incluía o Gerente de Gestão.
-- Saem essas políticas: restam as da 0004, por finance.view/manage.
drop policy if exists financial_transactions_nucleo_select
  on public.financial_transactions;
drop policy if exists financial_transactions_nucleo_insert
  on public.financial_transactions;
drop policy if exists financial_transactions_nucleo_update
  on public.financial_transactions;
drop policy if exists financial_transactions_nucleo_delete
  on public.financial_transactions;
drop policy if exists budgets_nucleo_select on public.budgets;
drop policy if exists budgets_nucleo_insert on public.budgets;
drop policy if exists budgets_nucleo_update on public.budgets;
drop policy if exists budgets_nucleo_delete on public.budgets;

-- ---------------------------------------------------------------------------
-- 2. Meta de captação do mês, com histórico
-- ---------------------------------------------------------------------------

create table if not exists public.finance_goals (
  id uuid primary key default gen_random_uuid(),
  month date not null unique
    check (extract(day from month) = 1),
  amount numeric not null check (amount >= 0),
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.finance_goal_history (
  id uuid primary key default gen_random_uuid(),
  month date not null,
  previous_amount numeric,
  amount numeric not null check (amount >= 0),
  changed_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists finance_goal_history_month_idx
  on public.finance_goal_history (month, created_at desc);

comment on table public.finance_goals is
  'Meta de captação do mês (0047). Tabela só para acesso completo; '
  'o dashboard geral recebe meta e progresso pela RPC agregada.';
comment on table public.finance_goal_history is
  'Histórico de troca da meta de captação (0047), só acesso completo.';

alter table public.finance_goals enable row level security;
alter table public.finance_goal_history enable row level security;

drop policy if exists finance_goals_select on public.finance_goals;
create policy finance_goals_select on public.finance_goals
  for select to authenticated
  using (public.has_permission('finance.view'));

drop policy if exists finance_goal_history_select
  on public.finance_goal_history;
create policy finance_goal_history_select
  on public.finance_goal_history
  for select to authenticated
  using (public.has_permission('finance.view'));

revoke all on public.finance_goals from anon;
revoke all on public.finance_goal_history from anon;
grant select on public.finance_goals to authenticated;
revoke insert, update, delete on public.finance_goals from authenticated;
grant select on public.finance_goal_history to authenticated;
revoke insert, update, delete
  on public.finance_goal_history from authenticated;
grant all on public.finance_goals to service_role;
grant all on public.finance_goal_history to service_role;

-- Escrita da meta só por quem tem acesso completo, com histórico na
-- mesma transação. Mês fora do dia 1 é normalizado para o dia 1.
create or replace function public.set_finance_goal(
  p_month date, p_amount numeric
)
returns public.finance_goals
language plpgsql
security definer
set search_path = public
as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_previous numeric;
  v_goal public.finance_goals%rowtype;
begin
  if auth.uid() is null
     or not public.finance_full_access(auth.uid()) then
    raise exception 'Meta de captação só muda por Capitania, Vice-capitania ou liderança do núcleo Financeiro.';
  end if;
  if p_amount is null or p_amount < 0 then
    raise exception 'Meta de captação precisa ser zero ou mais.';
  end if;
  select amount into v_previous
  from public.finance_goals where month = v_month;
  insert into public.finance_goals (month, amount, updated_by)
  values (v_month, p_amount, auth.uid())
  on conflict (month) do update
    set amount = excluded.amount,
        updated_by = excluded.updated_by,
        updated_at = now()
  returning * into v_goal;
  insert into public.finance_goal_history
    (month, previous_amount, amount, changed_by)
  values (v_month, v_previous, p_amount, auth.uid());
  return v_goal;
end;
$$;

revoke execute on function public.set_finance_goal(date, numeric)
  from public, anon;
grant execute on function public.set_finance_goal(date, numeric)
  to authenticated;

comment on function public.set_finance_goal(date, numeric) is
  'Define a meta de captação do mês (0047): só acesso completo ao '
  'Financeiro, histórico gravado na mesma transação.';

-- ---------------------------------------------------------------------------
-- 3. Dashboard agregado para a equipe
-- ---------------------------------------------------------------------------
-- Só números: nenhuma descrição, categoria, credor ou id de
-- lançamento sai desta RPC. Data do realizado: pagamento, depois
-- vencimento, depois criação, no fuso da equipe.

create or replace function public.finance_dashboard(
  p_year integer default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'America/Bahia')::date;
  v_year integer := coalesce(
    p_year, extract(year from v_today)::integer);
  v_month date := date_trunc('month', v_today)::date;
  v_week_start date := date_trunc('week', v_today)::date;
  v_result jsonb;
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'Dashboard do Financeiro só para pessoa ativa da equipe.';
  end if;
  with tx as (
    select
      t.type, t.amount, t.status, t.subsystem_id,
      coalesce(
        (t.paid_at at time zone 'America/Bahia')::date,
        (t.due_at at time zone 'America/Bahia')::date,
        (t.created_at at time zone 'America/Bahia')::date
      ) as tx_date,
      (t.due_at at time zone 'America/Bahia')::date as due_date
    from public.financial_transactions t
  ),
  goal as (
    select amount from public.finance_goals where month = v_month
  ),
  captured as (
    select coalesce(sum(amount), 0) as total
    from tx
    where type = 'receita' and status = 'realizado'
      and date_trunc('month', tx_date)::date = v_month
  ),
  payables as (
    select * from tx where type = 'despesa' and status = 'previsto'
  ),
  spending_months as (
    select
      tx.subsystem_id,
      extract(month from tx.tx_date)::integer as month_number,
      sum(tx.amount) as total
    from tx
    where tx.type = 'despesa' and tx.status = 'realizado'
      and extract(year from tx.tx_date)::integer = v_year
    group by tx.subsystem_id, extract(month from tx.tx_date)
  ),
  spending as (
    select
      sm.subsystem_id,
      coalesce(s.name, 'Sem subsistema') as subsystem_name,
      sum(sm.total) as total,
      jsonb_agg(
        coalesce((
          select sum(sm2.total)
          from spending_months sm2
          where sm2.subsystem_id is not distinct from sm.subsystem_id
            and sm2.month_number <= months.month_number
        ), 0)
        order by months.month_number
      ) as cumulative_by_month
    from spending_months sm
    left join public.subsystems s on s.id = sm.subsystem_id
    cross join generate_series(1, 12) as months(month_number)
    group by sm.subsystem_id, s.name
  )
  select jsonb_build_object(
    'full_access', public.finance_full_access(auth.uid()),
    'year', v_year,
    'balance', coalesce((
      select sum(case when type = 'receita' then amount else -amount end)
      from tx where status = 'realizado'
    ), 0),
    'goal', jsonb_build_object(
      'month', v_month,
      'amount', (select amount from goal),
      'captured', (select total from captured),
      'progress', case
        when (select amount from goal) > 0
          then least(
            (select total from captured) / (select amount from goal), 1)
        else null
      end
    ),
    'week_expenses', jsonb_build_object(
      'starts_at', v_week_start,
      'ends_at', v_week_start + 6,
      'total', coalesce((
        select sum(amount) from tx
        where type = 'despesa' and status = 'realizado'
          and tx_date between v_week_start and v_week_start + 6
      ), 0)
    ),
    'payables', jsonb_build_object(
      'total', coalesce((select sum(amount) from payables), 0),
      'count', (select count(*) from payables),
      'overdue_total', coalesce((
        select sum(amount) from payables where due_date < v_today
      ), 0),
      'overdue_count', (
        select count(*) from payables where due_date < v_today
      ),
      'next_30_total', coalesce((
        select sum(amount) from payables
        where due_date between v_today and v_today + 30
      ), 0),
      'next_30_count', (
        select count(*) from payables
        where due_date between v_today and v_today + 30
      ),
      'next_due_at', (
        select min(due_date) from payables where due_date >= v_today
      ),
      'next_due_total', coalesce((
        select sum(amount) from payables
        where due_date = (
          select min(due_date) from payables where due_date >= v_today
        )
      ), 0)
    ),
    'subsystem_spending', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'subsystem_id', subsystem_id,
          'subsystem_name', subsystem_name,
          'total', total,
          'share', case
            when (select sum(total) from spending) > 0
              then total / (select sum(total) from spending)
            else 0
          end,
          'cumulative_by_month', cumulative_by_month
        )
        order by total desc, subsystem_name
      )
      from spending
    ), '[]'::jsonb),
    'subsystem_spending_total',
      coalesce((select sum(total) from spending), 0)
  )
  into v_result;
  return v_result;
end;
$$;

revoke execute on function public.finance_dashboard(integer)
  from public, anon;
grant execute on function public.finance_dashboard(integer)
  to authenticated;

comment on function public.finance_dashboard(integer) is
  'Dashboard agregado do Financeiro (0047): saldo, meta do mês com '
  'progresso, despesas da semana, contas a pagar agregadas sem '
  'credor e gastos por subsistema acumulados no ano. Nenhum '
  'lançamento individual sai daqui.';

-- 0048_leitura_sensivel_auditada.sql (anexada a baseline)
-- Calangoverso: 0048, leitura sensivel auditada (Operacao Refinamento
-- OR2). Aditiva e idempotente. SCHEMA_MIGRATION continua 0047 ate
-- Marcelo aplicar esta migration em producao e confirmar.
--
-- O que muda:
-- 1. get_member_sensitive vira o unico caminho de leitura do conteudo
--    sensivel (documentos, saude, emergencia): confere a permissao da
--    categoria, grava o log ANTES de devolver e so entao retorna.
--    Consulta da propria pessoa nao grava log (a carga inicial le a
--    propria linha a cada recarga); terceiro sempre grava, com
--    finalidade obrigatoria. dados_pessoais inclui login_email, para
--    a exportacao sensivel nao depender do diretorio.
-- 2. get_members_sensitive_for_export: exportacao com campo sensivel
--    em lote, so com members.export_sensitive_data (Capitania na
--    matriz vigente) ou ficha da propria pessoa. Grava um log de
--    exportacao na mesma transacao da leitura.
-- 3. log_sensitive_access ganha p_sensitive: exportacao institucional
--    (sem campo sensivel) e permitida a quem tem members.manage
--    (Capitania e Vice-capitania), exportacao sensivel continua so
--    com members.export_sensitive_data ou alvo proprio. O servidor
--    carimba no log qual das duas foi. A assinatura antiga de 4
--    argumentos continua existindo e trata exportacao como sensivel,
--    que e a regra anterior a esta migration: nenhum caminho antigo
--    ganha acesso novo.
-- 4. Select direto nas tabelas sensiveis revogado para authenticated
--    e anon. Resta select (id, member_id), o minimo para o cliente
--    confirmar escrita com returning id sem ler conteudo. Escrita
--    (insert, update, delete) continua com a RLS e os triggers de
--    auditoria de escrita da 0012.
-- 5. Diretorio sem e-mail de login e sem telefone legado: view
--    member_directory so com dado institucional e, na tabela
--    profiles, select de email e phone revogado para authenticated
--    e anon (colunas institucionais continuam legiveis). O proprio
--    e-mail a pessoa ve pela sessao de autenticacao, nao pelo
--    diretorio.
-- 6. Colunas legadas de patrocinador (contact_name, contact_email,
--    estimated_value em sponsors): o que ainda existir e migrado
--    para as tabelas restritas da 0046 e depois anulado; trigger
--    anula em qualquer escrita futura. sponsors.notes NAO entra: e
--    a observacao visivel para a equipe, lida e gravada pela tela
--    de Patrocinios. Nada no cliente le as tres colunas legadas
--    (conferido em lib, components e app); contato e valor vivem em
--    sponsor_contacts, sponsorship_contributions e
--    sponsorship_financial_amounts.
-- 7. check_member_import_duplicates: a importacao confere e-mail e
--    CPF ja cadastrados sem baixar e-mail nem CPF de ninguem. So
--    devolve, dos valores enviados por quem gerencia membros, quais
--    ja existem.
--
-- Pendencia registrada, sem mudanca nesta migration: o Gerente le
-- documentos (members.view_personal_data) de toda a equipe, sem
-- recorte pelo subsistema dele. A matriz fala em documentos do time
-- dele, mas recortar ou manter e decisao de Marcelo, ainda pendente.
-- Esta migration nao amplia nem reduz esse acesso: a RPC confere a
-- mesma permissao que a RLS conferia.
--
-- Ordem: rodar esta migration ANTES do deploy do codigo OR1 e OR2.
-- O codigo novo le sensivel so pelas RPCs e o diretorio pela view.

-- ---------------------------------------------------------------------------
-- 1. get_member_sensitive com acao (consulta ou modo emergencia)
-- ---------------------------------------------------------------------------

drop function if exists public.get_member_sensitive(uuid, text, text);

create or replace function public.get_member_sensitive(
  p_member uuid,
  p_category text,
  p_purpose text default null,
  p_action text default 'consulta'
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
  if p_action not in ('consulta', 'modo_emergencia') then
    raise exception 'Ação de leitura sensível inválida: %.', p_action;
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
  if p_action = 'modo_emergencia' and p_member <> auth.uid() then
    -- Modo emergencia revela saude e emergencia juntas: exige as duas
    -- permissoes, como o log de modo emergencia sempre exigiu.
    v_allowed := v_allowed
      and public.has_permission('members.view_health_data')
      and public.has_permission('members.view_emergency_contacts');
  end if;
  if not coalesce(v_allowed, false) then
    raise exception 'Sem permissão para esta categoria de dados deste membro.';
  end if;

  -- Log ANTES de devolver: se o log falhar, nada e revelado. A
  -- propria pessoa consultando a si nao gera log.
  if p_member <> auth.uid() then
    insert into public.sensitive_data_access_logs
      (actor_id, target_member_id, category, action, purpose)
    values (
      auth.uid(), p_member, p_category, p_action,
      left(trim(p_purpose), 300));
  end if;

  if p_category = 'dados_pessoais' then
    select to_jsonb(pd) || jsonb_build_object(
             'login_email', (select p.email from public.profiles p
                              where p.id = p_member))
      into v_result
      from public.member_personal_data pd
     where pd.member_id = p_member;
    if v_result is null then
      -- Sem linha de dados pessoais ainda: o e-mail de login continua
      -- exportavel e visivel para quem tem a categoria.
      select jsonb_build_object('member_id', p_member,
                                'login_email', p.email)
        into v_result
        from public.profiles p
       where p.id = p_member;
    end if;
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

  return v_result; -- null = sem cadastro na categoria (nao e erro)
end;
$$;

revoke execute on function public.get_member_sensitive(uuid, text, text, text)
  from public, anon;
grant execute on function public.get_member_sensitive(uuid, text, text, text)
  to authenticated;

comment on function public.get_member_sensitive(uuid, text, text, text) is
  'Leitura sensivel auditada por alvo e categoria (0048): log antes de '
  'devolver para terceiro, finalidade obrigatoria, propria pessoa sem '
  'log. Select direto nas tabelas sensiveis revogado nesta migration.';

-- ---------------------------------------------------------------------------
-- 2. Exportacao sensivel em lote, auditada na mesma transacao
-- ---------------------------------------------------------------------------

create or replace function public.get_members_sensitive_for_export(
  p_member_ids uuid[],
  p_categories text[],
  p_purpose text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result jsonb := '{}'::jsonb;
  v_member uuid;
  v_entry jsonb;
begin
  if auth.uid() is null then
    raise exception 'Sessão necessária.';
  end if;
  if coalesce(trim(p_purpose), '') = '' then
    raise exception 'Finalidade obrigatória para exportar dado sensível.';
  end if;
  if p_member_ids is null or cardinality(p_member_ids) = 0 then
    raise exception 'Nenhum membro informado para a exportação.';
  end if;
  if p_categories is null or cardinality(p_categories) = 0
     or exists (select 1 from unnest(p_categories) as c
                 where c not in ('dados_pessoais', 'saude', 'emergencia')) then
    raise exception 'Categoria sensível inválida para a exportação.';
  end if;
  -- Sensivel em lote: so members.export_sensitive_data (Capitania) ou
  -- a ficha da propria pessoa, sozinha. Vice, Orientador e Gerente
  -- nao exportam sensivel de terceiros por nenhum caminho.
  if not public.has_permission('members.export_sensitive_data')
     and not (cardinality(p_member_ids) = 1
              and p_member_ids[1] = auth.uid()) then
    raise exception 'Exportação com campo sensível exige a permissão de exportação sensível.';
  end if;

  insert into public.sensitive_data_access_logs
    (actor_id, target_member_id, category, action, purpose)
  values (
    auth.uid(),
    case when cardinality(p_member_ids) = 1 then p_member_ids[1] end,
    'exportacao', 'exportacao',
    left(trim(p_purpose) || ' [exportacao_sensivel]', 300));

  foreach v_member in array p_member_ids loop
    v_entry := '{}'::jsonb;
    if 'dados_pessoais' = any (p_categories) then
      v_entry := v_entry || jsonb_build_object('dados_pessoais', (
        select to_jsonb(pd) || jsonb_build_object(
                 'login_email', (select p.email from public.profiles p
                                  where p.id = v_member))
          from public.member_personal_data pd
         where pd.member_id = v_member));
      if v_entry -> 'dados_pessoais' is null
         or v_entry -> 'dados_pessoais' = 'null'::jsonb then
        v_entry := v_entry || jsonb_build_object('dados_pessoais', (
          select jsonb_build_object('member_id', v_member,
                                    'login_email', p.email)
            from public.profiles p
           where p.id = v_member));
      end if;
    end if;
    if 'saude' = any (p_categories) then
      v_entry := v_entry || jsonb_build_object('saude', (
        select to_jsonb(hd)
          from public.member_health_data hd
         where hd.member_id = v_member));
    end if;
    if 'emergencia' = any (p_categories) then
      v_entry := v_entry || jsonb_build_object('emergencia', (
        select coalesce(
                 jsonb_agg(to_jsonb(ec) order by ec.sort_order),
                 '[]'::jsonb)
          from public.member_emergency_contacts ec
         where ec.member_id = v_member));
    end if;
    v_result := v_result || jsonb_build_object(v_member::text, v_entry);
  end loop;

  return v_result;
end;
$$;

revoke execute on function
  public.get_members_sensitive_for_export(uuid[], text[], text)
  from public, anon;
grant execute on function
  public.get_members_sensitive_for_export(uuid[], text[], text)
  to authenticated;

comment on function
  public.get_members_sensitive_for_export(uuid[], text[], text) is
  'Exportacao com campo sensivel (0048): so Capitania '
  '(members.export_sensitive_data) ou a propria ficha; log de '
  'exportacao gravado na mesma transacao da leitura.';

-- ---------------------------------------------------------------------------
-- 3. log_sensitive_access distinguindo exportacao com e sem sensivel
-- ---------------------------------------------------------------------------

create or replace function public.log_sensitive_access(
  p_target_member_id uuid,
  p_category text,
  p_action text,
  p_purpose text,
  p_sensitive boolean
)
returns public.sensitive_data_access_logs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.sensitive_data_access_logs%rowtype;
  v_allowed boolean := false;
  v_purpose text := p_purpose;
begin
  if auth.uid() is null then
    raise exception 'Sessão necessária.';
  end if;
  if p_action in ('revelacao', 'exportacao', 'modo_emergencia')
     and coalesce(trim(p_purpose), '') = '' then
    raise exception 'Finalidade obrigatória para este acesso.';
  end if;
  v_allowed := case
    when p_category = 'exportacao' and coalesce(p_sensitive, true) then
      -- Com campo sensivel: Capitania ou a propria ficha.
      public.has_permission('members.export_sensitive_data')
      or p_target_member_id = auth.uid()
    when p_category = 'exportacao' then
      -- Institucional, sem campo sensivel: quem gerencia membros
      -- (Capitania e Vice-capitania) ou a propria ficha.
      public.has_permission('members.manage')
      or p_target_member_id = auth.uid()
    when p_action = 'modo_emergencia' then
      public.has_permission('members.view_health_data')
      and public.has_permission('members.view_emergency_contacts')
    when p_category = 'dados_pessoais' then
      p_target_member_id = auth.uid()
      or public.has_permission('members.view_personal_data')
    when p_category = 'saude' then
      p_target_member_id = auth.uid()
      or public.has_permission('members.view_health_data')
    when p_category = 'emergencia' then
      p_target_member_id = auth.uid()
      or public.has_permission('members.view_emergency_contacts')
    else false
  end;
  if not coalesce(v_allowed, false) then
    raise exception 'Sem permissão para este acesso a dado sensível.';
  end if;
  if p_category = 'exportacao' then
    -- Carimbo do servidor: o log distingue exportacao com e sem
    -- campo sensivel mesmo se o texto do cliente mudar.
    v_purpose := left(trim(p_purpose)
      || case when coalesce(p_sensitive, true)
              then ' [exportacao_sensivel]'
              else ' [exportacao_institucional]' end, 300);
  end if;
  insert into public.sensitive_data_access_logs
    (actor_id, target_member_id, category, action, purpose)
  values (auth.uid(), p_target_member_id, p_category, p_action, v_purpose)
  returning * into v_row;
  return v_row;
end;
$$;

revoke execute on function
  public.log_sensitive_access(uuid, text, text, text, boolean)
  from public, anon;
grant execute on function
  public.log_sensitive_access(uuid, text, text, text, boolean)
  to authenticated;

-- Assinatura antiga: exportacao continua tratada como sensivel, que
-- era a regra da 0033. Cliente novo chama a de 5 argumentos.
create or replace function public.log_sensitive_access(
  p_target_member_id uuid,
  p_category text,
  p_action text,
  p_purpose text default null
)
returns public.sensitive_data_access_logs
language sql
security definer
set search_path = public
as $$
  select public.log_sensitive_access(
    p_target_member_id, p_category, p_action, p_purpose, true);
$$;

revoke execute on function
  public.log_sensitive_access(uuid, text, text, text)
  from public, anon;
grant execute on function
  public.log_sensitive_access(uuid, text, text, text)
  to authenticated;

comment on function
  public.log_sensitive_access(uuid, text, text, text, boolean) is
  'Auditoria de acesso sensivel (0048): exportacao institucional sem '
  'campo sensivel permitida a members.manage (Capitania e Vice); com '
  'campo sensivel, so members.export_sensitive_data ou alvo proprio.';

-- ---------------------------------------------------------------------------
-- 4. Select direto sensivel revogado; escrita e auditoria intactas
-- ---------------------------------------------------------------------------

revoke select on public.member_personal_data from authenticated, anon;
revoke select on public.member_health_data from authenticated, anon;
revoke select on public.member_emergency_contacts from authenticated, anon;
-- Minimo para confirmar escrita (returning id) sem ler conteudo: a
-- existencia da linha continua sob a RLS de select das tabelas.
grant select (id, member_id) on public.member_personal_data to authenticated;
grant select (id, member_id) on public.member_health_data to authenticated;
grant select (id, member_id) on public.member_emergency_contacts to authenticated;

comment on table public.member_personal_data is
  'Documentos e contato (0012). Leitura de conteudo so pela RPC '
  'auditada get_member_sensitive (0048); select direto revogado, '
  'restando id e member_id para confirmar escrita.';
comment on table public.member_health_data is
  'Saude autodeclarada obrigatoria (0012). Leitura de conteudo so '
  'pela RPC auditada get_member_sensitive (0048); select direto '
  'revogado, restando id e member_id para confirmar escrita.';
comment on table public.member_emergency_contacts is
  'Contatos de emergencia (0012). Leitura de conteudo so pela RPC '
  'auditada get_member_sensitive (0048); select direto revogado, '
  'restando id e member_id para confirmar escrita.';

-- ---------------------------------------------------------------------------
-- 5. Diretorio sem e-mail de login e sem telefone legado
-- ---------------------------------------------------------------------------

create or replace view public.member_directory
with (security_barrier = true) as
select
  p.id,
  p.full_name,
  p.display_name,
  p.photo_url,
  p.status,
  p.course,
  p.entry_year,
  p.entry_date,
  p.entry_season_id,
  p.primary_subsystem_id,
  p.skills,
  p.is_pilot,
  p.created_at,
  p.updated_at
from public.profiles p
where public.is_member() or p.id = auth.uid();

comment on view public.member_directory is
  'Diretorio institucional (0048): sem e-mail de login e sem '
  'telefone legado de profiles. Mesma fronteira da policy '
  'profiles_select: membro ativo ou a propria pessoa.';

revoke all on public.member_directory from public, anon;
grant select on public.member_directory to authenticated;

-- Na tabela, e-mail e telefone legado tambem saem da leitura direta:
-- revoga o select da tabela e devolve so as colunas institucionais.
revoke select on public.profiles from authenticated, anon;
grant select (
  id, full_name, display_name, photo_url, status, course, entry_year,
  entry_date, entry_season_id, primary_subsystem_id, skills, is_pilot,
  created_at, updated_at
) on public.profiles to authenticated;

comment on column public.profiles.email is
  'E-mail de login. Sem select direto para authenticated desde a '
  '0048: a propria pessoa ve pela sessao; terceiro, so pela leitura '
  'sensivel auditada (login_email em dados_pessoais).';
comment on column public.profiles.phone is
  'Telefone legado de profiles. Sem select direto desde a 0048; o '
  'telefone de contato vive em member_personal_data.';

-- ---------------------------------------------------------------------------
-- 6. Patrocinador: colunas legadas de contato e valor forcadas a nulo
-- ---------------------------------------------------------------------------

-- O que tiver sido gravado nas colunas legadas depois da 0046 migra
-- para as tabelas restritas antes de anular, sem duplicar.
insert into public.sponsor_contacts (
  sponsor_id, contact_name, contact_email)
select id, contact_name, contact_email
  from public.sponsors
 where contact_name is not null or contact_email is not null
on conflict (sponsor_id) do nothing;

insert into public.sponsorship_contributions (
  sponsor_id, kind, description, status, created_at)
select s.id, 'financeiro',
       'Valor estimado migrado do funil de patrocínios.',
       case when s.stage in ('fechado', 'encerrado')
         then 'entregue' else 'previsto' end,
       s.created_at
  from public.sponsors s
 where coalesce(s.estimated_value, 0) > 0
   and not exists (
     select 1 from public.sponsorship_contributions c
      where c.sponsor_id = s.id
        and c.description =
          'Valor estimado migrado do funil de patrocínios.');

insert into public.sponsorship_financial_amounts (contribution_id, amount)
select c.id, s.estimated_value
  from public.sponsorship_contributions c
  join public.sponsors s on s.id = c.sponsor_id
 where c.description = 'Valor estimado migrado do funil de patrocínios.'
   and coalesce(s.estimated_value, 0) > 0
on conflict (contribution_id) do nothing;

update public.sponsors
   set contact_name = null,
       contact_email = null,
       estimated_value = null
 where contact_name is not null
    or contact_email is not null
    or estimated_value is not null;

create or replace function public.nullify_legacy_sponsor_columns()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Contato e valor do patrocinador vivem nas tabelas restritas da
  -- 0046. A linha publica, que a equipe toda le, nao guarda mais
  -- contato nem valor, nem via API direta.
  new.contact_name := null;
  new.contact_email := null;
  new.estimated_value := null;
  return new;
end;
$$;

drop trigger if exists nullify_legacy_sponsor_columns on public.sponsors;
create trigger nullify_legacy_sponsor_columns
  before insert or update on public.sponsors
  for each row execute function public.nullify_legacy_sponsor_columns();

comment on column public.sponsors.contact_name is
  'Legado (0046): forcado a nulo pela 0048. Contato vive em '
  'sponsor_contacts, com leitura restrita.';
comment on column public.sponsors.contact_email is
  'Legado (0046): forcado a nulo pela 0048. Contato vive em '
  'sponsor_contacts, com leitura restrita.';
comment on column public.sponsors.estimated_value is
  'Legado (0046): forcado a nulo pela 0048. Valor vive em '
  'sponsorship_contributions e sponsorship_financial_amounts.';

-- ---------------------------------------------------------------------------
-- 7. Duplicidade da importacao sem baixar e-mail nem CPF
-- ---------------------------------------------------------------------------

create or replace function public.check_member_import_duplicates(
  p_emails text[],
  p_cpfs text[]
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Sessão necessária.';
  end if;
  if not public.has_permission('members.manage') then
    raise exception 'Conferir duplicidade de importação é de quem gerencia membros.';
  end if;
  return jsonb_build_object(
    'emails', coalesce((
      select jsonb_agg(distinct lower(trim(e)))
        from unnest(coalesce(p_emails, '{}'::text[])) as e
       where trim(e) <> ''
         and (exists (select 1 from public.profiles p
                       where lower(p.email) = lower(trim(e)))
              or exists (select 1 from public.pending_registrations pr
                          where lower(pr.email) = lower(trim(e))))),
      '[]'::jsonb),
    'cpfs', coalesce((
      select jsonb_agg(distinct regexp_replace(c, '\D', '', 'g'))
        from unnest(coalesce(p_cpfs, '{}'::text[])) as c
       where regexp_replace(c, '\D', '', 'g') <> ''
         and exists (select 1 from public.member_personal_data pd
                      where pd.cpf = regexp_replace(c, '\D', '', 'g'))),
      '[]'::jsonb));
end;
$$;

revoke execute on function
  public.check_member_import_duplicates(text[], text[])
  from public, anon;
grant execute on function
  public.check_member_import_duplicates(text[], text[])
  to authenticated;

comment on function
  public.check_member_import_duplicates(text[], text[]) is
  'Duplicidade da importacao (0048): devolve so, dos e-mails e CPFs '
  'enviados por quem tem members.manage, quais ja existem. Nenhum '
  'e-mail ou CPF cadastrado sai daqui.';

-- 0049_verdade_dos_numeros.sql (anexada a baseline)
-- Calangoverso: 0049, verdade dos numeros (Operacao Refinamento OR3).
--
-- Aditiva e idempotente. Aplicar depois da 0048, antes do deploy do
-- codigo da OR3. Nao apaga dado, nao cria permissao nova, nao muda a
-- matriz e nao enfraquece RLS: finance_dashboard continua exigindo
-- pessoa ativa da equipe e devolvendo so numeros, sem descricao,
-- categoria, credor ou id de lancamento.
-- SCHEMA_MIGRATION continua 0048 ate Marcelo aplicar e confirmar.
--
-- O que muda:
-- 1. finance_dashboard passa a devolver tambem years (anos com
--    lancamento, para o seletor de ano de quem so tem agregado nao
--    depender de enxergar lancamento individual) e totals (receitas
--    e despesas realizadas, previstos e contagem, somados no
--    servidor). Financeiro, Inicio, Relatorios e CalangoGPT leem a
--    mesma fonte: nenhuma tela soma subconjunto paginado em memoria
--    como se fosse total, e o saldo do detalhe e o saldo do
--    dashboard sao o mesmo numero por construcao.
-- 2. Indices (created_at, id) nas colecoes que crescem e sao lidas
--    paginadas com ordem estavel pela interface e pelo servidor do
--    CalangoGPT. Sem indice a paginacao continua correta, so mais
--    lenta conforme a tabela cresce.

create or replace function public.finance_dashboard(
  p_year integer default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'America/Bahia')::date;
  v_year integer := coalesce(
    p_year, extract(year from v_today)::integer);
  v_month date := date_trunc('month', v_today)::date;
  v_week_start date := date_trunc('week', v_today)::date;
  v_result jsonb;
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'Dashboard do Financeiro só para pessoa ativa da equipe.';
  end if;
  with tx as (
    select
      t.type, t.amount, t.status, t.subsystem_id,
      coalesce(
        (t.paid_at at time zone 'America/Bahia')::date,
        (t.due_at at time zone 'America/Bahia')::date,
        (t.created_at at time zone 'America/Bahia')::date
      ) as tx_date,
      (t.due_at at time zone 'America/Bahia')::date as due_date
    from public.financial_transactions t
  ),
  goal as (
    select amount from public.finance_goals where month = v_month
  ),
  captured as (
    select coalesce(sum(amount), 0) as total
    from tx
    where type = 'receita' and status = 'realizado'
      and date_trunc('month', tx_date)::date = v_month
  ),
  payables as (
    select * from tx where type = 'despesa' and status = 'previsto'
  ),
  spending_months as (
    select
      tx.subsystem_id,
      extract(month from tx.tx_date)::integer as month_number,
      sum(tx.amount) as total
    from tx
    where tx.type = 'despesa' and tx.status = 'realizado'
      and extract(year from tx.tx_date)::integer = v_year
    group by tx.subsystem_id, extract(month from tx.tx_date)
  ),
  spending as (
    select
      sm.subsystem_id,
      coalesce(s.name, 'Sem subsistema') as subsystem_name,
      sum(sm.total) as total,
      jsonb_agg(
        coalesce((
          select sum(sm2.total)
          from spending_months sm2
          where sm2.subsystem_id is not distinct from sm.subsystem_id
            and sm2.month_number <= months.month_number
        ), 0)
        order by months.month_number
      ) as cumulative_by_month
    from spending_months sm
    left join public.subsystems s on s.id = sm.subsystem_id
    cross join generate_series(1, 12) as months(month_number)
    group by sm.subsystem_id, s.name
  )
  select jsonb_build_object(
    'full_access', public.finance_full_access(auth.uid()),
    'year', v_year,
    'balance', coalesce((
      select sum(case when type = 'receita' then amount else -amount end)
      from tx where status = 'realizado'
    ), 0),
    'goal', jsonb_build_object(
      'month', v_month,
      'amount', (select amount from goal),
      'captured', (select total from captured),
      'progress', case
        when (select amount from goal) > 0
          then least(
            (select total from captured) / (select amount from goal), 1)
        else null
      end
    ),
    'week_expenses', jsonb_build_object(
      'starts_at', v_week_start,
      'ends_at', v_week_start + 6,
      'total', coalesce((
        select sum(amount) from tx
        where type = 'despesa' and status = 'realizado'
          and tx_date between v_week_start and v_week_start + 6
      ), 0)
    ),
    'payables', jsonb_build_object(
      'total', coalesce((select sum(amount) from payables), 0),
      'count', (select count(*) from payables),
      'overdue_total', coalesce((
        select sum(amount) from payables where due_date < v_today
      ), 0),
      'overdue_count', (
        select count(*) from payables where due_date < v_today
      ),
      'next_30_total', coalesce((
        select sum(amount) from payables
        where due_date between v_today and v_today + 30
      ), 0),
      'next_30_count', (
        select count(*) from payables
        where due_date between v_today and v_today + 30
      ),
      'next_due_at', (
        select min(due_date) from payables where due_date >= v_today
      ),
      'next_due_total', coalesce((
        select sum(amount) from payables
        where due_date = (
          select min(due_date) from payables where due_date >= v_today
        )
      ), 0)
    ),
    'subsystem_spending', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'subsystem_id', subsystem_id,
          'subsystem_name', subsystem_name,
          'total', total,
          'share', case
            when (select sum(total) from spending) > 0
              then total / (select sum(total) from spending)
            else 0
          end,
          'cumulative_by_month', cumulative_by_month
        )
        order by total desc, subsystem_name
      )
      from spending
    ), '[]'::jsonb),
    'subsystem_spending_total',
      coalesce((select sum(total) from spending), 0),
    'years', coalesce((
      select jsonb_agg(distinct extract(year from tx_date)::integer
        order by extract(year from tx_date)::integer desc)
      from tx
      where tx_date is not null
    ), '[]'::jsonb),
    'totals', jsonb_build_object(
      'receitas_realizadas', coalesce((
        select sum(amount) from tx
        where type = 'receita' and status = 'realizado'
      ), 0),
      'despesas_realizadas', coalesce((
        select sum(amount) from tx
        where type = 'despesa' and status = 'realizado'
      ), 0),
      'previstos_count', (
        select count(*) from tx where status = 'previsto'
      ),
      'previstos_receitas', coalesce((
        select sum(amount) from tx
        where type = 'receita' and status = 'previsto'
      ), 0),
      'previstos_despesas', coalesce((
        select sum(amount) from tx
        where type = 'despesa' and status = 'previsto'
      ), 0),
      'previstos_net', coalesce((
        select sum(case when type = 'receita' then amount else -amount end)
        from tx where status = 'previsto'
      ), 0),
      'lancamentos_count', (select count(*) from tx)
    )
  )
  into v_result;
  return v_result;
end;
$$;

revoke execute on function public.finance_dashboard(integer)
  from public, anon;
grant execute on function public.finance_dashboard(integer)
  to authenticated;

comment on function public.finance_dashboard(integer) is
  'Dashboard agregado do Financeiro (0047, ampliado na 0049): saldo, '
  'meta do mes com progresso, despesas da semana, contas a pagar '
  'agregadas sem credor, gastos por subsistema acumulados no ano, '
  'anos com lancamento e totais do detalhe somados no servidor. '
  'Fonte unica de Financeiro, Inicio, Relatorios e CalangoGPT. '
  'Nenhum lancamento individual sai daqui.';

-- Indices da paginacao estavel (created_at, id) nas colecoes que
-- crescem sem teto natural.
create index if not exists tasks_created_id_idx
  on public.tasks (created_at, id);
create index if not exists task_history_created_id_idx
  on public.task_history (created_at, id);
create index if not exists inventory_transactions_created_id_idx
  on public.inventory_transactions (created_at, id);
create index if not exists financial_transactions_created_id_idx
  on public.financial_transactions (created_at, id);
create index if not exists notifications_created_id_idx
  on public.notifications (created_at, id);
create index if not exists operational_events_created_id_idx
  on public.operational_events (created_at, id);
create index if not exists sensitive_access_logs_created_id_idx
  on public.sensitive_data_access_logs (created_at, id);
create index if not exists ai_messages_created_id_idx
  on public.ai_messages (created_at, id);
create index if not exists ai_audit_logs_created_id_idx
  on public.ai_audit_logs (created_at, id);
create index if not exists ai_usage_records_created_id_idx
  on public.ai_usage_records (created_at, id);
create index if not exists competition_participants_created_id_idx
  on public.competition_participants (created_at, id);

-- Rollback: reaplicar a definicao de finance_dashboard da 0047 e
-- dropar os indices acima. Nenhum dado e apagado.


-- 0050_orcamento_calangogpt_reserva_atomica.sql (anexada a baseline)
-- Calangoverso: 0050, orcamento global do CalangoGPT com reserva
-- atomica (Operacao Refinamento OR4).
--
-- Aditiva e idempotente. Aplicar depois da 0049, antes do deploy do
-- codigo da OR4. Nao apaga dado, nao cria permissao nova, nao muda a
-- matriz e nao enfraquece RLS. SCHEMA_MIGRATION continua 0048 ate
-- Marcelo aplicar 0049 e 0050 e confirmar.
--
-- Problema corrigido: o orcamento mensal somava so os registros
-- visiveis pela RLS de quem perguntava (nao era global da equipe) e
-- limite diario e orcamento eram check-then-act no servidor de
-- aplicacao: duas chamadas concorrentes passavam juntas e estouravam
-- o teto. A contagem do cliente ainda divergia da do servidor.
--
-- Desenho:
-- 1. ai_provider_reservations guarda a reserva de cada chamada de
--    provedor ANTES da chamada externa, com o custo maximo estimado
--    pelo servidor (nunca pelo cliente). Tabela sem policy e sem
--    grant para authenticated/anon: ninguem le reserva de ninguem.
-- 2. reserve_ai_provider_usage_server e o unico caminho de reserva:
--    security definer, execute so para service_role, ator validado
--    (perfil ativo com ai.use), configuracao lida de ai_settings
--    dentro da funcao e trava consultiva transacional global que
--    serializa reserva contra reserva. Dentro da trava ela soma o
--    uso de provedor da EQUIPE INTEIRA no mes (ai_usage_records mais
--    reservas ativas) e os usos de provedor da pessoa no dia, e so
--    insere a reserva se couber nos dois tetos. Concorrencia nao
--    estoura: quem chega depois enxerga a reserva de quem chegou
--    antes, mesmo com a chamada externa ainda em voo.
-- 3. Custo desconhecido continua fail-closed: com orcamento
--    configurado, uso de provedor sem custo conhecido no mes, ou
--    reserva sem custo maximo estimavel (sem preco configurado),
--    bloqueia o provedor. Modo local nao passa por aqui e nao
--    consome cota nenhuma.
-- 4. resolve_ai_provider_reservation_server fecha a reserva:
--    concluida quando o uso real foi gravado em ai_usage_records
--    (a contagem passa a vir do registro, sem duplicar) ou liberada
--    quando a chamada falhou sem uso gravado. Reserva esquecida
--    expira em 15 minutos e para de contar, com a expiracao aplicada
--    na proxima reserva.
-- 5. cali_limits_status devolve so agregados para a tela de limites:
--    teto diario, usos de provedor da propria pessoa hoje (inclui
--    reserva ativa dela), teto mensal e soma global conhecida do
--    mes com a contagem de custos desconhecidos. Nenhum registro,
--    ator, provedor ou detalhe de outra pessoa sai daqui. Exige
--    ai.use, a mesma permissao da rota de status.
--
-- Dia e mes seguem America/Sao_Paulo, como o cheque anterior do
-- servidor de aplicacao ja fazia.

create table if not exists public.ai_provider_reservations (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  route text not null check (route in (
    'chat', 'embeddings', 'external-search', 'test')),
  reserved_cost_usd numeric
    check (reserved_cost_usd is null or reserved_cost_usd >= 0),
  count_daily boolean not null default true,
  status text not null default 'reservada' check (status in (
    'reservada', 'concluida', 'liberada', 'expirada')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '15 minutes',
  resolved_at timestamptz
);

create index if not exists ai_provider_reservations_status_idx
  on public.ai_provider_reservations (status, expires_at);
create index if not exists ai_provider_reservations_actor_idx
  on public.ai_provider_reservations (actor_id, created_at);
create index if not exists ai_provider_reservations_created_idx
  on public.ai_provider_reservations (created_at, id);

alter table public.ai_provider_reservations enable row level security;
revoke all on public.ai_provider_reservations
  from public, anon, authenticated;
grant select, insert, update on public.ai_provider_reservations
  to service_role;

comment on table public.ai_provider_reservations is
  'Reserva atomica de uso de provedor do CalangoGPT (0050): criada '
  'pelo servidor antes da chamada externa, com custo maximo estimado '
  'no servidor. Sem leitura para authenticated: orcamento global e '
  'limite diario contam uso gravado mais reserva ativa, sem expor '
  'registro de outra pessoa. Modo local nunca reserva.';

-- Retrato dos limites em um lugar so, para reserva e status nunca
-- divergirem. Interna: sem execute para nenhum papel da API; so as
-- funcoes security definer abaixo a chamam.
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

create or replace function public.reserve_ai_provider_usage_server(
  p_actor_id uuid,
  p_route text,
  p_reserved_cost_usd numeric default null,
  p_count_daily boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_snapshot jsonb;
  v_reservation_id uuid;
begin
  if p_actor_id is null
     or not public.ai_user_has_permission(p_actor_id, 'ai.use') then
    raise exception 'Ator sem perfil ativo com ai.use.';
  end if;
  if p_route is null or p_route not in (
    'chat', 'embeddings', 'external-search', 'test') then
    raise exception 'Rota de reserva fora da lista fechada: %.', p_route;
  end if;
  if p_reserved_cost_usd is not null and p_reserved_cost_usd < 0 then
    raise exception 'Custo reservado nao pode ser negativo.';
  end if;

  -- Serializa todas as reservas de provedor: e esta trava, somada a
  -- contagem dentro da mesma transacao, que fecha o check-then-act.
  perform pg_advisory_xact_lock(
    hashtext('calangoverso:cali_provider_budget'));

  update public.ai_provider_reservations
     set status = 'expirada', resolved_at = now()
   where status = 'reservada' and expires_at <= now();

  v_snapshot := public.cali_limits_snapshot(p_actor_id);

  if coalesce(p_count_daily, true)
     and (v_snapshot ->> 'provider_used_today')::bigint
       >= (v_snapshot ->> 'daily_limit')::bigint then
    return v_snapshot || jsonb_build_object(
      'ok', false, 'reason', 'limite_diario');
  end if;

  if v_snapshot -> 'monthly_budget_usd' is not null
     and jsonb_typeof(v_snapshot -> 'monthly_budget_usd') <> 'null' then
    if (v_snapshot ->> 'budget_unknown_count')::bigint > 0
       or p_reserved_cost_usd is null then
      return v_snapshot || jsonb_build_object(
        'ok', false, 'reason', 'custo_desconhecido');
    end if;
    if (v_snapshot ->> 'budget_spent_known_usd')::numeric
       + p_reserved_cost_usd
       > (v_snapshot ->> 'monthly_budget_usd')::numeric then
      return v_snapshot || jsonb_build_object(
        'ok', false, 'reason', 'orcamento_mensal');
    end if;
  end if;

  insert into public.ai_provider_reservations (
    actor_id, route, reserved_cost_usd, count_daily)
  values (
    p_actor_id, p_route, p_reserved_cost_usd,
    coalesce(p_count_daily, true))
  returning id into v_reservation_id;

  return v_snapshot || jsonb_build_object(
    'ok', true, 'reservation_id', v_reservation_id);
end;
$$;

revoke execute on function public.reserve_ai_provider_usage_server(
  uuid, text, numeric, boolean)
  from public, anon, authenticated;
grant execute on function public.reserve_ai_provider_usage_server(
  uuid, text, numeric, boolean) to service_role;

comment on function public.reserve_ai_provider_usage_server(
  uuid, text, numeric, boolean) is
  'Reserva atomica de provedor do CalangoGPT (0050): so service_role, '
  'ator validado pelo servidor, trava global, orcamento mensal da '
  'equipe inteira e limite diario da pessoa contando uso gravado '
  'mais reserva ativa. Custo desconhecido com orcamento bloqueia. '
  'Modo local nao reserva e nao consome cota.';

create or replace function public.resolve_ai_provider_reservation_server(
  p_reservation_id uuid,
  p_actor_id uuid,
  p_outcome text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rows integer;
begin
  if p_outcome is null or p_outcome not in ('concluida', 'liberada') then
    raise exception 'Desfecho de reserva invalido: %.', p_outcome;
  end if;
  update public.ai_provider_reservations
     set status = p_outcome, resolved_at = now()
   where id = p_reservation_id
     and actor_id = p_actor_id
     and status = 'reservada';
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end;
$$;

revoke execute on function public.resolve_ai_provider_reservation_server(
  uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.resolve_ai_provider_reservation_server(
  uuid, uuid, text) to service_role;

comment on function public.resolve_ai_provider_reservation_server(
  uuid, uuid, text) is
  'Fecha a reserva de provedor (0050): concluida apos gravar o uso '
  'real, liberada apos falha sem uso gravado. So service_role.';

create or replace function public.cali_limits_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_snapshot jsonb;
begin
  if auth.uid() is null
     or not public.has_permission('ai.use') then
    raise exception 'Limites do CalangoGPT so para quem tem ai.use.';
  end if;
  v_snapshot := public.cali_limits_snapshot(auth.uid());
  -- Sem teto mensal, gasto global nao e exibido: o agregado do mes
  -- so aparece quando existe orcamento para acompanhar.
  if jsonb_typeof(v_snapshot -> 'monthly_budget_usd') = 'null' then
    v_snapshot := v_snapshot || jsonb_build_object(
      'budget_spent_known_usd', null,
      'budget_unknown_count', null);
  end if;
  return v_snapshot;
end;
$$;

revoke execute on function public.cali_limits_status()
  from public, anon;
grant execute on function public.cali_limits_status()
  to authenticated;

comment on function public.cali_limits_status() is
  'Limites do CalangoGPT em agregados (0050): teto e usos de '
  'provedor da propria pessoa hoje, teto mensal e soma global '
  'conhecida do mes. Nenhum registro de outra pessoa sai daqui.';

-- Rollback: dropar as tres funcoes e a tabela de reservas. O codigo
-- da OR4 sem a 0050 bloqueia o provedor declarando a falta e mantem
-- o modo local; voltar o codigo junto se o rollback for definitivo.

-- 0051_planos_patrocinio.sql (anexada a baseline)
-- Calangoverso: 0051, planos de patrocínio Bronze, Prata, Ouro e
-- Diamante vinculados às empresas na aba Patrocínios da Gestão.
--
-- Catálogo fixo de quatro planos, editável por quem gerencia
-- patrocínios: nível de contribuição esperado em texto qualitativo,
-- cor de identidade, ordem e contrapartidas do plano. Nenhum valor
-- é inventado: descrição e contrapartidas nascem vazias, declaradas
-- na tela para a equipe preencher. O valor esperado em dinheiro,
-- quando a equipe definir, mora em tabela restrita com a mesma
-- leitura do valor financeiro da 0046, nunca na linha pública do
-- plano.
--
-- Empresa ganha plan_id e histórico de troca de plano por gatilho.
-- As contrapartidas ativas do plano aderido viram checklist da
-- empresa por gatilho, com título em retrato: marcar entregue ou
-- pendente não apaga contrapartida própria já registrada nas
-- contribuições, e trocar de plano soma as contrapartidas novas sem
-- apagar as já herdadas nem o estado delas.
--
-- Valor financeiro continua fonte única no Financeiro (0046): plano
-- não projeta lançamento nem expõe valor para quem não tem acesso.
-- Escrita cercada pela H3 na área patrocinio.
--
-- Aditiva e idempotente. SCHEMA_MIGRATION continua 0050 até Marcelo
-- aplicar e confirmar.

-- ---------------------------------------------------------------------------
-- 1. Catálogo de planos, valor esperado restrito e contrapartidas
-- ---------------------------------------------------------------------------
create table if not exists public.sponsorship_plans (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug in (
    'bronze', 'prata', 'ouro', 'diamante')),
  name text not null,
  sort_order integer not null,
  color text not null check (color ~ '^#[0-9A-Fa-f]{6}$'),
  contribution_description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sponsorship_plan_amounts (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null unique
    references public.sponsorship_plans (id) on delete cascade,
  expected_amount numeric not null check (expected_amount >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sponsorship_plan_counterparties (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null
    references public.sponsorship_plans (id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  description text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists sponsorship_plan_counterparties_title_uidx
  on public.sponsorship_plan_counterparties (plan_id, lower(trim(title)));
create index if not exists sponsorship_plan_counterparties_plan_idx
  on public.sponsorship_plan_counterparties (plan_id, sort_order);

-- Quatro planos sem valor nem contrapartida inventados: a equipe
-- preenche nível esperado e contrapartidas na aba.
insert into public.sponsorship_plans (slug, name, sort_order, color)
values
  ('bronze', 'Bronze', 1, '#CD7F32'),
  ('prata', 'Prata', 2, '#9CA3AF'),
  ('ouro', 'Ouro', 3, '#D4AF37'),
  ('diamante', 'Diamante', 4, '#38BDF8')
on conflict (slug) do nothing;

comment on table public.sponsorship_plans is
  'Planos de patrocinio Bronze, Prata, Ouro e Diamante (0051). '
  'Catalogo editavel por quem gerencia patrocinios; nivel esperado '
  'em texto qualitativo, sem valor na linha publica.';
comment on table public.sponsorship_plan_amounts is
  'Valor esperado do plano (0051), com a leitura restrita do valor '
  'financeiro. Plano nao projeta lancamento no Financeiro.';
comment on table public.sponsorship_plan_counterparties is
  'Contrapartidas do plano (0051), herdadas como checklist da '
  'empresa vinculada sem apagar contrapartida propria.';

-- ---------------------------------------------------------------------------
-- 2. Vínculo da empresa, histórico e checklist herdado
-- ---------------------------------------------------------------------------
alter table public.sponsors
  add column if not exists plan_id uuid
    references public.sponsorship_plans (id) on delete set null;

create index if not exists sponsors_plan_idx
  on public.sponsors (plan_id, status, name);

create table if not exists public.sponsor_plan_history (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid not null
    references public.sponsors (id) on delete cascade,
  from_plan_id uuid
    references public.sponsorship_plans (id) on delete set null,
  to_plan_id uuid
    references public.sponsorship_plans (id) on delete set null,
  note text,
  changed_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists sponsor_plan_history_sponsor_idx
  on public.sponsor_plan_history (sponsor_id, created_at desc);

create table if not exists public.sponsor_plan_counterparties (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid not null
    references public.sponsors (id) on delete cascade,
  plan_counterparty_id uuid
    references public.sponsorship_plan_counterparties (id)
    on delete set null,
  title text not null check (length(trim(title)) > 0),
  status text not null default 'pendente' check (status in (
    'pendente', 'entregue', 'nao_aplica')),
  due_at date,
  delivered_at date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists sponsor_plan_counterparties_link_uidx
  on public.sponsor_plan_counterparties (sponsor_id, plan_counterparty_id)
  where plan_counterparty_id is not null;
create index if not exists sponsor_plan_counterparties_sponsor_idx
  on public.sponsor_plan_counterparties (sponsor_id, status);

comment on table public.sponsor_plan_history is
  'Historico de troca de plano do patrocinador (0051), gravado pelo '
  'banco a cada vinculo ou troca.';
comment on table public.sponsor_plan_counterparties is
  'Checklist de contrapartidas herdadas do plano (0051), com titulo '
  'em retrato. Contrapartida propria das contribuicoes nao e tocada.';

-- Herda as contrapartidas ativas do plano para uma empresa, sem
-- duplicar nem apagar linha ou estado já existente.
create or replace function public.inherit_sponsor_plan_counterparties(
  p_sponsor_id uuid,
  p_plan_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_sponsor_id is null or p_plan_id is null then
    return;
  end if;
  insert into public.sponsor_plan_counterparties (
    sponsor_id, plan_counterparty_id, title)
  select p_sponsor_id, pc.id, pc.title
    from public.sponsorship_plan_counterparties pc
   where pc.plan_id = p_plan_id
     and pc.is_active
  on conflict (sponsor_id, plan_counterparty_id)
    where plan_counterparty_id is not null
  do nothing;
end;
$$;

revoke execute on function public.inherit_sponsor_plan_counterparties(
  uuid, uuid) from public, anon, authenticated;

create or replace function public.record_sponsor_plan_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.plan_id is not null then
      insert into public.sponsor_plan_history (
        sponsor_id, from_plan_id, to_plan_id, changed_by)
      values (new.id, null, new.plan_id, auth.uid());
      perform public.inherit_sponsor_plan_counterparties(
        new.id, new.plan_id);
    end if;
  elsif new.plan_id is distinct from old.plan_id then
    insert into public.sponsor_plan_history (
      sponsor_id, from_plan_id, to_plan_id, changed_by)
    values (new.id, old.plan_id, new.plan_id, auth.uid());
    perform public.inherit_sponsor_plan_counterparties(
      new.id, new.plan_id);
  end if;
  return new;
end;
$$;

drop trigger if exists record_sponsor_plan_change on public.sponsors;
create trigger record_sponsor_plan_change
  after insert or update of plan_id on public.sponsors
  for each row execute function public.record_sponsor_plan_change();

-- Contrapartida nova ou reativada no plano entra no checklist de
-- quem já aderiu; título editado atualiza o retrato sem mexer no
-- estado. Desativar ou excluir não apaga checklist já herdado.
create or replace function public.sync_plan_counterparty_checklist()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
begin
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.is_active
      and (not old.is_active or new.plan_id is distinct from old.plan_id)) then
    for r in
      select id from public.sponsors where plan_id = new.plan_id
    loop
      perform public.inherit_sponsor_plan_counterparties(r.id, new.plan_id);
    end loop;
  end if;
  if tg_op = 'UPDATE' and new.title is distinct from old.title then
    update public.sponsor_plan_counterparties
       set title = new.title
     where plan_counterparty_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists sync_plan_counterparty_checklist
  on public.sponsorship_plan_counterparties;
create trigger sync_plan_counterparty_checklist
  after insert or update on public.sponsorship_plan_counterparties
  for each row execute function public.sync_plan_counterparty_checklist();

drop trigger if exists sponsorship_plans_touch_updated_at
  on public.sponsorship_plans;
create trigger sponsorship_plans_touch_updated_at
  before update on public.sponsorship_plans
  for each row execute function public.touch_updated_at();

drop trigger if exists sponsorship_plan_amounts_touch_updated_at
  on public.sponsorship_plan_amounts;
create trigger sponsorship_plan_amounts_touch_updated_at
  before update on public.sponsorship_plan_amounts
  for each row execute function public.touch_updated_at();

drop trigger if exists sponsorship_plan_counterparties_touch_updated_at
  on public.sponsorship_plan_counterparties;
create trigger sponsorship_plan_counterparties_touch_updated_at
  before update on public.sponsorship_plan_counterparties
  for each row execute function public.touch_updated_at();

drop trigger if exists sponsor_plan_counterparties_touch_updated_at
  on public.sponsor_plan_counterparties;
create trigger sponsor_plan_counterparties_touch_updated_at
  before update on public.sponsor_plan_counterparties
  for each row execute function public.touch_updated_at();

-- Cerca H3: plano, contrapartida do plano e checklist são área
-- patrocinio. Valor esperado e histórico nascem da RPC ou do
-- gatilho da ação principal já cercada.
drop trigger if exists scope_fence_sponsorship_plans
  on public.sponsorship_plans;
create trigger scope_fence_sponsorship_plans
  before insert or update or delete on public.sponsorship_plans
  for each row execute function public.scope_fence_trigger('patrocinio');

drop trigger if exists scope_fence_sponsorship_plan_counterparties
  on public.sponsorship_plan_counterparties;
create trigger scope_fence_sponsorship_plan_counterparties
  before insert or update or delete
  on public.sponsorship_plan_counterparties
  for each row execute function public.scope_fence_trigger('patrocinio');

drop trigger if exists scope_fence_sponsor_plan_counterparties
  on public.sponsor_plan_counterparties;
create trigger scope_fence_sponsor_plan_counterparties
  before insert or update or delete on public.sponsor_plan_counterparties
  for each row execute function public.scope_fence_trigger('patrocinio');

-- ---------------------------------------------------------------------------
-- 3. RPC de edição do plano: catálogo e valor restrito numa transação
-- ---------------------------------------------------------------------------
create or replace function public.save_sponsorship_plan(
  p_plan_id uuid,
  p_name text,
  p_color text,
  p_contribution_description text,
  p_expected_amount numeric,
  p_counterparties text[],
  p_clear_expected boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title text;
  v_order integer := 0;
begin
  if auth.uid() is null
     or not (
       public.has_permission('sponsors.manage')
       or public.actor_in_nucleo('patrocinios-parcerias')) then
    raise exception
      'Sem permissão para gerenciar planos de patrocínio.';
  end if;
  if not exists (
    select 1 from public.sponsorship_plans where id = p_plan_id) then
    raise exception 'Plano de patrocínio não encontrado.';
  end if;
  if p_color is null or p_color !~ '^#[0-9A-Fa-f]{6}$' then
    raise exception 'Informe a cor do plano em hexadecimal.';
  end if;
  if p_expected_amount is not null and p_expected_amount < 0 then
    raise exception 'O valor esperado do plano não pode ser negativo.';
  end if;

  update public.sponsorship_plans
     set name = coalesce(nullif(trim(p_name), ''), name),
         color = p_color,
         contribution_description =
           nullif(trim(p_contribution_description), '')
   where id = p_plan_id;

  -- Nulo sem p_clear_expected mantem o valor: quem edita o plano sem
  -- acesso ao Financeiro nao apaga o que nao pode ver.
  if p_expected_amount is null and p_clear_expected then
    delete from public.sponsorship_plan_amounts
     where plan_id = p_plan_id;
  elsif p_expected_amount is not null then
    insert into public.sponsorship_plan_amounts (
      plan_id, expected_amount)
    values (p_plan_id, p_expected_amount)
    on conflict (plan_id)
    do update set expected_amount = excluded.expected_amount;
  end if;

  -- Contrapartidas do plano: a lista enviada é a vigente. Título que
  -- saiu desativa em vez de apagar, preservando checklist herdado;
  -- título novo entra e o gatilho herda para quem já aderiu.
  update public.sponsorship_plan_counterparties pc
     set is_active = false
   where pc.plan_id = p_plan_id
     and pc.is_active
     and not exists (
       select 1 from unnest(coalesce(p_counterparties, '{}')) as t(title)
        where lower(trim(t.title)) = lower(trim(pc.title)));
  foreach v_title in array coalesce(p_counterparties, '{}')
  loop
    v_title := trim(v_title);
    if v_title = '' then
      continue;
    end if;
    v_order := v_order + 1;
    insert into public.sponsorship_plan_counterparties (
      plan_id, title, sort_order, is_active)
    values (p_plan_id, v_title, v_order, true)
    on conflict (plan_id, lower(trim(title)))
    do update set is_active = true,
                  sort_order = excluded.sort_order;
  end loop;
  return p_plan_id;
end;
$$;

revoke execute on function public.save_sponsorship_plan(
  uuid, text, text, text, numeric, text[], boolean) from public, anon;
grant execute on function public.save_sponsorship_plan(
  uuid, text, text, text, numeric, text[], boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. RLS e grants
-- ---------------------------------------------------------------------------
alter table public.sponsorship_plans enable row level security;
alter table public.sponsorship_plan_amounts enable row level security;
alter table public.sponsorship_plan_counterparties
  enable row level security;
alter table public.sponsor_plan_history enable row level security;
alter table public.sponsor_plan_counterparties enable row level security;

-- Leitura da equipe: plano, contrapartidas do plano, vínculo,
-- histórico e checklist. Valor esperado segue restrito.
drop policy if exists sponsorship_plans_select
  on public.sponsorship_plans;
create policy sponsorship_plans_select on public.sponsorship_plans
  for select to authenticated
  using (
    public.has_permission('dashboard.view')
    or public.actor_in_nucleo('patrocinios-parcerias'));
-- Escrita só pela RPC, que grava valor restrito na mesma transação.

drop policy if exists sponsorship_plan_amounts_select
  on public.sponsorship_plan_amounts;
create policy sponsorship_plan_amounts_select
  on public.sponsorship_plan_amounts
  for select to authenticated
  using (
    public.has_permission('finance.view')
    or public.has_permission('sponsors.manage')
    or public.actor_in_nucleo('patrocinios-parcerias'));
-- Valor esperado só muda pela RPC do plano.

drop policy if exists sponsorship_plan_counterparties_select
  on public.sponsorship_plan_counterparties;
create policy sponsorship_plan_counterparties_select
  on public.sponsorship_plan_counterparties
  for select to authenticated
  using (
    public.has_permission('dashboard.view')
    or public.actor_in_nucleo('patrocinios-parcerias'));
-- Escrita só pela RPC do plano.

drop policy if exists sponsor_plan_history_select
  on public.sponsor_plan_history;
create policy sponsor_plan_history_select
  on public.sponsor_plan_history
  for select to authenticated
  using (
    public.has_permission('dashboard.view')
    or public.actor_in_nucleo('patrocinios-parcerias'));
-- Histórico nasce só do gatilho de troca de plano.

drop policy if exists sponsor_plan_counterparties_select
  on public.sponsor_plan_counterparties;
create policy sponsor_plan_counterparties_select
  on public.sponsor_plan_counterparties
  for select to authenticated
  using (
    public.has_permission('dashboard.view')
    or public.actor_in_nucleo('patrocinios-parcerias'));
drop policy if exists sponsor_plan_counterparties_insert
  on public.sponsor_plan_counterparties;
create policy sponsor_plan_counterparties_insert
  on public.sponsor_plan_counterparties
  for insert to authenticated
  with check (
    public.has_permission('sponsors.manage')
    or public.actor_in_nucleo('patrocinios-parcerias'));
drop policy if exists sponsor_plan_counterparties_update
  on public.sponsor_plan_counterparties;
create policy sponsor_plan_counterparties_update
  on public.sponsor_plan_counterparties
  for update to authenticated
  using (
    public.has_permission('sponsors.manage')
    or public.actor_in_nucleo('patrocinios-parcerias'))
  with check (
    public.has_permission('sponsors.manage')
    or public.actor_in_nucleo('patrocinios-parcerias'));
drop policy if exists sponsor_plan_counterparties_delete
  on public.sponsor_plan_counterparties;
create policy sponsor_plan_counterparties_delete
  on public.sponsor_plan_counterparties
  for delete to authenticated
  using (
    public.has_permission('sponsors.manage')
    or public.actor_in_nucleo('patrocinios-parcerias'));

revoke all on public.sponsorship_plans from anon;
revoke all on public.sponsorship_plan_amounts from anon;
revoke all on public.sponsorship_plan_counterparties from anon;
revoke all on public.sponsor_plan_history from anon;
revoke all on public.sponsor_plan_counterparties from anon;
grant select on public.sponsorship_plans to authenticated;
revoke insert, update, delete
  on public.sponsorship_plans from authenticated;
grant select on public.sponsorship_plan_amounts to authenticated;
revoke insert, update, delete
  on public.sponsorship_plan_amounts from authenticated;
grant select on public.sponsorship_plan_counterparties to authenticated;
revoke insert, update, delete
  on public.sponsorship_plan_counterparties from authenticated;
grant select on public.sponsor_plan_history to authenticated;
revoke insert, update, delete
  on public.sponsor_plan_history from authenticated;
grant select, insert, update, delete
  on public.sponsor_plan_counterparties to authenticated;
grant all on public.sponsorship_plans to service_role;
grant all on public.sponsorship_plan_amounts to service_role;
grant all on public.sponsorship_plan_counterparties to service_role;
grant all on public.sponsor_plan_history to service_role;
grant all on public.sponsor_plan_counterparties to service_role;

-- Rollback: remover plan_id de sponsors apaga o vínculo, não as
-- empresas nem a verba. Checklist e histórico caem com as tabelas
-- novas; contrapartida própria das contribuições fica intacta.

-- 0052_temporadas_entidade_oficial.sql (anexada a baseline)
-- Calangoverso: 0052, temporadas como entidade oficial (T2 e T3).
--
-- A tabela seasons ganha período civil (starts_at e ends_at, podendo
-- cruzar o ano), arquivamento, autoria e updated_at. Status e
-- temporada atual são derivados do período na data civil de
-- America/Bahia (lib/seasons.ts): planejada, atual, encerrada,
-- arquivada ou sem período. A flag is_current vira legado e só
-- segura a leitura enquanto a temporada marcada ainda não tem
-- período preenchido, declarada na tela como atual legada.
--
-- Nada é apagado nem movido aqui: período nasce vazio declarado e o
-- preenchimento é guiado na Administração, com o ano civil inteiro
-- como ponto de partida editável. Duplicada antiga continua existindo
-- até a fusão guiada decidir, com prévia humana.
--
-- Unicidade de nome normalizado e período sem sobreposição valem
-- entre não arquivadas e são impostas por gatilho, não por índice
-- único: índice único derrubaria esta migration se já houver
-- duplicada cadastrada, e a correção dessa duplicada é decisão
-- humana na fila de fusão, nunca automática. O gatilho barra criar
-- duplicidade nova e editar para duplicar, inclusive via API direta.
--
-- Escrita só pelas RPCs save_season e merge_seasons, com permissão
-- do comando (members.approve) ou do selo técnico (admin.access),
-- a mesma regra de antes, e auditoria em audit_logs. Insert, update
-- e delete diretos são revogados: caminho sem validação não existe
-- mais. set_current_season fica como legado inerte para cliente
-- antigo não quebrar, sem efeito sobre a atual derivada.
--
-- Aditiva e idempotente. SCHEMA_MIGRATION continua 0051 até Marcelo
-- aplicar e confirmar.

-- ---------------------------------------------------------------------------
-- 1. Período, arquivamento e autoria
-- ---------------------------------------------------------------------------
alter table public.seasons
  add column if not exists starts_at date,
  add column if not exists ends_at date,
  add column if not exists archived_at timestamptz,
  add column if not exists created_by uuid
    references public.profiles (id) on delete set null,
  add column if not exists updated_at timestamptz not null default now();

create index if not exists seasons_period_idx
  on public.seasons (starts_at, ends_at)
  where archived_at is null;

comment on table public.seasons is
  'Temporadas oficiais da equipe (0052). Periodo civil podendo cruzar '
  'o ano; status e atual derivados do periodo em America/Bahia. '
  'is_current e legado que so segura temporada sem periodo.';
comment on column public.seasons.starts_at is
  'Inicio civil do periodo da temporada (0052). Nulo e periodo '
  'pendente de preenchimento guiado, nunca periodo inventado.';
comment on column public.seasons.archived_at is
  'Arquivamento da temporada (0052). Arquivada sai dos cadastros '
  'novos e permanece no historico; temporada com vinculo nao exclui.';

-- Checks novos como NOT VALID: linha antiga fora da regra não
-- derruba a migration, mas escrita nova já nasce barrada. A fila da
-- Administração mostra o que corrigir.
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'seasons_name_not_blank'
       and conrelid = 'public.seasons'::regclass
  ) then
    alter table public.seasons
      add constraint seasons_name_not_blank
      check (length(trim(name)) > 0) not valid;
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'seasons_year_range'
       and conrelid = 'public.seasons'::regclass
  ) then
    alter table public.seasons
      add constraint seasons_year_range
      check (year between 2000 and 2100) not valid;
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'seasons_period_complete'
       and conrelid = 'public.seasons'::regclass
  ) then
    alter table public.seasons
      add constraint seasons_period_complete
      check ((starts_at is null) = (ends_at is null)) not valid;
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'seasons_period_order'
       and conrelid = 'public.seasons'::regclass
  ) then
    alter table public.seasons
      add constraint seasons_period_order
      check (starts_at is null or starts_at <= ends_at) not valid;
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'seasons_year_in_period'
       and conrelid = 'public.seasons'::regclass
  ) then
    alter table public.seasons
      add constraint seasons_year_in_period
      check (starts_at is null
        or (year >= extract(year from starts_at)::int
            and year <= extract(year from ends_at)::int)) not valid;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Unicidade e não sobreposição por gatilho, com auditoria
-- ---------------------------------------------------------------------------
create or replace function public.guard_season_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_duplicate public.seasons%rowtype;
  v_overlap public.seasons%rowtype;
begin
  new.name := regexp_replace(trim(new.name), '\s+', ' ', 'g');
  if length(new.name) = 0 then
    raise exception 'Dê um nome à temporada.';
  end if;
  if new.year < 2000 or new.year > 2100 then
    raise exception 'Informe um ano válido, por exemplo 2025.';
  end if;
  if (new.starts_at is null) <> (new.ends_at is null) then
    raise exception 'Informe início e fim do período, ou deixe os dois vazios para preencher depois.';
  end if;
  if new.starts_at is not null and new.starts_at > new.ends_at then
    raise exception 'O início do período não pode ser depois do fim.';
  end if;
  if new.starts_at is not null
     and (new.year < extract(year from new.starts_at)::int
          or new.year > extract(year from new.ends_at)::int) then
    raise exception 'O ano de referência (%) precisa estar dentro do período (% a %).',
      new.year,
      extract(year from new.starts_at)::int,
      extract(year from new.ends_at)::int;
  end if;

  -- Arquivada não disputa nome nem período: é assim que a fusão
  -- resolve a duplicada sem apagar histórico.
  if new.archived_at is null then
    select * into v_duplicate
      from public.seasons s
     where s.id <> new.id
       and s.archived_at is null
       and lower(regexp_replace(trim(s.name), '\s+', ' ', 'g'))
           = lower(new.name)
     limit 1;
    if found and (tg_op = 'INSERT'
        or lower(regexp_replace(trim(old.name), '\s+', ' ', 'g'))
           <> lower(new.name)
        or old.archived_at is not null) then
      raise exception 'Já existe a temporada "%" (%). Selecione ela na lista ou funda as duplicadas na Administração.',
        v_duplicate.name, v_duplicate.year;
    end if;

    if new.starts_at is not null then
      select * into v_overlap
        from public.seasons s
       where s.id <> new.id
         and s.archived_at is null
         and s.starts_at is not null
         and s.starts_at <= new.ends_at
         and new.starts_at <= s.ends_at
       limit 1;
      if found and (tg_op = 'INSERT'
          or old.starts_at is distinct from new.starts_at
          or old.ends_at is distinct from new.ends_at
          or old.archived_at is not null) then
        raise exception 'O período sobrepõe a temporada "%" (% a %). Ajuste as datas ou arquive a outra antes.',
          v_overlap.name, v_overlap.starts_at, v_overlap.ends_at;
      end if;
    end if;
  end if;

  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, auth.uid());
  end if;
  new.updated_at := now();
  return new;
end;
$$;

revoke execute on function public.guard_season_write()
  from public, anon, authenticated;

drop trigger if exists guard_season_write on public.seasons;
create trigger guard_season_write
  before insert or update on public.seasons
  for each row execute function public.guard_season_write();

create or replace function public.audit_season_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (
    auth.uid(),
    'seasons',
    new.id::text,
    case
      when tg_op = 'INSERT' then 'criacao'
      when old.archived_at is null and new.archived_at is not null
        then 'arquivamento'
      when old.archived_at is not null and new.archived_at is null
        then 'desarquivamento'
      else 'alteracao'
    end,
    jsonb_build_object(
      'name', new.name,
      'year', new.year,
      'starts_at', new.starts_at,
      'ends_at', new.ends_at,
      'archived_at', new.archived_at,
      'previous', case when tg_op = 'UPDATE' then jsonb_build_object(
        'name', old.name,
        'year', old.year,
        'starts_at', old.starts_at,
        'ends_at', old.ends_at,
        'archived_at', old.archived_at)
      else null end
    )
  );
  return new;
end;
$$;

revoke execute on function public.audit_season_write()
  from public, anon, authenticated;

drop trigger if exists audit_season_write on public.seasons;
create trigger audit_season_write
  after insert or update on public.seasons
  for each row execute function public.audit_season_write();

-- ---------------------------------------------------------------------------
-- 3. Escrita só por RPC, mesma permissão de antes
-- ---------------------------------------------------------------------------
drop policy if exists seasons_insert on public.seasons;
drop policy if exists seasons_update on public.seasons;
drop policy if exists seasons_delete on public.seasons;
revoke insert, update, delete on public.seasons from authenticated, anon;

create or replace function public.can_manage_seasons()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
    and (public.has_permission('members.approve')
         or public.has_permission('admin.access'));
$$;

revoke execute on function public.can_manage_seasons()
  from public, anon;
grant execute on function public.can_manage_seasons() to authenticated;

comment on function public.can_manage_seasons() is
  'Quem cria, edita, arquiva e funde temporadas (0052): comando '
  '(members.approve, Capitania e Vice) ou selo tecnico '
  '(admin.access). Uma regra so em tela, RPC e documentacao.';

create or replace function public.save_season(
  p_id uuid,
  p_name text,
  p_year integer,
  p_starts_at date,
  p_ends_at date,
  p_archived boolean default false
)
returns public.seasons
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.seasons%rowtype;
begin
  if not public.can_manage_seasons() then
    raise exception 'Sem permissão para gerenciar temporadas. Temporadas são do comando e do selo técnico.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:temporadas'));
  if p_id is null then
    insert into public.seasons (
      name, year, is_current, starts_at, ends_at, archived_at, created_by)
    values (
      p_name, p_year, false, p_starts_at, p_ends_at,
      case when p_archived then now() else null end, auth.uid())
    returning * into v_row;
  else
    update public.seasons
       set name = p_name,
           year = p_year,
           starts_at = p_starts_at,
           ends_at = p_ends_at,
           archived_at = case
             when p_archived then coalesce(archived_at, now())
             else null
           end
     where id = p_id
    returning * into v_row;
    if not found then
      raise exception 'Temporada não encontrada.';
    end if;
  end if;
  return v_row;
end;
$$;

revoke execute on function public.save_season(
  uuid, text, integer, date, date, boolean) from public, anon;
grant execute on function public.save_season(
  uuid, text, integer, date, date, boolean) to authenticated;

comment on function public.save_season(
  uuid, text, integer, date, date, boolean) is
  'Cria ou edita temporada (0052) com a validacao unica de nome, '
  'ano e periodo. Arquivar e desarquivar passam por aqui, com '
  'auditoria por gatilho.';

-- Fusão guiada de duplicadas: move vínculos para a que fica e
-- arquiva a outra, na mesma transação, com contagens no log.
-- Nada é excluído e nenhum vínculo cai em set null silencioso.
create or replace function public.merge_seasons(
  p_keep_id uuid,
  p_merge_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_keep public.seasons%rowtype;
  v_merge public.seasons%rowtype;
  v_prototypes integer := 0;
  v_members integer := 0;
  v_budgets integer := 0;
begin
  if not public.can_manage_seasons() then
    raise exception 'Sem permissão para gerenciar temporadas. Temporadas são do comando e do selo técnico.';
  end if;
  if p_keep_id is null or p_merge_id is null or p_keep_id = p_merge_id then
    raise exception 'Escolha duas temporadas diferentes para fundir.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:temporadas'));
  select * into v_keep from public.seasons where id = p_keep_id for update;
  if not found then
    raise exception 'Temporada que fica não encontrada.';
  end if;
  select * into v_merge from public.seasons where id = p_merge_id for update;
  if not found then
    raise exception 'Temporada a fundir não encontrada.';
  end if;
  if v_keep.archived_at is not null then
    raise exception 'A temporada que fica está arquivada. Desarquive antes de fundir.';
  end if;

  update public.prototypes set season_id = p_keep_id
   where season_id = p_merge_id;
  get diagnostics v_prototypes = row_count;
  update public.profiles set entry_season_id = p_keep_id
   where entry_season_id = p_merge_id;
  get diagnostics v_members = row_count;
  update public.budgets set season_id = p_keep_id
   where season_id = p_merge_id;
  get diagnostics v_budgets = row_count;

  update public.seasons
     set archived_at = coalesce(archived_at, now()),
         is_current = false
   where id = p_merge_id;

  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (
    auth.uid(), 'seasons', p_merge_id::text, 'fusao',
    jsonb_build_object(
      'kept_id', p_keep_id,
      'kept_name', v_keep.name,
      'merged_name', v_merge.name,
      'prototypes_moved', v_prototypes,
      'members_moved', v_members,
      'budgets_moved', v_budgets));

  return jsonb_build_object(
    'kept_id', p_keep_id,
    'merged_id', p_merge_id,
    'prototypes_moved', v_prototypes,
    'members_moved', v_members,
    'budgets_moved', v_budgets);
end;
$$;

revoke execute on function public.merge_seasons(uuid, uuid)
  from public, anon;
grant execute on function public.merge_seasons(uuid, uuid)
  to authenticated;

comment on function public.merge_seasons(uuid, uuid) is
  'Fusao guiada de temporadas duplicadas (0052): move prototipos, '
  'ingressos e orcamentos para a que fica e arquiva a outra, com '
  'contagens auditadas. Nada e excluido.';

-- Legado inerte: cliente antigo que ainda chama set_current_season
-- não quebra, mas a flag não decide mais a atual quando há período.
-- A função continua existindo com a mesma assinatura e permissão.
comment on function public.set_current_season(uuid) is
  'Legado (0052): a atual e derivada do periodo em America/Bahia. '
  'A flag is_current so segura temporada ainda sem periodo, '
  'declarada como atual legada na tela.';

-- 0053_arrecadacao_financeiro.sql (anexada a baseline)
-- Calangoverso: 0053, arrecadação como tipo de lançamento.
--
-- Aditiva e idempotente. Aplicar depois da 0052, antes do deploy do
-- código que oferece o tipo. Não apaga dado, não cria permissão
-- nova, não muda a matriz e não enfraquece RLS: lançamento
-- individual continua só para Capitania, Vice-capitania e liderança
-- do núcleo Financeiro, e finance_dashboard continua devolvendo só
-- números para a equipe.
-- SCHEMA_MIGRATION continua 0052 ate Marcelo aplicar e confirmar.
--
-- Regra: receita e outra entrada, arrecadação e captacao da equipe
-- e alimenta sozinha a meta mensal de arrecadação, despesa e
-- saída. Patrocínio não vira tipo novo: a verba continua nascendo
-- na Gestão e projetando como receita ligada (0046). Arrecadação
-- não aceita vínculo de compra, patrocinador ou contribuição, nem
-- categoria Patrocínio, para não duplicar a fonte única.

-- ---------------------------------------------------------------------------
-- 1. Tipo novo na constraint, com a distinção imposta no banco
-- ---------------------------------------------------------------------------

alter table public.financial_transactions
  drop constraint if exists financial_transactions_type_check;
alter table public.financial_transactions
  add constraint financial_transactions_type_check
  check (type in ('receita', 'arrecadacao', 'despesa'));

alter table public.financial_transactions
  drop constraint if exists
    financial_transactions_arrecadacao_sem_vinculo_check;
alter table public.financial_transactions
  add constraint
    financial_transactions_arrecadacao_sem_vinculo_check
  check (
    type <> 'arrecadacao'
    or (
      purchase_request_id is null
      and sponsor_id is null
      and sponsorship_contribution_id is null
      and lower(translate(
        category, 'áàâãéêíóôõúçÁÀÂÃÉÊÍÓÔÕÚÇ',
        'aaaaeeioooucAAAAEEIOOOUC')) <> 'patrocinio'
    )
  );

comment on column public.financial_transactions.type is
  'Tipo do lancamento (0053): receita e outra entrada, arrecadacao '
  'e captacao da equipe e alimenta a meta mensal de arrecadacao, '
  'despesa e saida. Verba de patrocinio projeta como receita ligada '
  'a contribuicao da Gestao (0046), nunca como arrecadacao.';

comment on table public.finance_goals is
  'Meta de arrecadacao do mes (0047, regra da 0053: so arrecadacao '
  'realizada alimenta). Tabela so para acesso completo; o dashboard '
  'geral recebe meta e progresso pela RPC agregada.';
comment on table public.finance_goal_history is
  'Historico de troca da meta de arrecadacao (0047), so acesso '
  'completo.';

-- ---------------------------------------------------------------------------
-- 2. Meta com o nome da regra nova, mesma permissão e histórico
-- ---------------------------------------------------------------------------

create or replace function public.set_finance_goal(
  p_month date, p_amount numeric
)
returns public.finance_goals
language plpgsql
security definer
set search_path = public
as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_previous numeric;
  v_goal public.finance_goals%rowtype;
begin
  if auth.uid() is null
     or not public.finance_full_access(auth.uid()) then
    raise exception 'Meta de arrecadação só muda por Capitania, Vice-capitania ou liderança do núcleo Financeiro.';
  end if;
  if p_amount is null or p_amount < 0 then
    raise exception 'Meta de arrecadação precisa ser zero ou mais.';
  end if;
  select amount into v_previous
  from public.finance_goals where month = v_month;
  insert into public.finance_goals (month, amount, updated_by)
  values (v_month, p_amount, auth.uid())
  on conflict (month) do update
    set amount = excluded.amount,
        updated_by = excluded.updated_by,
        updated_at = now()
  returning * into v_goal;
  insert into public.finance_goal_history
    (month, previous_amount, amount, changed_by)
  values (v_month, v_previous, p_amount, auth.uid());
  return v_goal;
end;
$$;

revoke execute on function public.set_finance_goal(date, numeric)
  from public, anon;
grant execute on function public.set_finance_goal(date, numeric)
  to authenticated;

comment on function public.set_finance_goal(date, numeric) is
  'Define a meta de arrecadacao do mes (0047, regra da 0053): so '
  'acesso completo ao Financeiro, historico gravado na mesma '
  'transacao. Progresso so com arrecadacao realizada do mes.';

-- ---------------------------------------------------------------------------
-- 3. Dashboard agregado com arrecadação
-- ---------------------------------------------------------------------------
-- Mesma fonte única da 0049, com tres mudancas: saldo soma receita
-- e arrecadação realizadas e subtrai despesa; a meta do mes so
-- conta arrecadação realizada; totals separa receitas de
-- arrecadações, realizadas e previstas; e o agregado por
-- subsistema e ano ganha o recorte de arrecadação ao lado dos
-- gastos. O total por subsistema soma os meses uma vez so: a CTE
-- antiga somava depois do cross join dos 12 meses e devolvia o
-- total multiplicado por 12, com a participacao certa por
-- cancelamento. Nenhuma descrição, categoria, credor ou id sai
-- daqui.

create or replace function public.finance_dashboard(
  p_year integer default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'America/Bahia')::date;
  v_year integer := coalesce(
    p_year, extract(year from v_today)::integer);
  v_month date := date_trunc('month', v_today)::date;
  v_week_start date := date_trunc('week', v_today)::date;
  v_result jsonb;
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'Dashboard do Financeiro só para pessoa ativa da equipe.';
  end if;
  with tx as (
    select
      t.type, t.amount, t.status, t.subsystem_id,
      coalesce(
        (t.paid_at at time zone 'America/Bahia')::date,
        (t.due_at at time zone 'America/Bahia')::date,
        (t.created_at at time zone 'America/Bahia')::date
      ) as tx_date,
      (t.due_at at time zone 'America/Bahia')::date as due_date
    from public.financial_transactions t
  ),
  goal as (
    select amount from public.finance_goals where month = v_month
  ),
  captured as (
    select coalesce(sum(amount), 0) as total
    from tx
    where type = 'arrecadacao' and status = 'realizado'
      and date_trunc('month', tx_date)::date = v_month
  ),
  payables as (
    select * from tx where type = 'despesa' and status = 'previsto'
  ),
  spending_months as (
    select
      tx.subsystem_id,
      extract(month from tx.tx_date)::integer as month_number,
      sum(tx.amount) as total
    from tx
    where tx.type = 'despesa' and tx.status = 'realizado'
      and extract(year from tx.tx_date)::integer = v_year
    group by tx.subsystem_id, extract(month from tx.tx_date)
  ),
  spending as (
    select
      sm.subsystem_id,
      coalesce(s.name, 'Sem subsistema') as subsystem_name,
      (select coalesce(sum(sm2.total), 0) from spending_months sm2
        where sm2.subsystem_id is not distinct from sm.subsystem_id)
        as total,
      jsonb_agg(
        coalesce((
          select sum(sm2.total)
          from spending_months sm2
          where sm2.subsystem_id is not distinct from sm.subsystem_id
            and sm2.month_number <= months.month_number
        ), 0)
        order by months.month_number
      ) as cumulative_by_month
    from spending_months sm
    left join public.subsystems s on s.id = sm.subsystem_id
    cross join generate_series(1, 12) as months(month_number)
    group by sm.subsystem_id, s.name
  ),
  fundraising_months as (
    select
      tx.subsystem_id,
      extract(month from tx.tx_date)::integer as month_number,
      sum(tx.amount) as total
    from tx
    where tx.type = 'arrecadacao' and tx.status = 'realizado'
      and extract(year from tx.tx_date)::integer = v_year
    group by tx.subsystem_id, extract(month from tx.tx_date)
  ),
  fundraising as (
    select
      fm.subsystem_id,
      coalesce(s.name, 'Sem subsistema') as subsystem_name,
      (select coalesce(sum(fm2.total), 0) from fundraising_months fm2
        where fm2.subsystem_id is not distinct from fm.subsystem_id)
        as total,
      jsonb_agg(
        coalesce((
          select sum(fm2.total)
          from fundraising_months fm2
          where fm2.subsystem_id is not distinct from fm.subsystem_id
            and fm2.month_number <= months.month_number
        ), 0)
        order by months.month_number
      ) as cumulative_by_month
    from fundraising_months fm
    left join public.subsystems s on s.id = fm.subsystem_id
    cross join generate_series(1, 12) as months(month_number)
    group by fm.subsystem_id, s.name
  )
  select jsonb_build_object(
    'full_access', public.finance_full_access(auth.uid()),
    'year', v_year,
    'balance', coalesce((
      select sum(case
        when type in ('receita', 'arrecadacao') then amount
        else -amount end)
      from tx where status = 'realizado'
    ), 0),
    'goal', jsonb_build_object(
      'month', v_month,
      'amount', (select amount from goal),
      'captured', (select total from captured),
      'progress', case
        when (select amount from goal) > 0
          then least(
            (select total from captured) / (select amount from goal), 1)
        else null
      end
    ),
    'week_expenses', jsonb_build_object(
      'starts_at', v_week_start,
      'ends_at', v_week_start + 6,
      'total', coalesce((
        select sum(amount) from tx
        where type = 'despesa' and status = 'realizado'
          and tx_date between v_week_start and v_week_start + 6
      ), 0)
    ),
    'payables', jsonb_build_object(
      'total', coalesce((select sum(amount) from payables), 0),
      'count', (select count(*) from payables),
      'overdue_total', coalesce((
        select sum(amount) from payables where due_date < v_today
      ), 0),
      'overdue_count', (
        select count(*) from payables where due_date < v_today
      ),
      'next_30_total', coalesce((
        select sum(amount) from payables
        where due_date between v_today and v_today + 30
      ), 0),
      'next_30_count', (
        select count(*) from payables
        where due_date between v_today and v_today + 30
      ),
      'next_due_at', (
        select min(due_date) from payables where due_date >= v_today
      ),
      'next_due_total', coalesce((
        select sum(amount) from payables
        where due_date = (
          select min(due_date) from payables where due_date >= v_today
        )
      ), 0)
    ),
    'subsystem_spending', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'subsystem_id', subsystem_id,
          'subsystem_name', subsystem_name,
          'total', total,
          'share', case
            when (select sum(total) from spending) > 0
              then total / (select sum(total) from spending)
            else 0
          end,
          'cumulative_by_month', cumulative_by_month
        )
        order by total desc, subsystem_name
      )
      from spending
    ), '[]'::jsonb),
    'subsystem_spending_total',
      coalesce((select sum(total) from spending), 0),
    'subsystem_fundraising', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'subsystem_id', subsystem_id,
          'subsystem_name', subsystem_name,
          'total', total,
          'share', case
            when (select sum(total) from fundraising) > 0
              then total / (select sum(total) from fundraising)
            else 0
          end,
          'cumulative_by_month', cumulative_by_month
        )
        order by total desc, subsystem_name
      )
      from fundraising
    ), '[]'::jsonb),
    'subsystem_fundraising_total',
      coalesce((select sum(total) from fundraising), 0),
    'years', coalesce((
      select jsonb_agg(distinct extract(year from tx_date)::integer
        order by extract(year from tx_date)::integer desc)
      from tx
      where tx_date is not null
    ), '[]'::jsonb),
    'totals', jsonb_build_object(
      'receitas_realizadas', coalesce((
        select sum(amount) from tx
        where type = 'receita' and status = 'realizado'
      ), 0),
      'arrecadacoes_realizadas', coalesce((
        select sum(amount) from tx
        where type = 'arrecadacao' and status = 'realizado'
      ), 0),
      'despesas_realizadas', coalesce((
        select sum(amount) from tx
        where type = 'despesa' and status = 'realizado'
      ), 0),
      'previstos_count', (
        select count(*) from tx where status = 'previsto'
      ),
      'previstos_receitas', coalesce((
        select sum(amount) from tx
        where type = 'receita' and status = 'previsto'
      ), 0),
      'previstos_arrecadacoes', coalesce((
        select sum(amount) from tx
        where type = 'arrecadacao' and status = 'previsto'
      ), 0),
      'previstos_despesas', coalesce((
        select sum(amount) from tx
        where type = 'despesa' and status = 'previsto'
      ), 0),
      'previstos_net', coalesce((
        select sum(case
          when type in ('receita', 'arrecadacao') then amount
          else -amount end)
        from tx where status = 'previsto'
      ), 0),
      'lancamentos_count', (select count(*) from tx)
    )
  )
  into v_result;
  return v_result;
end;
$$;

revoke execute on function public.finance_dashboard(integer)
  from public, anon;
grant execute on function public.finance_dashboard(integer)
  to authenticated;

comment on function public.finance_dashboard(integer) is
  'Dashboard agregado do Financeiro (0047, ampliado na 0049 e na '
  '0053): saldo com receita e arrecadacao realizadas menos despesa, '
  'meta de arrecadacao do mes so com arrecadacao realizada, despesas '
  'da semana, contas a pagar agregadas sem credor, gastos e '
  'arrecadacao por subsistema acumulados no ano, anos com lancamento '
  'e totais separados por tipo somados no servidor. Fonte unica de '
  'Financeiro, Inicio, Relatorios e CalangoGPT. Nenhum lancamento '
  'individual sai daqui.';

-- Rollback: reaplicar a definicao de finance_dashboard da 0049 e de
-- set_finance_goal da 0047, dropar a constraint de distincao e
-- voltar a constraint de tipo para receita e despesa. Lancamento de
-- arrecadacao ja gravado precisa ser reclassificado antes, senao a
-- constraint antiga recusa. Nenhum dado e apagado aqui.

-- 0054_lembretes_individuais.sql (anexada a baseline)
-- Calangoverso: 0054 lembretes individuais.
--
-- Decisao de Marcelo (2026-12-26): a aba Lembretes e individual de
-- cada usuario. Cada pessoa so visualiza os proprios lembretes, e a
-- privacidade e imposta no servidor: nem Capitania, nem Vice, nem
-- Gerente, nem selo de administrador leem, editam ou excluem
-- lembrete alheio. calendar.manage deixa de moderar lembrete: a
-- permissao continua valendo para o Calendario, nao para esta aba.
--
-- Tratamento do existente, sem apagar dado:
--   dono = responsavel atual (assignee_id); sem responsavel, quem
--   criou (created_by). Quem criou para outra pessoa perde o acesso
--   na virada: o lembrete passa a ser so de quem devia cumprir.
--   Sem responsavel e sem criador, o lembrete fica arquivado
--   (archived_at preenchido), preservado no banco e visivel para
--   ninguem. Nada e apagado nem transferido em silencio.
--
-- Aditiva e idempotente. Sem permissao nova: a matriz segue 63 x 7.
-- SCHEMA_MIGRATION continua 0053 ate Marcelo rodar esta migration.
-- Ordem: rodar a 0054 antes de subir o codigo dos cards. Codigo
-- antigo depois da 0054 continua seguro: o gatilho forca dono,
-- responsavel e criador para quem grava, entao nem a tela velha
-- cria lembrete para outra pessoa nem le o alheio.

-- ---------------------------------------------------------------------
-- 1. Dono explicito e arquivamento do orfao
-- ---------------------------------------------------------------------

alter table public.reminders
  add column if not exists owner_id uuid
    references public.profiles (id) on delete set null;
alter table public.reminders
  add column if not exists archived_at timestamptz;

-- Backfill uma unica vez por linha ainda sem dono. Rodar de novo nao
-- muda nada: quem ja tem dono mantem, e orfao ja arquivado mantem a
-- data do arquivamento.
update public.reminders
   set owner_id = coalesce(assignee_id, created_by)
 where owner_id is null
   and coalesce(assignee_id, created_by) is not null;

update public.reminders
   set archived_at = coalesce(archived_at, now())
 where owner_id is null;

-- Responsavel passa a ser o dono, para leitura antiga e relatorio
-- nao apontarem outra pessoa. Criador historico fica como esta: ele
-- registra quem criou, nao concede leitura.
update public.reminders
   set assignee_id = owner_id
 where owner_id is not null
   and assignee_id is distinct from owner_id;

create index if not exists reminders_owner_due_idx
  on public.reminders (owner_id, due_at) where not is_done;

-- ---------------------------------------------------------------------
-- 2. Gatilho: dono nao se transfere nem se forja
-- ---------------------------------------------------------------------
-- Com sessao (auth.uid() presente), quem grava e o dono: insert forca
-- owner_id, assignee_id e created_by para a sessao, mesmo que a tela
-- mande outra pessoa. Update mantem dono e criador originais e
-- responsavel igual ao dono, entao editar nunca transfere.
-- Sem sessao (seed, service role, SQL manual de Marcelo), o valor
-- informado e respeitado e o dono cai para responsavel ou criador,
-- igual ao backfill. Orfao sem sessao nasce arquivado.

create or replace function public.reminders_owner_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.owner_id := auth.uid();
      new.assignee_id := auth.uid();
      new.created_by := auth.uid();
      new.archived_at := null;
    else
      new.owner_id := coalesce(new.owner_id, new.assignee_id,
                               new.created_by);
      new.assignee_id := coalesce(new.owner_id, new.assignee_id);
      if new.owner_id is null then
        new.archived_at := coalesce(new.archived_at, now());
      end if;
    end if;
    return new;
  end if;

  -- UPDATE: dono e criador sao imutaveis pela aplicacao. Linha orfa
  -- arquivada continua orfa: sem dono, a RLS nem entrega a linha
  -- para alguem tentar adotar.
  new.owner_id := old.owner_id;
  new.created_by := old.created_by;
  new.assignee_id := old.owner_id;
  if old.owner_id is null then
    new.archived_at := coalesce(old.archived_at, now());
  end if;
  return new;
end;
$$;

drop trigger if exists reminders_owner_guard on public.reminders;
create trigger reminders_owner_guard
  before insert or update on public.reminders
  for each row execute function public.reminders_owner_guard();

-- ---------------------------------------------------------------------
-- 3. RLS so do dono
-- ---------------------------------------------------------------------
-- Sem is_member, sem has_permission, sem selo: a unica credencial e
-- ser o dono. Membro arquivado continua dono dos proprios lembretes
-- se um dia voltar; conta sem perfil aprovado nao tem lembrete.

alter table public.reminders enable row level security;

drop policy if exists reminders_select on public.reminders;
create policy reminders_select on public.reminders for select to authenticated
  using (owner_id = auth.uid());

drop policy if exists reminders_insert on public.reminders;
create policy reminders_insert on public.reminders for insert to authenticated
  with check (auth.uid() is not null and owner_id = auth.uid());

drop policy if exists reminders_update on public.reminders;
create policy reminders_update on public.reminders for update to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists reminders_delete on public.reminders;
create policy reminders_delete on public.reminders for delete to authenticated
  using (owner_id = auth.uid());

-- Auditoria continua pelo gatilho da 0006 (log_audit grava ator,
-- tabela, id e acao, sem conteudo do lembrete).

-- Rollback: reaplicar as policies da 0006 e dropar o gatilho
-- reminders_owner_guard. As colunas owner_id e archived_at podem
-- ficar: sem elas, o responsavel volta a ser a referencia antiga e
-- nenhum lembrete e apagado no caminho de volta.

-- 0055_naab.sql (anexada a baseline)
-- Calangoverso: 0055 NAAB, Nucleo de Apoio e Acolhimento ao Bajeiro.
--
-- Decisao de Marcelo (2026-12-26): aba propria na barra lateral,
-- responsavel a lideranca de Recursos Humanos. Cada pessoa registra
-- ocorrencia que viveu ou que viu, pedido de mediacao de conflito ou
-- proposta de melhoria no ambito pessoal. A lideranca de RH ve quem
-- mandou. O registro e visivel so para quem enviou e para a
-- lideranca atual de RH: nem Capitania, nem Vice-capitania, nem
-- Gerente, nem selo de administrador leem por cargo ou selo. Se a
-- mesma pessoa acumular a lideranca de RH, ela entra por essa
-- funcao, nao pelo cargo.
--
-- Privacidade imposta no servidor:
--   leitura de registro e mensagem por RLS (autoria ou lideranca
--   atual de RH); escrita direta revogada, so pelas RPCs abaixo,
--   que forcam autoria e conferem a funcao; horarios de conversa
--   sem select direto, listados por RPC que esconde local e link
--   de quem nao reservou; nenhum gatilho de auditoria generico
--   nestas tabelas, para nem o metadado de quem registrou cair em
--   log legivel por selo. Conteudo do NAAB nao entra em colecao
--   global da aplicacao, exportacao geral nem CalangoGPT.
--
-- Aditiva e idempotente. Sem permissao nova: a matriz segue 63 x 7.
-- SCHEMA_MIGRATION continua 0054 ate Marcelo rodar esta migration.

-- ---------------------------------------------------------------------
-- 1. Quem e a lideranca de RH
-- ---------------------------------------------------------------------
-- Funcao, nao cargo: vinculo de lideranca no nucleo Recursos
-- Humanos, pessoa ativa e nao trainee. Trocar a lideranca troca
-- quem le a caixa: o registro pertence ao NAAB, nao a pessoa que
-- ocupava a funcao quando ele chegou. Isso e declarado na tela.

create or replace function public.naab_is_active_member(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo'
    from public.profiles p
    where p.id = p_user
  ), false);
$$;

create or replace function public.naab_is_rh_leader(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo'
      and not exists (
        select 1
        from public.user_roles ur
        join public.roles r on r.id = ur.role_id
        where ur.user_id = p.id and r.slug = 'trainee'
      )
      and exists (
        select 1
        from public.nucleo_members nm
        join public.gestao_nucleos gn on gn.id = nm.nucleo_id
        where nm.user_id = p.id
          and gn.slug = 'recursos-humanos'
          and gn.is_active
          and nm.is_leader
      )
    from public.profiles p
    where p.id = p_user
  ), false);
$$;

revoke execute on function public.naab_is_active_member(uuid)
  from public, anon;
revoke execute on function public.naab_is_rh_leader(uuid)
  from public, anon;
grant execute on function public.naab_is_active_member(uuid)
  to authenticated, service_role;
grant execute on function public.naab_is_rh_leader(uuid)
  to authenticated, service_role;

comment on function public.naab_is_rh_leader(uuid) is
  'Lideranca atual de Recursos Humanos (0055): vinculo is_leader no '
  'nucleo recursos-humanos, pessoa ativa e nao trainee. Cargo e selo '
  'de administrador nao entram.';

-- ---------------------------------------------------------------------
-- 2. Tabelas
-- ---------------------------------------------------------------------

create table if not exists public.naab_cases (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles (id)
    on delete restrict,
  category text not null check (category in (
    'ocorrencia_comigo', 'ocorrencia_que_vi', 'mediacao_conflito',
    'proposta_melhoria', 'outro')),
  title text not null check (char_length(btrim(title)) between 3 and 160),
  body text not null check (char_length(btrim(body)) between 10 and 8000),
  urgency text not null default 'sem_pressa' check (urgency in (
    'sem_pressa', 'preciso_resposta', 'urgente')),
  status text not null default 'recebido' check (status in (
    'recebido', 'em_acolhimento', 'aguardando_voce', 'em_andamento',
    'concluido', 'encerrado_pela_pessoa')),
  -- Encaminhamento so com consentimento de quem registrou. Marcar o
  -- encaminhamento nao concede leitura a ninguem no sistema: ele
  -- registra destino e data de uma conversa fora daqui.
  consent_forward boolean not null default false,
  forwarded_to text check (
    forwarded_to is null
    or char_length(btrim(forwarded_to)) between 2 and 160),
  forwarded_at timestamptz,
  forwarded_by uuid references public.profiles (id) on delete set null,
  first_response_at timestamptz,
  last_message_at timestamptz,
  concluded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.naab_messages (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.naab_cases (id)
    on delete cascade,
  author_id uuid not null references public.profiles (id)
    on delete restrict,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);

create table if not exists public.naab_slots (
  id uuid primary key default gen_random_uuid(),
  leader_id uuid not null references public.profiles (id)
    on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  mode text not null check (mode in ('presencial', 'virtual', 'ambos')),
  -- Local ou link: so a lideranca e quem reservou recebem este
  -- campo, pela RPC de listagem. Sem select direto na tabela.
  meeting_detail text check (
    meeting_detail is null or char_length(meeting_detail) <= 500),
  status text not null default 'ativo' check (status in (
    'ativo', 'cancelado')),
  booked_by uuid references public.profiles (id) on delete set null,
  booked_mode text check (booked_mode in ('presencial', 'virtual')),
  booked_case_id uuid references public.naab_cases (id)
    on delete set null,
  booked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists naab_cases_author_idx
  on public.naab_cases (author_id, created_at desc);
create index if not exists naab_cases_status_idx
  on public.naab_cases (status, urgency, created_at desc);
create index if not exists naab_messages_case_idx
  on public.naab_messages (case_id, created_at);
create index if not exists naab_slots_starts_idx
  on public.naab_slots (starts_at) where status = 'ativo';

comment on table public.naab_cases is
  'Registros do NAAB (0055): leitura so de quem enviou e da '
  'lideranca atual de RH, por RLS. Fora de exportacao geral e do '
  'CalangoGPT. Sem gatilho de auditoria generico de proposito.';
comment on table public.naab_messages is
  'Conversa do registro do NAAB (0055), mesma leitura do registro.';
comment on table public.naab_slots is
  'Horarios de conversa com a lideranca de RH (0055). Sem select '
  'direto: listagem por RPC esconde local e link de quem nao '
  'reservou.';

-- ---------------------------------------------------------------------
-- 3. RLS e grants: leitura estreita, escrita so por RPC
-- ---------------------------------------------------------------------

alter table public.naab_cases enable row level security;
alter table public.naab_messages enable row level security;
alter table public.naab_slots enable row level security;

drop policy if exists naab_cases_select on public.naab_cases;
create policy naab_cases_select on public.naab_cases
  for select to authenticated
  using (
    author_id = auth.uid()
    or public.naab_is_rh_leader(auth.uid())
  );

drop policy if exists naab_messages_select on public.naab_messages;
create policy naab_messages_select on public.naab_messages
  for select to authenticated
  using (
    exists (
      select 1 from public.naab_cases c
      where c.id = naab_messages.case_id
        and (c.author_id = auth.uid()
          or public.naab_is_rh_leader(auth.uid()))
    )
  );

-- Horario nao tem policy de leitura: sem select direto para
-- ninguem pela API. A RPC naab_list_slots entrega a lista
-- saneada. Escrita direta revogada nas tres tabelas.
revoke all on public.naab_cases from anon, authenticated;
revoke all on public.naab_messages from anon, authenticated;
revoke all on public.naab_slots from anon, authenticated;
grant select on public.naab_cases to authenticated;
grant select on public.naab_messages to authenticated;

-- ---------------------------------------------------------------------
-- 4. RPCs de registro e conversa
-- ---------------------------------------------------------------------

create or replace function public.naab_create_case(
  p_category text, p_title text, p_body text,
  p_urgency text default 'sem_pressa',
  p_consent_forward boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null
     or not public.naab_is_active_member(auth.uid()) then
    raise exception 'NAAB: so pessoa ativa da equipe registra.';
  end if;
  insert into public.naab_cases (
    author_id, category, title, body, urgency, consent_forward)
  values (
    auth.uid(), p_category, btrim(p_title), btrim(p_body),
    coalesce(p_urgency, 'sem_pressa'),
    coalesce(p_consent_forward, false))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.naab_update_own_case(
  p_case_id uuid, p_category text, p_title text, p_body text,
  p_urgency text, p_consent_forward boolean
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
begin
  select status into v_status
  from public.naab_cases
  where id = p_case_id and author_id = auth.uid()
  for update;
  if v_status is null then
    raise exception 'NAAB: registro nao encontrado para voce.';
  end if;
  if v_status <> 'recebido' then
    raise exception
      'NAAB: depois do acolhimento, ajuste pela conversa do registro.';
  end if;
  update public.naab_cases
     set category = p_category, title = btrim(p_title),
         body = btrim(p_body), urgency = p_urgency,
         consent_forward = coalesce(p_consent_forward, false),
         updated_at = now()
   where id = p_case_id;
  return true;
end;
$$;

create or replace function public.naab_set_consent(
  p_case_id uuid, p_consent boolean
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.naab_cases
     set consent_forward = coalesce(p_consent, false),
         updated_at = now()
   where id = p_case_id and author_id = auth.uid();
  if not found then
    raise exception 'NAAB: registro nao encontrado para voce.';
  end if;
  return true;
end;
$$;

create or replace function public.naab_add_message(
  p_case_id uuid, p_body text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_case public.naab_cases%rowtype;
  v_is_leader boolean := public.naab_is_rh_leader(auth.uid());
  v_id uuid;
begin
  if auth.uid() is null
     or not public.naab_is_active_member(auth.uid()) then
    raise exception 'NAAB: so pessoa ativa da equipe conversa aqui.';
  end if;
  select * into v_case
  from public.naab_cases where id = p_case_id for update;
  if v_case.id is null
     or (v_case.author_id <> auth.uid() and not v_is_leader) then
    raise exception 'NAAB: registro nao encontrado para voce.';
  end if;
  if v_case.status in ('concluido', 'encerrado_pela_pessoa') then
    raise exception 'NAAB: registro encerrado nao recebe mensagem.';
  end if;
  insert into public.naab_messages (case_id, author_id, body)
  values (p_case_id, auth.uid(), btrim(p_body))
  returning id into v_id;
  update public.naab_cases
     set last_message_at = now(),
         updated_at = now(),
         first_response_at = case
           when v_is_leader and v_case.author_id <> auth.uid()
             then coalesce(first_response_at, now())
           else first_response_at end,
         status = case
           when v_is_leader and v_case.author_id <> auth.uid()
                and status = 'recebido'
             then 'em_acolhimento'
           when v_case.author_id = auth.uid()
                and status = 'aguardando_voce'
             then 'em_andamento'
           else status end
   where id = p_case_id;
  return v_id;
end;
$$;

create or replace function public.naab_set_case_status(
  p_case_id uuid, p_status text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_case public.naab_cases%rowtype;
  v_is_leader boolean := public.naab_is_rh_leader(auth.uid());
begin
  select * into v_case
  from public.naab_cases where id = p_case_id for update;
  if v_case.id is null
     or (v_case.author_id <> auth.uid() and not v_is_leader) then
    raise exception 'NAAB: registro nao encontrado para voce.';
  end if;
  if v_is_leader and v_case.author_id <> auth.uid() then
    if p_status not in ('em_acolhimento', 'aguardando_voce',
                        'em_andamento', 'concluido') then
      raise exception 'NAAB: estado invalido para a lideranca.';
    end if;
  else
    -- Quem registrou encerra o proprio registro ou reabre o que
    -- encerrou. Concluir e da lideranca, com a conversa registrada.
    if p_status = 'encerrado_pela_pessoa'
       and v_case.status in ('concluido', 'encerrado_pela_pessoa') then
      raise exception 'NAAB: registro ja encerrado.';
    elsif p_status = 'recebido'
       and v_case.status <> 'encerrado_pela_pessoa' then
      raise exception 'NAAB: so reabre registro encerrado por voce.';
    elsif p_status not in ('encerrado_pela_pessoa', 'recebido') then
      raise exception 'NAAB: estado invalido para quem registrou.';
    end if;
  end if;
  update public.naab_cases
     set status = p_status,
         concluded_at = case
           when p_status in ('concluido', 'encerrado_pela_pessoa')
             then now() else null end,
         updated_at = now()
   where id = p_case_id;
  return true;
end;
$$;

create or replace function public.naab_mark_forwarded(
  p_case_id uuid, p_destination text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_case public.naab_cases%rowtype;
begin
  if not public.naab_is_rh_leader(auth.uid()) then
    raise exception 'NAAB: encaminhamento e da lideranca de RH.';
  end if;
  select * into v_case
  from public.naab_cases where id = p_case_id for update;
  if v_case.id is null then
    raise exception 'NAAB: registro nao encontrado.';
  end if;
  if not v_case.consent_forward then
    raise exception
      'NAAB: sem consentimento de quem registrou, nao encaminha.';
  end if;
  update public.naab_cases
     set forwarded_to = btrim(p_destination),
         forwarded_at = now(),
         forwarded_by = auth.uid(),
         updated_at = now()
   where id = p_case_id;
  return true;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. RPCs de horario de conversa
-- ---------------------------------------------------------------------

create or replace function public.naab_publish_slot(
  p_starts_at timestamptz, p_ends_at timestamptz,
  p_mode text, p_meeting_detail text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.naab_is_rh_leader(auth.uid()) then
    raise exception 'NAAB: horario e publicado pela lideranca de RH.';
  end if;
  if p_starts_at <= now() then
    raise exception 'NAAB: horario precisa ser futuro.';
  end if;
  if p_ends_at <= p_starts_at
     or p_ends_at - p_starts_at > interval '4 hours' then
    raise exception 'NAAB: duracao invalida para a conversa.';
  end if;
  if exists (
    select 1 from public.naab_slots s
    where s.leader_id = auth.uid() and s.status = 'ativo'
      and s.starts_at < p_ends_at and s.ends_at > p_starts_at
  ) then
    raise exception 'NAAB: ja existe horario seu nesse intervalo.';
  end if;
  insert into public.naab_slots (
    leader_id, starts_at, ends_at, mode, meeting_detail)
  values (
    auth.uid(), p_starts_at, p_ends_at, p_mode,
    nullif(btrim(coalesce(p_meeting_detail, '')), ''))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.naab_cancel_slot(p_slot_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.naab_is_rh_leader(auth.uid()) then
    raise exception 'NAAB: horario e da lideranca de RH.';
  end if;
  update public.naab_slots
     set status = 'cancelado', updated_at = now()
   where id = p_slot_id and leader_id = auth.uid()
     and status = 'ativo' and starts_at > now();
  if not found then
    raise exception 'NAAB: horario futuro nao encontrado para voce.';
  end if;
  return true;
end;
$$;

create or replace function public.naab_book_slot(
  p_slot_id uuid, p_mode text, p_case_id uuid default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_slot public.naab_slots%rowtype;
begin
  if auth.uid() is null
     or not public.naab_is_active_member(auth.uid()) then
    raise exception 'NAAB: so pessoa ativa da equipe reserva.';
  end if;
  if p_mode not in ('presencial', 'virtual') then
    raise exception 'NAAB: escolha presencial ou virtual.';
  end if;
  if p_case_id is not null and not exists (
    select 1 from public.naab_cases c
    where c.id = p_case_id and c.author_id = auth.uid()
  ) then
    raise exception 'NAAB: registro nao encontrado para voce.';
  end if;
  -- Reserva atomica: so uma pessoa pega o horario, mesmo com duas
  -- telas abertas ao mesmo tempo.
  update public.naab_slots
     set booked_by = auth.uid(), booked_mode = p_mode,
         booked_case_id = p_case_id, booked_at = now(),
         updated_at = now()
   where id = p_slot_id and status = 'ativo'
     and booked_by is null and starts_at > now()
     and leader_id <> auth.uid()
     and (mode = 'ambos' or mode = p_mode)
  returning * into v_slot;
  if v_slot.id is null then
    raise exception
      'NAAB: horario indisponivel, ja reservado ou fora do formato.';
  end if;
  return true;
end;
$$;

create or replace function public.naab_cancel_booking(p_slot_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.naab_slots
     set booked_by = null, booked_mode = null,
         booked_case_id = null, booked_at = null,
         updated_at = now()
   where id = p_slot_id and booked_by = auth.uid()
     and status = 'ativo' and starts_at > now();
  if not found then
    raise exception 'NAAB: reserva futura nao encontrada para voce.';
  end if;
  return true;
end;
$$;

create or replace function public.naab_list_slots()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_leader boolean := public.naab_is_rh_leader(auth.uid());
begin
  if auth.uid() is null
     or not public.naab_is_active_member(auth.uid()) then
    raise exception 'NAAB: so pessoa ativa da equipe ve horarios.';
  end if;
  return coalesce((
    select jsonb_agg(row_data order by starts_at)
    from (
      select s.starts_at, jsonb_build_object(
        'id', s.id,
        'leader_id', s.leader_id,
        'leader_name', coalesce(p.display_name, p.full_name),
        'starts_at', s.starts_at,
        'ends_at', s.ends_at,
        'mode', s.mode,
        'status', s.status,
        'is_booked', s.booked_by is not null,
        'booked_by_me', s.booked_by = auth.uid(),
        'booked_by', case when v_leader then s.booked_by end,
        'booked_mode', case
          when v_leader or s.booked_by = auth.uid()
            then s.booked_mode end,
        'booked_case_id', case
          when v_leader or s.booked_by = auth.uid()
            then s.booked_case_id end,
        'meeting_detail', case
          when v_leader or s.booked_by = auth.uid()
            then s.meeting_detail end
      ) as row_data
      from public.naab_slots s
      join public.profiles p on p.id = s.leader_id
      where s.starts_at > now() - interval '1 day'
        and s.starts_at < now() + interval '90 days'
        and (s.status = 'ativo'
          or s.booked_by = auth.uid()
          or (v_leader and s.leader_id = auth.uid()))
    ) listed
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Estado da aba e indicador agregado da lideranca
-- ---------------------------------------------------------------------
-- Agregado sem conteudo e so para a lideranca: contagem por estado,
-- categoria e urgencia, tempo ate a primeira resposta e horarios.
-- Nenhum titulo, texto ou nome de quem registrou sai daqui.

create or replace function public.naab_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_leader boolean := public.naab_is_rh_leader(auth.uid());
begin
  if auth.uid() is null
     or not public.naab_is_active_member(auth.uid()) then
    raise exception 'NAAB: so pessoa ativa da equipe abre a aba.';
  end if;
  return jsonb_build_object(
    'is_leader', v_leader,
    'leaders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'name', coalesce(p.display_name, p.full_name))
        order by p.full_name)
      from public.profiles p
      where public.naab_is_rh_leader(p.id)
    ), '[]'::jsonb),
    'own_open', (
      select count(*) from public.naab_cases c
      where c.author_id = auth.uid()
        and c.status not in ('concluido', 'encerrado_pela_pessoa')),
    'inbox_open', case when v_leader then (
      select count(*) from public.naab_cases c
      where c.status not in ('concluido', 'encerrado_pela_pessoa'))
    end
  );
end;
$$;

create or replace function public.naab_leader_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.naab_is_rh_leader(auth.uid()) then
    raise exception 'NAAB: indicador e da lideranca de RH.';
  end if;
  return jsonb_build_object(
    'by_status', coalesce((
      select jsonb_object_agg(status, total)
      from (select status, count(*) as total
            from public.naab_cases group by status) grouped
    ), '{}'::jsonb),
    'by_category', coalesce((
      select jsonb_object_agg(category, total)
      from (select category, count(*) as total
            from public.naab_cases group by category) grouped
    ), '{}'::jsonb),
    'by_urgency_open', coalesce((
      select jsonb_object_agg(urgency, total)
      from (select urgency, count(*) as total
            from public.naab_cases
            where status not in ('concluido', 'encerrado_pela_pessoa')
            group by urgency) grouped
    ), '{}'::jsonb),
    'avg_first_response_hours', (
      select round(avg(extract(epoch from
        (first_response_at - created_at)) / 3600)::numeric, 1)
      from public.naab_cases where first_response_at is not null),
    'slots_upcoming', (
      select count(*) from public.naab_slots
      where status = 'ativo' and starts_at > now()),
    'slots_booked_upcoming', (
      select count(*) from public.naab_slots
      where status = 'ativo' and starts_at > now()
        and booked_by is not null)
  );
end;
$$;

revoke execute on function public.naab_create_case(
  text, text, text, text, boolean) from public, anon;
revoke execute on function public.naab_update_own_case(
  uuid, text, text, text, text, boolean) from public, anon;
revoke execute on function public.naab_set_consent(uuid, boolean)
  from public, anon;
revoke execute on function public.naab_add_message(uuid, text)
  from public, anon;
revoke execute on function public.naab_set_case_status(uuid, text)
  from public, anon;
revoke execute on function public.naab_mark_forwarded(uuid, text)
  from public, anon;
revoke execute on function public.naab_publish_slot(
  timestamptz, timestamptz, text, text) from public, anon;
revoke execute on function public.naab_cancel_slot(uuid)
  from public, anon;
revoke execute on function public.naab_book_slot(uuid, text, uuid)
  from public, anon;
revoke execute on function public.naab_cancel_booking(uuid)
  from public, anon;
revoke execute on function public.naab_list_slots() from public, anon;
revoke execute on function public.naab_status() from public, anon;
revoke execute on function public.naab_leader_summary()
  from public, anon;

grant execute on function public.naab_create_case(
  text, text, text, text, boolean) to authenticated;
grant execute on function public.naab_update_own_case(
  uuid, text, text, text, text, boolean) to authenticated;
grant execute on function public.naab_set_consent(uuid, boolean)
  to authenticated;
grant execute on function public.naab_add_message(uuid, text)
  to authenticated;
grant execute on function public.naab_set_case_status(uuid, text)
  to authenticated;
grant execute on function public.naab_mark_forwarded(uuid, text)
  to authenticated;
grant execute on function public.naab_publish_slot(
  timestamptz, timestamptz, text, text) to authenticated;
grant execute on function public.naab_cancel_slot(uuid)
  to authenticated;
grant execute on function public.naab_book_slot(uuid, text, uuid)
  to authenticated;
grant execute on function public.naab_cancel_booking(uuid)
  to authenticated;
grant execute on function public.naab_list_slots() to authenticated;
grant execute on function public.naab_status() to authenticated;
grant execute on function public.naab_leader_summary()
  to authenticated;

-- Rollback: dropar as RPCs e as tres tabelas apaga os registros do
-- NAAB. Nao ha caminho de volta sem perda depois que alguem
-- registrar: a decisao de retirar a aba e de Marcelo, com destino
-- declarado para o conteudo antes de qualquer drop.

-- 0056_trajetoria_equipe.sql (anexada a baseline)
-- Calangoverso: 0056 trajetoria na equipe.
--
-- Decisao de Marcelo (2026-12-26): o perfil nao mostra mais o
-- historico do site (cargo atribuido e removido a cada troca).
-- No lugar, a pessoa cadastra o proprio historico na equipe como
-- linha do tempo da trajetoria: mes e ano, cargo ou funcao,
-- subsistema ou nucleo de Gestao, descricao curta opcional e o
-- marco atual destacado. Exemplo dele: abril de 2025 trainee de
-- Freios, janeiro de 2026 membro de Freios, novembro de 2026
-- lider do nucleo Planejamento Estrategico e Gestao de Projetos.
--
-- O historico do site nao e apagado: member_history e audit_logs
-- continuam gravando para auditoria, so saem do perfil.
--
-- Cadastro pela propria pessoa; Capitania e Vice-capitania
-- corrigem com auditoria em audit_logs (ator, marco, acao e
-- membro, sem descricao). Selo de administrador sozinho nao
-- edita trajetoria alheia. Leitura de quem ve o diretorio, como
-- o restante do perfil institucional. Escrita direta revogada,
-- so pelas RPCs abaixo. Sem permissao nova: matriz segue 63 x 7.
--
-- Aditiva e idempotente. SCHEMA_MIGRATION continua 0055 ate
-- Marcelo rodar esta migration.

-- ---------------------------------------------------------------------
-- 1. Tabela
-- ---------------------------------------------------------------------

create table if not exists public.member_trajectory_entries (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles (id)
    on delete cascade,
  month integer not null check (month between 1 and 12),
  -- A equipe compete desde 2017: marco anterior nao e trajetoria
  -- na CalangoTec. Marco futuro a RPC recusa pelo mes civil.
  year integer not null check (year between 2017 and 2100),
  role_label text not null
    check (char_length(btrim(role_label)) between 2 and 80),
  subsystem_id uuid references public.subsystems (id)
    on delete set null,
  nucleo_id uuid references public.gestao_nucleos (id)
    on delete set null,
  description text check (
    description is null
    or char_length(btrim(description)) between 1 and 280),
  is_current boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Um contexto por marco: subsistema, nucleo ou equipe inteira.
  check (subsystem_id is null or nucleo_id is null)
);

create index if not exists member_trajectory_member_idx
  on public.member_trajectory_entries (member_id, year, month);

-- No maximo um marco atual por pessoa, imposto no banco.
create unique index if not exists member_trajectory_one_current_idx
  on public.member_trajectory_entries (member_id)
  where is_current;

comment on table public.member_trajectory_entries is
  'Trajetoria na equipe (0056): linha do tempo cadastrada pela '
  'propria pessoa no perfil, no lugar dos eventos do site. '
  'Capitania e Vice corrigem com auditoria. O historico do site '
  'continua em member_history e audit_logs.';

-- ---------------------------------------------------------------------
-- 2. Quem edita: propria pessoa, Capitania ou Vice-capitania
-- ---------------------------------------------------------------------
-- Cargo conferido em user_roles, nao por permissao generica:
-- selo de administrador sozinho nao entra, e Gerente tambem nao.

create or replace function public.trajectory_can_edit(p_member uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and (
    auth.uid() = p_member
    or exists (
      select 1
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      join public.profiles p on p.id = ur.user_id
      where ur.user_id = auth.uid()
        and p.status = 'ativo'
        and r.slug in ('capitania', 'vice-capitania')
    )
  );
$$;

revoke execute on function public.trajectory_can_edit(uuid)
  from public, anon;
grant execute on function public.trajectory_can_edit(uuid)
  to authenticated, service_role;

comment on function public.trajectory_can_edit(uuid) is
  'Quem cadastra e corrige a trajetoria (0056): a propria pessoa, '
  'Capitania ou Vice-capitania ativa. Selo sozinho nao entra.';

-- ---------------------------------------------------------------------
-- 3. RLS e grants: leitura do diretorio, escrita so por RPC
-- ---------------------------------------------------------------------

alter table public.member_trajectory_entries enable row level security;

drop policy if exists member_trajectory_select
  on public.member_trajectory_entries;
create policy member_trajectory_select on public.member_trajectory_entries
  for select to authenticated
  using (auth.uid() is not null and (
    member_id = auth.uid()
    or public.has_permission('members.view_directory')));

revoke all on public.member_trajectory_entries
  from anon, authenticated;
grant select on public.member_trajectory_entries to authenticated;

-- ---------------------------------------------------------------------
-- 4. RPCs de escrita, com auditoria
-- ---------------------------------------------------------------------
-- Auditoria sem conteudo: ator, marco, acao, membro e se a
-- correcao foi de terceiro. Descricao nao entra no log.

create or replace function public.save_member_trajectory_entry(
  p_id uuid,
  p_member_id uuid,
  p_month integer,
  p_year integer,
  p_role_label text,
  p_subsystem_id uuid default null,
  p_nucleo_id uuid default null,
  p_description text default null,
  p_is_current boolean default false
)
returns public.member_trajectory_entries
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.member_trajectory_entries%rowtype;
  v_existing public.member_trajectory_entries%rowtype;
  v_today date := (now() at time zone 'America/Bahia')::date;
begin
  if not public.trajectory_can_edit(p_member_id) then
    raise exception
      'Trajetoria e cadastrada pela propria pessoa. Capitania e Vice-capitania podem corrigir.';
  end if;
  if not exists (
    select 1 from public.profiles where id = p_member_id
  ) then
    raise exception 'Trajetoria: membro nao encontrado.';
  end if;
  if p_month is null or p_month < 1 or p_month > 12 then
    raise exception 'Trajetoria: escolha o mes do marco.';
  end if;
  if p_year is null or p_year < 2017 then
    raise exception
      'Trajetoria: ano a partir de 2017, quando a equipe comecou.';
  end if;
  if p_year > extract(year from v_today)::integer
     or (p_year = extract(year from v_today)::integer
       and p_month > extract(month from v_today)::integer) then
    raise exception
      'Trajetoria: marco no futuro nao entra. Cadastre quando acontecer.';
  end if;
  if p_role_label is null
     or char_length(btrim(p_role_label)) < 2
     or char_length(btrim(p_role_label)) > 80 then
    raise exception
      'Trajetoria: cargo ou funcao com 2 a 80 caracteres.';
  end if;
  if p_subsystem_id is not null and p_nucleo_id is not null then
    raise exception
      'Trajetoria: escolha subsistema ou nucleo de Gestao, um dos dois.';
  end if;
  if p_subsystem_id is not null and not exists (
    select 1 from public.subsystems where id = p_subsystem_id
  ) then
    raise exception 'Trajetoria: subsistema nao encontrado.';
  end if;
  if p_nucleo_id is not null and not exists (
    select 1 from public.gestao_nucleos where id = p_nucleo_id
  ) then
    raise exception 'Trajetoria: nucleo nao encontrado.';
  end if;
  if p_description is not null
     and char_length(btrim(p_description)) > 280 then
    raise exception 'Trajetoria: descricao curta, ate 280 caracteres.';
  end if;

  if p_id is not null then
    select * into v_existing
    from public.member_trajectory_entries
    where id = p_id and member_id = p_member_id
    for update;
    if v_existing.id is null then
      raise exception 'Trajetoria: marco nao encontrado.';
    end if;
  end if;

  -- Marco atual unico: desmarca o anterior na mesma transacao,
  -- antes de gravar o novo, para o indice parcial nao recusar.
  if coalesce(p_is_current, false) then
    update public.member_trajectory_entries
       set is_current = false, updated_at = now()
     where member_id = p_member_id
       and is_current
       and (p_id is null or id <> p_id);
  end if;

  if p_id is null then
    insert into public.member_trajectory_entries (
      member_id, month, year, role_label, subsystem_id, nucleo_id,
      description, is_current, created_by, updated_by)
    values (
      p_member_id, p_month, p_year, btrim(p_role_label),
      p_subsystem_id, p_nucleo_id,
      nullif(btrim(coalesce(p_description, '')), ''),
      coalesce(p_is_current, false), auth.uid(), auth.uid())
    returning * into v_row;
  else
    update public.member_trajectory_entries
       set month = p_month,
           year = p_year,
           role_label = btrim(p_role_label),
           subsystem_id = p_subsystem_id,
           nucleo_id = p_nucleo_id,
           description = nullif(btrim(coalesce(p_description, '')), ''),
           is_current = coalesce(p_is_current, false),
           updated_by = auth.uid(),
           updated_at = now()
     where id = p_id
    returning * into v_row;
  end if;

  insert into public.audit_logs (
    actor_id, table_name, record_id, action, details)
  values (
    auth.uid(), 'member_trajectory_entries', v_row.id::text,
    case when p_id is null then 'INSERT' else 'UPDATE' end,
    jsonb_build_object(
      'member_id', p_member_id,
      'correcao_de_terceiro', auth.uid() <> p_member_id));

  return v_row;
end;
$$;

create or replace function public.delete_member_trajectory_entry(
  p_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.member_trajectory_entries%rowtype;
begin
  select * into v_existing
  from public.member_trajectory_entries
  where id = p_id
  for update;
  if v_existing.id is null then
    raise exception 'Trajetoria: marco nao encontrado.';
  end if;
  if not public.trajectory_can_edit(v_existing.member_id) then
    raise exception
      'Trajetoria e cadastrada pela propria pessoa. Capitania e Vice-capitania podem corrigir.';
  end if;
  delete from public.member_trajectory_entries where id = p_id;
  insert into public.audit_logs (
    actor_id, table_name, record_id, action, details)
  values (
    auth.uid(), 'member_trajectory_entries', p_id::text, 'DELETE',
    jsonb_build_object(
      'member_id', v_existing.member_id,
      'correcao_de_terceiro', auth.uid() <> v_existing.member_id));
  return true;
end;
$$;

revoke execute on function public.save_member_trajectory_entry(
  uuid, uuid, integer, integer, text, uuid, uuid, text, boolean)
  from public, anon;
revoke execute on function public.delete_member_trajectory_entry(uuid)
  from public, anon;
grant execute on function public.save_member_trajectory_entry(
  uuid, uuid, integer, integer, text, uuid, uuid, text, boolean)
  to authenticated;
grant execute on function public.delete_member_trajectory_entry(uuid)
  to authenticated;

-- Rollback: dropar as RPCs e a tabela apaga a trajetoria
-- cadastrada pelas pessoas. O historico do site em
-- member_history nao e tocado por esta migration nem pelo
-- rollback dela.

-- 0057_platina_tipos_patrocinio.sql (anexada a baseline)
-- Calangoverso: 0057, plano Platina e tipos de patrocínio da empresa.
--
-- Platina entra entre Ouro e Diamante no catálogo fixo de planos:
-- Bronze, Prata, Ouro, Platina e Diamante. Nível de contribuição,
-- valor esperado e contrapartidas da Platina nascem vazios, como os
-- demais planos, para a equipe preencher sem número inventado.
--
-- A empresa passa a declarar os tipos de patrocínio que fornece,
-- com seleção múltipla: dinheiro, peças, ferramentas, licença de
-- software, serviços, descontos em produtos, descontos em serviços
-- e treinamentos. O cadastro existente é migrado a partir das
-- contribuições já registradas, sem apagar contribuição, vínculo
-- nem lançamento: financeiro vira dinheiro, materiais vira peças,
-- licenças vira licença de software, mentoria vira treinamentos,
-- serviços continua serviços e equipamentos vira ferramentas.
-- Contribuição do tipo outro continua registrada como apoio, sem
-- tipo da empresa correspondente inventado.
--
-- Tipo da empresa é classificação do relacionamento, não fonte de
-- valor: dinheiro marcado aqui não cria lançamento. A verba continua
-- nascendo só da contribuição financeira confirmada ou recebida na
-- Gestão (0046), projetada uma vez no Financeiro. Contribuição nova
-- soma o tipo correspondente à empresa, sem remover seleção manual.
--
-- Aditiva e idempotente. SCHEMA_MIGRATION continua 0056 até Marcelo
-- aplicar e confirmar.

-- ---------------------------------------------------------------------------
-- 1. Platina entre Ouro e Diamante
-- ---------------------------------------------------------------------------
alter table public.sponsorship_plans
  drop constraint if exists sponsorship_plans_slug_check;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'sponsorship_plans_slug_check'
       and conrelid = 'public.sponsorship_plans'::regclass
  ) then
    alter table public.sponsorship_plans
      add constraint sponsorship_plans_slug_check
      check (slug in (
        'bronze', 'prata', 'ouro', 'platina', 'diamante'));
  end if;
end;
$$;

insert into public.sponsorship_plans (slug, name, sort_order, color)
values ('platina', 'Platina', 4, '#B8C9D9')
on conflict (slug) do nothing;

update public.sponsorship_plans
   set sort_order = case slug
     when 'bronze' then 1
     when 'prata' then 2
     when 'ouro' then 3
     when 'platina' then 4
     when 'diamante' then 5
     else sort_order
   end
 where slug in ('bronze', 'prata', 'ouro', 'platina', 'diamante');

comment on table public.sponsorship_plans is
  'Planos de patrocinio Bronze, Prata, Ouro, Platina e Diamante '
  '(0051 e 0057). Catalogo editavel por quem gerencia patrocinios; '
  'nivel esperado em texto qualitativo, sem valor na linha publica.';

-- ---------------------------------------------------------------------------
-- 2. Tipos de patrocínio fornecidos pela empresa, seleção múltipla
-- ---------------------------------------------------------------------------
alter table public.sponsors
  add column if not exists sponsorship_types text[] not null
    default '{}'::text[];

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'sponsors_sponsorship_types_check'
       and conrelid = 'public.sponsors'::regclass
  ) then
    alter table public.sponsors
      add constraint sponsors_sponsorship_types_check
      check (sponsorship_types <@ array[
        'dinheiro', 'pecas', 'ferramentas', 'licenca_software',
        'servicos', 'desconto_produtos', 'desconto_servicos',
        'treinamentos']::text[]);
  end if;
end;
$$;

create index if not exists sponsors_sponsorship_types_idx
  on public.sponsors using gin (sponsorship_types);

comment on column public.sponsors.sponsorship_types is
  'Tipos de patrocinio que a empresa fornece (0057), selecao '
  'multipla: dinheiro, pecas, ferramentas, licenca de software, '
  'servicos, descontos em produtos, descontos em servicos e '
  'treinamentos. Classificacao do relacionamento; dinheiro aqui '
  'nao cria lancamento, a verba nasce da contribuicao financeira.';

-- Normaliza a seleção na ordem do catálogo, sem duplicidade, e
-- recusa valor fora da lista mesmo se a constraint for removida.
create or replace function public.normalize_sponsor_sponsorship_types()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_catalog text[] := array[
    'dinheiro', 'pecas', 'ferramentas', 'licenca_software',
    'servicos', 'desconto_produtos', 'desconto_servicos',
    'treinamentos'];
  v_invalid text;
begin
  new.sponsorship_types := coalesce(new.sponsorship_types, '{}'::text[]);
  select t into v_invalid
    from unnest(new.sponsorship_types) as t
   where t is null or not (t = any (v_catalog))
   limit 1;
  if found then
    raise exception 'Tipo de patrocínio inválido: %.', coalesce(v_invalid, 'vazio');
  end if;
  select coalesce(array_agg(t order by array_position(v_catalog, t)),
                  '{}'::text[])
    into new.sponsorship_types
    from (select distinct unnest(new.sponsorship_types) as t) picked;
  return new;
end;
$$;

drop trigger if exists normalize_sponsor_sponsorship_types
  on public.sponsors;
create trigger normalize_sponsor_sponsorship_types
  before insert or update of sponsorship_types on public.sponsors
  for each row
  execute function public.normalize_sponsor_sponsorship_types();

-- Migração do existente: soma o tipo correspondente de cada
-- contribuição não cancelada ao que a empresa já tiver, sem apagar
-- contribuição, vínculo com plano ou lançamento projetado.
update public.sponsors s
   set sponsorship_types = (
     select coalesce(array_agg(t order by array_position(
              array['dinheiro', 'pecas', 'ferramentas',
                    'licenca_software', 'servicos',
                    'desconto_produtos', 'desconto_servicos',
                    'treinamentos'], t)), '{}'::text[])
       from (
         select distinct t
           from (
             select unnest(s.sponsorship_types) as t
             union all
             select case c.kind
                      when 'financeiro' then 'dinheiro'
                      when 'materiais' then 'pecas'
                      when 'licencas' then 'licenca_software'
                      when 'mentoria' then 'treinamentos'
                      when 'servicos' then 'servicos'
                      when 'equipamentos' then 'ferramentas'
                    end
               from public.sponsorship_contributions c
              where c.sponsor_id = s.id
                and c.status <> 'cancelado'
                and c.kind <> 'outro'
           ) all_types
          where t is not null
       ) picked)
 where exists (
   select 1 from public.sponsorship_contributions c
    where c.sponsor_id = s.id
      and c.status <> 'cancelado'
      and c.kind <> 'outro');

-- Contribuição nova ou reclassificada soma o tipo correspondente à
-- empresa. Nunca remove: a seleção manual pode declarar tipo ainda
-- sem contribuição registrada, e excluir apoio não apaga a
-- classificação que a equipe fez.
create or replace function public.sync_sponsor_type_from_contribution()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type text := case new.kind
    when 'financeiro' then 'dinheiro'
    when 'materiais' then 'pecas'
    when 'licencas' then 'licenca_software'
    when 'mentoria' then 'treinamentos'
    when 'servicos' then 'servicos'
    when 'equipamentos' then 'ferramentas'
    else null
  end;
begin
  if v_type is not null and new.status <> 'cancelado' then
    update public.sponsors
       set sponsorship_types = sponsorship_types || v_type
     where id = new.sponsor_id
       and not (v_type = any (sponsorship_types));
  end if;
  return new;
end;
$$;

revoke execute on function
  public.sync_sponsor_type_from_contribution()
  from public, anon, authenticated;

drop trigger if exists sync_sponsor_type_from_contribution
  on public.sponsorship_contributions;
create trigger sync_sponsor_type_from_contribution
  after insert or update of sponsor_id, kind, status
  on public.sponsorship_contributions
  for each row
  execute function public.sync_sponsor_type_from_contribution();

-- Rollback: remover sponsorship_types apaga só a classificação da
-- empresa; contribuições, planos e verba projetada ficam. Remover a
-- Platina exige antes desvincular empresa que tiver aderido a ela.

-- 0058_ric_fonte_unica.sql (anexada a baseline)
-- Calangoverso: 0058, RIC como fonte unica (R1+R2 da revisao de
-- automacao, aprovada por Marcelo em 2026-12-27).
--
-- R1: submissao e adocao dentro do sistema com autor e adotante
-- vinculados ao membro, categorias em dois eixos (tipo da alteracao e
-- impacto do template), custo estimado com links e importacao
-- conferida da planilha preservando o numero oficial, idempotente.
-- R2: campos do template na ideia, pauta no Calendario, decisao e
-- feedbacks registrados na ideia, materiais anexados no bucket
-- privado ric-materiais e envelhecimento derivado com aviso.
--
-- Responsavel do RIC por funcao: lideranca atual do nucleo Qualidade,
-- Processos e Gestao do Conhecimento, no molde do NAAB (0055). Sem
-- lideranca definida, Capitania e Vice-capitania recebem os avisos.
-- Decisao registrada na entrega: trocar a funcao e trocar o slug em
-- ric_responsible_ids, sem mudar o resto do processo.
--
-- Aditiva e idempotente. Sem permissao nova: a matriz segue 63 x 7.
-- SCHEMA_MIGRATION continua 0057 ate Marcelo rodar esta migration.
-- Ordem: rodar este SQL antes de subir o codigo que depende dele.

-- ---------------------------------------------------------------------
-- 1. Colunas novas em ideas
-- ---------------------------------------------------------------------
alter table public.ideas
  add column if not exists adopter_id uuid
    references public.profiles (id) on delete set null,
  add column if not exists change_type text,
  add column if not exists impact_categories text[] not null default '{}',
  add column if not exists estimated_cost numeric(12,2),
  add column if not exists cost_links text,
  add column if not exists objective text,
  add column if not exists next_steps text,
  add column if not exists assistance_needed text,
  add column if not exists implementation_date date,
  add column if not exists action_steps text,
  add column if not exists presentation_event_id uuid
    references public.events (id) on delete set null,
  add column if not exists import_key text;

alter table public.ideas drop constraint if exists ideas_change_type_check;
alter table public.ideas add constraint ideas_change_type_check
  check (change_type is null or change_type in (
    'design_projeto', 'processo', 'ferramenta_dispositivo',
    'politica_estatuto'));

alter table public.ideas drop constraint if exists ideas_impact_check;
alter table public.ideas add constraint ideas_impact_check
  check (impact_categories <@ array[
    'custo', 'performance', 'marketing', 'qualidade', 'manufatura',
    'organizacional']::text[]);

alter table public.ideas drop constraint if exists ideas_estimated_cost_check;
alter table public.ideas add constraint ideas_estimated_cost_check
  check (estimated_cost is null or estimated_cost >= 0);

-- Status ganha rejeitada: a decisao da reuniao pode rejeitar com
-- motivo, como na aba Rejeitadas da planilha antiga.
alter table public.ideas drop constraint if exists ideas_status_check;
alter table public.ideas add constraint ideas_status_check
  check (status in ('em_espera', 'desenvolvimento', 'execucao', 'velha',
                    'implementada', 'rejeitada'));

create index if not exists ideas_adopter_idx on public.ideas (adopter_id);
create index if not exists ideas_change_type_idx
  on public.ideas (change_type);
create index if not exists ideas_impact_idx
  on public.ideas using gin (impact_categories);
create unique index if not exists ideas_import_key_idx
  on public.ideas (import_key) where import_key is not null;

comment on column public.ideas.change_type is
  'Tipo da alteracao (0058): design_projeto, processo, '
  'ferramenta_dispositivo ou politica_estatuto. Era a categoria do '
  'formulario antigo, que se perdia na transferencia para a planilha.';
comment on column public.ideas.impact_categories is
  'Categorias de impacto do template (0058): custo, performance, '
  'marketing, qualidade, manufatura, organizacional. Escolha multipla.';
comment on column public.ideas.import_key is
  'Chave estavel da linha sem numero oficial na importacao conferida '
  '(0058): reimportar a mesma linha atualiza, nunca duplica.';
comment on column public.ideas.adopter_id is
  'Adotante vinculado ao membro (0058). adopter_name e adopter_role '
  'sao o retrato historico, inclusive da importacao.';

-- ---------------------------------------------------------------------
-- 2. Historico da ideia e materiais anexados
-- ---------------------------------------------------------------------
create table if not exists public.idea_events (
  id uuid primary key default gen_random_uuid(),
  idea_id uuid not null references public.ideas (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  event_type text not null check (event_type in (
    'submetida', 'adotada', 'status', 'decisao', 'feedback',
    'apresentacao', 'importada', 'reativada')),
  decision text check (decision is null or decision in (
    'aprovada', 'rejeitada', 'ajustes')),
  detail text not null,
  created_at timestamptz not null default now()
);
create index if not exists idea_events_idea_idx
  on public.idea_events (idea_id, created_at);

create table if not exists public.idea_attachments (
  id uuid primary key default gen_random_uuid(),
  idea_id uuid not null references public.ideas (id) on delete cascade,
  kind text not null check (kind in (
    'apresentacao', 'foto', 'video', 'cad', 'referencia',
    'documento_final')),
  file_name text not null,
  storage_path text not null unique,
  mime_type text,
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  uploaded_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idea_attachments_idea_idx
  on public.idea_attachments (idea_id, created_at);

comment on table public.idea_events is
  'Historico da ideia do RIC (0058): submissao, adocao, status, '
  'decisao e feedbacks da reuniao, apresentacao e importacao. '
  'Escrita so por RPC ou gatilho.';
comment on table public.idea_attachments is
  'Materiais da ideia (0058) no bucket privado ric-materiais, no '
  'lugar das pastas numeradas do Drive.';

alter table public.idea_events enable row level security;
alter table public.idea_attachments enable row level security;

revoke all on public.idea_events from anon, authenticated;
grant select on public.idea_events to authenticated;
revoke all on public.idea_attachments from anon, authenticated;
grant select, insert, delete on public.idea_attachments to authenticated;

drop policy if exists idea_events_select on public.idea_events;
create policy idea_events_select on public.idea_events
  for select to authenticated
  using (auth.uid() is not null and public.is_member());

drop policy if exists idea_attachments_select on public.idea_attachments;
create policy idea_attachments_select on public.idea_attachments
  for select to authenticated
  using (auth.uid() is not null and public.is_member());
drop policy if exists idea_attachments_insert on public.idea_attachments;
create policy idea_attachments_insert on public.idea_attachments
  for insert to authenticated
  with check (auth.uid() is not null and public.is_member()
              and uploaded_by = auth.uid());
drop policy if exists idea_attachments_delete on public.idea_attachments;
create policy idea_attachments_delete on public.idea_attachments
  for delete to authenticated
  using (uploaded_by = auth.uid()
         or public.has_permission('knowledge.manage'));

-- Adotante vinculado edita a ideia que adotou (campos do template),
-- alem de autor e de quem modera. O gatilho continua protegendo
-- numero, adocao e transicoes fora do fluxo.
drop policy if exists ideas_update on public.ideas;
create policy ideas_update on public.ideas for update to authenticated
  using (auth.uid() is not null
    and (author_id = auth.uid() or adopter_id = auth.uid()
         or public.has_permission('knowledge.manage')))
  with check (auth.uid() is not null
    and (author_id = auth.uid() or adopter_id = auth.uid()
         or public.has_permission('knowledge.manage')));

drop trigger if exists audit_idea_attachments on public.idea_attachments;
create trigger audit_idea_attachments
  after insert or delete on public.idea_attachments
  for each row execute function public.log_audit();

-- ---------------------------------------------------------------------
-- 3. Bucket privado dos materiais
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('ric-materiais', 'ric-materiais', false, 52428800)
on conflict (id) do nothing;

drop policy if exists "ric_materiais_select" on storage.objects;
create policy "ric_materiais_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'ric-materiais' and public.is_member());
drop policy if exists "ric_materiais_insert" on storage.objects;
create policy "ric_materiais_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'ric-materiais' and public.is_member()
              and name like 'ideias/%');
drop policy if exists "ric_materiais_delete" on storage.objects;
create policy "ric_materiais_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'ric-materiais'
         and (owner = auth.uid()
              or public.has_permission('knowledge.manage')));

-- ---------------------------------------------------------------------
-- 4. Responsavel do RIC por funcao e notificacoes do processo
-- ---------------------------------------------------------------------
create or replace function public.ric_responsible_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  with leaders as (
    select nm.user_id
    from public.nucleo_members nm
    join public.gestao_nucleos gn on gn.id = nm.nucleo_id
    join public.profiles p on p.id = nm.user_id
    where gn.slug = 'qualidade-processos-gestao-conhecimento'
      and gn.is_active and nm.is_leader and p.status = 'ativo'
  )
  select user_id from leaders
  union all
  select ur.user_id
  from public.user_roles ur
  join public.roles r on r.id = ur.role_id
  join public.profiles p on p.id = ur.user_id
  where r.slug in ('capitania', 'vice-capitania') and p.status = 'ativo'
    and not exists (select 1 from leaders)
$$;

revoke execute on function public.ric_responsible_ids()
  from public, anon;
grant execute on function public.ric_responsible_ids()
  to authenticated, service_role;

comment on function public.ric_responsible_ids() is
  'Responsavel do RIC (0058): lideranca atual do nucleo Qualidade, '
  'Processos e Gestao do Conhecimento. Sem lideranca, Capitania e '
  'Vice-capitania recebem os avisos do processo.';

create or replace function public.ric_notify(
  p_user_ids uuid[], p_title text, p_body text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notifications (user_id, title, body, href)
  select distinct u, p_title, p_body, '/ideias'
  from unnest(coalesce(p_user_ids, '{}'::uuid[])) as u
  where u is not null and u is distinct from auth.uid();
end;
$$;

revoke execute on function public.ric_notify(uuid[], text, text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. Gatilho de integridade: transicoes guardadas e historico
--    Substitui o guard_ric_idea da 0007 mantendo as regras dela.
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

  -- Impacto sem duplicidade, ordem estavel.
  if new.impact_categories is not null then
    select coalesce(array_agg(distinct x order by x), '{}')
      into new.impact_categories
      from unnest(new.impact_categories) as x;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists guard_ric_idea on public.ideas;
create trigger guard_ric_idea
  before insert or update on public.ideas
  for each row execute function public.guard_ric_idea();

-- Historico e avisos: submissao avisa o responsavel; mudanca de
-- status avisa autor e adotante. Importacao grava o proprio evento.
create or replace function public.ric_idea_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(current_setting('app.ric_import', true), '') = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    insert into public.idea_events (idea_id, actor_id, event_type, detail)
    values (new.id, auth.uid(), 'submetida',
            'Ideia submetida no Calangoverso.');
    perform public.ric_notify(
      array(select public.ric_responsible_ids()),
      'Nova ideia no RIC',
      'RIC nº ' || new.ric_number || ': ' || new.title);
  elsif new.status is distinct from old.status
     and coalesce(current_setting('app.ric_decision', true), '') <> 'on'
     and coalesce(current_setting('app.ric_adoption', true), '') <> 'on' then
    insert into public.idea_events (idea_id, actor_id, event_type, detail)
    values (new.id, auth.uid(), 'status',
            'Status mudou de ' || old.status || ' para ' || new.status || '.');
    perform public.ric_notify(
      array[new.author_id, new.adopter_id],
      'Status atualizado no RIC',
      'RIC nº ' || new.ric_number || ' agora está em ' || new.status || '.');
  end if;
  return new;
end;
$$;

revoke execute on function public.ric_idea_history()
  from public, anon, authenticated;

drop trigger if exists ric_idea_history on public.ideas;
create trigger ric_idea_history
  after insert or update on public.ideas
  for each row execute function public.ric_idea_history();

-- Apoio reativa ideia velha: o relogio dos 30 dias recomeca.
create or replace function public.ric_vote_reactivates()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_idea public.ideas;
begin
  select * into v_idea from public.ideas where id = new.idea_id for update;
  if v_idea.status = 'em_espera'
     and coalesce(v_idea.waiting_since, v_idea.created_at)
         <= now() - interval '30 days' then
    update public.ideas set waiting_since = now() where id = new.idea_id;
    insert into public.idea_events (idea_id, actor_id, event_type, detail)
    values (new.idea_id, new.user_id, 'reativada',
            'Apoio reativou a ideia velha: o relógio dos 30 dias recomeçou.');
  end if;
  return new;
end;
$$;

revoke execute on function public.ric_vote_reactivates()
  from public, anon, authenticated;

drop trigger if exists ric_vote_reactivates on public.idea_votes;
create trigger ric_vote_reactivates
  after insert on public.idea_votes
  for each row execute function public.ric_vote_reactivates();

-- ---------------------------------------------------------------------
-- 6. Adocao vinculada ao membro (substitui a RPC da 0007)
--    Nome e cargo vem do perfil de quem chama, nao de parametro.
-- ---------------------------------------------------------------------
create or replace function public.adopt_idea(
  p_idea_id uuid,
  p_adopter_name text default null,
  p_adopter_role text default null
)
returns public.ideas
language plpgsql
security definer
set search_path = public
as $$
declare
  v_idea public.ideas;
  v_name text;
  v_role text;
begin
  if auth.uid() is null or not coalesce(public.is_member(), false) then
    raise exception 'É preciso estar logado como membro ativo para adotar uma ideia.';
  end if;

  select coalesce(nullif(btrim(p.display_name), ''), p.full_name),
         case r.slug
           when 'capitania' then 'capitao'
           when 'vice-capitania' then 'capitao'
           when 'gerente' then 'gerente'
           when 'lider_subsistema' then 'lider'
           when 'trainee' then 'trainee'
           else 'membro'
         end
    into v_name, v_role
  from public.profiles p
  left join public.user_roles ur on ur.user_id = p.id
  left join public.roles r on r.id = ur.role_id
  where p.id = auth.uid();

  select * into v_idea from public.ideas where id = p_idea_id for update;
  if not found then
    raise exception 'Ideia não encontrada.';
  end if;
  if v_idea.status in ('execucao', 'implementada', 'rejeitada')
     or (v_idea.status = 'desenvolvimento'
         and (v_idea.adopter_id is not null
              or v_idea.adopter_name is not null)) then
    raise exception 'Esta ideia não está disponível para adoção.';
  end if;

  perform set_config('app.ric_adoption', 'on', true);
  update public.ideas
     set status = 'desenvolvimento',
         adopter_id = auth.uid(),
         adopter_name = coalesce(v_name, nullif(btrim(p_adopter_name), '')),
         adopter_role = coalesce(v_role, p_adopter_role, 'membro'),
         adopted_at = now()
   where id = p_idea_id
  returning * into v_idea;

  insert into public.idea_events (idea_id, actor_id, event_type, detail)
  values (p_idea_id, auth.uid(), 'adotada',
          'Adotada por ' || coalesce(v_idea.adopter_name, 'membro')
          || ': agora está em Desenvolvimento.');
  perform public.ric_notify(
    array[v_idea.author_id] || array(select public.ric_responsible_ids()),
    'Ideia adotada no RIC',
    'RIC nº ' || v_idea.ric_number || ' foi adotada e entrou em Desenvolvimento.');
  return v_idea;
end;
$$;

revoke execute on function public.adopt_idea(uuid, text, text)
  from public, anon;
grant execute on function public.adopt_idea(uuid, text, text)
  to authenticated;

-- ---------------------------------------------------------------------
-- 7. Apresentacao no Calendario e decisao registrada na ideia
-- ---------------------------------------------------------------------
create or replace function public.schedule_ric_presentation(
  p_idea_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz default null,
  p_location text default null
)
returns public.ideas
language plpgsql
security definer
set search_path = public
as $$
declare
  v_idea public.ideas;
  v_event_id uuid;
begin
  if auth.uid() is null or not coalesce(public.is_member(), false) then
    raise exception 'É preciso estar logado como membro ativo.';
  end if;
  if p_starts_at is null then
    raise exception 'Informe a data e a hora da apresentação.';
  end if;
  select * into v_idea from public.ideas where id = p_idea_id for update;
  if not found then
    raise exception 'Ideia não encontrada.';
  end if;
  if not (v_idea.author_id = auth.uid()
          or v_idea.adopter_id = auth.uid()
          or coalesce(public.has_permission('knowledge.manage'), false)) then
    raise exception 'Só autor, adotante ou quem modera o RIC reserva a apresentação.';
  end if;

  insert into public.events (
    title, description, category, starts_at, ends_at, location,
    subsystem_id, created_by)
  values (
    'Apresentação RIC nº ' || v_idea.ric_number || ': ' || v_idea.title,
    'Pauta do RIC gerada pelo Calangoverso.',
    'Reunião', p_starts_at, p_ends_at,
    nullif(btrim(coalesce(p_location, '')), ''),
    v_idea.subsystem_id, auth.uid())
  returning id into v_event_id;

  update public.ideas
     set presentation_event_id = v_event_id
   where id = p_idea_id
  returning * into v_idea;

  insert into public.idea_events (idea_id, actor_id, event_type, detail)
  values (p_idea_id, auth.uid(), 'apresentacao',
          'Apresentação reservada no Calendário para '
          || to_char(p_starts_at at time zone 'America/Bahia',
                     'DD/MM/YYYY HH24:MI') || '.');
  perform public.ric_notify(
    array(select public.ric_responsible_ids()),
    'Apresentação do RIC reservada',
    'RIC nº ' || v_idea.ric_number || ' entrou na pauta da reunião.');
  return v_idea;
end;
$$;

revoke execute on function public.schedule_ric_presentation(
  uuid, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.schedule_ric_presentation(
  uuid, timestamptz, timestamptz, text) to authenticated;

create or replace function public.record_ric_decision(
  p_idea_id uuid,
  p_decision text,
  p_detail text
)
returns public.ideas
language plpgsql
security definer
set search_path = public
as $$
declare
  v_idea public.ideas;
  v_status text;
begin
  if auth.uid() is null or not coalesce(public.is_member(), false) then
    raise exception 'É preciso estar logado como membro ativo.';
  end if;
  if not (auth.uid() in (select public.ric_responsible_ids())
          or coalesce(public.has_permission('knowledge.manage'), false)) then
    raise exception 'Decisão do RIC é registrada pelo responsável ou por quem modera.';
  end if;
  if p_decision not in ('aprovada', 'rejeitada', 'ajustes') then
    raise exception 'Decisão inválida: aprovada, rejeitada ou ajustes.';
  end if;
  if p_detail is null or btrim(p_detail) = '' then
    raise exception 'Registre a decisão e os feedbacks da reunião.';
  end if;

  select * into v_idea from public.ideas where id = p_idea_id for update;
  if not found then
    raise exception 'Ideia não encontrada.';
  end if;
  v_status := case p_decision
    when 'aprovada' then 'execucao'
    when 'rejeitada' then 'rejeitada'
    else 'desenvolvimento'
  end;

  perform set_config('app.ric_decision', 'on', true);
  update public.ideas set status = v_status where id = p_idea_id
  returning * into v_idea;

  insert into public.idea_events (
    idea_id, actor_id, event_type, decision, detail)
  values (p_idea_id, auth.uid(), 'decisao', p_decision, btrim(p_detail));
  perform public.ric_notify(
    array[v_idea.author_id, v_idea.adopter_id],
    'Decisão registrada no RIC',
    'RIC nº ' || v_idea.ric_number || ': decisão ' || p_decision || '.');
  return v_idea;
end;
$$;

revoke execute on function public.record_ric_decision(uuid, text, text)
  from public, anon;
grant execute on function public.record_ric_decision(uuid, text, text)
  to authenticated;

create or replace function public.add_ric_feedback(
  p_idea_id uuid,
  p_detail text
)
returns public.idea_events
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event public.idea_events;
begin
  if auth.uid() is null or not coalesce(public.is_member(), false) then
    raise exception 'É preciso estar logado como membro ativo.';
  end if;
  if p_detail is null or btrim(p_detail) = '' then
    raise exception 'Escreva o feedback.';
  end if;
  if not exists (select 1 from public.ideas where id = p_idea_id) then
    raise exception 'Ideia não encontrada.';
  end if;
  insert into public.idea_events (idea_id, actor_id, event_type, detail)
  values (p_idea_id, auth.uid(), 'feedback', btrim(p_detail))
  returning * into v_event;
  return v_event;
end;
$$;

revoke execute on function public.add_ric_feedback(uuid, text)
  from public, anon;
grant execute on function public.add_ric_feedback(uuid, text)
  to authenticated;

-- ---------------------------------------------------------------------
-- 8. Importacao conferida da planilha, idempotente pelo numero
--    Recebe a previa confirmada na tela. Numero oficial preservado,
--    autor e desenvolvedor como texto historico, categoria recuperada
--    quando a aba de respostas a traz. Rodar de novo atualiza a
--    mesma ideia, nunca duplica. Sem numero, nasce numerada e guarda
--    a chave estavel da linha: reimportar atualiza a mesma ideia.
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
        nullif(v_row ->> 'change_type', ''),
        coalesce(
          array(select jsonb_array_elements_text(
            coalesce(v_row -> 'impact_categories', '[]'::jsonb))),
          '{}'),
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
        change_type = coalesce(
          nullif(v_row ->> 'change_type', ''), change_type),
        impact_categories = case
          when jsonb_array_length(
                 coalesce(v_row -> 'impact_categories', '[]'::jsonb)) > 0
          then array(select jsonb_array_elements_text(
                 v_row -> 'impact_categories'))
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
  'Importacao conferida da planilha do RIC (0058): previa humana na '
  'tela, numero oficial preservado, idempotente pelo numero e, sem '
  'numero, pela chave estavel da linha. '
  'So knowledge.manage.';

-- Reversao manual, se um dia precisar: as colunas novas podem ficar
-- sem uso; idea_events e idea_attachments guardam historico e
-- materiais, apagar perde os dois. O bucket ric-materiais idem.

-- 0059_trajetoria_piloto_funcao.sql (anexada a baseline)
-- Calangoverso: 0059 Piloto como funcao no marco da trajetoria.
--
-- Decisao de Marcelo (2026-12-27): Piloto e funcao independente do
-- cargo, tambem na trajetoria. A pessoa continua Gerente e com a
-- segunda funcao de Piloto no mesmo marco, sem precisar de um marco
-- so de Piloto nem de escolher entre cargo e funcao.
--
-- Marco antigo gravado so como Piloto continua legivel como esta:
-- a migration marca is_pilot nesses marcos e nao inventa cargo. Ao
-- editar, a pessoa escolhe o cargo da epoca e a funcao segue
-- marcada. A RPC repete a regra: role_label Piloto sempre grava
-- is_pilot, mesmo chamando direto.
--
-- Aditiva e idempotente. Sem permissao nova: a matriz segue 63 x 7.
-- SCHEMA_MIGRATION continua 0058 ate Marcelo rodar esta migration.
-- Ordem: rodar este SQL, depois da 0056, antes de subir o codigo
-- que envia p_is_pilot.

-- ---------------------------------------------------------------------
-- 1. Coluna da funcao, separada do cargo
-- ---------------------------------------------------------------------

alter table public.member_trajectory_entries
  add column if not exists is_pilot boolean not null default false;

comment on column public.member_trajectory_entries.is_pilot is
  'Funcao de Piloto neste marco da trajetoria (0059), combinavel a '
  'qualquer cargo: a pessoa continua Gerente e tambem e Piloto. '
  'Marco antigo so de Piloto foi marcado sem inventar cargo.';

-- Marco antigo so de Piloto: marca a funcao, preserva o rotulo.
update public.member_trajectory_entries
   set is_pilot = true
 where lower(btrim(role_label)) = 'piloto'
   and not is_pilot;

-- ---------------------------------------------------------------------
-- 2. RPC de escrita com a funcao
-- ---------------------------------------------------------------------
-- A assinatura ganha p_is_pilot com padrao no fim: chamada antiga
-- de nove argumentos continua resolvendo, ja na funcao nova. A
-- assinatura antiga sai antes para a chamada nao ficar ambigua
-- entre as duas. Auditoria segue sem conteudo.

drop function if exists public.save_member_trajectory_entry(
  uuid, uuid, integer, integer, text, uuid, uuid, text, boolean);

create or replace function public.save_member_trajectory_entry(
  p_id uuid,
  p_member_id uuid,
  p_month integer,
  p_year integer,
  p_role_label text,
  p_subsystem_id uuid default null,
  p_nucleo_id uuid default null,
  p_description text default null,
  p_is_current boolean default false,
  p_is_pilot boolean default false
)
returns public.member_trajectory_entries
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.member_trajectory_entries%rowtype;
  v_existing public.member_trajectory_entries%rowtype;
  v_today date := (now() at time zone 'America/Bahia')::date;
  -- Marco antigo so de Piloto nunca perde a funcao ao ser regravado
  -- sem a marca, ate a pessoa escolher o cargo da epoca.
  v_is_pilot boolean := coalesce(p_is_pilot, false)
    or lower(btrim(coalesce(p_role_label, ''))) = 'piloto';
begin
  if not public.trajectory_can_edit(p_member_id) then
    raise exception
      'Trajetoria e cadastrada pela propria pessoa. Capitania e Vice-capitania podem corrigir.';
  end if;
  if not exists (
    select 1 from public.profiles where id = p_member_id
  ) then
    raise exception 'Trajetoria: membro nao encontrado.';
  end if;
  if p_month is null or p_month < 1 or p_month > 12 then
    raise exception 'Trajetoria: escolha o mes do marco.';
  end if;
  if p_year is null or p_year < 2017 then
    raise exception
      'Trajetoria: ano a partir de 2017, quando a equipe comecou.';
  end if;
  if p_year > extract(year from v_today)::integer
     or (p_year = extract(year from v_today)::integer
       and p_month > extract(month from v_today)::integer) then
    raise exception
      'Trajetoria: marco no futuro nao entra. Cadastre quando acontecer.';
  end if;
  if p_role_label is null
     or char_length(btrim(p_role_label)) < 2
     or char_length(btrim(p_role_label)) > 80 then
    raise exception
      'Trajetoria: cargo com 2 a 80 caracteres.';
  end if;
  if p_subsystem_id is not null and p_nucleo_id is not null then
    raise exception
      'Trajetoria: escolha subsistema ou nucleo de Gestao, um dos dois.';
  end if;
  if p_subsystem_id is not null and not exists (
    select 1 from public.subsystems where id = p_subsystem_id
  ) then
    raise exception 'Trajetoria: subsistema nao encontrado.';
  end if;
  if p_nucleo_id is not null and not exists (
    select 1 from public.gestao_nucleos where id = p_nucleo_id
  ) then
    raise exception 'Trajetoria: nucleo nao encontrado.';
  end if;
  if p_description is not null
     and char_length(btrim(p_description)) > 280 then
    raise exception 'Trajetoria: descricao curta, ate 280 caracteres.';
  end if;

  if p_id is not null then
    select * into v_existing
    from public.member_trajectory_entries
    where id = p_id and member_id = p_member_id
    for update;
    if v_existing.id is null then
      raise exception 'Trajetoria: marco nao encontrado.';
    end if;
  end if;

  -- Marco atual unico: desmarca o anterior na mesma transacao,
  -- antes de gravar o novo, para o indice parcial nao recusar.
  if coalesce(p_is_current, false) then
    update public.member_trajectory_entries
       set is_current = false, updated_at = now()
     where member_id = p_member_id
       and is_current
       and (p_id is null or id <> p_id);
  end if;

  if p_id is null then
    insert into public.member_trajectory_entries (
      member_id, month, year, role_label, is_pilot, subsystem_id,
      nucleo_id, description, is_current, created_by, updated_by)
    values (
      p_member_id, p_month, p_year, btrim(p_role_label), v_is_pilot,
      p_subsystem_id, p_nucleo_id,
      nullif(btrim(coalesce(p_description, '')), ''),
      coalesce(p_is_current, false), auth.uid(), auth.uid())
    returning * into v_row;
  else
    update public.member_trajectory_entries
       set month = p_month,
           year = p_year,
           role_label = btrim(p_role_label),
           is_pilot = v_is_pilot,
           subsystem_id = p_subsystem_id,
           nucleo_id = p_nucleo_id,
           description = nullif(btrim(coalesce(p_description, '')), ''),
           is_current = coalesce(p_is_current, false),
           updated_by = auth.uid(),
           updated_at = now()
     where id = p_id
    returning * into v_row;
  end if;

  insert into public.audit_logs (
    actor_id, table_name, record_id, action, details)
  values (
    auth.uid(), 'member_trajectory_entries', v_row.id::text,
    case when p_id is null then 'INSERT' else 'UPDATE' end,
    jsonb_build_object(
      'member_id', p_member_id,
      'correcao_de_terceiro', auth.uid() <> p_member_id));

  return v_row;
end;
$$;

revoke execute on function public.save_member_trajectory_entry(
  uuid, uuid, integer, integer, text, uuid, uuid, text, boolean,
  boolean)
  from public, anon;
grant execute on function public.save_member_trajectory_entry(
  uuid, uuid, integer, integer, text, uuid, uuid, text, boolean,
  boolean)
  to authenticated;

comment on function public.save_member_trajectory_entry(
  uuid, uuid, integer, integer, text, uuid, uuid, text, boolean,
  boolean) is
  'Grava marco da trajetoria (0056, Piloto na 0059): cargo e '
  'funcao de Piloto combinaveis no mesmo marco, com auditoria sem '
  'conteudo. Marco antigo so de Piloto mantem a funcao marcada.';

-- Rollback: dropar a coluna apaga a marca de Piloto dos marcos e a
-- RPC volta a ser a da 0056. Os marcos em si nao sao apagados.

-- 0060_ric_projeto_execucao.sql (anexada a baseline)
-- Calangoverso: 0060, RIC vira projeto de execucao (C1 dos
-- cronogramas micro e macro, aprovada por Marcelo em 2026-12-27).
--
-- Ideia aprovada em Execucao ganha projeto com confirmacao humana:
-- vinculo unico ideia e projeto, passos do template virando tarefas
-- rascunho sem prazo nem responsavel inventados, dependencia em
-- cadeia como sugestao desligavel. Nada nasce sozinho e nada e
-- comprado por automacao. O RIC continua dono da ideia; Projetos e
-- dono da execucao.
--
-- Aditiva e idempotente. Sem permissao nova: a matriz segue 63 x 7.
-- SCHEMA_MIGRATION continua 0059 ate Marcelo rodar as migrations
-- 0060 a 0064, nesta ordem, antes de subir o codigo.

alter table public.ideas
  add column if not exists project_id uuid
    references public.projects (id) on delete set null;

create unique index if not exists ideas_project_unique_idx
  on public.ideas (project_id) where project_id is not null;

comment on column public.ideas.project_id is
  'Projeto de execucao nascido da ideia (0060, C1): vinculo unico, '
  'criado so com confirmacao humana pela RPC create_project_from_idea.';

-- Historico ganha o evento do projeto de execucao.
alter table public.idea_events
  drop constraint if exists idea_events_event_type_check;
alter table public.idea_events
  add constraint idea_events_event_type_check
  check (event_type in (
    'submetida', 'adotada', 'status', 'decisao', 'feedback',
    'apresentacao', 'importada', 'reativada', 'projeto'));

-- ---------------------------------------------------------------------
-- Criacao do projeto a partir da ideia aprovada
-- Quem pode: projects.manage, knowledge.manage, adotante ou autor.
-- A ideia precisa estar em Execucao e ainda sem projeto. Os passos
-- do mapeamento da acao viram tarefas rascunho em backlog, sem prazo
-- e sem responsavel: quem cria distribui datas e pessoas depois.
-- ---------------------------------------------------------------------
create or replace function public.create_project_from_idea(
  p_idea_id uuid,
  p_prototype_id uuid default null,
  p_chain boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_idea public.ideas%rowtype;
  v_project_id uuid;
  v_step text;
  v_task_id uuid;
  v_previous_id uuid := null;
  v_count integer := 0;
  v_name text;
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'Projeto da ideia exige membro ativo logado.';
  end if;
  select * into v_idea from public.ideas
   where id = p_idea_id for update;
  if not found then
    raise exception 'Ideia nao encontrada.';
  end if;
  if v_idea.project_id is not null then
    raise exception 'Esta ideia ja tem projeto de execucao ligado.';
  end if;
  if v_idea.status <> 'execucao' then
    raise exception 'Projeto nasce de ideia aprovada em Execucao.';
  end if;
  if not (
    coalesce(public.has_permission('projects.manage'), false)
    or coalesce(public.has_permission('knowledge.manage'), false)
    or coalesce(v_idea.adopter_id = auth.uid(), false)
    or coalesce(v_idea.author_id = auth.uid(), false)
  ) then
    raise exception
      'Criar o projeto e de quem gerencia projetos, modera o RIC, adotou ou submeteu a ideia.';
  end if;
  if p_prototype_id is not null and not exists (
    select 1 from public.prototypes
     where id = p_prototype_id and status <> 'Aposentado'
  ) then
    raise exception 'Prototipo ativo nao encontrado para o projeto.';
  end if;

  v_name := case when v_idea.ric_number is not null
    then 'RIC nº ' || v_idea.ric_number || ': ' || v_idea.title
    else 'RIC: ' || v_idea.title end;

  insert into public.projects (
    name, description, subsystem_id, prototype_id, status,
    owner_id, starts_at, ends_at)
  values (
    v_name,
    coalesce(v_idea.objective, v_idea.description),
    v_idea.subsystem_id,
    p_prototype_id,
    'Planejado',
    v_idea.adopter_id,
    null,
    case when v_idea.implementation_date is not null
      then (v_idea.implementation_date::timestamp + interval '12 hours')
        at time zone 'America/Bahia'
      else null end)
  returning id into v_project_id;

  for v_step in
    select btrim(regexp_replace(line, '^\s*(?:[-*•]|\d+\s*[.)-])\s*', ''))
      from regexp_split_to_table(
        coalesce(v_idea.action_steps, ''), E'\r?\n') as line
     where btrim(line) <> ''
  loop
    insert into public.tasks (
      title, project_id, subsystem_id, status, priority,
      assignee_ids, due_at, starts_at, is_milestone,
      depends_on_ids, created_by)
    values (
      left(v_step, 280), v_project_id, v_idea.subsystem_id,
      'backlog', 'media', '{}', null, null, false,
      case when coalesce(p_chain, true) and v_previous_id is not null
        then array[v_previous_id] else '{}'::uuid[] end,
      auth.uid())
    returning id into v_task_id;
    v_previous_id := v_task_id;
    v_count := v_count + 1;
  end loop;

  update public.ideas set project_id = v_project_id
   where id = v_idea.id;

  insert into public.idea_events (idea_id, actor_id, event_type, detail)
  values (v_idea.id, auth.uid(), 'projeto',
    'Projeto de execucao criado com ' || v_count
    || ' tarefas rascunho dos passos do template, sem prazo nem responsavel inventados.');

  insert into public.notifications (user_id, title, body, href)
  select distinct u, 'Projeto do RIC criado',
    v_name || ' entrou em Projetos com ' || v_count || ' tarefas rascunho.',
    '/projetos/' || v_project_id
    from unnest(array[v_idea.author_id, v_idea.adopter_id]) as u
   where u is not null and u is distinct from auth.uid();

  return v_project_id;
end;
$$;

revoke execute on function public.create_project_from_idea(uuid, uuid, boolean)
  from public, anon;
grant execute on function public.create_project_from_idea(uuid, uuid, boolean)
  to authenticated;

comment on function public.create_project_from_idea(uuid, uuid, boolean) is
  'Cria o projeto de execucao da ideia aprovada (0060, C1), com '
  'confirmacao humana, passos virando tarefas rascunho sem prazo nem '
  'responsavel inventados e vinculo unico na ideia.';

-- Rollback: dropar a RPC e a coluna apaga so o vinculo; projeto e
-- tarefas criados continuam existindo como registros comuns.

-- 0061_macro_prototipo.sql (anexada a baseline)
-- Calangoverso: 0061, cronograma macro do prototipo (C2 dos
-- cronogramas micro e macro, aprovada por Marcelo em 2026-12-27).
--
-- Data alvo do carro confirmada por pessoa, vinda da competicao
-- ligada ou manual declarada, com a origem gravada. Catalogo fixo
-- editavel de marcos de integracao, semeado com a escada da equipe;
-- marco de integracao e tarefa marco com integration_key. O macro
-- se monta dos projetos ligados, sem cadastro duplicado.
--
-- Aditiva e idempotente. Sem permissao nova: a matriz segue 63 x 7.
-- Ordem: depois da 0060, antes de subir o codigo.

alter table public.prototypes
  add column if not exists target_date date,
  add column if not exists target_competition_id uuid
    references public.competitions (id) on delete set null,
  add column if not exists target_source text;

alter table public.prototypes
  drop constraint if exists prototypes_target_source_check;
alter table public.prototypes
  add constraint prototypes_target_source_check
  check (target_source is null
    or target_source in ('competicao', 'manual'));
alter table public.prototypes
  drop constraint if exists prototypes_target_consistency_check;
alter table public.prototypes
  add constraint prototypes_target_consistency_check
  check (
    (target_date is null and target_source is null
      and target_competition_id is null)
    or (target_date is not null and target_source = 'manual'
      and target_competition_id is null)
    or (target_date is not null and target_source = 'competicao'
      and target_competition_id is not null));

comment on column public.prototypes.target_date is
  'Data alvo do cronograma macro (0061, C2), confirmada por pessoa. '
  'A competicao ligada sugere; nada grava sem confirmacao.';

alter table public.tasks
  add column if not exists integration_key text;

create index if not exists tasks_integration_key_idx
  on public.tasks (integration_key) where integration_key is not null;

comment on column public.tasks.integration_key is
  'Marco de integracao do macro (0061, C2): chave do catalogo '
  'schedule_milestone_catalog, so em tarefa marco.';

-- ---------------------------------------------------------------------
-- Catalogo da escada de integracao
-- Leitura da equipe; escrita da Capitania e Vice-capitania, porque a
-- escada se repete a cada carro e o aprendizado fica no catalogo.
-- ---------------------------------------------------------------------
create table if not exists public.schedule_milestone_catalog (
  id uuid primary key default gen_random_uuid(),
  key text not null unique
    check (key ~ '^[a-z0-9_]{2,60}$'),
  label text not null check (char_length(btrim(label)) between 2 and 80),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.schedule_milestone_catalog is
  'Catalogo de marcos de integracao do macro (0061, C2): escada fixa '
  'da equipe, editavel pela Capitania.';

insert into public.schedule_milestone_catalog (key, label, sort_order)
values
  ('projeto_congelado', 'Projeto congelado', 0),
  ('estrutura_pronta', 'Estrutura pronta', 1),
  ('carro_montado', 'Carro montado', 2),
  ('carro_andando', 'Carro andando', 3),
  ('testes', 'Testes', 4),
  ('caixa_fechada', 'Caixa fechada', 5)
on conflict (key) do nothing;

alter table public.schedule_milestone_catalog enable row level security;

revoke all on public.schedule_milestone_catalog from anon, authenticated;
grant select, insert, update, delete
  on public.schedule_milestone_catalog to authenticated;

drop policy if exists schedule_milestone_catalog_select
  on public.schedule_milestone_catalog;
create policy schedule_milestone_catalog_select
  on public.schedule_milestone_catalog
  for select to authenticated
  using (auth.uid() is not null and public.is_member());

drop policy if exists schedule_milestone_catalog_write
  on public.schedule_milestone_catalog;
create policy schedule_milestone_catalog_write
  on public.schedule_milestone_catalog
  for all to authenticated
  using (exists (
    select 1
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      join public.profiles p on p.id = ur.user_id
     where ur.user_id = auth.uid()
       and r.slug in ('capitania', 'vice-capitania')
       and p.status = 'ativo'))
  with check (exists (
    select 1
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      join public.profiles p on p.id = ur.user_id
     where ur.user_id = auth.uid()
       and r.slug in ('capitania', 'vice-capitania')
       and p.status = 'ativo'));

drop trigger if exists audit_schedule_milestone_catalog
  on public.schedule_milestone_catalog;
create trigger audit_schedule_milestone_catalog
  after insert or update or delete on public.schedule_milestone_catalog
  for each row execute function public.log_audit();

-- Rollback: dropar catalogo e colunas apaga data alvo e a marca de
-- integracao dos marcos; tarefas e projetos continuam existindo.

-- 0062_linha_de_base.sql (anexada a baseline)
-- Calangoverso: 0062, linha de base e escorregamento (C3 dos
-- cronogramas micro e macro, aprovada por Marcelo em 2026-12-27).
--
-- Foto do plano aprovado do projeto: prazos de projeto, marcos e
-- tarefas guardados em snapshot, com quem aprovou e quando.
-- Replanejar cria outra foto declarada; a anterior nunca e apagada
-- nem editada. Sem EVM completo: a leitura e adiantado, no ritmo ou
-- atrasado, com dias de escorregamento, em lib/cronogramas.ts.
--
-- Aditiva e idempotente. Sem permissao nova: a matriz segue 63 x 7.
-- Ordem: depois da 0061, antes de subir o codigo.

create table if not exists public.project_baselines (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null
    references public.projects (id) on delete cascade,
  label text not null
    check (char_length(btrim(label)) between 2 and 120),
  approved_by uuid references public.profiles (id) on delete set null,
  approved_at timestamptz not null default now(),
  snapshot jsonb not null
    check (jsonb_typeof(snapshot) = 'object'
      and snapshot ? 'project' and snapshot ? 'tasks'),
  created_at timestamptz not null default now()
);

create index if not exists project_baselines_project_idx
  on public.project_baselines (project_id, approved_at desc);

comment on table public.project_baselines is
  'Foto do plano aprovado do projeto (0062, C3): linha de base '
  'imutavel com prazos de projeto, marcos e tarefas no snapshot. '
  'Replanejar cria outra; a anterior nunca e apagada nem editada.';

alter table public.project_baselines enable row level security;

revoke all on public.project_baselines from anon, authenticated;
grant select, insert on public.project_baselines to authenticated;

drop policy if exists project_baselines_select
  on public.project_baselines;
create policy project_baselines_select
  on public.project_baselines
  for select to authenticated
  using (auth.uid() is not null and public.is_member()
    and coalesce(public.has_permission('projects.view'), false));

-- Aprovar plano e de quem gerencia projetos, e a foto nasce com o
-- autor sendo quem chama. Sem update nem delete: imutavel por RLS.
drop policy if exists project_baselines_insert
  on public.project_baselines;
create policy project_baselines_insert
  on public.project_baselines
  for insert to authenticated
  with check (auth.uid() is not null
    and approved_by = auth.uid()
    and coalesce(public.has_permission('projects.manage'), false));

drop trigger if exists audit_project_baselines
  on public.project_baselines;
create trigger audit_project_baselines
  after insert on public.project_baselines
  for each row execute function public.log_audit();

-- Rollback: dropar a tabela apaga as fotos do plano; projetos e
-- tarefas nao sao tocados.

-- 0063_cadencia_semanal_wip.sql (anexada a baseline)
-- Calangoverso: 0063, cadencia semanal e WIP (C4 dos cronogramas
-- micro e macro, aprovada por Marcelo em 2026-12-27).
--
-- Compromisso da semana na tarefa, limite de em andamento por
-- subsistema configuravel pela lideranca com aviso sem trava, dia de
-- virada do ciclo da reuniao e limite por pessoa. Sem sprint
-- fechado, sem story point, sem cerimonia obrigatoria no sistema.
--
-- Aditiva e idempotente. Sem permissao nova: a matriz segue 63 x 7.
-- Ordem: depois da 0062, antes de subir o codigo.

alter table public.tasks
  add column if not exists committed_week_start date;

create index if not exists tasks_committed_week_idx
  on public.tasks (committed_week_start)
  where committed_week_start is not null;

comment on column public.tasks.committed_week_start is
  'Compromisso da semana (0063, C4): inicio civil da semana do ciclo '
  'escolhida na reuniao. Nulo e fora do compromisso.';

create table if not exists public.subsystem_wip_limits (
  id uuid primary key default gen_random_uuid(),
  subsystem_id uuid not null unique
    references public.subsystems (id) on delete cascade,
  wip_limit integer not null check (wip_limit between 1 and 50),
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.subsystem_wip_limits is
  'Limite de trabalho em andamento por subsistema (0063, C4): '
  'configuravel pela lideranca, aviso visual sem trava. Sem linha, '
  'vale o padrao conservador declarado na tela.';

create table if not exists public.schedule_settings (
  id uuid primary key default gen_random_uuid(),
  week_start_day integer not null default 1
    check (week_start_day between 0 and 6),
  person_wip_limit integer not null default 3
    check (person_wip_limit between 1 and 20),
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.schedule_settings is
  'Cadencia semanal (0063, C4): dia de virada do ciclo da reuniao '
  '(0 domingo a 6 sabado) e limite de em andamento por pessoa. '
  'Linha unica criada pela lideranca.';

alter table public.subsystem_wip_limits enable row level security;
alter table public.schedule_settings enable row level security;

revoke all on public.subsystem_wip_limits from anon, authenticated;
grant select, insert, update, delete
  on public.subsystem_wip_limits to authenticated;
revoke all on public.schedule_settings from anon, authenticated;
grant select, insert, update, delete
  on public.schedule_settings to authenticated;

drop policy if exists subsystem_wip_limits_select
  on public.subsystem_wip_limits;
create policy subsystem_wip_limits_select
  on public.subsystem_wip_limits
  for select to authenticated
  using (auth.uid() is not null and public.is_member());

drop policy if exists subsystem_wip_limits_write
  on public.subsystem_wip_limits;
create policy subsystem_wip_limits_write
  on public.subsystem_wip_limits
  for all to authenticated
  using (coalesce(public.has_permission('projects.manage'), false))
  with check (coalesce(public.has_permission('projects.manage'), false));

drop policy if exists schedule_settings_select
  on public.schedule_settings;
create policy schedule_settings_select
  on public.schedule_settings
  for select to authenticated
  using (auth.uid() is not null and public.is_member());

drop policy if exists schedule_settings_write
  on public.schedule_settings;
create policy schedule_settings_write
  on public.schedule_settings
  for all to authenticated
  using (coalesce(public.has_permission('projects.manage'), false))
  with check (coalesce(public.has_permission('projects.manage'), false));

drop trigger if exists audit_subsystem_wip_limits
  on public.subsystem_wip_limits;
create trigger audit_subsystem_wip_limits
  after insert or update or delete on public.subsystem_wip_limits
  for each row execute function public.log_audit();

drop trigger if exists audit_schedule_settings
  on public.schedule_settings;
create trigger audit_schedule_settings
  after insert or update or delete on public.schedule_settings
  for each row execute function public.log_audit();

-- Rollback: dropar tabelas e a coluna apaga compromisso e limites;
-- tarefas continuam existindo sem a marca da semana.

-- 0064_compras_datas_automacoes.sql (anexada a baseline)
-- Calangoverso: 0064, compras com data e automacoes enxutas (C5 dos
-- cronogramas micro e macro, aprovada por Marcelo em 2026-12-27).
--
-- Data de necessidade e previsao de entrega na compra: entrega
-- depois da necessidade ou do marco ligado aparece como risco
-- declarado e avisa solicitante e dono do projeto. Dependencia
-- liberada avisa quem esperava. Marco aberto vencendo em sete dias
-- ou vencido avisa o dono do projeto ao ser cadastrado ou remarcado.
-- Automacao nao le lembrete de ninguem e nao remarca prazo sozinha:
-- mostra o impacto, quem decide e a pessoa.
--
-- Limite declarado: aviso por passagem do tempo (prazo que entra na
-- janela sem nenhuma escrita) pede rotina agendada e nao entra aqui;
-- os avisos nascem de escrita no registro, na hora.
--
-- Aditiva e idempotente. Sem permissao nova: a matriz segue 63 x 7.
-- Ordem: depois da 0063, antes de subir o codigo. E a ultima das
-- cinco: rodadas as 0060 a 0064 nesta ordem, o codigo pode subir.

alter table public.purchase_requests
  add column if not exists needed_by date,
  add column if not exists expected_delivery_at date;

create index if not exists purchase_requests_needed_by_idx
  on public.purchase_requests (needed_by)
  where needed_by is not null;

comment on column public.purchase_requests.needed_by is
  'Data de necessidade do material (0064, C5). Sem data, a compra '
  'fica fora do cronograma, declarada como buraco.';
comment on column public.purchase_requests.expected_delivery_at is
  'Previsao de entrega (0064, C5). Depois da necessidade ou do '
  'marco ligado, vira risco declarado, nunca remarcacao automatica.';

-- ---------------------------------------------------------------------
-- Dependencia liberada: tarefa concluida avisa responsaveis de quem
-- esperava so por ela e agora esta liberado.
-- ---------------------------------------------------------------------
create or replace function public.notify_dependency_released()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'concluido'
     and (tg_op = 'INSERT' or old.status is distinct from 'concluido') then
    insert into public.notifications (user_id, title, body, href)
    select distinct u, 'Dependência liberada',
      '"' || dependent.title || '" não espera mais "' || new.title || '".',
      '/projetos?tarefa=' || dependent.id
      from public.tasks dependent
      cross join lateral unnest(dependent.assignee_ids) as u
     where dependent.status <> 'concluido'
       and new.id = any (dependent.depends_on_ids)
       and not exists (
         select 1 from public.tasks dep
          where dep.id = any (dependent.depends_on_ids)
            and dep.status <> 'concluido')
       and u is distinct from auth.uid();
  end if;
  return new;
end;
$$;

revoke execute on function public.notify_dependency_released()
  from public, anon, authenticated;

drop trigger if exists notify_dependency_released on public.tasks;
create trigger notify_dependency_released
  after insert or update of status on public.tasks
  for each row execute function public.notify_dependency_released();

-- ---------------------------------------------------------------------
-- Marco em risco: marco aberto vencido ou vencendo em sete dias
-- avisa o dono do projeto ao nascer ou ser remarcado.
-- ---------------------------------------------------------------------
create or replace function public.notify_milestone_risk()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
  v_today date := (now() at time zone 'America/Bahia')::date;
begin
  if new.is_milestone and new.status <> 'concluido'
     and new.due_at is not null
     and (new.due_at at time zone 'America/Bahia')::date
       <= v_today + 7
     and (tg_op = 'INSERT'
       or old.due_at is distinct from new.due_at
       or old.is_milestone is distinct from new.is_milestone
       or old.status is distinct from new.status) then
    select owner_id into v_owner from public.projects
     where id = new.project_id;
    if v_owner is not null and v_owner is distinct from auth.uid() then
      insert into public.notifications (user_id, title, body, href)
      values (v_owner, 'Marco em risco',
        '"' || new.title || '" vence em '
        || to_char((new.due_at at time zone 'America/Bahia')::date,
             'DD/MM/YYYY')
        || '. Confira o cronograma do projeto.',
        '/projetos?visao=macro');
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.notify_milestone_risk()
  from public, anon, authenticated;

drop trigger if exists notify_milestone_risk on public.tasks;
create trigger notify_milestone_risk
  after insert or update of due_at, is_milestone, status on public.tasks
  for each row execute function public.notify_milestone_risk();

-- ---------------------------------------------------------------------
-- Compra que chega depois da necessidade ou do prazo ligado avisa
-- solicitante e dono do projeto. Risco declarado, sem remarcacao.
-- ---------------------------------------------------------------------
create or replace function public.notify_purchase_schedule_risk()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reference date;
  v_owner uuid;
begin
  if new.status in ('recebida', 'rejeitada', 'cancelada')
     or new.expected_delivery_at is null then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and old.expected_delivery_at is not distinct from new.expected_delivery_at
     and old.needed_by is not distinct from new.needed_by
     and old.task_id is not distinct from new.task_id
     and old.project_id is not distinct from new.project_id then
    return new;
  end if;
  select least(
    new.needed_by,
    (select (t.due_at at time zone 'America/Bahia')::date
       from public.tasks t where t.id = new.task_id),
    (select (p.ends_at at time zone 'America/Bahia')::date
       from public.projects p where p.id = new.project_id))
    into v_reference;
  if v_reference is not null
     and new.expected_delivery_at > v_reference then
    select owner_id into v_owner from public.projects
     where id = new.project_id;
    insert into public.notifications (user_id, title, body, href)
    select distinct u, 'Compra chega depois do necessário',
      '"' || new.title || '" tem entrega prevista para '
      || to_char(new.expected_delivery_at, 'DD/MM/YYYY')
      || ', depois de ' || to_char(v_reference, 'DD/MM/YYYY') || '.',
      '/financeiro?aba=compras'
      from unnest(array[new.requested_by, v_owner]) as u
     where u is not null and u is distinct from auth.uid();
  end if;
  return new;
end;
$$;

revoke execute on function public.notify_purchase_schedule_risk()
  from public, anon, authenticated;

drop trigger if exists notify_purchase_schedule_risk
  on public.purchase_requests;
create trigger notify_purchase_schedule_risk
  after insert or update of expected_delivery_at, needed_by,
    task_id, project_id, status
  on public.purchase_requests
  for each row execute function public.notify_purchase_schedule_risk();

-- Rollback: dropar gatilhos e colunas apaga datas e avisos novos;
-- compras e tarefas continuam existindo.
