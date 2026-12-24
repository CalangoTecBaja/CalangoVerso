-- Calangoverso — 0008: Modelo CAD (aba /modelo-cad, 2026-12-23).
-- Rode DEPOIS de 0001 → 0002 → 0003 → 0004 → 0005 → 0006 → 0007. Não quebra
-- as anteriores: só adiciona a tabela public.cad_models, uma RPC e triggers.
-- Nenhuma permissão nova (matriz segue com 9 cargos / 44 permissões):
--   ver/baixar o modelo  = engineering.view
--   enviar/trocar o atual = engineering.manage
-- (as mesmas de documentos/engenharia; Financeiro/Pilotos intactos).
--
-- Conteúdo:
--   1. cad_models: metadados e versões do modelo CAD (nome, arquivo
--      original, formato, tamanho, caminho no Storage, subsistema opcional
--      quando o arquivo é de um subsistema só, protótipo opcional,
--      is_current, uploaded_by, timestamps). Histórico = linhas antigas com
--      is_current = false; no máximo UM atual (índice único parcial).
--   2. Arquivo no bucket privado 'documentos' da 0005 (prefixo
--      'modelo-cad/'): as políticas de lá já são exatamente
--      engineering.view (leitura) / engineering.manage (escrita), então
--      nenhum bucket novo é criado nem política duplicada. Download e
--      pré-visualização usam URL assinada gerada pela aplicação.
--   3. RPC set_current_cad_model: troca do modelo atual transacional
--      (desmarca o anterior e marca o novo na mesma transação, com lock),
--      só com engineering.manage e sessão válida. Update direto de
--      is_current é bloqueado por trigger (flag transacional da RPC,
--      mesmo padrão do estoque na 0004).
--   4. RLS negando sessão nula explicitamente + auditoria pelo log_audit()
--      existente (0004). Sem policy de delete: histórico de versões não é
--      apagado pela aplicação (exclusão, se um dia necessária, é operação
--      administrativa consciente no painel/SQL, registrada na auditoria
--      quando feita por trigger — aqui, sem policy, nem admin apaga via API).
--
-- Formatos: GLB/GLTF/STL/OBJ têm pré-visualização no navegador; STEP/STP e
-- outros CAD nativos são aceitos para armazenar/baixar, sem preview fingido
-- (a aplicação avisa e orienta exportar GLB/STL/OBJ do software CAD).

-- ---------------------------------------------------------------------------
-- 1. Tabela de metadados/versões
-- ---------------------------------------------------------------------------
create table if not exists public.cad_models (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  original_filename text not null,
  format text not null
    check (format ~ '^[a-z0-9_]{2,10}$'),
  size_bytes bigint not null check (size_bytes > 0),
  bucket text not null default 'documentos',
  storage_path text not null unique,
  -- Nulo = modelo completo; preenchido = arquivo de um subsistema só.
  subsystem_id uuid references public.subsystems (id) on delete set null,
  prototype_id uuid references public.prototypes (id) on delete set null,
  is_current boolean not null default false,
  uploaded_by uuid references public.profiles (id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- No máximo um modelo atual por vez.
create unique index if not exists cad_models_one_current
  on public.cad_models (is_current) where is_current;
create index if not exists cad_models_created_idx
  on public.cad_models (created_at desc);
create index if not exists cad_models_subsystem_idx
  on public.cad_models (subsystem_id);

-- ---------------------------------------------------------------------------
-- 2. Guard: is_current só muda pela RPC; origem do arquivo é imutável
-- ---------------------------------------------------------------------------
create or replace function public.guard_cad_model()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    -- Nasce sempre como versão comum; virar "atual" é a RPC transacional.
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
     or new.size_bytes is distinct from old.size_bytes then
    raise exception 'Metadados de origem do arquivo CAD são imutáveis; envie uma nova versão.';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists guard_cad_model on public.cad_models;
create trigger guard_cad_model
  before insert or update on public.cad_models
  for each row execute function public.guard_cad_model();

-- ---------------------------------------------------------------------------
-- 3. RPC de troca do modelo atual (transacional, com lock)
-- ---------------------------------------------------------------------------
create or replace function public.set_current_cad_model(p_id uuid)
returns public.cad_models
language plpgsql
security definer
set search_path = public
as $$
declare
  v_model public.cad_models;
begin
  -- Sessão nula negada explicitamente; trocar o atual exige a permissão de
  -- gerenciar engenharia (a mesma do upload).
  if auth.uid() is null or not public.has_permission('engineering.manage') then
    raise exception 'Sem permissão para trocar o modelo CAD atual (engineering.manage).';
  end if;

  -- Lock em todas as linhas candidatas a "atual" + alvo: duas trocas
  -- simultâneas serializam e o índice único parcial nunca é violado.
  perform 1 from public.cad_models
   where is_current or id = p_id
   order by id
   for update;

  select * into v_model from public.cad_models where id = p_id;
  if not found then
    raise exception 'Versão do modelo CAD não encontrada.';
  end if;
  if v_model.is_current then
    return v_model; -- já é o atual: nada a trocar
  end if;

  perform set_config('app.cad_rpc', 'on', true);
  update public.cad_models
     set is_current = false
   where is_current;
  update public.cad_models
     set is_current = true
   where id = p_id
  returning * into v_model;
  return v_model;
end;
$$;

revoke execute on function public.set_current_cad_model(uuid) from anon;
grant execute on function public.set_current_cad_model(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. RLS (sessão nula negada) + auditoria
-- ---------------------------------------------------------------------------
alter table public.cad_models enable row level security;

drop policy if exists cad_models_select on public.cad_models;
create policy cad_models_select on public.cad_models for select to authenticated
  using (auth.uid() is not null and public.has_permission('engineering.view'));

drop policy if exists cad_models_insert on public.cad_models;
create policy cad_models_insert on public.cad_models for insert to authenticated
  with check (
    auth.uid() is not null
    and public.has_permission('engineering.manage')
    and uploaded_by = auth.uid()
    and is_current = false
  );

-- Update de metadados editáveis (nome/notas/vínculos) por quem gerencia;
-- is_current e origem são travados pelo guard acima.
drop policy if exists cad_models_update on public.cad_models;
create policy cad_models_update on public.cad_models for update to authenticated
  using (auth.uid() is not null and public.has_permission('engineering.manage'))
  with check (auth.uid() is not null and public.has_permission('engineering.manage'));

-- Sem policy de delete de propósito: o histórico de versões é preservado.

drop trigger if exists audit_cad_models on public.cad_models;
create trigger audit_cad_models after insert or update or delete on public.cad_models
  for each row execute function public.log_audit();
