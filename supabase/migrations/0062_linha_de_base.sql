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
