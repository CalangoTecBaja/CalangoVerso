-- Calangoverso: 0094, formularios com publico editavel e
-- janelas por grupo de acesso (ondas P1 a P4 da revisao
-- REVISAO-FORMULARIOS-PUBLICO-JANELAS.md).
--
-- Conceito unico: grupo de acesso. Cada pessoa do publico
-- pertence a um grupo so, e cada grupo tem a sua janela de
-- abertura e fechamento dentro do teto geral deadline_at.
-- Sem divisao, todo formulario tem o grupo padrao Publico
-- geral, com janela herdada, e nada muda para quem nao
-- dividir. Retirar pessoa ou grupo marca a linha, nao apaga:
-- resposta e marca de quem ja respondeu ficam contadas, o
-- acesso sai na hora, o rascunho fica selado e volta na
-- readmissao, e a vaga confirmada libera e promove a espera.
-- Antes da janela a pessoa nao le formulario, perguntas nem
-- imagem no servidor; anunciar antes, opcional por grupo, so
-- entrega metadados minimos pela RPC form_announced_for_me,
-- sem pergunta e sem resposta. Resumo liberado e resultado
-- da conferencia com janelas escalonadas so abrem no
-- fechamento do formulario inteiro.
--
-- Quem comanda o publico e o responsavel ou forms.manage_all,
-- como hoje: criador que indicou outro responsavel le sem
-- comandar, coeditor nao mexe em publico e selo sozinho nao
-- faz nada disso. Toda adicao, mover e readmissao passa pela
-- cerca de escopo pessoa a pessoa de form_check_audience,
-- recusando o todo com alguem fora, conta oculta ou inativa.
-- Interseccao de recortes e entrada automatica ficam fora,
-- pelas recomendacoes da revisao: a lista nominal congelada
-- segue sendo a cerca da casa.
--
-- Modelo guarda a divisao em dias relativos em
-- form_templates.audience_groups; repetir cria os grupos a
-- partir da data inicial e distribui o publico pela origem
-- quando ela traz a lista nominal de pessoas, sem perder
-- ninguem. Leitura por grupo nas respostas usa o carimbo
-- cross_group gravado no envio, com celula minima de 5 na
-- anonima, como os outros cruzamentos.
--
-- Aditiva e idempotente: rodar duas vezes nao duplica nada
-- e nao apaga resposta. Aplicar depois da 0093.
-- SCHEMA_MIGRATION e a ultima migration versionada no
-- codigo, nao a versao medida no banco.

-- ---------------------------------------------------------------------
-- 1. Tabelas e colunas: grupos, publico com retirada e
--    extensao, divisao no modelo e carimbo de grupo
-- ---------------------------------------------------------------------

create table if not exists public.form_audience_groups (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null
    references public.form_surveys (id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  origin_label text,
  origin jsonb check (origin is null
                      or jsonb_typeof(origin) = 'object'),
  opens_at timestamptz,
  closes_at timestamptz,
  announce_before boolean not null default false,
  is_default boolean not null default false,
  opened_notified_at timestamptz,
  created_by uuid references public.profiles (id)
    on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid references public.profiles (id)
    on delete set null,
  removed_reason text,
  check (opens_at is null or closes_at is null
         or closes_at > opens_at)
);
create index if not exists form_audience_groups_form_idx
  on public.form_audience_groups (form_id, created_at);

alter table public.form_audience
  add column if not exists group_id uuid
    references public.form_audience_groups (id)
    on delete set null;
alter table public.form_audience
  add column if not exists removed_at timestamptz;
alter table public.form_audience
  add column if not exists removed_by uuid
    references public.profiles (id) on delete set null;
alter table public.form_audience
  add column if not exists removed_reason text;
alter table public.form_audience
  add column if not exists extension_closes_at timestamptz;
alter table public.form_audience
  add column if not exists origin_label text;
alter table public.form_audience
  add column if not exists origin jsonb;
-- Trava interna do aviso de abertura por pessoa: o grupo tem
-- opened_notified_at, e a pessoa adicionada ou movida para
-- janela ja aberta recebe o aviso uma vez so por esta marca.
alter table public.form_audience
  add column if not exists opened_notified_at timestamptz;
create index if not exists form_audience_group_idx
  on public.form_audience (group_id);

alter table public.form_templates
  add column if not exists audience_groups jsonb
    not null default '[]'::jsonb;
alter table public.form_responses
  add column if not exists cross_group text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'form_audience_origin_object'
       and conrelid = 'public.form_audience'::regclass
  ) then
    alter table public.form_audience
      add constraint form_audience_origin_object
      check (origin is null or jsonb_typeof(origin) = 'object');
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'form_templates_audience_groups_array'
       and conrelid = 'public.form_templates'::regclass
  ) then
    alter table public.form_templates
      add constraint form_templates_audience_groups_array
      check (jsonb_typeof(audience_groups) = 'array');
  end if;
end
$$;

comment on table public.form_audience_groups is
  'Grupo de acesso do publico de um formulario (0094): nome, '
  'origem do recorte, janela propria dentro do teto geral e '
  'anuncio opcional antes da abertura. Grupo padrao Publico '
  'geral nasce para todo formulario; retirar marca a linha, '
  'nao apaga. Escrita so por RPC de quem comanda.';
comment on column public.form_audience.group_id is
  'Grupo de acesso da pessoa (0094). Uma pessoa, um grupo: a '
  'chave primaria formulario mais pessoa sustenta a regra. '
  'Insert sem grupo cai no padrao Publico geral por trigger.';
comment on column public.form_audience.removed_at is
  'Retirada declarada do publico (0094): acesso sai, '
  'resposta e marca ficam, rascunho selado volta na '
  'readmissao. Null e pessoa ativa no publico.';
comment on column public.form_audience.extension_closes_at is
  'Fechamento estendido so desta pessoa (0094), criado pela '
  'prorrogacao de faltantes. Nunca depois do teto geral.';
comment on column public.form_templates.audience_groups is
  'Divisao de grupos do modelo em dias relativos (0094): '
  'lista de {name, origin_label, origin, open_offset_days, '
  'close_offset_days, announce_before}. Repetir cria os '
  'grupos a partir da data inicial.';
comment on column public.form_responses.cross_group is
  'Nome do grupo de acesso carimbado no envio (0094), para '
  'o cruzamento por grupo tambem na anonima, com celula '
  'minima de 5. Resposta antiga anonima fica sem carimbo, '
  'porque nao ha vinculo para reconstruir.';

-- Grupo padrao para formulario existente e publico atual
-- dentro dele, sem tocar em resposta nem em marca. Formulario
-- ja publicado nao recebe aviso de abertura retroativo: a
-- marca de aviso nasce preenchida para ele.
insert into public.form_audience_groups
  (form_id, name, origin_label, is_default, created_by,
   opened_notified_at)
select f.id, 'Público geral', 'Público geral', true,
       f.created_by,
       case when f.status in ('aberto', 'fechado', 'arquivado')
            then coalesce(f.opened_at, now()) end
  from public.form_surveys f
 where not exists (
   select 1 from public.form_audience_groups g
    where g.form_id = f.id and g.is_default
      and g.removed_at is null);

update public.form_audience a
   set group_id = g.id,
       opened_notified_at = coalesce(
         a.opened_notified_at,
         case when f.status in ('aberto', 'fechado', 'arquivado')
              then coalesce(f.opened_at, now()) end)
  from public.form_surveys f,
       public.form_audience_groups g
 where a.form_id = f.id
   and g.form_id = f.id and g.is_default
   and g.removed_at is null
   and a.group_id is null;

-- Carimbo de grupo nas respostas identificadas antigas, pelo
-- grupo atual da pessoa. Anonima antiga fica sem carimbo.
update public.form_responses r
   set cross_group = g.name
  from public.form_audience a
  join public.form_audience_groups g on g.id = a.group_id
 where r.form_id = a.form_id
   and r.member_id = a.member_id
   and r.cross_group is null;

create unique index if not exists form_audience_groups_one_default
  on public.form_audience_groups (form_id)
  where is_default and removed_at is null;

-- ---------------------------------------------------------------------
-- 2. Apoio interno: grupo padrao, janela da pessoa e do
--    grupo, validacao de janela e aviso de abertura
-- ---------------------------------------------------------------------
-- Funcoes internas sem grant: quem chama e RPC security
-- definer ou trigger, nunca a tela direto. As publicas de
-- leitura da janela vem logo depois, com cerca de quem ve.

create or replace function public.form_ensure_default_group(
  p_form_id uuid
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_creator uuid;
  v_status text;
  v_opened timestamptz;
begin
  select id into v_id from public.form_audience_groups
   where form_id = p_form_id and is_default
     and removed_at is null
   limit 1;
  if v_id is not null then
    return v_id;
  end if;
  select created_by, status, opened_at
    into v_creator, v_status, v_opened
    from public.form_surveys where id = p_form_id;
  insert into public.form_audience_groups
    (form_id, name, origin_label, is_default, created_by,
     opened_notified_at)
  values
    (p_form_id, 'Público geral', 'Público geral', true,
     v_creator,
     case when v_status in ('aberto', 'fechado', 'arquivado')
          then coalesce(v_opened, now()) end)
  returning id into v_id;
  return v_id;
end;
$$;

-- Formulario novo ja nasce com o grupo padrao, venha ele de
-- criacao, duplicacao ou repeticao de modelo.
create or replace function public.form_survey_default_group()
returns trigger
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  perform public.form_ensure_default_group(new.id);
  return new;
end;
$$;

drop trigger if exists form_survey_default_group
  on public.form_surveys;
create trigger form_survey_default_group
  after insert on public.form_surveys
  for each row execute function public.form_survey_default_group();

-- Insert de publico sem grupo cai no padrao; grupo de outro
-- formulario ou grupo retirado nao recebe pessoa nova.
create or replace function public.form_audience_group_guard()
returns trigger
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_group public.form_audience_groups%rowtype;
begin
  if new.group_id is null then
    new.group_id := public.form_ensure_default_group(new.form_id);
  end if;
  select * into v_group from public.form_audience_groups
   where id = new.group_id;
  if not found or v_group.form_id <> new.form_id then
    raise exception 'Formularios: grupo nao pertence a este '
      'formulario.';
  end if;
  if v_group.removed_at is not null
     and (tg_op = 'INSERT'
          or new.group_id is distinct from old.group_id) then
    raise exception 'Formularios: grupo retirado nao recebe '
      'pessoa.';
  end if;
  return new;
end;
$$;

drop trigger if exists form_audience_group_guard
  on public.form_audience;
create trigger form_audience_group_guard
  before insert or update of group_id, form_id
  on public.form_audience
  for each row execute function public.form_audience_group_guard();

-- Fechamento efetivo da pessoa: o maior entre o fechamento
-- do grupo e a extensao individual, sempre dentro do teto
-- geral. Sem fechamento proprio, vale o teto; sem teto,
-- janela sem fechamento automatico.
create or replace function public.form_person_closes_raw(
  p_form_id uuid, p_member_id uuid
)
returns timestamptz
language sql
stable
security definer
set search_path = public
as $$
  select case
    when base is null then f.deadline_at
    when f.deadline_at is null then base
    else least(base, f.deadline_at) end
    from public.form_surveys f
    left join public.form_audience a
      on a.form_id = f.id and a.member_id = p_member_id
    left join public.form_audience_groups g
      on g.id = a.group_id
    cross join lateral (
      select case
        when g.closes_at is null then a.extension_closes_at
        when a.extension_closes_at is null then g.closes_at
        else greatest(g.closes_at, a.extension_closes_at)
        end as base
    ) calc
   where f.id = p_form_id;
$$;

create or replace function public.form_person_opens_raw(
  p_form_id uuid, p_member_id uuid
)
returns timestamptz
language sql
stable
security definer
set search_path = public
as $$
  select case
    when f.status = 'rascunho' and f.opens_at is not null
         and g.opens_at is not null
      then greatest(f.opens_at, g.opens_at)
    when f.status = 'rascunho' and f.opens_at is not null
      then f.opens_at
    else g.opens_at end
    from public.form_surveys f
    left join public.form_audience a
      on a.form_id = f.id and a.member_id = p_member_id
    left join public.form_audience_groups g
      on g.id = a.group_id
   where f.id = p_form_id;
$$;

-- Estado da janela da pessoa: fora, retirado, aguardando,
-- aberto ou encerrado. E esta funcao que leitura, rascunho,
-- envio, edicao, progresso, vaga e imagem consultam.
create or replace function public.form_window_state(
  p_form_id uuid, p_member_id uuid
)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_form public.form_surveys%rowtype;
  v_audience public.form_audience%rowtype;
  v_group public.form_audience_groups%rowtype;
  v_opens timestamptz;
  v_closes timestamptz;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id;
  if not found then
    return 'fora';
  end if;
  select * into v_audience from public.form_audience
   where form_id = p_form_id and member_id = p_member_id;
  if not found then
    return 'fora';
  end if;
  if v_audience.removed_at is not null then
    return 'retirado';
  end if;
  if v_audience.group_id is not null then
    select * into v_group from public.form_audience_groups
     where id = v_audience.group_id;
    if found and v_group.removed_at is not null then
      return 'retirado';
    end if;
  end if;
  if v_form.status = 'rascunho' then
    return 'aguardando';
  end if;
  if v_form.status <> 'aberto' then
    return 'encerrado';
  end if;
  v_opens := public.form_person_opens_raw(p_form_id, p_member_id);
  if v_opens is not null and v_opens > now() then
    return 'aguardando';
  end if;
  v_closes := public.form_person_closes_raw(
    p_form_id, p_member_id);
  if v_closes is not null and v_closes <= now() then
    return 'encerrado';
  end if;
  return 'aberto';
end;
$$;

create or replace function public.form_group_state_raw(
  p_group_id uuid
)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_group public.form_audience_groups%rowtype;
  v_form public.form_surveys%rowtype;
  v_closes timestamptz;
begin
  select * into v_group from public.form_audience_groups
   where id = p_group_id;
  if not found then
    return 'fora';
  end if;
  if v_group.removed_at is not null then
    return 'retirado';
  end if;
  select * into v_form from public.form_surveys
   where id = v_group.form_id;
  if v_form.status = 'rascunho' then
    return 'aguardando';
  end if;
  if v_form.status <> 'aberto' then
    return 'encerrado';
  end if;
  if v_group.opens_at is not null and v_group.opens_at > now() then
    return 'aguardando';
  end if;
  v_closes := case
    when v_group.closes_at is null then v_form.deadline_at
    when v_form.deadline_at is null then v_group.closes_at
    else least(v_group.closes_at, v_form.deadline_at) end;
  if v_closes is not null and v_closes <= now() then
    return 'encerrado';
  end if;
  return 'aberto';
end;
$$;

-- Janelas escalonadas: duas pessoas ativas com abertura ou
-- fechamento efetivo diferente, ou alguem aguardando. Com
-- escalonamento, resultado e resumo so no fechamento inteiro.
create or replace function public.form_has_staggered_windows(
  p_form_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.form_audience a
     where a.form_id = p_form_id and a.removed_at is null
       and public.form_window_state(p_form_id, a.member_id)
           = 'aguardando'
  ) or exists (
    select 1
      from public.form_audience a
      join public.form_audience b
        on b.form_id = a.form_id
       and b.member_id > a.member_id
       and b.removed_at is null
     where a.form_id = p_form_id and a.removed_at is null
       and (public.form_person_opens_raw(p_form_id, a.member_id)
              is distinct from
            public.form_person_opens_raw(p_form_id, b.member_id)
            or public.form_person_closes_raw(
                 p_form_id, a.member_id)
              is distinct from
               public.form_person_closes_raw(
                 p_form_id, b.member_id))
  );
$$;

-- Validacao de janela gravada: fechamento depois da
-- abertura e nunca depois do teto geral conhecido. Teto
-- encurtado depois continua valendo no fechamento efetivo.
create or replace function public.form_check_group_window(
  p_form public.form_surveys,
  p_opens_at timestamptz,
  p_closes_at timestamptz
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if p_opens_at is not null and p_closes_at is not null
     and p_closes_at <= p_opens_at then
    raise exception 'Formularios: o fechamento do grupo '
      'precisa ser depois da abertura do grupo.';
  end if;
  if p_closes_at is not null
     and p_form.deadline_at is not null
     and p_closes_at > p_form.deadline_at
     and p_form.status <> 'fechado' then
    raise exception 'Formularios: a janela do grupo nao '
      'fecha depois do prazo geral do formulario.';
  end if;
  if p_opens_at is not null
     and p_form.deadline_at is not null
     and p_opens_at >= p_form.deadline_at
     and p_form.status <> 'fechado' then
    raise exception 'Formularios: a janela do grupo nao abre '
      'depois do prazo geral do formulario.';
  end if;
end;
$$;

create or replace function public.form_check_origin(
  p_origin jsonb
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if p_origin is not null
     and jsonb_typeof(p_origin) <> 'object' then
    raise exception 'Formularios: a origem do recorte deve '
      'ser um objeto com o tipo e os recortes escolhidos.';
  end if;
end;
$$;

-- Aviso de abertura uma vez por pessoa: so quem esta com a
-- janela aberta e ainda nao foi avisado nesta permanencia.
create or replace function public.form_notify_opening(
  p_form_id uuid, p_members uuid[]
)
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_title text;
  v_member uuid;
  v_count integer := 0;
begin
  select title into v_title from public.form_surveys
   where id = p_form_id;
  foreach v_member in array coalesce(p_members, array[]::uuid[])
  loop
    if public.form_window_state(p_form_id, v_member) = 'aberto'
       and exists (
         select 1 from public.form_audience a
          where a.form_id = p_form_id
            and a.member_id = v_member
            and a.removed_at is null
            and a.opened_notified_at is null
       ) then
      perform public.form_notify(
        v_member, 'Novo formulário para responder',
        '"' || coalesce(v_title, '')
        || '" está aberto para a sua resposta.');
      update public.form_audience
         set opened_notified_at = now()
       where form_id = p_form_id and member_id = v_member;
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

-- Libera as vagas de quem saiu do publico e promove a
-- espera, como desistir ja fazia.
create or replace function public.form_release_slots(
  p_form_id uuid, p_members uuid[]
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_questions jsonb;
begin
  delete from public.form_slot_claims
   where form_id = p_form_id
     and member_id = any (coalesce(p_members, array[]::uuid[]));
  select questions into v_questions from public.form_surveys
   where id = p_form_id;
  perform public.form_slot_promote(p_form_id, v_questions, null);
end;
$$;

revoke execute on function public.form_ensure_default_group(uuid)
  from public, anon, authenticated;
revoke execute on function public.form_survey_default_group()
  from public, anon, authenticated;
revoke execute on function public.form_audience_group_guard()
  from public, anon, authenticated;
revoke execute on function
  public.form_person_closes_raw(uuid, uuid)
  from public, anon, authenticated;
revoke execute on function
  public.form_person_opens_raw(uuid, uuid)
  from public, anon, authenticated;
revoke execute on function public.form_window_state(uuid, uuid)
  from public, anon, authenticated;
revoke execute on function public.form_group_state_raw(uuid)
  from public, anon, authenticated;
revoke execute on function
  public.form_has_staggered_windows(uuid)
  from public, anon, authenticated;
revoke execute on function public.form_check_group_window(
  public.form_surveys, timestamptz, timestamptz)
  from public, anon, authenticated;
revoke execute on function public.form_check_origin(jsonb)
  from public, anon, authenticated;
revoke execute on function
  public.form_notify_opening(uuid, uuid[])
  from public, anon, authenticated;
revoke execute on function
  public.form_release_slots(uuid, uuid[])
  from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Leitura com relogio: publico ativo, formulario, janela
--    publica e anuncio minimo antes da abertura
-- ---------------------------------------------------------------------

-- Publico ativo e quem esta na lista e nao foi retirado.
create or replace function public.form_is_audience(
  p_form_id uuid, p_user uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.form_audience a
    where a.form_id = p_form_id and a.member_id = p_user
      and a.removed_at is null
  );
$$;

-- Quem responde so le o formulario com a janela aberta ou
-- encerrada. Aguardando nao le nem com anuncio ligado, porque
-- a linha do formulario carrega as perguntas: anuncio sai
-- so pela RPC de metadados minimos. Retirado perde a leitura.
-- Criador, responsavel, comando e colaborador seguem como
-- antes. A imagem usa esta mesma funcao na policy do bucket.
create or replace function public.form_can_read_form(p_form_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.form_actor_id() is not null
     and exists (
       select 1 from public.form_surveys f
       where f.id = p_form_id
         and (f.created_by = auth.uid()
              or f.responsible_id = auth.uid()
              or public.has_permission('forms.manage_all')
              or public.form_is_collaborator(f.id, auth.uid())
              or (f.status in ('aberto', 'fechado', 'arquivado')
                  and public.form_window_state(f.id, auth.uid())
                      in ('aberto', 'encerrado')))
     );
$$;

-- Janela publica com cerca: a propria pessoa ve a sua; quem
-- le respostas ve a de qualquer pessoa do publico; fora
-- disso responde fora, sem vazar quem esta na lista.
create or replace function public.form_audience_window(
  p_form_id uuid, p_member_id uuid
)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if public.form_actor_id() is null then
    return 'fora';
  end if;
  if p_member_id <> auth.uid()
     and not public.form_can_read_responses(p_form_id) then
    return 'fora';
  end if;
  return public.form_window_state(p_form_id, p_member_id);
end;
$$;

create or replace function public.form_person_closes_at(
  p_form_id uuid, p_member_id uuid
)
returns timestamptz
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if public.form_actor_id() is null then
    return null;
  end if;
  if p_member_id <> auth.uid()
     and not public.form_can_read_responses(p_form_id) then
    return null;
  end if;
  if not exists (
    select 1 from public.form_audience a
     where a.form_id = p_form_id and a.member_id = p_member_id
  ) then
    return null;
  end if;
  return public.form_person_closes_raw(p_form_id, p_member_id);
end;
$$;

create or replace function public.form_group_state(
  p_group_id uuid
)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_form_id uuid;
begin
  if public.form_actor_id() is null then
    return 'fora';
  end if;
  select form_id into v_form_id
    from public.form_audience_groups where id = p_group_id;
  if v_form_id is null then
    return 'fora';
  end if;
  if not public.form_can_read_responses(v_form_id)
     and not exists (
       select 1 from public.form_audience a
        where a.form_id = v_form_id
          and a.member_id = auth.uid()
          and a.group_id = p_group_id
          and a.removed_at is null
     ) then
    return 'fora';
  end if;
  return public.form_group_state_raw(p_group_id);
end;
$$;

-- Anuncio antes da janela, so de grupo com announce_before:
-- titulo, grupo e datas. Sem descricao, sem pergunta, sem
-- resposta e sem lista de publico. Formulario agendado
-- anuncia a partir da abertura agendada; rascunho sem
-- agendamento nao anuncia.
create or replace function public.form_announced_for_me()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_result jsonb;
begin
  if v_actor is null then
    raise exception 'Formularios: sessao sem acesso ao sistema.';
  end if;
  select coalesce(jsonb_agg(item order by item ->> 'opens_at'),
                  '[]'::jsonb)
    into v_result
    from (
      select jsonb_build_object(
        'form_id', f.id,
        'title', f.title,
        'group_id', g.id,
        'group_name', g.name,
        'opens_at', public.form_person_opens_raw(f.id, v_actor),
        'closes_at', public.form_person_closes_raw(f.id, v_actor)
      ) as item
        from public.form_audience a
        join public.form_surveys f on f.id = a.form_id
        join public.form_audience_groups g on g.id = a.group_id
       where a.member_id = v_actor
         and a.removed_at is null
         and g.removed_at is null
         and g.announce_before
         and (f.status = 'aberto'
              or (f.status = 'rascunho'
                  and f.opens_at is not null))
         and public.form_window_state(f.id, v_actor)
             = 'aguardando'
    ) items;
  return v_result;
end;
$$;

-- Responder, rascunhar, editar e registrar progresso pedem
-- janela aberta da propria pessoa, com o motivo declarado.
create or replace function public.form_check_can_answer(
  p_actor uuid, p_form public.form_surveys
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_state text;
begin
  if p_actor is null then
    raise exception 'Formularios: sessao sem acesso ao sistema.';
  end if;
  if p_form.status <> 'aberto' then
    raise exception 'Formularios: formulario nao esta aberto '
      'para resposta.';
  end if;
  v_state := public.form_window_state(p_form.id, p_actor);
  if v_state = 'fora' then
    raise exception 'Formularios: voce nao esta no publico '
      'deste formulario.';
  end if;
  if v_state = 'retirado' then
    raise exception 'Formularios: voce foi retirado do '
      'publico deste formulario.';
  end if;
  if v_state = 'aguardando' then
    raise exception 'Formularios: a sua janela de resposta '
      'ainda nao abriu neste formulario.';
  end if;
  if v_state = 'encerrado' then
    raise exception 'Formularios: a sua janela de resposta '
      'ja encerrou neste formulario.';
  end if;
end;
$$;

revoke execute on function public.form_is_audience(uuid, uuid)
  from public, anon;
grant execute on function public.form_is_audience(uuid, uuid)
  to authenticated;
revoke execute on function public.form_can_read_form(uuid)
  from public, anon;
grant execute on function public.form_can_read_form(uuid)
  to authenticated;
revoke execute on function
  public.form_audience_window(uuid, uuid) from public, anon;
grant execute on function
  public.form_audience_window(uuid, uuid) to authenticated;
revoke execute on function
  public.form_person_closes_at(uuid, uuid) from public, anon;
grant execute on function
  public.form_person_closes_at(uuid, uuid) to authenticated;
revoke execute on function public.form_group_state(uuid)
  from public, anon;
grant execute on function public.form_group_state(uuid)
  to authenticated;
revoke execute on function public.form_announced_for_me()
  from public, anon;
grant execute on function public.form_announced_for_me()
  to authenticated;
revoke execute on function public.form_check_can_answer(
  uuid, public.form_surveys) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. RLS dos grupos e selo do retirado nas leituras diretas
-- ---------------------------------------------------------------------
-- Grupo: quem le respostas do formulario, como a leitura
-- atual de publico, e a propria pessoa so no grupo dela,
-- para saber a janela sem ver o publico alheio. Escrita so
-- por RPC. Rascunho de retirado fica selado tambem na
-- leitura direta, e a propria resposta e marca de retirado
-- nao leem direto: a resposta fica contada para quem le
-- respostas, sem acesso de volta para quem saiu.

alter table public.form_audience_groups
  enable row level security;
revoke all on public.form_audience_groups
  from anon, authenticated;
grant select on public.form_audience_groups to authenticated;

drop policy if exists form_audience_groups_select
  on public.form_audience_groups;
create policy form_audience_groups_select
  on public.form_audience_groups
  for select to authenticated
  using (public.form_can_read_responses(form_id)
         or exists (
           select 1 from public.form_audience a
            where a.form_id = form_audience_groups.form_id
              and a.member_id = auth.uid()
              and a.group_id = form_audience_groups.id
              and a.removed_at is null));

drop policy if exists form_drafts_select on public.form_drafts;
create policy form_drafts_select
  on public.form_drafts
  for select to authenticated
  using (member_id = auth.uid()
         and public.form_audience_window(form_id, auth.uid())
             in ('aberto', 'encerrado'));

drop policy if exists form_responses_select
  on public.form_responses;
create policy form_responses_select
  on public.form_responses
  for select to authenticated
  using (member_id is not null
         and ((member_id = auth.uid()
               and public.form_is_audience(form_id, auth.uid()))
              or public.form_can_read_responses_direct(form_id)));

drop policy if exists form_response_marks_select
  on public.form_response_marks;
create policy form_response_marks_select
  on public.form_response_marks
  for select to authenticated
  using ((member_id = auth.uid()
          and public.form_is_audience(form_id, auth.uid()))
         or public.form_can_read_responses(form_id));

drop policy if exists form_slot_claims_select
  on public.form_slot_claims;
create policy form_slot_claims_select
  on public.form_slot_claims
  for select to authenticated
  using ((member_id = auth.uid()
          and public.form_is_audience(form_id, auth.uid()))
         or public.form_can_read_responses(form_id));

-- ---------------------------------------------------------------------
-- 5. RPCs de comando do publico: criar grupo, adicionar,
--    mover e editar janela
-- ---------------------------------------------------------------------
-- Comando e responsavel ou forms.manage_all, com a linha do
-- formulario travada. Arquivado nao mexe em publico. Fechado
-- so reabre grupo, prorroga faltante ou edita janela para
-- reabrir, nos RPCs proprios; montar publico e em rascunho
-- ou aberto.

create or replace function public.form_group_command_guard(
  p_form_id uuid, p_allow_closed boolean default false
)
returns public.form_surveys
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_form public.form_surveys%rowtype;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if not public.form_can_command(p_form_id) then
    raise exception 'Formularios: so o responsavel ou o '
      'comando mexe no publico deste formulario.';
  end if;
  if v_form.status = 'arquivado' then
    raise exception 'Formularios: formulario arquivado nao '
      'mexe em publico.';
  end if;
  if v_form.status = 'fechado' and not p_allow_closed then
    raise exception 'Formularios: formulario fechado nao '
      'mexe em publico; reabra o formulario ou o grupo.';
  end if;
  return v_form;
end;
$$;

revoke execute on function
  public.form_group_command_guard(uuid, boolean)
  from public, anon, authenticated;

-- Entra pessoa em grupo contando o destino de cada uma:
-- nova e readmitida somam em added, ativa em outro grupo
-- fica ou move conforme p_move_existing, ativa neste grupo
-- conta em already_here. A cerca de escopo ja rodou antes,
-- recusando o todo com alguem fora.
create or replace function public.form_group_place_people(
  p_form_id uuid,
  p_group_id uuid,
  p_members uuid[],
  p_origin_label text,
  p_origin jsonb,
  p_move_existing boolean
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_member uuid;
  v_row public.form_audience%rowtype;
  v_added integer := 0;
  v_readmitted integer := 0;
  v_elsewhere integer := 0;
  v_moved integer := 0;
  v_here integer := 0;
  v_notify uuid[] := array[]::uuid[];
begin
  foreach v_member in array coalesce(p_members, array[]::uuid[])
  loop
    select * into v_row from public.form_audience
     where form_id = p_form_id and member_id = v_member;
    if not found then
      insert into public.form_audience
        (form_id, member_id, group_id, origin_label, origin,
         added_reason)
      values
        (p_form_id, v_member, p_group_id,
         nullif(btrim(coalesce(p_origin_label, '')), ''),
         p_origin,
         nullif(btrim(coalesce(p_origin_label, '')), ''));
      v_added := v_added + 1;
      v_notify := v_notify || v_member;
    elsif v_row.removed_at is not null then
      update public.form_audience
         set group_id = p_group_id,
             removed_at = null, removed_by = null,
             removed_reason = null,
             extension_closes_at = null,
             origin_label = coalesce(
               nullif(btrim(coalesce(p_origin_label, '')), ''),
               origin_label),
             origin = coalesce(p_origin, origin),
             opened_notified_at = null,
             reminded_3d_on = null, reminded_1d_on = null
       where form_id = p_form_id and member_id = v_member;
      v_added := v_added + 1;
      v_readmitted := v_readmitted + 1;
      v_notify := v_notify || v_member;
    elsif v_row.group_id = p_group_id then
      v_here := v_here + 1;
    elsif coalesce(p_move_existing, false) then
      update public.form_audience
         set group_id = p_group_id,
             extension_closes_at = null,
             origin_label = coalesce(
               nullif(btrim(coalesce(p_origin_label, '')), ''),
               origin_label),
             origin = coalesce(p_origin, origin),
             opened_notified_at = case
               when public.form_window_state(p_form_id, v_member)
                    <> 'aberto'
                    or public.form_group_state_raw(p_group_id)
                       = 'aguardando'
                 then null
               else opened_notified_at end,
             reminded_3d_on = null, reminded_1d_on = null
       where form_id = p_form_id and member_id = v_member;
      v_moved := v_moved + 1;
      v_notify := v_notify || v_member;
    else
      v_elsewhere := v_elsewhere + 1;
    end if;
  end loop;
  perform public.form_notify_opening(p_form_id, v_notify);
  return jsonb_build_object(
    'added', v_added,
    'readmitted', v_readmitted,
    'already_elsewhere', v_elsewhere,
    'moved', v_moved,
    'already_here', v_here);
end;
$$;

revoke execute on function public.form_group_place_people(
  uuid, uuid, uuid[], text, jsonb, boolean)
  from public, anon, authenticated;

create or replace function public.form_group_create(
  p_form_id uuid,
  p_name text,
  p_members uuid[],
  p_origin_label text,
  p_origin jsonb,
  p_opens_at timestamptz,
  p_closes_at timestamptz,
  p_announce_before boolean,
  p_move_existing boolean
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_group_id uuid;
  v_members uuid[] := array[]::uuid[];
  v_counts jsonb;
begin
  v_form := public.form_group_command_guard(p_form_id);
  if coalesce(btrim(p_name), '') = '' then
    raise exception 'Formularios: grupo sem nome.';
  end if;
  perform public.form_check_origin(p_origin);
  perform public.form_check_group_window(
    v_form, p_opens_at, p_closes_at);
  if coalesce(array_length(p_members, 1), 0) > 0 then
    v_members := public.form_check_audience(
      p_form_id, v_actor, p_members);
  end if;
  insert into public.form_audience_groups
    (form_id, name, origin_label, origin, opens_at, closes_at,
     announce_before, is_default, created_by, created_at)
  values
    (p_form_id, btrim(p_name),
     nullif(btrim(coalesce(p_origin_label, '')), ''),
     p_origin, p_opens_at, p_closes_at,
     coalesce(p_announce_before, false), false, v_actor,
     clock_timestamp())
  returning id into v_group_id;
  v_counts := public.form_group_place_people(
    p_form_id, v_group_id, v_members, p_origin_label,
    p_origin, p_move_existing);
  perform public.form_log_event(
    p_form_id, v_actor, 'grupo_criado',
    'Grupo "' || btrim(p_name) || '": '
    || (v_counts ->> 'added') || ' pessoa(s) adicionada(s), '
    || (v_counts ->> 'moved') || ' movida(s), '
    || (v_counts ->> 'already_elsewhere')
    || ' ja estava(m) em outro grupo e ficou(aram).'
    || case when coalesce(btrim(p_origin_label), '') <> ''
            then ' Origem: ' || btrim(p_origin_label) || '.'
            else '' end);
  return jsonb_build_object('group_id', v_group_id)
         || v_counts;
end;
$$;

create or replace function public.form_group_add_people(
  p_group_id uuid,
  p_members uuid[],
  p_origin_label text,
  p_origin jsonb,
  p_move_existing boolean
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_group public.form_audience_groups%rowtype;
  v_form public.form_surveys%rowtype;
  v_members uuid[];
  v_counts jsonb;
begin
  select * into v_group from public.form_audience_groups
   where id = p_group_id;
  if not found then
    raise exception 'Formularios: grupo nao encontrado.';
  end if;
  v_form := public.form_group_command_guard(v_group.form_id);
  if v_group.removed_at is not null then
    raise exception 'Formularios: grupo retirado nao recebe '
      'pessoa.';
  end if;
  perform public.form_check_origin(p_origin);
  v_members := public.form_check_audience(
    v_group.form_id, v_actor, p_members);
  v_counts := public.form_group_place_people(
    v_group.form_id, p_group_id, v_members, p_origin_label,
    p_origin, p_move_existing);
  perform public.form_log_event(
    v_group.form_id, v_actor, 'grupo_pessoas_adicionadas',
    'Grupo "' || v_group.name || '": '
    || (v_counts ->> 'added') || ' pessoa(s) adicionada(s), '
    || (v_counts ->> 'moved') || ' movida(s), '
    || (v_counts ->> 'already_elsewhere')
    || ' ja estava(m) em outro grupo e ficou(aram).'
    || case when coalesce(btrim(p_origin_label), '') <> ''
            then ' Origem: ' || btrim(p_origin_label) || '.'
            else '' end);
  return jsonb_build_object('group_id', p_group_id)
         || v_counts;
end;
$$;

create or replace function public.form_group_move_people(
  p_form_id uuid,
  p_members uuid[],
  p_target_group_id uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_group public.form_audience_groups%rowtype;
  v_members uuid[];
  v_member uuid;
  v_row public.form_audience%rowtype;
  v_moved integer := 0;
  v_here integer := 0;
  v_notify uuid[] := array[]::uuid[];
begin
  v_form := public.form_group_command_guard(p_form_id);
  select * into v_group from public.form_audience_groups
   where id = p_target_group_id and form_id = p_form_id;
  if not found then
    raise exception 'Formularios: grupo de destino nao '
      'pertence a este formulario.';
  end if;
  if v_group.removed_at is not null then
    raise exception 'Formularios: grupo retirado nao recebe '
      'pessoa.';
  end if;
  v_members := public.form_check_audience(
    p_form_id, v_actor, p_members);
  foreach v_member in array v_members
  loop
    select * into v_row from public.form_audience
     where form_id = p_form_id and member_id = v_member;
    if not found then
      raise exception 'Formularios: pessoa fora do publico '
        'nao move de grupo; adicione ao publico antes.';
    end if;
    if v_row.group_id = p_target_group_id then
      v_here := v_here + 1;
    else
      update public.form_audience
         set group_id = p_target_group_id,
             extension_closes_at = null,
             opened_notified_at = case
               when v_row.removed_at is null
                    and (public.form_window_state(
                           p_form_id, v_member) <> 'aberto'
                         or public.form_group_state_raw(
                              p_target_group_id) = 'aguardando')
                 then null
               else opened_notified_at end,
             reminded_3d_on = null, reminded_1d_on = null
       where form_id = p_form_id and member_id = v_member;
      v_moved := v_moved + 1;
      if v_row.removed_at is null then
        v_notify := v_notify || v_member;
      end if;
    end if;
  end loop;
  perform public.form_notify_opening(p_form_id, v_notify);
  perform public.form_log_event(
    p_form_id, v_actor, 'grupo_pessoas_movidas',
    v_moved || ' pessoa(s) movida(s) para o grupo "'
    || v_group.name || '", com a janela do grupo de destino.');
  return jsonb_build_object(
    'group_id', p_target_group_id,
    'moved', v_moved,
    'already_here', v_here);
end;
$$;

-- Editar janela e nome do grupo. Nome ou anuncio nulos
-- mantem o atual; datas nulas herdam abertura e teto geral.
-- Janela nova que reabre grupo encerrado em formulario
-- fechado reabre o formulario junto, estendendo o teto se
-- o fechamento novo passar dele, tudo declarado no evento.
create or replace function public.form_group_update_window(
  p_group_id uuid,
  p_name text,
  p_opens_at timestamptz,
  p_closes_at timestamptz,
  p_announce_before boolean
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_group public.form_audience_groups%rowtype;
  v_form public.form_surveys%rowtype;
  v_reopened boolean := false;
  v_prev_state text;
begin
  select * into v_group from public.form_audience_groups
   where id = p_group_id;
  if not found then
    raise exception 'Formularios: grupo nao encontrado.';
  end if;
  v_form := public.form_group_command_guard(
    v_group.form_id, true);
  v_prev_state := public.form_group_state_raw(p_group_id);
  if v_group.removed_at is not null then
    raise exception 'Formularios: grupo retirado nao edita '
      'janela.';
  end if;
  if p_name is not null and btrim(p_name) = '' then
    raise exception 'Formularios: grupo sem nome.';
  end if;
  perform public.form_check_group_window(
    v_form, p_opens_at, p_closes_at);
  update public.form_audience_groups
     set name = coalesce(nullif(btrim(coalesce(p_name, '')), ''),
                         name),
         opens_at = p_opens_at,
         closes_at = p_closes_at,
         announce_before = coalesce(p_announce_before,
                                    announce_before),
         opened_notified_at = case
           when p_opens_at is not null and p_opens_at > now()
             then null
           else opened_notified_at end,
         updated_at = now()
   where id = p_group_id;
  update public.form_audience
     set reminded_3d_on = null, reminded_1d_on = null,
         opened_notified_at = case
           when removed_at is null
                and ((p_opens_at is not null
                      and p_opens_at > now())
                     or v_prev_state = 'encerrado')
             then null
           else opened_notified_at end
   where group_id = p_group_id;
  if v_form.status = 'fechado'
     and p_closes_at is not null and p_closes_at > now() then
    update public.form_surveys
       set status = 'aberto', closed_at = null,
           opened_at = now(),
           deadline_at = case
             when deadline_at is not null
                  and p_closes_at is not null
                  and p_closes_at > deadline_at
               then p_closes_at
             else deadline_at end,
           updated_at = now()
     where id = v_group.form_id;
    v_reopened := true;
  end if;
  perform public.form_notify_opening(
    v_group.form_id,
    coalesce((select array_agg(member_id)
                from public.form_audience
               where group_id = p_group_id
                 and removed_at is null), array[]::uuid[]));
  perform public.form_log_event(
    v_group.form_id, v_actor, 'grupo_janela_editada',
    'Grupo "' || coalesce(nullif(btrim(coalesce(p_name, '')), ''),
                          v_group.name)
    || '": janela editada.'
    || case when v_reopened
            then ' Formulario reaberto junto com o grupo.'
            else '' end);
  return jsonb_build_object(
    'group_id', p_group_id,
    'state', public.form_group_state_raw(p_group_id),
    'form_reopened', v_reopened);
end;
$$;

revoke execute on function public.form_group_create(
  uuid, text, uuid[], text, jsonb, timestamptz, timestamptz,
  boolean, boolean) from public, anon;
grant execute on function public.form_group_create(
  uuid, text, uuid[], text, jsonb, timestamptz, timestamptz,
  boolean, boolean) to authenticated;
revoke execute on function public.form_group_add_people(
  uuid, uuid[], text, jsonb, boolean) from public, anon;
grant execute on function public.form_group_add_people(
  uuid, uuid[], text, jsonb, boolean) to authenticated;
revoke execute on function public.form_group_move_people(
  uuid, uuid[], uuid) from public, anon;
grant execute on function public.form_group_move_people(
  uuid, uuid[], uuid) to authenticated;
revoke execute on function public.form_group_update_window(
  uuid, text, timestamptz, timestamptz, boolean)
  from public, anon;
grant execute on function public.form_group_update_window(
  uuid, text, timestamptz, timestamptz, boolean)
  to authenticated;

-- ---------------------------------------------------------------------
-- 6. Retirar, readmitir, fechar e reabrir grupo, prorrogar
--    faltantes e adicionar publico compativel
-- ---------------------------------------------------------------------

create or replace function public.form_remove_audience(
  p_form_id uuid,
  p_members uuid[],
  p_reason text,
  p_notify boolean
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_members uuid[];
  v_removed uuid[] := array[]::uuid[];
  v_already integer := 0;
  v_outside integer := 0;
  v_responded integer := 0;
  v_member uuid;
begin
  v_form := public.form_group_command_guard(p_form_id);
  select coalesce(array_agg(distinct m), array[]::uuid[])
    into v_members
    from unnest(coalesce(p_members, array[]::uuid[])) as m
   where m is not null;
  if coalesce(array_length(v_members, 1), 0) = 0 then
    raise exception 'Formularios: nenhuma pessoa para retirar.';
  end if;
  foreach v_member in array v_members
  loop
    if not exists (
      select 1 from public.form_audience
       where form_id = p_form_id and member_id = v_member
    ) then
      v_outside := v_outside + 1;
    elsif exists (
      select 1 from public.form_audience
       where form_id = p_form_id and member_id = v_member
         and removed_at is not null
    ) then
      v_already := v_already + 1;
    else
      update public.form_audience
         set removed_at = now(), removed_by = v_actor,
             removed_reason =
               nullif(btrim(coalesce(p_reason, '')), ''),
             extension_closes_at = null
       where form_id = p_form_id and member_id = v_member;
      v_removed := v_removed || v_member;
      if exists (
        select 1 from public.form_response_marks
         where form_id = p_form_id and member_id = v_member
      ) then
        v_responded := v_responded + 1;
      end if;
    end if;
  end loop;
  if coalesce(array_length(v_removed, 1), 0) > 0 then
    perform public.form_release_slots(p_form_id, v_removed);
    if coalesce(p_notify, false) then
      foreach v_member in array v_removed
      loop
        perform public.form_notify(
          v_member, 'Formulário retirado do seu público',
          '"' || v_form.title || '" não está mais aberto '
          || 'para a sua resposta.');
      end loop;
    end if;
    perform public.form_log_event(
      p_form_id, v_actor, 'publico_retirado',
      array_length(v_removed, 1) || ' pessoa(s) retirada(s) '
      || 'do publico, ' || v_responded
      || ' ja tinha(m) respondido e a resposta ficou contada.'
      || case when coalesce(btrim(p_reason), '') <> ''
              then ' Motivo: ' || btrim(p_reason) || '.'
              else '' end);
  end if;
  return jsonb_build_object(
    'removed', coalesce(array_length(v_removed, 1), 0),
    'already_removed', v_already,
    'outside', v_outside,
    'responded', v_responded);
end;
$$;

create or replace function public.form_remove_group(
  p_group_id uuid,
  p_reason text,
  p_notify boolean
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_group public.form_audience_groups%rowtype;
  v_form public.form_surveys%rowtype;
  v_removed uuid[] := array[]::uuid[];
  v_responded integer := 0;
  v_member uuid;
begin
  select * into v_group from public.form_audience_groups
   where id = p_group_id;
  if not found then
    raise exception 'Formularios: grupo nao encontrado.';
  end if;
  v_form := public.form_group_command_guard(v_group.form_id);
  if v_group.removed_at is not null then
    raise exception 'Formularios: grupo ja retirado.';
  end if;
  select coalesce(array_agg(member_id), array[]::uuid[])
    into v_removed
    from public.form_audience
   where group_id = p_group_id and removed_at is null;
  select count(*) into v_responded
    from public.form_response_marks m
   where m.form_id = v_group.form_id
     and m.member_id = any (v_removed);
  update public.form_audience_groups
     set removed_at = now(), removed_by = v_actor,
         removed_reason =
           nullif(btrim(coalesce(p_reason, '')), ''),
         updated_at = now()
   where id = p_group_id;
  update public.form_audience
     set removed_at = now(), removed_by = v_actor,
         removed_reason =
           nullif(btrim(coalesce(p_reason, '')), ''),
         extension_closes_at = null
   where group_id = p_group_id and removed_at is null;
  if coalesce(array_length(v_removed, 1), 0) > 0 then
    perform public.form_release_slots(
      v_group.form_id, v_removed);
    if coalesce(p_notify, false) then
      foreach v_member in array v_removed
      loop
        perform public.form_notify(
          v_member, 'Formulário retirado do seu público',
          '"' || v_form.title || '" não está mais aberto '
          || 'para a sua resposta.');
      end loop;
    end if;
  end if;
  if v_group.is_default then
    perform public.form_ensure_default_group(v_group.form_id);
  end if;
  perform public.form_log_event(
    v_group.form_id, v_actor, 'grupo_retirado',
    'Grupo "' || v_group.name || '" retirado: '
    || coalesce(array_length(v_removed, 1), 0)
    || ' pessoa(s) saiu(ram) do publico, ' || v_responded
    || ' ja tinha(m) respondido e a resposta ficou contada.'
    || case when coalesce(btrim(p_reason), '') <> ''
            then ' Motivo: ' || btrim(p_reason) || '.'
            else '' end);
  return jsonb_build_object(
    'group_id', p_group_id,
    'removed', coalesce(array_length(v_removed, 1), 0),
    'responded', v_responded);
end;
$$;

-- Readmitir volta o acesso e o rascunho selado, sem duplicar
-- resposta: a marca continua impedindo responder de novo na
-- anonima. Grupo nulo volta ao grupo anterior; se ele foi
-- retirado, cai no padrao. Vaga volta pela reconciliacao da
-- resposta identificada, podendo cair na espera se lotou.
create or replace function public.form_readmit_audience(
  p_form_id uuid,
  p_members uuid[],
  p_group_id uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_members uuid[];
  v_member uuid;
  v_row public.form_audience%rowtype;
  v_target uuid;
  v_readmitted integer := 0;
  v_active integer := 0;
  v_answers jsonb;
begin
  v_form := public.form_group_command_guard(p_form_id);
  if p_group_id is not null and not exists (
    select 1 from public.form_audience_groups
     where id = p_group_id and form_id = p_form_id
       and removed_at is null
  ) then
    raise exception 'Formularios: grupo de destino nao '
      'pertence a este formulario ou foi retirado.';
  end if;
  v_members := public.form_check_audience(
    p_form_id, v_actor, p_members);
  foreach v_member in array v_members
  loop
    select * into v_row from public.form_audience
     where form_id = p_form_id and member_id = v_member;
    if not found then
      raise exception 'Formularios: pessoa fora do publico '
        'nao readmite; adicione ao publico antes.';
    end if;
    if v_row.removed_at is null then
      v_active := v_active + 1;
      continue;
    end if;
    v_target := p_group_id;
    if v_target is null then
      if v_row.group_id is not null and exists (
        select 1 from public.form_audience_groups
         where id = v_row.group_id and removed_at is null
      ) then
        v_target := v_row.group_id;
      else
        v_target := public.form_ensure_default_group(p_form_id);
      end if;
    end if;
    update public.form_audience
       set group_id = v_target,
           removed_at = null, removed_by = null,
           removed_reason = null,
           extension_closes_at = null,
           opened_notified_at = null,
           reminded_3d_on = null, reminded_1d_on = null
     where form_id = p_form_id and member_id = v_member;
    v_readmitted := v_readmitted + 1;
    if not v_form.anonymous then
      select answers into v_answers from public.form_responses
       where form_id = p_form_id and member_id = v_member;
      if v_answers is not null then
        perform public.form_slot_reconcile(
          p_form_id, v_form.questions, v_member, v_answers);
      end if;
    end if;
  end loop;
  perform public.form_notify_opening(p_form_id, v_members);
  if v_readmitted > 0 then
    perform public.form_log_event(
      p_form_id, v_actor, 'publico_readmitido',
      v_readmitted || ' pessoa(s) readmitida(s) ao publico, '
      || 'com o rascunho selado de volta.');
  end if;
  return jsonb_build_object(
    'readmitted', v_readmitted,
    'already_active', v_active);
end;
$$;

create or replace function public.form_group_close_now(
  p_group_id uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_group public.form_audience_groups%rowtype;
  v_form public.form_surveys%rowtype;
  v_missing integer;
begin
  select * into v_group from public.form_audience_groups
   where id = p_group_id;
  if not found then
    raise exception 'Formularios: grupo nao encontrado.';
  end if;
  v_form := public.form_group_command_guard(v_group.form_id);
  if v_group.removed_at is not null then
    raise exception 'Formularios: grupo retirado nao fecha.';
  end if;
  update public.form_audience_groups
     set closes_at = now(), updated_at = now()
   where id = p_group_id;
  update public.form_audience
     set extension_closes_at = null
   where group_id = p_group_id and removed_at is null;
  select count(*) into v_missing
    from public.form_audience a
   where a.group_id = p_group_id and a.removed_at is null
     and not exists (
       select 1 from public.form_response_marks m
        where m.form_id = a.form_id
          and m.member_id = a.member_id);
  perform public.form_log_event(
    v_group.form_id, v_actor, 'grupo_fechado',
    'Grupo "' || v_group.name || '" fechado agora, com '
    || v_missing || ' faltante(s). Os outros grupos e o '
    || 'formulario seguem como estavam.');
  return jsonb_build_object(
    'group_id', p_group_id,
    'state', public.form_group_state_raw(p_group_id),
    'missing', v_missing);
end;
$$;

create or replace function public.form_group_reopen(
  p_group_id uuid,
  p_closes_at timestamptz
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_group public.form_audience_groups%rowtype;
  v_form public.form_surveys%rowtype;
  v_reopened boolean := false;
  v_prev_state text;
begin
  select * into v_group from public.form_audience_groups
   where id = p_group_id;
  if not found then
    raise exception 'Formularios: grupo nao encontrado.';
  end if;
  v_form := public.form_group_command_guard(
    v_group.form_id, true);
  v_prev_state := public.form_group_state_raw(p_group_id);
  if v_group.removed_at is not null then
    raise exception 'Formularios: grupo retirado nao reabre.';
  end if;
  if v_form.status = 'rascunho' then
    raise exception 'Formularios: formulario em rascunho nao '
      'reabre grupo; ajuste a janela do grupo.';
  end if;
  if p_closes_at is null or p_closes_at <= now() then
    raise exception 'Formularios: reabrir grupo pede '
      'fechamento futuro.';
  end if;
  perform public.form_check_group_window(
    v_form, least(coalesce(v_group.opens_at, now()), now()),
    p_closes_at);
  update public.form_audience_groups
     set opens_at = case
           when opens_at is not null and opens_at > now()
             then now()
           else opens_at end,
         closes_at = p_closes_at,
         opened_notified_at = null,
         updated_at = now()
   where id = p_group_id;
  update public.form_audience
     set opened_notified_at = null,
         reminded_3d_on = null, reminded_1d_on = null
   where group_id = p_group_id and removed_at is null;
  if v_form.status = 'fechado' then
    update public.form_surveys
       set status = 'aberto', closed_at = null,
           opened_at = now(),
           deadline_at = case
             when deadline_at is not null
                  and p_closes_at > deadline_at
               then p_closes_at
             else deadline_at end,
           updated_at = now()
     where id = v_group.form_id;
    v_reopened := true;
  end if;
  perform public.form_notify_opening(
    v_group.form_id,
    coalesce((select array_agg(member_id)
                from public.form_audience
               where group_id = p_group_id
                 and removed_at is null), array[]::uuid[]));
  update public.form_audience_groups
     set opened_notified_at = now(), updated_at = now()
   where id = p_group_id;
  perform public.form_log_event(
    v_group.form_id, v_actor, 'grupo_reaberto',
    'Grupo "' || v_group.name || '" reaberto ate '
    || to_char(p_closes_at at time zone 'America/Bahia',
               'DD/MM/YYYY HH24:MI') || '.'
    || case when v_reopened
            then ' Formulario reaberto junto com o grupo.'
            else '' end);
  return jsonb_build_object(
    'group_id', p_group_id,
    'state', public.form_group_state_raw(p_group_id),
    'form_reopened', v_reopened);
end;
$$;

-- Prorrogar so quem falta: extensao individual a partir do
-- fechamento efetivo da pessoa ou de agora, o que for maior,
-- sem passar do teto e sem reabrir para quem ja respondeu.
-- Em formulario fechado pela ultima janela, a extensao
-- reabre o formulario so para os faltantes prorrogados.
create or replace function public.form_group_extend_missing(
  p_group_id uuid,
  p_days integer
)
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_group public.form_audience_groups%rowtype;
  v_form public.form_surveys%rowtype;
  v_member uuid;
  v_current timestamptz;
  v_new timestamptz;
  v_count integer := 0;
  v_notify uuid[] := array[]::uuid[];
begin
  select * into v_group from public.form_audience_groups
   where id = p_group_id;
  if not found then
    raise exception 'Formularios: grupo nao encontrado.';
  end if;
  v_form := public.form_group_command_guard(
    v_group.form_id, true);
  if v_group.removed_at is not null then
    raise exception 'Formularios: grupo retirado nao '
      'prorroga faltante.';
  end if;
  if v_form.status = 'rascunho' then
    raise exception 'Formularios: formulario em rascunho nao '
      'prorroga faltante; ajuste a janela do grupo.';
  end if;
  if p_days is null or p_days < 1 or p_days > 365 then
    raise exception 'Formularios: prorrogacao pede de 1 a '
      '365 dias.';
  end if;
  for v_member in
    select a.member_id from public.form_audience a
     where a.group_id = p_group_id and a.removed_at is null
       and not exists (
         select 1 from public.form_response_marks m
          where m.form_id = a.form_id
            and m.member_id = a.member_id)
  loop
    v_current := public.form_person_closes_raw(
      v_group.form_id, v_member);
    v_new := greatest(coalesce(v_current, now()), now())
             + make_interval(days => p_days);
    if v_form.deadline_at is not null
       and v_new > v_form.deadline_at then
      v_new := v_form.deadline_at;
    end if;
    if v_current is not null and v_new <= v_current then
      continue;
    end if;
    update public.form_audience
       set extension_closes_at = v_new,
           reminded_3d_on = null, reminded_1d_on = null
     where form_id = v_group.form_id
       and member_id = v_member;
    v_count := v_count + 1;
    v_notify := v_notify || v_member;
  end loop;
  if v_count > 0 and v_form.status = 'fechado' then
    update public.form_surveys
       set status = 'aberto', closed_at = null,
           opened_at = now(), updated_at = now()
     where id = v_group.form_id;
  end if;
  if v_count > 0
     and public.form_group_state_raw(p_group_id) <> 'aguardando'
  then
    foreach v_member in array v_notify
    loop
      perform public.form_notify(
        v_member, 'Prazo prorrogado para a sua resposta',
        '"' || v_form.title || '" ganhou mais ' || p_days
        || ' dia(s) para quem ainda não respondeu.');
    end loop;
  end if;
  if v_count > 0 then
    perform public.form_log_event(
      v_group.form_id, v_actor, 'grupo_prorrogado_faltantes',
      'Grupo "' || v_group.name || '": ' || v_count
      || ' faltante(s) prorrogado(s) em ' || p_days
      || ' dia(s), dentro do teto geral.');
  end if;
  return v_count;
end;
$$;

-- Adicionar publico compativel com a chamada atual de tres
-- argumentos e com grupo opcional no quarto. Soma quem e
-- novo, readmite quem estava retirado e mantem quem ja
-- estava ativo onde esta. Aviso so com a janela aberta; quem
-- aguarda recebe o aviso na abertura da janela.
create or replace function public.form_add_audience(
  p_form_id uuid,
  p_audience uuid[],
  p_reason text,
  p_group_id uuid
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_members uuid[];
  v_group_id uuid;
  v_counts jsonb;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if not public.form_can_command(p_form_id) then
    raise exception 'Formularios: so o responsavel ou o '
      'comando adiciona publico.';
  end if;
  if v_form.status <> 'aberto' then
    raise exception 'Formularios: publico so entra com o '
      'formulario aberto.';
  end if;
  if p_group_id is not null and not exists (
    select 1 from public.form_audience_groups
     where id = p_group_id and form_id = p_form_id
       and removed_at is null
  ) then
    raise exception 'Formularios: grupo nao pertence a este '
      'formulario ou foi retirado.';
  end if;
  v_members := public.form_check_audience(
    p_form_id, v_actor, p_audience);
  if p_group_id is not null then
    v_counts := public.form_group_place_people(
      p_form_id, p_group_id, v_members, p_reason, null, false);
  else
    -- Sem grupo, quem e novo cai no padrao e quem estava
    -- retirado volta ao grupo anterior, ou ao padrao se ele
    -- foi retirado. Ativo fica onde esta.
    declare
      v_member uuid;
      v_row public.form_audience%rowtype;
      v_added integer := 0;
      v_readmitted integer := 0;
      v_notify uuid[] := array[]::uuid[];
    begin
      foreach v_member in array v_members
      loop
        select * into v_row from public.form_audience
         where form_id = p_form_id and member_id = v_member;
        if not found then
          insert into public.form_audience
            (form_id, member_id, added_reason)
          values
            (p_form_id, v_member,
             nullif(btrim(coalesce(p_reason, '')), ''));
          v_added := v_added + 1;
          v_notify := v_notify || v_member;
        elsif v_row.removed_at is not null then
          v_group_id := v_row.group_id;
          if v_group_id is null or not exists (
            select 1 from public.form_audience_groups
             where id = v_group_id and removed_at is null
          ) then
            v_group_id :=
              public.form_ensure_default_group(p_form_id);
          end if;
          update public.form_audience
             set group_id = v_group_id,
                 removed_at = null, removed_by = null,
                 removed_reason = null,
                 extension_closes_at = null,
                 opened_notified_at = null,
                 added_reason = coalesce(
                   nullif(btrim(coalesce(p_reason, '')), ''),
                   added_reason),
                 reminded_3d_on = null,
                 reminded_1d_on = null
           where form_id = p_form_id
             and member_id = v_member;
          v_added := v_added + 1;
          v_readmitted := v_readmitted + 1;
          v_notify := v_notify || v_member;
        end if;
      end loop;
      perform public.form_notify_opening(p_form_id, v_notify);
      v_counts := jsonb_build_object(
        'added', v_added, 'readmitted', v_readmitted);
    end;
  end if;
  perform public.form_log_event(
    p_form_id, v_actor, 'publico_adicionado',
    (v_counts ->> 'added') || ' pessoa(s) adicionada(s).'
    || case when coalesce(btrim(p_reason), '') <> ''
            then ' Motivo: ' || btrim(p_reason) else '' end);
end;
$$;

create or replace function public.form_add_audience(
  p_form_id uuid, p_audience uuid[], p_reason text
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  perform public.form_add_audience(
    p_form_id, p_audience, p_reason, null::uuid);
end;
$$;

revoke execute on function public.form_remove_audience(
  uuid, uuid[], text, boolean) from public, anon;
grant execute on function public.form_remove_audience(
  uuid, uuid[], text, boolean) to authenticated;
revoke execute on function public.form_remove_group(
  uuid, text, boolean) from public, anon;
grant execute on function public.form_remove_group(
  uuid, text, boolean) to authenticated;
revoke execute on function public.form_readmit_audience(
  uuid, uuid[], uuid) from public, anon;
grant execute on function public.form_readmit_audience(
  uuid, uuid[], uuid) to authenticated;
revoke execute on function public.form_group_close_now(uuid)
  from public, anon;
grant execute on function public.form_group_close_now(uuid)
  to authenticated;
revoke execute on function
  public.form_group_reopen(uuid, timestamptz) from public, anon;
grant execute on function
  public.form_group_reopen(uuid, timestamptz) to authenticated;
revoke execute on function
  public.form_group_extend_missing(uuid, integer)
  from public, anon;
grant execute on function
  public.form_group_extend_missing(uuid, integer)
  to authenticated;
revoke execute on function public.form_add_audience(
  uuid, uuid[], text, uuid) from public, anon;
grant execute on function public.form_add_audience(
  uuid, uuid[], text, uuid) to authenticated;
revoke execute on function public.form_add_audience(
  uuid, uuid[], text) from public, anon;
grant execute on function public.form_add_audience(
  uuid, uuid[], text) to authenticated;

-- ---------------------------------------------------------------------
-- 7. Abrir, agendar, cancelar, fechar, reabrir, lembrar e
--    varredura com janelas por grupo
-- ---------------------------------------------------------------------

create or replace function public.form_open(
  p_form_id uuid, p_audience uuid[]
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_members uuid[];
  v_member uuid;
  v_row public.form_audience%rowtype;
  v_group_id uuid;
  v_waiting integer;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if not public.form_can_command(p_form_id) then
    raise exception 'Formularios: so o responsavel ou o '
      'comando abre o formulario.';
  end if;
  if v_form.status <> 'rascunho' then
    raise exception 'Formularios: so rascunho abre; '
      'formulario fechado reabre por form_reopen.';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(v_form.questions) q
    where q ->> 'type' not in ('secao', 'texto_apoio', 'imagem')
      and not coalesce((q ->> 'archived')::boolean, false)
  ) then
    raise exception 'Formularios: formulario sem pergunta '
      'para responder nao abre.';
  end if;
  if v_form.deadline_at is not null
     and v_form.deadline_at <= now() then
    raise exception 'Formularios: prazo ja vencido; ajuste '
      'o prazo antes de abrir.';
  end if;
  perform public.form_check_combo(
    v_form.anonymous, v_form.questions);
  if coalesce(array_length(p_audience, 1), 0) = 0 then
    -- Abrir agora um agendado ou com grupos montados usa o
    -- publico ativo ja definido, conferido de novo na cerca
    -- e na conta oculta.
    select coalesce(array_agg(member_id), array[]::uuid[])
      into p_audience
      from public.form_audience
     where form_id = p_form_id and removed_at is null;
  end if;
  v_members := public.form_check_audience(
    p_form_id, v_actor, p_audience);
  foreach v_member in array v_members
  loop
    select * into v_row from public.form_audience
     where form_id = p_form_id and member_id = v_member;
    if not found then
      insert into public.form_audience (form_id, member_id)
      values (p_form_id, v_member);
    elsif v_row.removed_at is not null then
      v_group_id := v_row.group_id;
      if v_group_id is null or not exists (
        select 1 from public.form_audience_groups
         where id = v_group_id and removed_at is null
      ) then
        v_group_id := public.form_ensure_default_group(p_form_id);
      end if;
      update public.form_audience
         set group_id = v_group_id,
             removed_at = null, removed_by = null,
             removed_reason = null, extension_closes_at = null
       where form_id = p_form_id and member_id = v_member;
    end if;
  end loop;
  update public.form_surveys
     set status = 'aberto', closed_at = null, opens_at = null,
         opened_at = now(), updated_at = now()
   where id = p_form_id;
  perform public.form_notify_opening(
    p_form_id,
    coalesce((select array_agg(member_id)
                from public.form_audience
               where form_id = p_form_id
                 and removed_at is null), array[]::uuid[]));
  update public.form_audience_groups g
     set opened_notified_at = now(), updated_at = now()
   where g.form_id = p_form_id and g.removed_at is null
     and g.opened_notified_at is null
     and public.form_group_state_raw(g.id) = 'aberto';
  select count(*) into v_waiting
    from public.form_audience a
   where a.form_id = p_form_id and a.removed_at is null
     and public.form_window_state(p_form_id, a.member_id)
         = 'aguardando';
  perform public.form_log_event(
    p_form_id, v_actor, 'aberto',
    array_length(v_members, 1) || ' pessoa(s) no publico'
    || case when v_waiting > 0
            then ', ' || v_waiting
                 || ' aguardando a janela do grupo.'
            else '.' end);
end;
$$;

-- Agendar mantem os grupos montados no rascunho: a lista
-- nominal entra ou volta sem trocar de grupo, quem esta em
-- grupo nomeado e fora da lista fica, e so sai quem estava
-- ativo no grupo padrao e fora da lista.
create or replace function public.form_schedule_open(
  p_form_id uuid, p_opens_at timestamptz, p_audience uuid[]
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_members uuid[];
  v_member uuid;
  v_row public.form_audience%rowtype;
  v_group_id uuid;
  v_total integer;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if not public.form_can_command(p_form_id) then
    raise exception 'Formularios: so o responsavel ou o '
      'comando agenda a abertura.';
  end if;
  if v_form.status <> 'rascunho' then
    raise exception 'Formularios: so rascunho agenda abertura.';
  end if;
  if p_opens_at is null or p_opens_at <= now() then
    raise exception 'Formularios: abertura agendada precisa '
      'ser futura.';
  end if;
  if v_form.deadline_at is not null
     and v_form.deadline_at <= p_opens_at then
    raise exception 'Formularios: o prazo precisa ser '
      'depois da abertura agendada.';
  end if;
  if not exists (
    select 1 from jsonb_array_elements(v_form.questions) q
    where q ->> 'type' not in ('secao', 'texto_apoio', 'imagem')
      and not coalesce((q ->> 'archived')::boolean, false)
  ) then
    raise exception 'Formularios: formulario sem pergunta '
      'para responder nao agenda abertura.';
  end if;
  perform public.form_check_combo(
    v_form.anonymous, v_form.questions);
  v_members := public.form_check_audience(
    p_form_id, v_actor, p_audience);
  delete from public.form_audience a
   using public.form_audience_groups g
   where a.form_id = p_form_id
     and a.group_id = g.id and g.is_default
     and a.removed_at is null
     and not (a.member_id = any (v_members));
  foreach v_member in array v_members
  loop
    select * into v_row from public.form_audience
     where form_id = p_form_id and member_id = v_member;
    if not found then
      insert into public.form_audience (form_id, member_id)
      values (p_form_id, v_member);
    elsif v_row.removed_at is not null then
      v_group_id := v_row.group_id;
      if v_group_id is null or not exists (
        select 1 from public.form_audience_groups
         where id = v_group_id and removed_at is null
      ) then
        v_group_id := public.form_ensure_default_group(p_form_id);
      end if;
      update public.form_audience
         set group_id = v_group_id,
             removed_at = null, removed_by = null,
             removed_reason = null, extension_closes_at = null
       where form_id = p_form_id and member_id = v_member;
    end if;
  end loop;
  update public.form_surveys
     set opens_at = p_opens_at, updated_at = now()
   where id = p_form_id;
  select count(*) into v_total from public.form_audience
   where form_id = p_form_id and removed_at is null;
  perform public.form_log_event(
    p_form_id, v_actor, 'abertura_agendada',
    v_total || ' pessoa(s) no publico, abertura em '
    || to_char(p_opens_at at time zone 'America/Bahia',
               'DD/MM/YYYY HH24:MI') || '.');
end;
$$;

-- Cancelar o agendamento nao apaga publico nem grupo
-- montado no rascunho: so a data sai.
create or replace function public.form_cancel_schedule(
  p_form_id uuid
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if not public.form_can_command(p_form_id) then
    raise exception 'Formularios: so o responsavel ou o '
      'comando cancela o agendamento.';
  end if;
  if v_form.status <> 'rascunho' or v_form.opens_at is null then
    raise exception 'Formularios: este formulario nao tem '
      'abertura agendada para cancelar.';
  end if;
  update public.form_surveys
     set opens_at = null, updated_at = now()
   where id = p_form_id;
  perform public.form_log_event(
    p_form_id, v_actor, 'agendamento_cancelado',
    v_form.title || ' (publico e grupos mantidos).');
end;
$$;

-- Fechar manual fecha todos os grupos de uma vez, declarado
-- no evento com quem aguardava e quem estava aberto.
create or replace function public.form_close(p_form_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_waiting integer;
  v_open integer;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if not public.form_can_command(p_form_id) then
    raise exception 'Formularios: so o responsavel ou o '
      'comando fecha o formulario.';
  end if;
  if v_form.status <> 'aberto' then
    raise exception 'Formularios: so formulario aberto fecha.';
  end if;
  select
    count(*) filter (
      where public.form_window_state(p_form_id, member_id)
            = 'aguardando'),
    count(*) filter (
      where public.form_window_state(p_form_id, member_id)
            = 'aberto')
    into v_waiting, v_open
    from public.form_audience
   where form_id = p_form_id and removed_at is null;
  update public.form_surveys
     set status = 'fechado', closed_at = now(),
         updated_at = now()
   where id = p_form_id;
  perform public.form_log_event(
    p_form_id, v_actor, 'fechado',
    v_form.title || ' (fechamento manual de todos os grupos: '
    || v_open || ' pessoa(s) com janela aberta e '
    || v_waiting || ' aguardando).');
end;
$$;

-- Reabrir o formulario nao ressuscita grupo cuja janela ja
-- encerrou: grupo aguardando volta a aguardar, grupo com
-- fechamento futuro ou herdado volta a abrir, e grupo
-- encerrado reabre pela janela nova de form_group_reopen
-- ou pela prorrogacao de faltantes.
create or replace function public.form_reopen(
  p_form_id uuid, p_deadline_at timestamptz
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if not public.form_can_command(p_form_id) then
    raise exception 'Formularios: so o responsavel ou o '
      'comando reabre o formulario.';
  end if;
  if v_form.status <> 'fechado' then
    raise exception 'Formularios: so formulario fechado reabre.';
  end if;
  if p_deadline_at is not null and p_deadline_at <= now() then
    raise exception 'Formularios: prazo de reabertura ja '
      'vencido.';
  end if;
  update public.form_surveys
     set status = 'aberto', deadline_at = p_deadline_at,
         closed_at = null, opened_at = now(),
         updated_at = now()
   where id = p_form_id;
  perform public.form_log_event(
    p_form_id, v_actor, 'reaberto',
    v_form.title || ' (grupo com janela encerrada nao '
    || 'ressuscita; reabra o grupo com janela nova).');
end;
$$;

-- Lembrete manual so para faltante com a janela aberta,
-- no teto de um por dia somando o programado.
create or replace function public.form_remind(p_form_id uuid)
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_today date := (now() at time zone 'America/Bahia')::date;
  v_targets uuid[];
  v_member uuid;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if not public.form_can_command(p_form_id) then
    raise exception 'Formularios: so o responsavel ou o '
      'comando lembra os faltantes.';
  end if;
  if v_form.status <> 'aberto' then
    raise exception 'Formularios: lembrete so com o '
      'formulario aberto.';
  end if;
  select coalesce(array_agg(a.member_id), array[]::uuid[])
    into v_targets
    from public.form_audience a
   where a.form_id = p_form_id
     and a.removed_at is null
     and public.form_window_state(p_form_id, a.member_id)
         = 'aberto'
     and not exists (
       select 1 from public.form_response_marks m
       where m.form_id = a.form_id
         and m.member_id = a.member_id)
     and (a.last_reminded_on is null
          or a.last_reminded_on < v_today);
  foreach v_member in array v_targets
  loop
    perform public.form_notify(
      v_member, 'Formulário aguardando a sua resposta',
      '"' || v_form.title
      || '" ainda espera a sua resposta.');
  end loop;
  update public.form_audience
     set last_reminded_on = v_today
   where form_id = p_form_id and member_id = any (v_targets);
  if coalesce(array_length(v_targets, 1), 0) > 0 then
    perform public.form_log_event(
      p_form_id, v_actor, 'lembrete',
      array_length(v_targets, 1)
      || ' faltante(s) lembrado(s).');
  end if;
  return coalesce(array_length(v_targets, 1), 0);
end;
$$;

-- Varredura: abre o agendado marcando conta oculta ou
-- inativa como retirada declarada, avisa a abertura de cada
-- janela uma vez, fecha o formulario no teto ou quando a
-- ultima janela encerra sem ninguem aguardando ou aberto, e
-- lembra faltante 3 e 1 dia antes do fechamento da pessoa,
-- no teto diario somando o manual.
create or replace function public.form_sweep_deadlines()
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_form public.form_surveys%rowtype;
  v_group public.form_audience_groups%rowtype;
  v_today date := (now() at time zone 'America/Bahia')::date;
  v_actions integer := 0;
  v_removed integer;
  v_notified integer;
  v_target record;
  v_reminded_forms uuid[] := array[]::uuid[];
  v_remind_form uuid;
  v_remind_count integer;
begin
  if public.form_actor_id() is null then
    raise exception 'Formularios: sessao sem acesso ao sistema.';
  end if;
  -- Abertura agendada vencida.
  for v_form in
    select * from public.form_surveys
     where status = 'rascunho' and opens_at is not null
       and opens_at <= now()
     order by opens_at
     for update skip locked
  loop
    if v_form.deadline_at is not null
       and v_form.deadline_at <= now() then
      update public.form_surveys
         set status = 'fechado', closed_at = now(),
             opens_at = null, updated_at = now()
       where id = v_form.id;
      perform public.form_log_event(
        v_form.id, null, 'fechado_prazo',
        'Abertura agendada passou do prazo: fechado sem abrir.');
      v_actions := v_actions + 1;
      continue;
    end if;
    update public.form_audience a
       set removed_at = now(), removed_by = null,
           removed_reason = 'Conta oculta ou inativa na '
             || 'abertura agendada.',
           extension_closes_at = null
     where a.form_id = v_form.id
       and a.removed_at is null
       and (public.member_is_hidden(a.member_id)
            or not exists (
              select 1 from public.profiles p
               where p.id = a.member_id
                 and p.status = 'ativo'));
    get diagnostics v_removed = row_count;
    if not exists (
      select 1 from public.form_audience
       where form_id = v_form.id and removed_at is null
    ) then
      update public.form_surveys
         set opens_at = null, updated_at = now()
       where id = v_form.id;
      perform public.form_log_event(
        v_form.id, null, 'agendamento_cancelado',
        'Publico ficou vazio ate a abertura: agendamento '
        || 'cancelado, formulario segue rascunho.');
      v_actions := v_actions + 1;
      continue;
    end if;
    update public.form_surveys
       set status = 'aberto', opened_at = now(),
           opens_at = null, closed_at = null,
           updated_at = now()
     where id = v_form.id;
    v_notified := public.form_notify_opening(
      v_form.id,
      coalesce((select array_agg(member_id)
                  from public.form_audience
                 where form_id = v_form.id
                   and removed_at is null), array[]::uuid[]));
    update public.form_audience_groups g
       set opened_notified_at = now(), updated_at = now()
     where g.form_id = v_form.id and g.removed_at is null
       and g.opened_notified_at is null
       and public.form_group_state_raw(g.id) = 'aberto';
    perform public.form_log_event(
      v_form.id, null, 'aberto_agendado',
      'Abertura agendada cumprida.'
      || case when v_removed > 0
              then ' ' || v_removed || ' pessoa(s) retirada(s) '
                   || 'do publico por conta oculta ou inativa.'
              else '' end);
    v_actions := v_actions + 1 + v_notified;
  end loop;
  -- Fechamento no teto ou na ultima janela encerrada, sem
  -- fechar enquanto houver pessoa aguardando ou aberta.
  -- Publico todo retirado nao fecha sozinho: quem comanda
  -- fecha manual ou readmite.
  for v_form in
    select * from public.form_surveys
     where status = 'aberto'
       and ((deadline_at is not null and deadline_at <= now())
            or (exists (
                  select 1 from public.form_audience a
                   where a.form_id = form_surveys.id
                     and a.removed_at is null)
                and not exists (
                  select 1 from public.form_audience a
                   where a.form_id = form_surveys.id
                     and a.removed_at is null
                     and public.form_window_state(
                           form_surveys.id, a.member_id)
                         in ('aguardando', 'aberto'))))
     order by deadline_at nulls last
     for update skip locked
  loop
    update public.form_surveys
       set status = 'fechado', closed_at = now(),
           updated_at = now()
     where id = v_form.id;
    perform public.form_log_event(
      v_form.id, null, 'fechado_prazo',
      case when v_form.deadline_at is not null
                and v_form.deadline_at <= now()
           then 'Prazo geral encerrado: fechamento automatico.'
           else 'Ultima janela de grupo encerrada: '
                || 'fechamento automatico.' end);
    v_actions := v_actions + 1;
  end loop;
  -- Abertura de janela de grupo, uma vez por grupo e por
  -- pessoa. Janela que abriu e fechou entre varreduras so
  -- marca o aviso, sem mandar aviso atrasado.
  for v_group in
    select g.* from public.form_audience_groups g
      join public.form_surveys f on f.id = g.form_id
     where f.status = 'aberto'
       and g.removed_at is null
       and g.opened_notified_at is null
       and (g.opens_at is null or g.opens_at <= now())
     order by g.opens_at nulls first
     for update of g skip locked
  loop
    if public.form_group_state_raw(v_group.id) = 'aberto' then
      v_notified := public.form_notify_opening(
        v_group.form_id,
        coalesce((select array_agg(member_id)
                    from public.form_audience
                   where group_id = v_group.id
                     and removed_at is null),
                 array[]::uuid[]));
      if v_notified > 0 then
        perform public.form_log_event(
          v_group.form_id, null, 'grupo_aberto',
          'Grupo "' || v_group.name || '": janela aberta, '
          || v_notified || ' pessoa(s) avisada(s).');
      end if;
      v_actions := v_actions + v_notified;
    end if;
    update public.form_audience_groups
       set opened_notified_at = now(), updated_at = now()
     where id = v_group.id;
  end loop;
  -- Lembrete programado pelo fechamento da pessoa.
  for v_target in
    select f.id as form_id, f.title, f.remind_3d,
           f.remind_1d, a.member_id,
           ((public.form_person_closes_raw(f.id, a.member_id)
             at time zone 'America/Bahia')::date
            - v_today) as days_left
      from public.form_surveys f
      join public.form_audience a on a.form_id = f.id
     where f.status = 'aberto'
       and (f.remind_3d or f.remind_1d)
       and a.removed_at is null
       and public.form_window_state(f.id, a.member_id)
           = 'aberto'
       and public.form_person_closes_raw(f.id, a.member_id)
           is not null
       and not exists (
         select 1 from public.form_response_marks m
          where m.form_id = a.form_id
            and m.member_id = a.member_id)
       and (a.last_reminded_on is null
            or a.last_reminded_on < v_today)
     order by f.id, a.member_id
     for update of a skip locked
  loop
    if v_target.days_left < 0 then
      continue;
    end if;
    if not ((v_target.remind_3d and v_target.days_left <= 3
             and exists (
               select 1 from public.form_audience a
                where a.form_id = v_target.form_id
                  and a.member_id = v_target.member_id
                  and a.reminded_3d_on is null))
            or (v_target.remind_1d
                and v_target.days_left <= 1
                and exists (
                  select 1 from public.form_audience a
                   where a.form_id = v_target.form_id
                     and a.member_id = v_target.member_id
                     and a.reminded_1d_on is null))) then
      continue;
    end if;
    perform public.form_notify(
      v_target.member_id,
      'Formulário aguardando a sua resposta',
      '"' || v_target.title
      || '" ainda espera a sua resposta. '
      || case when v_target.days_left = 0
              then 'O prazo é hoje.'
              when v_target.days_left = 1
              then 'O prazo é amanhã.'
              else 'Faltam ' || v_target.days_left
                   || ' dias para o prazo.' end);
    update public.form_audience a
       set last_reminded_on = v_today,
           reminded_3d_on = case
             when v_target.remind_3d
                  and v_target.days_left <= 3
               then v_today else a.reminded_3d_on end,
           reminded_1d_on = case
             when v_target.remind_1d
                  and v_target.days_left <= 1
               then v_today else a.reminded_1d_on end
     where a.form_id = v_target.form_id
       and a.member_id = v_target.member_id;
    v_reminded_forms := v_reminded_forms || v_target.form_id;
    v_actions := v_actions + 1;
  end loop;
  for v_remind_form in
    select distinct unnest(v_reminded_forms)
  loop
    select count(*) into v_remind_count
      from unnest(v_reminded_forms) as f
     where f = v_remind_form;
    perform public.form_log_event(
      v_remind_form, null, 'lembrete_programado',
      v_remind_count || ' faltante(s) lembrado(s) pelo '
      || 'fechamento da janela de cada pessoa.');
  end loop;
  return v_actions;
end;
$$;

revoke execute on function public.form_open(uuid, uuid[])
  from public, anon;
grant execute on function public.form_open(uuid, uuid[])
  to authenticated;
revoke execute on function
  public.form_schedule_open(uuid, timestamptz, uuid[])
  from public, anon;
grant execute on function
  public.form_schedule_open(uuid, timestamptz, uuid[])
  to authenticated;
revoke execute on function public.form_cancel_schedule(uuid)
  from public, anon;
grant execute on function public.form_cancel_schedule(uuid)
  to authenticated;
revoke execute on function public.form_close(uuid)
  from public, anon;
grant execute on function public.form_close(uuid)
  to authenticated;
revoke execute on function
  public.form_reopen(uuid, timestamptz) from public, anon;
grant execute on function
  public.form_reopen(uuid, timestamptz) to authenticated;
revoke execute on function public.form_remind(uuid)
  from public, anon;
grant execute on function public.form_remind(uuid)
  to authenticated;
revoke execute on function public.form_sweep_deadlines()
  from public, anon;
grant execute on function public.form_sweep_deadlines()
  to authenticated;

-- ---------------------------------------------------------------------
-- 8. Responder com janela: envio com carimbo de grupo,
--    progresso, desistir, vaga, funil e cruzamento por grupo
-- ---------------------------------------------------------------------

create or replace function public.form_submit(
  p_form_id uuid, p_answers jsonb
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_existing uuid;
  v_cross record;
  v_group_name text;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  perform public.form_check_can_answer(v_actor, v_form);
  perform public.form_check_combo(
    v_form.anonymous, v_form.questions);
  perform public.form_validate_answers(v_form.questions, p_answers);
  select * into v_cross from public.form_cross_labels(v_actor);
  select g.name into v_group_name
    from public.form_audience a
    join public.form_audience_groups g on g.id = a.group_id
   where a.form_id = p_form_id and a.member_id = v_actor;
  if v_form.anonymous then
    if exists (
      select 1 from public.form_response_marks m
      where m.form_id = p_form_id and m.member_id = v_actor
    ) then
      raise exception 'Formularios: resposta anonima ja enviada '
        'e nao pode ser editada, porque ela nao tem vinculo com '
        'voce.';
    end if;
    insert into public.form_responses
      (form_id, member_id, answers, cross_subsystem, cross_nucleo,
       cross_role, cross_season, cross_group)
    values (p_form_id, null, p_answers, v_cross.subsystem,
      v_cross.nucleo, v_cross.role, v_cross.season,
      v_group_name);
    insert into public.form_response_marks (form_id, member_id)
    values (p_form_id, v_actor);
    perform public.form_log_event(
      p_form_id, null, 'resposta_recebida',
      'Resposta anonima recebida, sem vinculo com a pessoa.');
  else
    select id into v_existing from public.form_responses
     where form_id = p_form_id and member_id = v_actor;
    if v_existing is not null then
      if not v_form.allow_edit then
        raise exception 'Formularios: resposta ja enviada e este '
          'formulario nao permite editar.';
      end if;
      update public.form_responses
         set answers = p_answers, updated_at = now(),
             cross_subsystem = v_cross.subsystem,
             cross_nucleo = v_cross.nucleo,
             cross_role = v_cross.role,
             cross_season = v_cross.season,
             cross_group = v_group_name
       where id = v_existing;
      update public.form_response_marks
         set responded_at = now()
       where form_id = p_form_id and member_id = v_actor;
      perform public.form_log_event(
        p_form_id, v_actor, 'resposta_editada', v_form.title);
    else
      insert into public.form_responses
        (form_id, member_id, answers, cross_subsystem,
         cross_nucleo, cross_role, cross_season, cross_group)
      values (p_form_id, v_actor, p_answers, v_cross.subsystem,
        v_cross.nucleo, v_cross.role, v_cross.season,
        v_group_name);
      insert into public.form_response_marks (form_id, member_id)
      values (p_form_id, v_actor)
      on conflict (form_id, member_id) do update
        set responded_at = now();
      perform public.form_log_event(
        p_form_id, v_actor, 'resposta_recebida', v_form.title);
    end if;
  end if;
  if not v_form.anonymous then
    -- A linha do formulario esta travada desde o inicio: e a
    -- trava que serializa a corrida pela ultima vaga.
    perform public.form_slot_reconcile(
      p_form_id, v_form.questions, v_actor, p_answers);
  end if;
  delete from public.form_drafts
   where form_id = p_form_id and member_id = v_actor;
end;
$$;

create or replace function public.form_record_progress(
  p_form_id uuid, p_section_key text
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_key text := coalesce(btrim(p_section_key), '');
begin
  select * into v_form from public.form_surveys
   where id = p_form_id;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  perform public.form_check_can_answer(v_actor, v_form);
  if v_key <> '' and not exists (
    select 1
      from jsonb_array_elements(v_form.questions) q
     where q ->> 'key' = v_key
       and q ->> 'type' = 'secao'
       and coalesce((q ->> 'archived')::boolean, false) = false
  ) then
    raise exception 'Formularios: secao nao encontrada neste '
      'formulario.';
  end if;
  -- Chegar numa secao tambem prova a abertura. Sem conteudo:
  -- so a chave do trecho, uma vez por pessoa.
  insert into public.form_progress_events
    (form_id, member_id, section_key)
  values (p_form_id, v_actor, '')
  on conflict do nothing;
  if v_key <> '' then
    insert into public.form_progress_events
      (form_id, member_id, section_key)
    values (p_form_id, v_actor, v_key)
    on conflict do nothing;
  end if;
end;
$$;

create or replace function public.form_withdraw(p_form_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if v_actor is null then
    raise exception 'Formularios: sessao sem acesso ao sistema.';
  end if;
  if v_form.anonymous then
    raise exception 'Formularios: resposta anonima nao tem '
      'vinculo com voce, entao nao ha como desistir dela.';
  end if;
  if v_form.status <> 'aberto'
     or public.form_window_state(p_form_id, v_actor)
        <> 'aberto' then
    raise exception 'Formularios: desistir so com a sua '
      'janela aberta neste formulario.';
  end if;
  if not exists (
    select 1 from public.form_responses r
     where r.form_id = p_form_id and r.member_id = v_actor
  ) then
    raise exception 'Formularios: voce ainda nao respondeu '
      'este formulario.';
  end if;
  delete from public.form_responses
   where form_id = p_form_id and member_id = v_actor;
  delete from public.form_response_marks
   where form_id = p_form_id and member_id = v_actor;
  delete from public.form_drafts
   where form_id = p_form_id and member_id = v_actor;
  perform public.form_slot_reconcile(
    p_form_id, v_form.questions, v_actor, null);
  perform public.form_log_event(
    p_form_id, v_actor, 'resposta_desistida',
    'Resposta retirada pela propria pessoa; vagas liberadas '
    || 'e lista de espera promovida.');
end;
$$;

create or replace function public.form_slot_promote(
  p_form_id uuid, p_questions jsonb, p_except uuid
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_q jsonb;
  v_option text;
  v_limit integer;
  v_confirmed integer;
  v_claim public.form_slot_claims%rowtype;
  v_title text;
begin
  select title into v_title from public.form_surveys
   where id = p_form_id;
  for v_q in select value from jsonb_array_elements(p_questions)
  loop
    if coalesce((v_q ->> 'archived')::boolean, false)
       or jsonb_typeof(v_q -> 'slot_limits') <> 'object' then
      continue;
    end if;
    for v_option, v_limit in
      select key, (value #>> '{}')::integer
        from jsonb_each(v_q -> 'slot_limits')
    loop
      loop
        select count(*) into v_confirmed
          from public.form_slot_claims c
         where c.form_id = p_form_id
           and c.question_key = v_q ->> 'key'
           and c.option_value = v_option
           and c.status = 'confirmada';
        exit when v_confirmed >= v_limit;
        select * into v_claim from public.form_slot_claims c
         where c.form_id = p_form_id
           and c.question_key = v_q ->> 'key'
           and c.option_value = v_option
           and c.status = 'espera'
           and public.form_window_state(p_form_id, c.member_id)
               = 'aberto'
         order by c.id
         limit 1;
        exit when not found;
        update public.form_slot_claims
           set status = 'confirmada', promoted_at = now()
         where id = v_claim.id;
        if p_except is null or v_claim.member_id <> p_except then
          perform public.form_notify(
            v_claim.member_id, 'Vaga confirmada',
            'Uma vaga abriu em "' || coalesce(v_title, '')
            || '" e a sua espera em "' || v_option
            || '" virou vaga confirmada.');
          perform public.form_log_event(
            p_form_id, v_claim.member_id, 'vaga_promovida',
            'Lista de espera promovida: "' || (v_q ->> 'label')
            || '", opcao "' || v_option || '".');
        end if;
      end loop;
    end loop;
  end loop;
end;
$$;

create or replace function public.form_funnel(p_form_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_result jsonb;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if v_actor is null
     or not public.form_can_read_responses(p_form_id) then
    raise exception 'Formularios: sem permissao para o funil '
      'deste formulario.';
  end if;
  with segments as (
    select ''::text as key, 'Início'::text as label, 0 as ord
    union all
    select q ->> 'key', coalesce(q ->> 'label', q ->> 'key'),
           (row_number() over ())::integer
      from jsonb_array_elements(v_form.questions)
        with ordinality as item(q, pos)
     where q ->> 'type' = 'secao'
  ),
  ordered as (
    select key, label,
           row_number() over (order by ord, key)::integer as pos
      from segments
  ),
  reached as (
    select o.key, o.label, o.pos,
           count(distinct e.member_id)::integer as reached
      from ordered o
      left join public.form_progress_events e
        on e.form_id = p_form_id and e.section_key = o.key
     group by o.key, o.label, o.pos
  ),
  stopped as (
    select o.key,
           count(distinct e.member_id)::integer as stopped
      from ordered o
      join public.form_progress_events e
        on e.form_id = p_form_id and e.section_key = o.key
     where not exists (
             select 1
               from public.form_progress_events later
               join ordered o2
                 on o2.key = later.section_key and o2.pos > o.pos
              where later.form_id = p_form_id
                and later.member_id = e.member_id)
       and not exists (
             select 1 from public.form_response_marks m
              where m.form_id = p_form_id
                and m.member_id = e.member_id)
     group by o.key
  )
  select jsonb_build_object(
    'audience', (select count(*)::integer
                   from public.form_audience
                  where form_id = p_form_id
                    and removed_at is null),
    'removed', (select count(*)::integer
                  from public.form_audience
                 where form_id = p_form_id
                   and removed_at is not null),
    'opened', (select count(distinct member_id)::integer
                 from public.form_progress_events
                where form_id = p_form_id and section_key = ''),
    'submitted', (select count(*)::integer
                    from public.form_response_marks
                   where form_id = p_form_id),
    'sections', coalesce((
      select jsonb_agg(jsonb_build_object(
               'key', r.key, 'label', r.label,
               'reached', r.reached,
               'stopped', coalesce(s.stopped, 0))
             order by r.pos)
        from reached r
        left join stopped s on s.key = r.key), '[]'::jsonb))
    into v_result;
  return v_result;
end;
$$;

create or replace function public.form_cross_tab(
  p_form_id uuid, p_dimension text, p_question_key text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_question jsonb;
  v_type text;
  v_missing text;
  v_total_responses integer;
  v_result jsonb;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if v_actor is null
     or not public.form_can_read_responses(p_form_id) then
    raise exception 'Formularios: sem permissao para o '
      'cruzamento deste formulario.';
  end if;
  if p_dimension not in
      ('subsistema', 'nucleo', 'cargo', 'temporada', 'grupo') then
    raise exception 'Formularios: recorte de cruzamento '
      'invalido.';
  end if;
  select q into v_question
    from jsonb_array_elements(v_form.questions) q
   where q ->> 'key' = p_question_key
   limit 1;
  if v_question is null then
    raise exception 'Formularios: pergunta nao encontrada neste '
      'formulario.';
  end if;
  v_type := v_question ->> 'type';
  if v_type not in ('escolha_unica', 'lista_suspensa',
      'caixas_selecao', 'sim_nao', 'aceite', 'escala', 'numero') then
    raise exception 'Formularios: esta pergunta nao entra no '
      'cruzamento; grade, matriz, ordenacao e texto tem leitura '
      'propria no resumo.';
  end if;
  if v_form.anonymous then
    select count(*) into v_total_responses
      from public.form_responses where form_id = p_form_id;
    if v_total_responses < 5 then
      raise exception 'Formularios: cruzamento anonimo so abre '
        'com 5 respostas ou mais; agora sao %.', v_total_responses;
    end if;
  end if;
  v_missing := case p_dimension
    when 'subsistema' then 'Sem subsistema principal registrado'
    when 'nucleo' then 'Sem núcleo de Gestão registrado'
    when 'cargo' then 'Sem cargo registrado'
    when 'grupo' then 'Sem grupo registrado'
    else 'Sem temporada de ingresso registrada' end;

  with entries as (
    select
      coalesce(
        case p_dimension
          when 'subsistema' then r.cross_subsystem
          when 'nucleo' then r.cross_nucleo
          when 'cargo' then r.cross_role
          when 'grupo' then r.cross_group
          else r.cross_season end,
        case when r.member_id is not null then
          case p_dimension
            when 'subsistema' then labels.subsystem
            when 'nucleo' then labels.nucleo
            when 'cargo' then labels.role
            when 'grupo' then (
              select g.name
                from public.form_audience a
                join public.form_audience_groups g
                  on g.id = a.group_id
               where a.form_id = r.form_id
                 and a.member_id = r.member_id)
            else labels.season end
        end,
        v_missing) as grp,
      r.answers -> p_question_key as value
    from public.form_responses r
    left join lateral public.form_cross_labels(r.member_id) labels
      on r.member_id is not null
    where r.form_id = p_form_id
      and r.answers ? p_question_key
      and (r.answers -> p_question_key) <> 'null'::jsonb
      and (r.answers -> p_question_key) <> '""'::jsonb
      and (r.answers -> p_question_key) <> '[]'::jsonb
  ),
  picked as (
    -- Uma linha por opcao marcada; Outro agrupa sem o texto.
    select grp, label from entries,
      lateral (
        select case
          when v_type = 'caixas_selecao' then
            case when item like 'Outro: %' then 'Outro'
                 else item end
          when v_type in ('escolha_unica', 'lista_suspensa') then
            case when value #>> '{}' like 'Outro: %'
                 then 'Outro' else value #>> '{}' end
          when v_type = 'sim_nao' then
            case when value = 'true'::jsonb then 'Sim'
                 else 'Não' end
          when v_type = 'aceite' then
            case when value = 'true'::jsonb then 'Aceito'
                 else 'Não aceito' end
          when v_type = 'escala' then value #>> '{}'
          else null end as label
        from (
          select jsonb_array_elements_text(
            case when jsonb_typeof(value) = 'array' then value
                 else '[]'::jsonb end) as item
          union all
          select null where jsonb_typeof(value) <> 'array'
        ) items
      ) opt
    where label is not null
  ),
  declared as (
    select jsonb_array_elements_text(
      coalesce(v_question -> 'options', '[]'::jsonb)) as label
    union
    select 'Outro' where coalesce(
      (v_question ->> 'allow_other')::boolean, false)
    union
    select unnest(case v_type
      when 'sim_nao' then array['Sim', 'Não']
      when 'aceite' then array['Aceito', 'Não aceito']
      else array[]::text[] end)
  ),
  group_totals as (
    select grp, count(*)::integer as total,
      case when v_type in ('escala', 'numero') then
        round(avg((value #>> '{}')::numeric), 2) end as average,
      case when v_type in ('escala', 'numero') then
        min((value #>> '{}')::numeric) end as min_value,
      case when v_type in ('escala', 'numero') then
        max((value #>> '{}')::numeric) end as max_value
    from entries
    group by grp
  ),
  option_counts as (
    select grp, label, count(*)::integer as count
      from picked
     group by grp, label
  ),
  group_options as (
    select g.grp,
      coalesce(jsonb_agg(jsonb_build_object(
        'label', labels.label,
        'count', coalesce(oc.count, 0),
        'percent', case when g.total = 0 then 0
          else round(coalesce(oc.count, 0) * 100.0 / g.total)
          end)
        order by labels.ord, labels.label), '[]'::jsonb) as options
    from group_totals g
    left join (
      select label, min(ord) as ord from (
        select label, 0 as ord from declared
        union all
        select distinct label, 1 from option_counts
      ) all_labels
      group by label
    ) labels on true
    left join option_counts oc
      on oc.grp = g.grp and oc.label = labels.label
    where labels.label is not null
    group by g.grp
  ),
  visible as (
    select * from group_totals
     where not v_form.anonymous or total >= 5
  )
  select jsonb_build_object(
    'anonymous', v_form.anonymous,
    'min_cell', 5,
    'total', coalesce((select sum(total)::integer
                          from group_totals), 0),
    'suppressed_groups', (select count(*)::integer
                            from group_totals
                           where v_form.anonymous
                             and total < 5),
    'suppressed_responses', coalesce((
      select sum(total)::integer from group_totals
       where v_form.anonymous and total < 5), 0),
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
               'label', v.grp, 'total', v.total,
               'options', coalesce(go.options, '[]'::jsonb),
               'average', v.average,
               'min', v.min_value, 'max', v.max_value)
             order by v.total desc, v.grp)
        from visible v
        left join group_options go on go.grp = v.grp),
      '[]'::jsonb))
    into v_result;

  perform public.form_log_event(
    p_form_id, v_actor, 'cruzamento_lido',
    p_dimension || ' x ' || p_question_key);
  return v_result;
end;
$$;


revoke execute on function public.form_submit(uuid, jsonb)
  from public, anon;
grant execute on function public.form_submit(uuid, jsonb)
  to authenticated;
revoke execute on function
  public.form_record_progress(uuid, text) from public, anon;
grant execute on function
  public.form_record_progress(uuid, text) to authenticated;
revoke execute on function public.form_withdraw(uuid)
  from public, anon;
grant execute on function public.form_withdraw(uuid)
  to authenticated;
revoke execute on function
  public.form_slot_promote(uuid, jsonb, uuid)
  from public, anon, authenticated;
revoke execute on function public.form_funnel(uuid)
  from public, anon;
grant execute on function public.form_funnel(uuid)
  to authenticated;
revoke execute on function
  public.form_cross_tab(uuid, text, text) from public, anon;
grant execute on function
  public.form_cross_tab(uuid, text, text) to authenticated;

-- Resultado da conferencia com janelas escalonadas so abre
-- no fechamento do formulario inteiro, para um grupo nao
-- ver gabarito enquanto outro ainda responde. Sem
-- escalonamento, imediato e manual seguem como antes.
create or replace function public.form_quiz_is_released(
  p_form_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select f.quiz_mode and (
      (f.quiz_release = 'apos_fechamento'
       and f.status in ('fechado', 'arquivado'))
      or ((f.quiz_release = 'imediato'
           or (f.quiz_release = 'manual'
               and f.quiz_released_at is not null))
          and (f.status in ('fechado', 'arquivado')
               or not public.form_has_staggered_windows(f.id)))
    )
    from public.form_surveys f
    where f.id = p_form_id
  ), false);
$$;

revoke execute on function public.form_quiz_is_released(uuid)
  from public, anon;
grant execute on function public.form_quiz_is_released(uuid)
  to authenticated;

create or replace function public.form_quiz_release_result(
  p_form_id uuid
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_member uuid;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id for update;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if v_actor is null or not public.form_can_command(p_form_id) then
    raise exception 'Formularios: liberar o resultado da '
      'conferencia e de quem comanda o formulario.';
  end if;
  if not v_form.quiz_mode then
    raise exception 'Formularios: este formulario nao esta em '
      'modo conferencia.';
  end if;
  if v_form.quiz_release <> 'manual' then
    raise exception 'Formularios: o resultado desta '
      'conferencia nao e de liberacao manual.';
  end if;
  if v_form.status = 'aberto'
     and public.form_has_staggered_windows(p_form_id) then
    raise exception 'Formularios: com janelas por grupo '
      'escalonadas, o resultado so libera no fechamento do '
      'formulario inteiro.';
  end if;
  if v_form.quiz_released_at is not null then
    raise exception 'Formularios: o resultado ja foi liberado '
      'em %.', to_char(v_form.quiz_released_at,
                       'DD/MM/YYYY HH24:MI');
  end if;
  update public.form_surveys
     set quiz_released_at = now(), updated_at = now()
   where id = p_form_id;
  for v_member in
    select m.member_id from public.form_response_marks m
     where m.form_id = p_form_id
       and public.form_is_audience(p_form_id, m.member_id)
  loop
    perform public.form_notify(
      v_member, 'Resultado da conferência liberado',
      '"' || v_form.title || '": o resultado da conferência '
      || 'foi liberado pelo responsável.');
  end loop;
  perform public.form_log_event(
    p_form_id, v_actor, 'conferencia_resultado_liberado',
    v_form.title);
end;
$$;


revoke execute on function
  public.form_quiz_release_result(uuid) from public, anon;
grant execute on function
  public.form_quiz_release_result(uuid) to authenticated;

create or replace function public.form_action_purchase_draft(
  p_form_id uuid,
  p_question_key text,
  p_title text,
  p_subsystem_id uuid default null,
  p_items jsonb default '[]'::jsonb,
  p_estimated_value numeric default 0
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid;
  v_form public.form_surveys%rowtype;
  v_question jsonb;
  v_counted text[];
  v_item jsonb;
  v_label text;
  v_quantity integer;
  v_seen text[] := '{}';
  v_lines text[] := '{}';
  v_total_quantity integer := 0;
  v_missing integer;
  v_purchase_id uuid;
begin
  v_actor := public.form_action_check(
    p_form_id, 'purchases.request');
  select * into v_form from public.form_surveys where id = p_form_id;
  v_question := public.form_action_question(p_form_id, p_question_key);
  if v_question ->> 'type' not in
       ('escolha_unica', 'lista_suspensa', 'caixas_selecao') then
    raise exception 'Lista de compra nasce de pergunta de escolha, como tamanho de camisa.';
  end if;
  if btrim(coalesce(p_title, '')) = '' then
    raise exception 'Dê um título à lista de compra.';
  end if;
  if coalesce(p_estimated_value, 0) < 0 then
    raise exception 'Valor estimado não pode ser negativo.';
  end if;
  if p_subsystem_id is not null and not exists (
    select 1 from public.subsystems where id = p_subsystem_id) then
    raise exception 'Subsistema não encontrado.';
  end if;
  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0
     or jsonb_array_length(p_items) > 50 then
    raise exception 'Revise a lista: de 1 a 50 itens com quantidade.';
  end if;

  -- Rótulos que a resposta realmente contou, Outro agrupado. Item
  -- fora da contagem não entra: a lista nasce da resposta, com
  -- quantidade revisada por quem confirma.
  select coalesce(array_agg(distinct label), '{}') into v_counted
    from (
      select case when value like 'Outro: %' then 'Outro'
                  else value end as label
        from public.form_responses r,
             jsonb_array_elements_text(
               case when jsonb_typeof(
                          r.answers -> p_question_key) = 'array'
                    then r.answers -> p_question_key
                    else jsonb_build_array(
                           r.answers ->> p_question_key)
               end) as value
       where r.form_id = p_form_id
         and nullif(btrim(value), '') is not null
    ) counted;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_label := btrim(coalesce(v_item ->> 'label', ''));
    v_quantity := nullif(v_item ->> 'quantity', '')::integer;
    if v_label = '' or v_quantity is null
       or v_quantity < 1 or v_quantity > 10000 then
      raise exception 'Cada item da lista pede rótulo e quantidade de 1 a 10000.';
    end if;
    if not (v_label = any (v_counted)) then
      raise exception 'Item "%" fora da contagem desta pergunta.', v_label;
    end if;
    if v_label = any (v_seen) then
      raise exception 'Item "%" repetido na lista.', v_label;
    end if;
    v_seen := array_append(v_seen, v_label);
    v_lines := array_append(
      v_lines, v_label || ': ' || v_quantity);
    v_total_quantity := v_total_quantity + v_quantity;
  end loop;

  select count(*) into v_missing
    from public.form_audience a
   where a.form_id = p_form_id and a.removed_at is null
     and not exists (
       select 1 from public.form_response_marks m
        where m.form_id = a.form_id
          and m.member_id = a.member_id);

  insert into public.purchase_requests
    (title, description, subsystem_id, estimated_value, status,
     requested_by)
  values
    (btrim(p_title),
     'Lista gerada da contagem do formulário "' || v_form.title
       || '", pergunta "' || coalesce(v_question ->> 'label', '')
       || '", depois de revisão e confirmação. Itens: '
       || array_to_string(v_lines, '; ') || '. Faltam '
       || v_missing || ' pessoa(s) responder'
       || case when v_form.anonymous
               then ', sem nome por ser pesquisa anônima.'
               else '.'
          end
       || ' Rascunho em revisão: ainda não é pedido.',
     p_subsystem_id, coalesce(p_estimated_value, 0), 'rascunho',
     v_actor)
  returning id into v_purchase_id;

  insert into public.form_action_links
    (form_id, kind, question_key, purchase_request_id, created_by)
  values
    (p_form_id, 'lista_compra', p_question_key, v_purchase_id,
     v_actor);

  perform public.form_log_event(
    p_form_id, v_actor, 'acao_lista_compra',
    'Lista de compra em rascunho "' || btrim(p_title)
    || '" gerada da contagem, com ' || v_total_quantity
    || ' item(ns) no total, depois de revisão e confirmação.');

  return jsonb_build_object(
    'purchase_request_id', v_purchase_id,
    'total_quantity', v_total_quantity,
    'missing', v_missing);
end;
$$;


revoke execute on function public.form_action_purchase_draft(
  uuid, text, text, uuid, jsonb, numeric) from public, anon;
grant execute on function public.form_action_purchase_draft(
  uuid, text, text, uuid, jsonb, numeric) to authenticated;

-- ---------------------------------------------------------------------
-- 9. Modelo com divisao em dias relativos, repetir e
--    duplicar com grupos
-- ---------------------------------------------------------------------
-- As RPCs atuais de criar e editar modelo nao tocam em
-- audience_groups, entao o campo se preserva nelas. Quem
-- salva modelo a partir de formulario usa as sobrecargas
-- com p_audience_groups ou form_template_set_audience_groups,
-- e form_template_groups_from_form devolve a divisao atual
-- ja em dias relativos para gravar.

create or replace function public.form_validate_audience_groups(
  p_groups jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_item jsonb;
  v_out jsonb := '[]'::jsonb;
  v_open integer;
  v_close integer;
begin
  if p_groups is null then
    return '[]'::jsonb;
  end if;
  if jsonb_typeof(p_groups) <> 'array' then
    raise exception 'Formularios: a divisao de grupos do '
      'modelo deve ser uma lista.';
  end if;
  if jsonb_array_length(p_groups) > 50 then
    raise exception 'Formularios: modelo com mais de 50 '
      'grupos nao grava.';
  end if;
  for v_item in select value from jsonb_array_elements(p_groups)
  loop
    if jsonb_typeof(v_item) <> 'object'
       or coalesce(btrim(v_item ->> 'name'), '') = '' then
      raise exception 'Formularios: grupo do modelo sem nome.';
    end if;
    perform public.form_check_origin(v_item -> 'origin');
    v_open := nullif(v_item ->> 'open_offset_days', '')::integer;
    v_close := nullif(v_item ->> 'close_offset_days', '')::integer;
    if coalesce(v_open, 0) < 0 or coalesce(v_close, 0) < 0
       or coalesce(v_open, 0) > 3650
       or coalesce(v_close, 0) > 3650 then
      raise exception 'Formularios: deslocamento de grupo do '
        'modelo fora do intervalo de dias.';
    end if;
    if v_open is not null and v_close is not null
       and v_close <= v_open then
      raise exception 'Formularios: o fechamento relativo do '
        'grupo precisa ser depois da abertura relativa.';
    end if;
    v_out := v_out || jsonb_build_object(
      'name', btrim(v_item ->> 'name'),
      'origin_label',
        nullif(btrim(coalesce(v_item ->> 'origin_label', '')), ''),
      'origin', v_item -> 'origin',
      'open_offset_days', v_open,
      'close_offset_days', v_close,
      'announce_before',
        coalesce((v_item ->> 'announce_before')::boolean, false));
  end loop;
  return v_out;
end;
$$;

revoke execute on function
  public.form_validate_audience_groups(jsonb)
  from public, anon, authenticated;

create or replace function
  public.form_template_set_audience_groups(
    p_template_id uuid, p_audience_groups jsonb
  )
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_template public.form_templates%rowtype;
begin
  select * into v_template from public.form_templates
   where id = p_template_id for update;
  if not found then
    raise exception 'Formularios: modelo nao encontrado.';
  end if;
  if v_actor is null
     or not (v_template.created_by = v_actor
             or public.has_permission('forms.manage_all')) then
    raise exception 'Formularios: sem permissao para editar '
      'este modelo.';
  end if;
  if v_template.status = 'arquivado' then
    raise exception 'Formularios: modelo arquivado nao '
      'edita; volte para rascunho antes.';
  end if;
  update public.form_templates
     set audience_groups =
           public.form_validate_audience_groups(
             p_audience_groups),
         updated_at = now()
   where id = p_template_id;
  perform public.form_log_event(
    null, v_actor, 'modelo_grupos_editados', v_template.title);
end;
$$;

create or replace function public.form_create_template(
  p_title text,
  p_description text,
  p_questions jsonb,
  p_anonymous boolean,
  p_allow_edit boolean,
  p_release_summary boolean,
  p_retention_days integer,
  p_confirmation_message text,
  p_remind_3d boolean,
  p_remind_1d boolean,
  p_audience_groups jsonb
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  v_id := public.form_create_template(
    p_title, p_description, p_questions, p_anonymous,
    p_allow_edit, p_release_summary, p_retention_days,
    p_confirmation_message, p_remind_3d, p_remind_1d);
  update public.form_templates
     set audience_groups =
           public.form_validate_audience_groups(
             p_audience_groups),
         updated_at = now()
   where id = v_id;
  return v_id;
end;
$$;

create or replace function public.form_update_template(
  p_template_id uuid,
  p_title text,
  p_description text,
  p_questions jsonb,
  p_anonymous boolean,
  p_allow_edit boolean,
  p_release_summary boolean,
  p_retention_days integer,
  p_confirmation_message text,
  p_remind_3d boolean,
  p_remind_1d boolean,
  p_audience_groups jsonb
)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  perform public.form_update_template(
    p_template_id, p_title, p_description, p_questions,
    p_anonymous, p_allow_edit, p_release_summary,
    p_retention_days, p_confirmation_message, p_remind_3d,
    p_remind_1d);
  update public.form_templates
     set audience_groups =
           public.form_validate_audience_groups(
             p_audience_groups),
         updated_at = now()
   where id = p_template_id;
end;
$$;

-- Divisao atual de um formulario em dias relativos, para
-- salvar como modelo. Base e a abertura do formulario, ou a
-- primeira abertura de grupo, ou a criacao. Sem divisao
-- nomeada devolve lista vazia; grupo padrao vazio nao entra
-- quando ha grupo nomeado.
create or replace function public.form_template_groups_from_form(
  p_form_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_base timestamptz;
  v_result jsonb;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if v_actor is null
     or not public.form_can_read_responses(p_form_id) then
    raise exception 'Formularios: sem permissao para ler a '
      'divisao de grupos deste formulario.';
  end if;
  if not exists (
    select 1 from public.form_audience_groups
     where form_id = p_form_id and removed_at is null
       and not is_default
  ) then
    return '[]'::jsonb;
  end if;
  v_base := coalesce(
    v_form.opened_at,
    (select min(opens_at) from public.form_audience_groups
      where form_id = p_form_id and removed_at is null),
    v_form.created_at);
  select coalesce(jsonb_agg(item order by ord), '[]'::jsonb)
    into v_result
    from (
      select row_number() over (
               order by g.is_default desc, g.created_at) as ord,
             jsonb_build_object(
               'name', g.name,
               'origin_label', g.origin_label,
               'origin', g.origin,
               'open_offset_days', case
                 when g.opens_at is null then 0
                 else greatest(0, floor(
                   extract(epoch from (g.opens_at - v_base))
                   / 86400)::integer) end,
               'close_offset_days', case
                 when g.closes_at is null then null
                 else greatest(0, floor(
                   extract(epoch from (g.closes_at - v_base))
                   / 86400)::integer) end,
               'announce_before', g.announce_before) as item
        from public.form_audience_groups g
       where g.form_id = p_form_id and g.removed_at is null
         and (not g.is_default
              or g.opens_at is not null
              or g.closes_at is not null
              or exists (
                select 1 from public.form_audience a
                 where a.group_id = g.id
                   and a.removed_at is null))
    ) items;
  -- Deslocamento e em dias inteiros: fechamento no mesmo
  -- dia da abertura arredonda para o dia seguinte, para a
  -- janela repetida nascer valida.
  select coalesce(jsonb_agg(
           case when item -> 'close_offset_days' <> 'null'::jsonb
                     and (item ->> 'close_offset_days')::integer
                         <= (item ->> 'open_offset_days')::integer
                then jsonb_set(item, '{close_offset_days}',
                       to_jsonb(
                         (item ->> 'open_offset_days')::integer
                         + 1))
                else item end
           order by ord), '[]'::jsonb)
    into v_result
    from jsonb_array_elements(v_result)
         with ordinality as e(item, ord);
  return public.form_validate_audience_groups(v_result);
end;
$$;

revoke execute on function
  public.form_template_set_audience_groups(uuid, jsonb)
  from public, anon;
grant execute on function
  public.form_template_set_audience_groups(uuid, jsonb)
  to authenticated;
revoke execute on function public.form_create_template(
  text, text, jsonb, boolean, boolean, boolean, integer, text,
  boolean, boolean, jsonb) from public, anon;
grant execute on function public.form_create_template(
  text, text, jsonb, boolean, boolean, boolean, integer, text,
  boolean, boolean, jsonb) to authenticated;
revoke execute on function public.form_update_template(
  uuid, text, text, jsonb, boolean, boolean, boolean, integer,
  text, boolean, boolean, jsonb) from public, anon;
grant execute on function public.form_update_template(
  uuid, text, text, jsonb, boolean, boolean, boolean, integer,
  text, boolean, boolean, jsonb) to authenticated;
revoke execute on function
  public.form_template_groups_from_form(uuid) from public, anon;
grant execute on function
  public.form_template_groups_from_form(uuid) to authenticated;

-- Repetir mantem a assinatura atual. Com divisao no modelo,
-- os grupos nascem relativos a data inicial, que e
-- p_opens_at ou agora, com fechamento dentro do teto. O
-- publico distribui pela origem quando ela traz a lista
-- nominal em member_ids, members, audience, people ou ids,
-- na ordem dos grupos e pessoa contada uma vez; quem nao
-- resolve por origem cai no primeiro grupo, e grupo sem
-- pessoa resolvida nasce vazio e declarado. Sem divisao,
-- comportamento anterior no grupo padrao.
create or replace function public.form_repeat_template(
  p_template_id uuid,
  p_title text,
  p_opens_at timestamptz,
  p_deadline_at timestamptz,
  p_audience uuid[]
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_template public.form_templates%rowtype;
  v_id uuid;
  v_members uuid[] := array[]::uuid[];
  v_groups jsonb;
  v_base timestamptz := coalesce(p_opens_at, now());
  v_item jsonb;
  v_group_id uuid;
  v_first_group uuid;
  v_placed uuid[] := array[]::uuid[];
  v_wanted uuid[];
  v_member uuid;
  v_opens timestamptz;
  v_closes timestamptz;
begin
  if v_actor is null or not public.form_can_create() then
    raise exception 'Formularios: sem permissao para repetir '
      'modelo.';
  end if;
  select * into v_template from public.form_templates
   where id = p_template_id;
  if not found then
    raise exception 'Formularios: modelo nao encontrado.';
  end if;
  if v_template.status <> 'ativo' then
    raise exception 'Formularios: repetir pede modelo ativo; '
      'revise e ative o modelo antes.';
  end if;
  if coalesce(btrim(p_title), '') = '' then
    raise exception 'Formularios: repeticao sem titulo novo.';
  end if;
  if p_opens_at is not null and p_opens_at <= now() then
    raise exception 'Formularios: abertura da repeticao '
      'precisa ser futura, ou deixe sem data para abrir agora.';
  end if;
  if p_deadline_at is not null and p_deadline_at <= now() then
    raise exception 'Formularios: prazo da repeticao ja '
      'vencido.';
  end if;
  if p_opens_at is not null and p_deadline_at is not null
     and p_deadline_at <= p_opens_at then
    raise exception 'Formularios: o prazo precisa ser '
      'depois da abertura.';
  end if;
  if p_opens_at is not null
     and coalesce(array_length(p_audience, 1), 0) = 0 then
    raise exception 'Formularios: agendar a repeticao pede '
      'o publico no mesmo ato.';
  end if;
  perform public.form_check_combo(
    v_template.anonymous, v_template.questions);
  v_groups := public.form_validate_audience_groups(
    v_template.audience_groups);
  insert into public.form_surveys
    (title, description, questions, anonymous, allow_edit,
     release_summary, retention_days, responsible_id,
     created_by, template_id, deadline_at,
     confirmation_message, remind_3d, remind_1d)
  values
    (btrim(p_title), v_template.description,
     public.form_validate_questions(v_template.questions),
     v_template.anonymous, v_template.allow_edit,
     v_template.release_summary, v_template.retention_days,
     v_actor, v_actor, p_template_id, p_deadline_at,
     v_template.confirmation_message, v_template.remind_3d,
     v_template.remind_1d)
  returning id into v_id;
  if coalesce(array_length(p_audience, 1), 0) > 0 then
    v_members := public.form_check_audience(
      v_id, v_actor, p_audience);
  end if;
  if jsonb_array_length(v_groups) > 0 then
    for v_item in
      select value from jsonb_array_elements(v_groups)
    loop
      v_opens := case
        when v_item -> 'open_offset_days' = 'null'::jsonb
          then null
        else v_base + make_interval(
               days => (v_item ->> 'open_offset_days')::integer)
        end;
      v_closes := case
        when v_item -> 'close_offset_days' = 'null'::jsonb
          then null
        else v_base + make_interval(
               days => (v_item ->> 'close_offset_days')::integer)
        end;
      if v_closes is not null and p_deadline_at is not null
         and v_closes > p_deadline_at then
        v_closes := p_deadline_at;
      end if;
      if v_opens is not null and v_closes is not null
         and v_closes <= v_opens then
        v_closes := v_opens + interval '1 day';
        if p_deadline_at is not null
           and v_closes > p_deadline_at then
          v_closes := p_deadline_at;
        end if;
      end if;
      insert into public.form_audience_groups
        (form_id, name, origin_label, origin, opens_at,
         closes_at, announce_before, is_default, created_by,
         created_at)
      values
        (v_id, v_item ->> 'name', v_item ->> 'origin_label',
         v_item -> 'origin', v_opens, v_closes,
         coalesce((v_item ->> 'announce_before')::boolean,
                  false),
         false, v_actor, clock_timestamp())
      returning id into v_group_id;
      v_first_group := coalesce(v_first_group, v_group_id);
      select coalesce(array_agg(distinct wanted), array[]::uuid[])
        into v_wanted
        from (
          select (value #>> '{}')::uuid as wanted
            from jsonb_array_elements(
              case
                when jsonb_typeof(
                       v_item -> 'origin' -> 'member_ids')
                     = 'array'
                  then v_item -> 'origin' -> 'member_ids'
                when jsonb_typeof(
                       v_item -> 'origin' -> 'members')
                     = 'array'
                  then v_item -> 'origin' -> 'members'
                when jsonb_typeof(
                       v_item -> 'origin' -> 'audience')
                     = 'array'
                  then v_item -> 'origin' -> 'audience'
                when jsonb_typeof(
                       v_item -> 'origin' -> 'people')
                     = 'array'
                  then v_item -> 'origin' -> 'people'
                when jsonb_typeof(
                       v_item -> 'origin' -> 'ids')
                     = 'array'
                  then v_item -> 'origin' -> 'ids'
                else '[]'::jsonb end)
           where value #>> '{}' ~
             '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
        ) wanted_list;
      foreach v_member in array v_wanted
      loop
        if v_member = any (v_members)
           and not (v_member = any (v_placed)) then
          insert into public.form_audience
            (form_id, member_id, group_id, origin_label, origin)
          values
            (v_id, v_member, v_group_id,
             v_item ->> 'origin_label', v_item -> 'origin');
          v_placed := v_placed || v_member;
        end if;
      end loop;
    end loop;
    foreach v_member in array v_members
    loop
      if not (v_member = any (v_placed)) then
        insert into public.form_audience
          (form_id, member_id, group_id)
        values (v_id, v_member, v_first_group);
        v_placed := v_placed || v_member;
      end if;
    end loop;
  elsif coalesce(array_length(v_members, 1), 0) > 0 then
    insert into public.form_audience (form_id, member_id)
    select v_id, m from unnest(v_members) as m;
  end if;
  if coalesce(array_length(v_members, 1), 0) > 0 then
    if p_opens_at is not null then
      update public.form_surveys
         set opens_at = p_opens_at, updated_at = now()
       where id = v_id;
    else
      update public.form_surveys
         set status = 'aberto', opened_at = now(),
             updated_at = now()
       where id = v_id;
      perform public.form_notify_opening(v_id, v_members);
      update public.form_audience_groups g
         set opened_notified_at = now(), updated_at = now()
       where g.form_id = v_id and g.removed_at is null
         and g.opened_notified_at is null
         and public.form_group_state_raw(g.id) = 'aberto';
    end if;
  end if;
  perform public.form_log_event(
    v_id, v_actor, 'criado',
    'Repetido do modelo "' || v_template.title || '" como "'
    || btrim(p_title) || '", vinculo com o modelo mantido'
    || case when jsonb_array_length(v_groups) > 0
            then ', com ' || jsonb_array_length(v_groups)
                 || ' grupo(s) em dias relativos a partir da '
                 || 'data inicial.'
            else '.' end);
  return v_id;
end;
$$;

revoke execute on function public.form_repeat_template(
  uuid, text, timestamptz, timestamptz, uuid[])
  from public, anon;
grant execute on function public.form_repeat_template(
  uuid, text, timestamptz, timestamptz, uuid[])
  to authenticated;

-- Duplicar copia a estrutura de grupos nomeados vazia, sem
-- publico e sem janela absoluta velha: janela herda ate
-- quem comanda ajustar no rascunho.
create or replace function public.form_duplicate(p_form_id uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_id uuid;
begin
  select * into v_form from public.form_surveys
   where id = p_form_id;
  if not found then
    raise exception 'Formularios: formulario nao encontrado.';
  end if;
  if v_actor is null or not public.form_can_create()
     or not (public.form_can_read_responses_direct(p_form_id)
             or public.form_is_collaborator(
                  p_form_id, v_actor, 'coeditor')) then
    raise exception 'Formularios: sem permissao para '
      'duplicar este formulario.';
  end if;
  insert into public.form_surveys
    (title, description, questions, anonymous, allow_edit,
     release_summary, retention_days, responsible_id,
     created_by, template_id, confirmation_message, remind_3d,
     remind_1d, quiz_mode, quiz_release, quiz_shuffle_options)
  values
    (v_form.title || ' (cópia)', v_form.description,
     v_form.questions, v_form.anonymous, v_form.allow_edit,
     v_form.release_summary, v_form.retention_days, v_actor,
     v_actor, v_form.template_id, v_form.confirmation_message,
     v_form.remind_3d, v_form.remind_1d,
     v_form.quiz_mode, v_form.quiz_release,
     v_form.quiz_shuffle_options)
  returning id into v_id;
  insert into public.form_quiz_keys
    (form_id, question_key, answer, points, explanation)
  select v_id, question_key, answer, points, explanation
    from public.form_quiz_keys
   where form_id = p_form_id;
  insert into public.form_audience_groups
    (form_id, name, origin_label, origin, announce_before,
     is_default, created_by, created_at)
  select v_id, name, origin_label, origin, announce_before,
         false, v_actor,
         clock_timestamp()
           + make_interval(secs => row_number() over (
               order by created_at, name) / 1000.0)
    from public.form_audience_groups
   where form_id = p_form_id and removed_at is null
     and not is_default
   order by created_at, name;
  perform public.form_log_event(
    v_id, v_actor, 'criado',
    'Duplicado de "' || v_form.title || '".');
  return v_id;
end;
$$;

revoke execute on function public.form_duplicate(uuid)
  from public, anon;
grant execute on function public.form_duplicate(uuid)
  to authenticated;
