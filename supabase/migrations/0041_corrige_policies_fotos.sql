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
