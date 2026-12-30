-- Calangoverso: 0078, cenarios do dimensionamento de freios.
--
-- Pedido de Marcelo (2026-12-30): a planilha
-- Dimensionamento_Freio_Baja.xlsx vira calculadora dentro do
-- espaco de Freios, com entradas, resultado imediato e status por
-- verificacao. Esta migration guarda so o cenario nomeado: entradas
-- e status de cada dado em jsonb, para reabrir, comparar e exportar.
-- O calculo continua no cliente, na biblioteca pura
-- lib/freios-dimensionamento.ts, com as formulas da planilha.
--
-- Leitura com engineering.view e escrita com engineering.manage, no
-- padrao do modelo CAD (0008). Sem permissao nova: matriz intacta.
-- Aditiva e idempotente. Rodar antes do deploy do codigo.

create table if not exists public.brake_sizing_scenarios (
  id uuid primary key default gen_random_uuid(),
  subsystem_id uuid not null
    references public.subsystems (id) on delete restrict,
  name text not null check (length(trim(name)) > 0),
  notes text,
  inputs jsonb not null default '{}'::jsonb,
  input_status jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists brake_sizing_scenarios_subsystem_idx
  on public.brake_sizing_scenarios (subsystem_id, updated_at desc);

alter table public.brake_sizing_scenarios enable row level security;

drop policy if exists brake_sizing_scenarios_select
  on public.brake_sizing_scenarios;
create policy brake_sizing_scenarios_select
  on public.brake_sizing_scenarios for select to authenticated
  using (auth.uid() is not null
    and public.has_permission('engineering.view'));

drop policy if exists brake_sizing_scenarios_insert
  on public.brake_sizing_scenarios;
create policy brake_sizing_scenarios_insert
  on public.brake_sizing_scenarios for insert to authenticated
  with check (auth.uid() is not null
    and public.has_permission('engineering.manage')
    and created_by = auth.uid());

drop policy if exists brake_sizing_scenarios_update
  on public.brake_sizing_scenarios;
create policy brake_sizing_scenarios_update
  on public.brake_sizing_scenarios for update to authenticated
  using (auth.uid() is not null
    and public.has_permission('engineering.manage'))
  with check (auth.uid() is not null
    and public.has_permission('engineering.manage'));

drop policy if exists brake_sizing_scenarios_delete
  on public.brake_sizing_scenarios;
create policy brake_sizing_scenarios_delete
  on public.brake_sizing_scenarios for delete to authenticated
  using (auth.uid() is not null
    and public.has_permission('engineering.manage'));

drop trigger if exists audit_brake_sizing_scenarios
  on public.brake_sizing_scenarios;
create trigger audit_brake_sizing_scenarios
  after insert or update or delete on public.brake_sizing_scenarios
  for each row execute function public.log_audit();

comment on table public.brake_sizing_scenarios is
  'Cenarios nomeados do dimensionamento de freios (0078): entradas '
  'e status de cada dado da planilha, leitura engineering.view e '
  'escrita engineering.manage. Calculo no cliente.';
