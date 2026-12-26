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
