-- Calangoverso: 0059 Piloto como funcao no marco da trajetoria.
--
-- Decisao de Marcelo (2026-12-27): Piloto e funcao independente do
-- cargo, tambem na trajetoria. A pessoa continua Gerente e com a
-- segunda funcao de Piloto no mesmo marco, sem precisar de um marco
-- so de Piloto nem de escolher entre cargo e funcao.
--
-- Marco antigo gravado so como Piloto continua legivel como esta:
-- a migration marca is_pilot nesses marcos e nao inventa cargo. Ao
-- editar, a pessoa escolhe o cargo da epoca e a funcao segue
-- marcada. A RPC repete a regra: role_label Piloto sempre grava
-- is_pilot, mesmo chamando direto.
--
-- Aditiva e idempotente. Sem permissao nova: a matriz segue 63 x 7.
-- SCHEMA_MIGRATION continua 0058 ate Marcelo rodar esta migration.
-- Ordem: rodar este SQL, depois da 0056, antes de subir o codigo
-- que envia p_is_pilot.

-- ---------------------------------------------------------------------
-- 1. Coluna da funcao, separada do cargo
-- ---------------------------------------------------------------------

alter table public.member_trajectory_entries
  add column if not exists is_pilot boolean not null default false;

comment on column public.member_trajectory_entries.is_pilot is
  'Funcao de Piloto neste marco da trajetoria (0059), combinavel a '
  'qualquer cargo: a pessoa continua Gerente e tambem e Piloto. '
  'Marco antigo so de Piloto foi marcado sem inventar cargo.';

-- Marco antigo so de Piloto: marca a funcao, preserva o rotulo.
update public.member_trajectory_entries
   set is_pilot = true
 where lower(btrim(role_label)) = 'piloto'
   and not is_pilot;

-- ---------------------------------------------------------------------
-- 2. RPC de escrita com a funcao
-- ---------------------------------------------------------------------
-- A assinatura ganha p_is_pilot com padrao no fim: chamada antiga
-- de nove argumentos continua resolvendo, ja na funcao nova. A
-- assinatura antiga sai antes para a chamada nao ficar ambigua
-- entre as duas. Auditoria segue sem conteudo.

drop function if exists public.save_member_trajectory_entry(
  uuid, uuid, integer, integer, text, uuid, uuid, text, boolean);

create or replace function public.save_member_trajectory_entry(
  p_id uuid,
  p_member_id uuid,
  p_month integer,
  p_year integer,
  p_role_label text,
  p_subsystem_id uuid default null,
  p_nucleo_id uuid default null,
  p_description text default null,
  p_is_current boolean default false,
  p_is_pilot boolean default false
)
returns public.member_trajectory_entries
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.member_trajectory_entries%rowtype;
  v_existing public.member_trajectory_entries%rowtype;
  v_today date := (now() at time zone 'America/Bahia')::date;
  -- Marco antigo so de Piloto nunca perde a funcao ao ser regravado
  -- sem a marca, ate a pessoa escolher o cargo da epoca.
  v_is_pilot boolean := coalesce(p_is_pilot, false)
    or lower(btrim(coalesce(p_role_label, ''))) = 'piloto';
begin
  if not public.trajectory_can_edit(p_member_id) then
    raise exception
      'Trajetoria e cadastrada pela propria pessoa. Capitania e Vice-capitania podem corrigir.';
  end if;
  if not exists (
    select 1 from public.profiles where id = p_member_id
  ) then
    raise exception 'Trajetoria: membro nao encontrado.';
  end if;
  if p_month is null or p_month < 1 or p_month > 12 then
    raise exception 'Trajetoria: escolha o mes do marco.';
  end if;
  if p_year is null or p_year < 2017 then
    raise exception
      'Trajetoria: ano a partir de 2017, quando a equipe comecou.';
  end if;
  if p_year > extract(year from v_today)::integer
     or (p_year = extract(year from v_today)::integer
       and p_month > extract(month from v_today)::integer) then
    raise exception
      'Trajetoria: marco no futuro nao entra. Cadastre quando acontecer.';
  end if;
  if p_role_label is null
     or char_length(btrim(p_role_label)) < 2
     or char_length(btrim(p_role_label)) > 80 then
    raise exception
      'Trajetoria: cargo com 2 a 80 caracteres.';
  end if;
  if p_subsystem_id is not null and p_nucleo_id is not null then
    raise exception
      'Trajetoria: escolha subsistema ou nucleo de Gestao, um dos dois.';
  end if;
  if p_subsystem_id is not null and not exists (
    select 1 from public.subsystems where id = p_subsystem_id
  ) then
    raise exception 'Trajetoria: subsistema nao encontrado.';
  end if;
  if p_nucleo_id is not null and not exists (
    select 1 from public.gestao_nucleos where id = p_nucleo_id
  ) then
    raise exception 'Trajetoria: nucleo nao encontrado.';
  end if;
  if p_description is not null
     and char_length(btrim(p_description)) > 280 then
    raise exception 'Trajetoria: descricao curta, ate 280 caracteres.';
  end if;

  if p_id is not null then
    select * into v_existing
    from public.member_trajectory_entries
    where id = p_id and member_id = p_member_id
    for update;
    if v_existing.id is null then
      raise exception 'Trajetoria: marco nao encontrado.';
    end if;
  end if;

  -- Marco atual unico: desmarca o anterior na mesma transacao,
  -- antes de gravar o novo, para o indice parcial nao recusar.
  if coalesce(p_is_current, false) then
    update public.member_trajectory_entries
       set is_current = false, updated_at = now()
     where member_id = p_member_id
       and is_current
       and (p_id is null or id <> p_id);
  end if;

  if p_id is null then
    insert into public.member_trajectory_entries (
      member_id, month, year, role_label, is_pilot, subsystem_id,
      nucleo_id, description, is_current, created_by, updated_by)
    values (
      p_member_id, p_month, p_year, btrim(p_role_label), v_is_pilot,
      p_subsystem_id, p_nucleo_id,
      nullif(btrim(coalesce(p_description, '')), ''),
      coalesce(p_is_current, false), auth.uid(), auth.uid())
    returning * into v_row;
  else
    update public.member_trajectory_entries
       set month = p_month,
           year = p_year,
           role_label = btrim(p_role_label),
           is_pilot = v_is_pilot,
           subsystem_id = p_subsystem_id,
           nucleo_id = p_nucleo_id,
           description = nullif(btrim(coalesce(p_description, '')), ''),
           is_current = coalesce(p_is_current, false),
           updated_by = auth.uid(),
           updated_at = now()
     where id = p_id
    returning * into v_row;
  end if;

  insert into public.audit_logs (
    actor_id, table_name, record_id, action, details)
  values (
    auth.uid(), 'member_trajectory_entries', v_row.id::text,
    case when p_id is null then 'INSERT' else 'UPDATE' end,
    jsonb_build_object(
      'member_id', p_member_id,
      'correcao_de_terceiro', auth.uid() <> p_member_id));

  return v_row;
end;
$$;

revoke execute on function public.save_member_trajectory_entry(
  uuid, uuid, integer, integer, text, uuid, uuid, text, boolean,
  boolean)
  from public, anon;
grant execute on function public.save_member_trajectory_entry(
  uuid, uuid, integer, integer, text, uuid, uuid, text, boolean,
  boolean)
  to authenticated;

comment on function public.save_member_trajectory_entry(
  uuid, uuid, integer, integer, text, uuid, uuid, text, boolean,
  boolean) is
  'Grava marco da trajetoria (0056, Piloto na 0059): cargo e '
  'funcao de Piloto combinaveis no mesmo marco, com auditoria sem '
  'conteudo. Marco antigo so de Piloto mantem a funcao marcada.';

-- Rollback: dropar a coluna apaga a marca de Piloto dos marcos e a
-- RPC volta a ser a da 0056. Os marcos em si nao sao apagados.
