-- Calangoverso: 0055 NAAB, Nucleo de Apoio e Acolhimento ao Bajeiro.
--
-- Decisao de Marcelo (2026-12-26): aba propria na barra lateral,
-- responsavel a lideranca de Recursos Humanos. Cada pessoa registra
-- ocorrencia que viveu ou que viu, pedido de mediacao de conflito ou
-- proposta de melhoria no ambito pessoal. A lideranca de RH ve quem
-- mandou. O registro e visivel so para quem enviou e para a
-- lideranca atual de RH: nem Capitania, nem Vice-capitania, nem
-- Gerente, nem selo de administrador leem por cargo ou selo. Se a
-- mesma pessoa acumular a lideranca de RH, ela entra por essa
-- funcao, nao pelo cargo.
--
-- Privacidade imposta no servidor:
--   leitura de registro e mensagem por RLS (autoria ou lideranca
--   atual de RH); escrita direta revogada, so pelas RPCs abaixo,
--   que forcam autoria e conferem a funcao; horarios de conversa
--   sem select direto, listados por RPC que esconde local e link
--   de quem nao reservou; nenhum gatilho de auditoria generico
--   nestas tabelas, para nem o metadado de quem registrou cair em
--   log legivel por selo. Conteudo do NAAB nao entra em colecao
--   global da aplicacao, exportacao geral nem CalangoGPT.
--
-- Aditiva e idempotente. Sem permissao nova: a matriz segue 63 x 7.
-- SCHEMA_MIGRATION continua 0054 ate Marcelo rodar esta migration.

-- ---------------------------------------------------------------------
-- 1. Quem e a lideranca de RH
-- ---------------------------------------------------------------------
-- Funcao, nao cargo: vinculo de lideranca no nucleo Recursos
-- Humanos, pessoa ativa e nao trainee. Trocar a lideranca troca
-- quem le a caixa: o registro pertence ao NAAB, nao a pessoa que
-- ocupava a funcao quando ele chegou. Isso e declarado na tela.

create or replace function public.naab_is_active_member(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo'
    from public.profiles p
    where p.id = p_user
  ), false);
$$;

create or replace function public.naab_is_rh_leader(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo'
      and not exists (
        select 1
        from public.user_roles ur
        join public.roles r on r.id = ur.role_id
        where ur.user_id = p.id and r.slug = 'trainee'
      )
      and exists (
        select 1
        from public.nucleo_members nm
        join public.gestao_nucleos gn on gn.id = nm.nucleo_id
        where nm.user_id = p.id
          and gn.slug = 'recursos-humanos'
          and gn.is_active
          and nm.is_leader
      )
    from public.profiles p
    where p.id = p_user
  ), false);
$$;

revoke execute on function public.naab_is_active_member(uuid)
  from public, anon;
revoke execute on function public.naab_is_rh_leader(uuid)
  from public, anon;
grant execute on function public.naab_is_active_member(uuid)
  to authenticated, service_role;
grant execute on function public.naab_is_rh_leader(uuid)
  to authenticated, service_role;

comment on function public.naab_is_rh_leader(uuid) is
  'Lideranca atual de Recursos Humanos (0055): vinculo is_leader no '
  'nucleo recursos-humanos, pessoa ativa e nao trainee. Cargo e selo '
  'de administrador nao entram.';

-- ---------------------------------------------------------------------
-- 2. Tabelas
-- ---------------------------------------------------------------------

create table if not exists public.naab_cases (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles (id)
    on delete restrict,
  category text not null check (category in (
    'ocorrencia_comigo', 'ocorrencia_que_vi', 'mediacao_conflito',
    'proposta_melhoria', 'outro')),
  title text not null check (char_length(btrim(title)) between 3 and 160),
  body text not null check (char_length(btrim(body)) between 10 and 8000),
  urgency text not null default 'sem_pressa' check (urgency in (
    'sem_pressa', 'preciso_resposta', 'urgente')),
  status text not null default 'recebido' check (status in (
    'recebido', 'em_acolhimento', 'aguardando_voce', 'em_andamento',
    'concluido', 'encerrado_pela_pessoa')),
  -- Encaminhamento so com consentimento de quem registrou. Marcar o
  -- encaminhamento nao concede leitura a ninguem no sistema: ele
  -- registra destino e data de uma conversa fora daqui.
  consent_forward boolean not null default false,
  forwarded_to text check (
    forwarded_to is null
    or char_length(btrim(forwarded_to)) between 2 and 160),
  forwarded_at timestamptz,
  forwarded_by uuid references public.profiles (id) on delete set null,
  first_response_at timestamptz,
  last_message_at timestamptz,
  concluded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.naab_messages (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.naab_cases (id)
    on delete cascade,
  author_id uuid not null references public.profiles (id)
    on delete restrict,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);

create table if not exists public.naab_slots (
  id uuid primary key default gen_random_uuid(),
  leader_id uuid not null references public.profiles (id)
    on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  mode text not null check (mode in ('presencial', 'virtual', 'ambos')),
  -- Local ou link: so a lideranca e quem reservou recebem este
  -- campo, pela RPC de listagem. Sem select direto na tabela.
  meeting_detail text check (
    meeting_detail is null or char_length(meeting_detail) <= 500),
  status text not null default 'ativo' check (status in (
    'ativo', 'cancelado')),
  booked_by uuid references public.profiles (id) on delete set null,
  booked_mode text check (booked_mode in ('presencial', 'virtual')),
  booked_case_id uuid references public.naab_cases (id)
    on delete set null,
  booked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists naab_cases_author_idx
  on public.naab_cases (author_id, created_at desc);
create index if not exists naab_cases_status_idx
  on public.naab_cases (status, urgency, created_at desc);
create index if not exists naab_messages_case_idx
  on public.naab_messages (case_id, created_at);
create index if not exists naab_slots_starts_idx
  on public.naab_slots (starts_at) where status = 'ativo';

comment on table public.naab_cases is
  'Registros do NAAB (0055): leitura so de quem enviou e da '
  'lideranca atual de RH, por RLS. Fora de exportacao geral e do '
  'CalangoGPT. Sem gatilho de auditoria generico de proposito.';
comment on table public.naab_messages is
  'Conversa do registro do NAAB (0055), mesma leitura do registro.';
comment on table public.naab_slots is
  'Horarios de conversa com a lideranca de RH (0055). Sem select '
  'direto: listagem por RPC esconde local e link de quem nao '
  'reservou.';

-- ---------------------------------------------------------------------
-- 3. RLS e grants: leitura estreita, escrita so por RPC
-- ---------------------------------------------------------------------

alter table public.naab_cases enable row level security;
alter table public.naab_messages enable row level security;
alter table public.naab_slots enable row level security;

drop policy if exists naab_cases_select on public.naab_cases;
create policy naab_cases_select on public.naab_cases
  for select to authenticated
  using (
    author_id = auth.uid()
    or public.naab_is_rh_leader(auth.uid())
  );

drop policy if exists naab_messages_select on public.naab_messages;
create policy naab_messages_select on public.naab_messages
  for select to authenticated
  using (
    exists (
      select 1 from public.naab_cases c
      where c.id = naab_messages.case_id
        and (c.author_id = auth.uid()
          or public.naab_is_rh_leader(auth.uid()))
    )
  );

-- Horario nao tem policy de leitura: sem select direto para
-- ninguem pela API. A RPC naab_list_slots entrega a lista
-- saneada. Escrita direta revogada nas tres tabelas.
revoke all on public.naab_cases from anon, authenticated;
revoke all on public.naab_messages from anon, authenticated;
revoke all on public.naab_slots from anon, authenticated;
grant select on public.naab_cases to authenticated;
grant select on public.naab_messages to authenticated;

-- ---------------------------------------------------------------------
-- 4. RPCs de registro e conversa
-- ---------------------------------------------------------------------

create or replace function public.naab_create_case(
  p_category text, p_title text, p_body text,
  p_urgency text default 'sem_pressa',
  p_consent_forward boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null
     or not public.naab_is_active_member(auth.uid()) then
    raise exception 'NAAB: so pessoa ativa da equipe registra.';
  end if;
  insert into public.naab_cases (
    author_id, category, title, body, urgency, consent_forward)
  values (
    auth.uid(), p_category, btrim(p_title), btrim(p_body),
    coalesce(p_urgency, 'sem_pressa'),
    coalesce(p_consent_forward, false))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.naab_update_own_case(
  p_case_id uuid, p_category text, p_title text, p_body text,
  p_urgency text, p_consent_forward boolean
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
begin
  select status into v_status
  from public.naab_cases
  where id = p_case_id and author_id = auth.uid()
  for update;
  if v_status is null then
    raise exception 'NAAB: registro nao encontrado para voce.';
  end if;
  if v_status <> 'recebido' then
    raise exception
      'NAAB: depois do acolhimento, ajuste pela conversa do registro.';
  end if;
  update public.naab_cases
     set category = p_category, title = btrim(p_title),
         body = btrim(p_body), urgency = p_urgency,
         consent_forward = coalesce(p_consent_forward, false),
         updated_at = now()
   where id = p_case_id;
  return true;
end;
$$;

create or replace function public.naab_set_consent(
  p_case_id uuid, p_consent boolean
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.naab_cases
     set consent_forward = coalesce(p_consent, false),
         updated_at = now()
   where id = p_case_id and author_id = auth.uid();
  if not found then
    raise exception 'NAAB: registro nao encontrado para voce.';
  end if;
  return true;
end;
$$;

create or replace function public.naab_add_message(
  p_case_id uuid, p_body text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_case public.naab_cases%rowtype;
  v_is_leader boolean := public.naab_is_rh_leader(auth.uid());
  v_id uuid;
begin
  if auth.uid() is null
     or not public.naab_is_active_member(auth.uid()) then
    raise exception 'NAAB: so pessoa ativa da equipe conversa aqui.';
  end if;
  select * into v_case
  from public.naab_cases where id = p_case_id for update;
  if v_case.id is null
     or (v_case.author_id <> auth.uid() and not v_is_leader) then
    raise exception 'NAAB: registro nao encontrado para voce.';
  end if;
  if v_case.status in ('concluido', 'encerrado_pela_pessoa') then
    raise exception 'NAAB: registro encerrado nao recebe mensagem.';
  end if;
  insert into public.naab_messages (case_id, author_id, body)
  values (p_case_id, auth.uid(), btrim(p_body))
  returning id into v_id;
  update public.naab_cases
     set last_message_at = now(),
         updated_at = now(),
         first_response_at = case
           when v_is_leader and v_case.author_id <> auth.uid()
             then coalesce(first_response_at, now())
           else first_response_at end,
         status = case
           when v_is_leader and v_case.author_id <> auth.uid()
                and status = 'recebido'
             then 'em_acolhimento'
           when v_case.author_id = auth.uid()
                and status = 'aguardando_voce'
             then 'em_andamento'
           else status end
   where id = p_case_id;
  return v_id;
end;
$$;

create or replace function public.naab_set_case_status(
  p_case_id uuid, p_status text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_case public.naab_cases%rowtype;
  v_is_leader boolean := public.naab_is_rh_leader(auth.uid());
begin
  select * into v_case
  from public.naab_cases where id = p_case_id for update;
  if v_case.id is null
     or (v_case.author_id <> auth.uid() and not v_is_leader) then
    raise exception 'NAAB: registro nao encontrado para voce.';
  end if;
  if v_is_leader and v_case.author_id <> auth.uid() then
    if p_status not in ('em_acolhimento', 'aguardando_voce',
                        'em_andamento', 'concluido') then
      raise exception 'NAAB: estado invalido para a lideranca.';
    end if;
  else
    -- Quem registrou encerra o proprio registro ou reabre o que
    -- encerrou. Concluir e da lideranca, com a conversa registrada.
    if p_status = 'encerrado_pela_pessoa'
       and v_case.status in ('concluido', 'encerrado_pela_pessoa') then
      raise exception 'NAAB: registro ja encerrado.';
    elsif p_status = 'recebido'
       and v_case.status <> 'encerrado_pela_pessoa' then
      raise exception 'NAAB: so reabre registro encerrado por voce.';
    elsif p_status not in ('encerrado_pela_pessoa', 'recebido') then
      raise exception 'NAAB: estado invalido para quem registrou.';
    end if;
  end if;
  update public.naab_cases
     set status = p_status,
         concluded_at = case
           when p_status in ('concluido', 'encerrado_pela_pessoa')
             then now() else null end,
         updated_at = now()
   where id = p_case_id;
  return true;
end;
$$;

create or replace function public.naab_mark_forwarded(
  p_case_id uuid, p_destination text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_case public.naab_cases%rowtype;
begin
  if not public.naab_is_rh_leader(auth.uid()) then
    raise exception 'NAAB: encaminhamento e da lideranca de RH.';
  end if;
  select * into v_case
  from public.naab_cases where id = p_case_id for update;
  if v_case.id is null then
    raise exception 'NAAB: registro nao encontrado.';
  end if;
  if not v_case.consent_forward then
    raise exception
      'NAAB: sem consentimento de quem registrou, nao encaminha.';
  end if;
  update public.naab_cases
     set forwarded_to = btrim(p_destination),
         forwarded_at = now(),
         forwarded_by = auth.uid(),
         updated_at = now()
   where id = p_case_id;
  return true;
end;
$$;

-- ---------------------------------------------------------------------
-- 5. RPCs de horario de conversa
-- ---------------------------------------------------------------------

create or replace function public.naab_publish_slot(
  p_starts_at timestamptz, p_ends_at timestamptz,
  p_mode text, p_meeting_detail text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.naab_is_rh_leader(auth.uid()) then
    raise exception 'NAAB: horario e publicado pela lideranca de RH.';
  end if;
  if p_starts_at <= now() then
    raise exception 'NAAB: horario precisa ser futuro.';
  end if;
  if p_ends_at <= p_starts_at
     or p_ends_at - p_starts_at > interval '4 hours' then
    raise exception 'NAAB: duracao invalida para a conversa.';
  end if;
  if exists (
    select 1 from public.naab_slots s
    where s.leader_id = auth.uid() and s.status = 'ativo'
      and s.starts_at < p_ends_at and s.ends_at > p_starts_at
  ) then
    raise exception 'NAAB: ja existe horario seu nesse intervalo.';
  end if;
  insert into public.naab_slots (
    leader_id, starts_at, ends_at, mode, meeting_detail)
  values (
    auth.uid(), p_starts_at, p_ends_at, p_mode,
    nullif(btrim(coalesce(p_meeting_detail, '')), ''))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.naab_cancel_slot(p_slot_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.naab_is_rh_leader(auth.uid()) then
    raise exception 'NAAB: horario e da lideranca de RH.';
  end if;
  update public.naab_slots
     set status = 'cancelado', updated_at = now()
   where id = p_slot_id and leader_id = auth.uid()
     and status = 'ativo' and starts_at > now();
  if not found then
    raise exception 'NAAB: horario futuro nao encontrado para voce.';
  end if;
  return true;
end;
$$;

create or replace function public.naab_book_slot(
  p_slot_id uuid, p_mode text, p_case_id uuid default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_slot public.naab_slots%rowtype;
begin
  if auth.uid() is null
     or not public.naab_is_active_member(auth.uid()) then
    raise exception 'NAAB: so pessoa ativa da equipe reserva.';
  end if;
  if p_mode not in ('presencial', 'virtual') then
    raise exception 'NAAB: escolha presencial ou virtual.';
  end if;
  if p_case_id is not null and not exists (
    select 1 from public.naab_cases c
    where c.id = p_case_id and c.author_id = auth.uid()
  ) then
    raise exception 'NAAB: registro nao encontrado para voce.';
  end if;
  -- Reserva atomica: so uma pessoa pega o horario, mesmo com duas
  -- telas abertas ao mesmo tempo.
  update public.naab_slots
     set booked_by = auth.uid(), booked_mode = p_mode,
         booked_case_id = p_case_id, booked_at = now(),
         updated_at = now()
   where id = p_slot_id and status = 'ativo'
     and booked_by is null and starts_at > now()
     and leader_id <> auth.uid()
     and (mode = 'ambos' or mode = p_mode)
  returning * into v_slot;
  if v_slot.id is null then
    raise exception
      'NAAB: horario indisponivel, ja reservado ou fora do formato.';
  end if;
  return true;
end;
$$;

create or replace function public.naab_cancel_booking(p_slot_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.naab_slots
     set booked_by = null, booked_mode = null,
         booked_case_id = null, booked_at = null,
         updated_at = now()
   where id = p_slot_id and booked_by = auth.uid()
     and status = 'ativo' and starts_at > now();
  if not found then
    raise exception 'NAAB: reserva futura nao encontrada para voce.';
  end if;
  return true;
end;
$$;

create or replace function public.naab_list_slots()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_leader boolean := public.naab_is_rh_leader(auth.uid());
begin
  if auth.uid() is null
     or not public.naab_is_active_member(auth.uid()) then
    raise exception 'NAAB: so pessoa ativa da equipe ve horarios.';
  end if;
  return coalesce((
    select jsonb_agg(row_data order by starts_at)
    from (
      select s.starts_at, jsonb_build_object(
        'id', s.id,
        'leader_id', s.leader_id,
        'leader_name', coalesce(p.display_name, p.full_name),
        'starts_at', s.starts_at,
        'ends_at', s.ends_at,
        'mode', s.mode,
        'status', s.status,
        'is_booked', s.booked_by is not null,
        'booked_by_me', s.booked_by = auth.uid(),
        'booked_by', case when v_leader then s.booked_by end,
        'booked_mode', case
          when v_leader or s.booked_by = auth.uid()
            then s.booked_mode end,
        'booked_case_id', case
          when v_leader or s.booked_by = auth.uid()
            then s.booked_case_id end,
        'meeting_detail', case
          when v_leader or s.booked_by = auth.uid()
            then s.meeting_detail end
      ) as row_data
      from public.naab_slots s
      join public.profiles p on p.id = s.leader_id
      where s.starts_at > now() - interval '1 day'
        and s.starts_at < now() + interval '90 days'
        and (s.status = 'ativo'
          or s.booked_by = auth.uid()
          or (v_leader and s.leader_id = auth.uid()))
    ) listed
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Estado da aba e indicador agregado da lideranca
-- ---------------------------------------------------------------------
-- Agregado sem conteudo e so para a lideranca: contagem por estado,
-- categoria e urgencia, tempo ate a primeira resposta e horarios.
-- Nenhum titulo, texto ou nome de quem registrou sai daqui.

create or replace function public.naab_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_leader boolean := public.naab_is_rh_leader(auth.uid());
begin
  if auth.uid() is null
     or not public.naab_is_active_member(auth.uid()) then
    raise exception 'NAAB: so pessoa ativa da equipe abre a aba.';
  end if;
  return jsonb_build_object(
    'is_leader', v_leader,
    'leaders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'name', coalesce(p.display_name, p.full_name))
        order by p.full_name)
      from public.profiles p
      where public.naab_is_rh_leader(p.id)
    ), '[]'::jsonb),
    'own_open', (
      select count(*) from public.naab_cases c
      where c.author_id = auth.uid()
        and c.status not in ('concluido', 'encerrado_pela_pessoa')),
    'inbox_open', case when v_leader then (
      select count(*) from public.naab_cases c
      where c.status not in ('concluido', 'encerrado_pela_pessoa'))
    end
  );
end;
$$;

create or replace function public.naab_leader_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.naab_is_rh_leader(auth.uid()) then
    raise exception 'NAAB: indicador e da lideranca de RH.';
  end if;
  return jsonb_build_object(
    'by_status', coalesce((
      select jsonb_object_agg(status, total)
      from (select status, count(*) as total
            from public.naab_cases group by status) grouped
    ), '{}'::jsonb),
    'by_category', coalesce((
      select jsonb_object_agg(category, total)
      from (select category, count(*) as total
            from public.naab_cases group by category) grouped
    ), '{}'::jsonb),
    'by_urgency_open', coalesce((
      select jsonb_object_agg(urgency, total)
      from (select urgency, count(*) as total
            from public.naab_cases
            where status not in ('concluido', 'encerrado_pela_pessoa')
            group by urgency) grouped
    ), '{}'::jsonb),
    'avg_first_response_hours', (
      select round(avg(extract(epoch from
        (first_response_at - created_at)) / 3600)::numeric, 1)
      from public.naab_cases where first_response_at is not null),
    'slots_upcoming', (
      select count(*) from public.naab_slots
      where status = 'ativo' and starts_at > now()),
    'slots_booked_upcoming', (
      select count(*) from public.naab_slots
      where status = 'ativo' and starts_at > now()
        and booked_by is not null)
  );
end;
$$;

revoke execute on function public.naab_create_case(
  text, text, text, text, boolean) from public, anon;
revoke execute on function public.naab_update_own_case(
  uuid, text, text, text, text, boolean) from public, anon;
revoke execute on function public.naab_set_consent(uuid, boolean)
  from public, anon;
revoke execute on function public.naab_add_message(uuid, text)
  from public, anon;
revoke execute on function public.naab_set_case_status(uuid, text)
  from public, anon;
revoke execute on function public.naab_mark_forwarded(uuid, text)
  from public, anon;
revoke execute on function public.naab_publish_slot(
  timestamptz, timestamptz, text, text) from public, anon;
revoke execute on function public.naab_cancel_slot(uuid)
  from public, anon;
revoke execute on function public.naab_book_slot(uuid, text, uuid)
  from public, anon;
revoke execute on function public.naab_cancel_booking(uuid)
  from public, anon;
revoke execute on function public.naab_list_slots() from public, anon;
revoke execute on function public.naab_status() from public, anon;
revoke execute on function public.naab_leader_summary()
  from public, anon;

grant execute on function public.naab_create_case(
  text, text, text, text, boolean) to authenticated;
grant execute on function public.naab_update_own_case(
  uuid, text, text, text, text, boolean) to authenticated;
grant execute on function public.naab_set_consent(uuid, boolean)
  to authenticated;
grant execute on function public.naab_add_message(uuid, text)
  to authenticated;
grant execute on function public.naab_set_case_status(uuid, text)
  to authenticated;
grant execute on function public.naab_mark_forwarded(uuid, text)
  to authenticated;
grant execute on function public.naab_publish_slot(
  timestamptz, timestamptz, text, text) to authenticated;
grant execute on function public.naab_cancel_slot(uuid)
  to authenticated;
grant execute on function public.naab_book_slot(uuid, text, uuid)
  to authenticated;
grant execute on function public.naab_cancel_booking(uuid)
  to authenticated;
grant execute on function public.naab_list_slots() to authenticated;
grant execute on function public.naab_status() to authenticated;
grant execute on function public.naab_leader_summary()
  to authenticated;

-- Rollback: dropar as RPCs e as tres tabelas apaga os registros do
-- NAAB. Nao ha caminho de volta sem perda depois que alguem
-- registrar: a decisao de retirar a aba e de Marcelo, com destino
-- declarado para o conteudo antes de qualquer drop.
