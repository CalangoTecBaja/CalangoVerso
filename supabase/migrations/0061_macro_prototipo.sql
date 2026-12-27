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
