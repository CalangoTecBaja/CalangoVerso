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
