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
