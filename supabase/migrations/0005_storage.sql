-- Calangoverso — 0005: buckets privados do Storage.
-- Nenhum bucket público: documento da equipe só com sessão e permissão.
insert into storage.buckets (id, name, public)
values
  ('documentos', 'documentos', false),
  ('avatars', 'avatars', false),
  ('competicoes', 'competicoes', false)
on conflict (id) do nothing;

-- Documentos técnicos: leitura engineering.view, escrita engineering.manage.
create policy "documentos_select" on storage.objects for select to authenticated
  using (bucket_id = 'documentos' and public.has_permission('engineering.view'));
create policy "documentos_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'documentos' and public.has_permission('engineering.manage'));
create policy "documentos_update" on storage.objects for update to authenticated
  using (bucket_id = 'documentos' and public.has_permission('engineering.manage'))
  with check (bucket_id = 'documentos' and public.has_permission('engineering.manage'));
create policy "documentos_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'documentos' and public.has_permission('engineering.manage'));

-- Avatares: membro ativo lê; cada um escreve na própria pasta (<uid>/...).
create policy "avatars_select" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and public.is_member());
create policy "avatars_write_own" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatars_update_own" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatars_delete_own" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- Competições: leitura competitions.view, escrita competitions.manage.
create policy "competicoes_select" on storage.objects for select to authenticated
  using (bucket_id = 'competicoes' and public.has_permission('competitions.view'));
create policy "competicoes_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'competicoes' and public.has_permission('competitions.manage'));
create policy "competicoes_update" on storage.objects for update to authenticated
  using (bucket_id = 'competicoes' and public.has_permission('competitions.manage'))
  with check (bucket_id = 'competicoes' and public.has_permission('competitions.manage'));
create policy "competicoes_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'competicoes' and public.has_permission('competitions.manage'));
