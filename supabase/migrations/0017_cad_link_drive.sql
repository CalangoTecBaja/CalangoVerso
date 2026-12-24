-- Calangoverso — 0017: Modelo CAD otimizado + arquivo completo no Drive
-- (2026-12-24). O GLB real passa de 100 MB e o Storage Free recusa >50 MB:
-- o site otimiza/simplifica o GLB no navegador e sobe a prévia leve;
-- o arquivo completo fica no Google Drive, com o link guardado aqui.
--
-- Colunas novas em cad_models (aditivas, nada destrutivo):
--   external_url        link https do arquivo completo (Drive/Docs)
--   original_size_bytes tamanho do arquivo original antes da otimização
-- size_bytes continua sendo o tamanho do arquivo NO STORAGE (otimizado).
-- O guard passa a tratar as duas como metadados de origem imutáveis.

alter table public.cad_models
  add column if not exists external_url text
    check (external_url is null or external_url ~ '^https://(drive|docs)\.google\.com/'),
  add column if not exists original_size_bytes bigint
    check (original_size_bytes is null or original_size_bytes > 0);

create or replace function public.guard_cad_model()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.is_current then
      raise exception 'Modelo novo nasce como versão; use set_current_cad_model para torná-lo atual.';
    end if;
    return new;
  end if;
  if new.is_current is distinct from old.is_current
     and coalesce(current_setting('app.cad_rpc', true), '') <> 'on' then
    raise exception 'Trocar o modelo atual só pela RPC set_current_cad_model (transacional).';
  end if;
  if new.storage_path is distinct from old.storage_path
     or new.bucket is distinct from old.bucket
     or new.uploaded_by is distinct from old.uploaded_by
     or new.original_filename is distinct from old.original_filename
     or new.format is distinct from old.format
     or new.size_bytes is distinct from old.size_bytes
     or new.external_url is distinct from old.external_url
     or new.original_size_bytes is distinct from old.original_size_bytes then
    raise exception 'Metadados de origem do arquivo CAD são imutáveis; envie uma nova versão.';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
