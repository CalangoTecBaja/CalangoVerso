-- Calangoverso: 0052, temporadas como entidade oficial (T2 e T3).
--
-- A tabela seasons ganha período civil (starts_at e ends_at, podendo
-- cruzar o ano), arquivamento, autoria e updated_at. Status e
-- temporada atual são derivados do período na data civil de
-- America/Bahia (lib/seasons.ts): planejada, atual, encerrada,
-- arquivada ou sem período. A flag is_current vira legado e só
-- segura a leitura enquanto a temporada marcada ainda não tem
-- período preenchido, declarada na tela como atual legada.
--
-- Nada é apagado nem movido aqui: período nasce vazio declarado e o
-- preenchimento é guiado na Administração, com o ano civil inteiro
-- como ponto de partida editável. Duplicada antiga continua existindo
-- até a fusão guiada decidir, com prévia humana.
--
-- Unicidade de nome normalizado e período sem sobreposição valem
-- entre não arquivadas e são impostas por gatilho, não por índice
-- único: índice único derrubaria esta migration se já houver
-- duplicada cadastrada, e a correção dessa duplicada é decisão
-- humana na fila de fusão, nunca automática. O gatilho barra criar
-- duplicidade nova e editar para duplicar, inclusive via API direta.
--
-- Escrita só pelas RPCs save_season e merge_seasons, com permissão
-- do comando (members.approve) ou do selo técnico (admin.access),
-- a mesma regra de antes, e auditoria em audit_logs. Insert, update
-- e delete diretos são revogados: caminho sem validação não existe
-- mais. set_current_season fica como legado inerte para cliente
-- antigo não quebrar, sem efeito sobre a atual derivada.
--
-- Aditiva e idempotente. SCHEMA_MIGRATION continua 0051 até Marcelo
-- aplicar e confirmar.

-- ---------------------------------------------------------------------------
-- 1. Período, arquivamento e autoria
-- ---------------------------------------------------------------------------
alter table public.seasons
  add column if not exists starts_at date,
  add column if not exists ends_at date,
  add column if not exists archived_at timestamptz,
  add column if not exists created_by uuid
    references public.profiles (id) on delete set null,
  add column if not exists updated_at timestamptz not null default now();

create index if not exists seasons_period_idx
  on public.seasons (starts_at, ends_at)
  where archived_at is null;

comment on table public.seasons is
  'Temporadas oficiais da equipe (0052). Periodo civil podendo cruzar '
  'o ano; status e atual derivados do periodo em America/Bahia. '
  'is_current e legado que so segura temporada sem periodo.';
comment on column public.seasons.starts_at is
  'Inicio civil do periodo da temporada (0052). Nulo e periodo '
  'pendente de preenchimento guiado, nunca periodo inventado.';
comment on column public.seasons.archived_at is
  'Arquivamento da temporada (0052). Arquivada sai dos cadastros '
  'novos e permanece no historico; temporada com vinculo nao exclui.';

-- Checks novos como NOT VALID: linha antiga fora da regra não
-- derruba a migration, mas escrita nova já nasce barrada. A fila da
-- Administração mostra o que corrigir.
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'seasons_name_not_blank'
       and conrelid = 'public.seasons'::regclass
  ) then
    alter table public.seasons
      add constraint seasons_name_not_blank
      check (length(trim(name)) > 0) not valid;
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'seasons_year_range'
       and conrelid = 'public.seasons'::regclass
  ) then
    alter table public.seasons
      add constraint seasons_year_range
      check (year between 2000 and 2100) not valid;
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'seasons_period_complete'
       and conrelid = 'public.seasons'::regclass
  ) then
    alter table public.seasons
      add constraint seasons_period_complete
      check ((starts_at is null) = (ends_at is null)) not valid;
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'seasons_period_order'
       and conrelid = 'public.seasons'::regclass
  ) then
    alter table public.seasons
      add constraint seasons_period_order
      check (starts_at is null or starts_at <= ends_at) not valid;
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'seasons_year_in_period'
       and conrelid = 'public.seasons'::regclass
  ) then
    alter table public.seasons
      add constraint seasons_year_in_period
      check (starts_at is null
        or (year >= extract(year from starts_at)::int
            and year <= extract(year from ends_at)::int)) not valid;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Unicidade e não sobreposição por gatilho, com auditoria
-- ---------------------------------------------------------------------------
create or replace function public.guard_season_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_duplicate public.seasons%rowtype;
  v_overlap public.seasons%rowtype;
begin
  new.name := regexp_replace(trim(new.name), '\s+', ' ', 'g');
  if length(new.name) = 0 then
    raise exception 'Dê um nome à temporada.';
  end if;
  if new.year < 2000 or new.year > 2100 then
    raise exception 'Informe um ano válido, por exemplo 2025.';
  end if;
  if (new.starts_at is null) <> (new.ends_at is null) then
    raise exception 'Informe início e fim do período, ou deixe os dois vazios para preencher depois.';
  end if;
  if new.starts_at is not null and new.starts_at > new.ends_at then
    raise exception 'O início do período não pode ser depois do fim.';
  end if;
  if new.starts_at is not null
     and (new.year < extract(year from new.starts_at)::int
          or new.year > extract(year from new.ends_at)::int) then
    raise exception 'O ano de referência (%) precisa estar dentro do período (% a %).',
      new.year,
      extract(year from new.starts_at)::int,
      extract(year from new.ends_at)::int;
  end if;

  -- Arquivada não disputa nome nem período: é assim que a fusão
  -- resolve a duplicada sem apagar histórico.
  if new.archived_at is null then
    select * into v_duplicate
      from public.seasons s
     where s.id <> new.id
       and s.archived_at is null
       and lower(regexp_replace(trim(s.name), '\s+', ' ', 'g'))
           = lower(new.name)
     limit 1;
    if found and (tg_op = 'INSERT'
        or lower(regexp_replace(trim(old.name), '\s+', ' ', 'g'))
           <> lower(new.name)
        or old.archived_at is not null) then
      raise exception 'Já existe a temporada "%" (%). Selecione ela na lista ou funda as duplicadas na Administração.',
        v_duplicate.name, v_duplicate.year;
    end if;

    if new.starts_at is not null then
      select * into v_overlap
        from public.seasons s
       where s.id <> new.id
         and s.archived_at is null
         and s.starts_at is not null
         and s.starts_at <= new.ends_at
         and new.starts_at <= s.ends_at
       limit 1;
      if found and (tg_op = 'INSERT'
          or old.starts_at is distinct from new.starts_at
          or old.ends_at is distinct from new.ends_at
          or old.archived_at is not null) then
        raise exception 'O período sobrepõe a temporada "%" (% a %). Ajuste as datas ou arquive a outra antes.',
          v_overlap.name, v_overlap.starts_at, v_overlap.ends_at;
      end if;
    end if;
  end if;

  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, auth.uid());
  end if;
  new.updated_at := now();
  return new;
end;
$$;

revoke execute on function public.guard_season_write()
  from public, anon, authenticated;

drop trigger if exists guard_season_write on public.seasons;
create trigger guard_season_write
  before insert or update on public.seasons
  for each row execute function public.guard_season_write();

create or replace function public.audit_season_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (
    auth.uid(),
    'seasons',
    new.id::text,
    case
      when tg_op = 'INSERT' then 'criacao'
      when old.archived_at is null and new.archived_at is not null
        then 'arquivamento'
      when old.archived_at is not null and new.archived_at is null
        then 'desarquivamento'
      else 'alteracao'
    end,
    jsonb_build_object(
      'name', new.name,
      'year', new.year,
      'starts_at', new.starts_at,
      'ends_at', new.ends_at,
      'archived_at', new.archived_at,
      'previous', case when tg_op = 'UPDATE' then jsonb_build_object(
        'name', old.name,
        'year', old.year,
        'starts_at', old.starts_at,
        'ends_at', old.ends_at,
        'archived_at', old.archived_at)
      else null end
    )
  );
  return new;
end;
$$;

revoke execute on function public.audit_season_write()
  from public, anon, authenticated;

drop trigger if exists audit_season_write on public.seasons;
create trigger audit_season_write
  after insert or update on public.seasons
  for each row execute function public.audit_season_write();

-- ---------------------------------------------------------------------------
-- 3. Escrita só por RPC, mesma permissão de antes
-- ---------------------------------------------------------------------------
drop policy if exists seasons_insert on public.seasons;
drop policy if exists seasons_update on public.seasons;
drop policy if exists seasons_delete on public.seasons;
revoke insert, update, delete on public.seasons from authenticated, anon;

create or replace function public.can_manage_seasons()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
    and (public.has_permission('members.approve')
         or public.has_permission('admin.access'));
$$;

revoke execute on function public.can_manage_seasons()
  from public, anon;
grant execute on function public.can_manage_seasons() to authenticated;

comment on function public.can_manage_seasons() is
  'Quem cria, edita, arquiva e funde temporadas (0052): comando '
  '(members.approve, Capitania e Vice) ou selo tecnico '
  '(admin.access). Uma regra so em tela, RPC e documentacao.';

create or replace function public.save_season(
  p_id uuid,
  p_name text,
  p_year integer,
  p_starts_at date,
  p_ends_at date,
  p_archived boolean default false
)
returns public.seasons
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.seasons%rowtype;
begin
  if not public.can_manage_seasons() then
    raise exception 'Sem permissão para gerenciar temporadas. Temporadas são do comando e do selo técnico.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:temporadas'));
  if p_id is null then
    insert into public.seasons (
      name, year, is_current, starts_at, ends_at, archived_at, created_by)
    values (
      p_name, p_year, false, p_starts_at, p_ends_at,
      case when p_archived then now() else null end, auth.uid())
    returning * into v_row;
  else
    update public.seasons
       set name = p_name,
           year = p_year,
           starts_at = p_starts_at,
           ends_at = p_ends_at,
           archived_at = case
             when p_archived then coalesce(archived_at, now())
             else null
           end
     where id = p_id
    returning * into v_row;
    if not found then
      raise exception 'Temporada não encontrada.';
    end if;
  end if;
  return v_row;
end;
$$;

revoke execute on function public.save_season(
  uuid, text, integer, date, date, boolean) from public, anon;
grant execute on function public.save_season(
  uuid, text, integer, date, date, boolean) to authenticated;

comment on function public.save_season(
  uuid, text, integer, date, date, boolean) is
  'Cria ou edita temporada (0052) com a validacao unica de nome, '
  'ano e periodo. Arquivar e desarquivar passam por aqui, com '
  'auditoria por gatilho.';

-- Fusão guiada de duplicadas: move vínculos para a que fica e
-- arquiva a outra, na mesma transação, com contagens no log.
-- Nada é excluído e nenhum vínculo cai em set null silencioso.
create or replace function public.merge_seasons(
  p_keep_id uuid,
  p_merge_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_keep public.seasons%rowtype;
  v_merge public.seasons%rowtype;
  v_prototypes integer := 0;
  v_members integer := 0;
  v_budgets integer := 0;
begin
  if not public.can_manage_seasons() then
    raise exception 'Sem permissão para gerenciar temporadas. Temporadas são do comando e do selo técnico.';
  end if;
  if p_keep_id is null or p_merge_id is null or p_keep_id = p_merge_id then
    raise exception 'Escolha duas temporadas diferentes para fundir.';
  end if;
  perform pg_advisory_xact_lock(hashtext('calangoverso:temporadas'));
  select * into v_keep from public.seasons where id = p_keep_id for update;
  if not found then
    raise exception 'Temporada que fica não encontrada.';
  end if;
  select * into v_merge from public.seasons where id = p_merge_id for update;
  if not found then
    raise exception 'Temporada a fundir não encontrada.';
  end if;
  if v_keep.archived_at is not null then
    raise exception 'A temporada que fica está arquivada. Desarquive antes de fundir.';
  end if;

  update public.prototypes set season_id = p_keep_id
   where season_id = p_merge_id;
  get diagnostics v_prototypes = row_count;
  update public.profiles set entry_season_id = p_keep_id
   where entry_season_id = p_merge_id;
  get diagnostics v_members = row_count;
  update public.budgets set season_id = p_keep_id
   where season_id = p_merge_id;
  get diagnostics v_budgets = row_count;

  update public.seasons
     set archived_at = coalesce(archived_at, now()),
         is_current = false
   where id = p_merge_id;

  insert into public.audit_logs (actor_id, table_name, record_id, action, details)
  values (
    auth.uid(), 'seasons', p_merge_id::text, 'fusao',
    jsonb_build_object(
      'kept_id', p_keep_id,
      'kept_name', v_keep.name,
      'merged_name', v_merge.name,
      'prototypes_moved', v_prototypes,
      'members_moved', v_members,
      'budgets_moved', v_budgets));

  return jsonb_build_object(
    'kept_id', p_keep_id,
    'merged_id', p_merge_id,
    'prototypes_moved', v_prototypes,
    'members_moved', v_members,
    'budgets_moved', v_budgets);
end;
$$;

revoke execute on function public.merge_seasons(uuid, uuid)
  from public, anon;
grant execute on function public.merge_seasons(uuid, uuid)
  to authenticated;

comment on function public.merge_seasons(uuid, uuid) is
  'Fusao guiada de temporadas duplicadas (0052): move prototipos, '
  'ingressos e orcamentos para a que fica e arquiva a outra, com '
  'contagens auditadas. Nada e excluido.';

-- Legado inerte: cliente antigo que ainda chama set_current_season
-- não quebra, mas a flag não decide mais a atual quando há período.
-- A função continua existindo com a mesma assinatura e permissão.
comment on function public.set_current_season(uuid) is
  'Legado (0052): a atual e derivada do periodo em America/Bahia. '
  'A flag is_current so segura temporada ainda sem periodo, '
  'declarada como atual legada na tela.';
