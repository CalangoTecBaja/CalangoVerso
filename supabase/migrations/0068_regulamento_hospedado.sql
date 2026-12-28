-- Regulamento hospedado no site (2026-12-27): o PDF sai do link do
-- Google e passa a morar no bucket privado documentos, prefixo
-- regulamento/, ligado em documents.storage_path. Leitura online e
-- download saem do site por URL assinada da sessão, para todo membro
-- aprovado, trainee incluído. Link externo cadastrado nunca é
-- incorporado pela aba.
--
-- Aditiva e idempotente. Rodar depois da 0067 e antes do deploy do
-- código desta onda. Sem permissão nova e sem mudar a matriz: leitura
-- do regulamento usa dashboard.view, que todo cargo ativo já tem;
-- escrita continua engineering.manage, de quem gerencia a
-- documentação, só nos prefixos conhecidos do bucket.
-- SCHEMA_MIGRATION continua o aplicado em produção até Marcelo rodar
-- e confirmar.

-- Documento do regulamento legível por todo membro aprovado: a
-- política geral de documents pede engineering.view, que o trainee
-- não tem, e a aba Regulamento é para todos. Política adicional só
-- para a linha do regulamento; o resto da documentação não muda.
drop policy if exists documents_regulamento_select on public.documents;
create policy documents_regulamento_select on public.documents
  for select to authenticated
  using (public.has_permission('dashboard.view')
         and doc_type = 'Regulamento');

-- Bucket privado: leitura do prefixo regulamento/ para todo membro
-- aprovado; o restante do bucket continua engineering.view.
drop policy if exists "documentos_select" on storage.objects;
create policy "documentos_select" on storage.objects for select to authenticated
  using (bucket_id = 'documentos'
         and (public.has_permission('engineering.view')
              or (public.has_permission('dashboard.view')
                  and name like 'regulamento/%')));

-- Escrita só de quem gerencia a documentação, nos prefixos
-- conhecidos: modelo-cad, manuais e agora regulamento.
drop policy if exists "documentos_insert" on storage.objects;
create policy "documentos_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'documentos'
              and public.has_permission('engineering.manage')
              and (name like 'modelo-cad/%' or name like 'manuais/%'
                   or name like 'regulamento/%'));

drop policy if exists "documentos_update" on storage.objects;
create policy "documentos_update" on storage.objects for update to authenticated
  using (bucket_id = 'documentos'
         and public.has_permission('engineering.manage')
         and (name like 'modelo-cad/%' or name like 'manuais/%'
              or name like 'regulamento/%'))
  with check (bucket_id = 'documentos'
              and public.has_permission('engineering.manage')
              and (name like 'modelo-cad/%' or name like 'manuais/%'
                   or name like 'regulamento/%'));

drop policy if exists "documentos_delete" on storage.objects;
create policy "documentos_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'documentos'
         and public.has_permission('engineering.manage')
         and (name like 'modelo-cad/%' or name like 'manuais/%'
              or name like 'regulamento/%'));

comment on policy documents_regulamento_select on public.documents is
  'Regulamento legível por todo membro aprovado (dashboard.view), '
  'trainee incluído; o PDF hospedado fica no bucket privado, prefixo '
  'regulamento/, e só abre por URL assinada da sessão.';
