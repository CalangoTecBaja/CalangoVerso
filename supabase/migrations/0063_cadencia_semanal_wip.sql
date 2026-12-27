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
