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
