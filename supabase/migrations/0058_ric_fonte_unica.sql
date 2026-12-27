-- Calangoverso: 0058, RIC como fonte unica (R1+R2 da revisao de
-- automacao, aprovada por Marcelo em 2026-12-27).
--
-- R1: submissao e adocao dentro do sistema com autor e adotante
-- vinculados ao membro, categorias em dois eixos (tipo da alteracao e
-- impacto do template), custo estimado com links e importacao
-- conferida da planilha preservando o numero oficial, idempotente.
-- R2: campos do template na ideia, pauta no Calendario, decisao e
-- feedbacks registrados na ideia, materiais anexados no bucket
-- privado ric-materiais e envelhecimento derivado com aviso.
--
-- Responsavel do RIC por funcao: lideranca atual do nucleo Qualidade,
-- Processos e Gestao do Conhecimento, no molde do NAAB (0055). Sem
-- lideranca definida, Capitania e Vice-capitania recebem os avisos.
-- Decisao registrada na entrega: trocar a funcao e trocar o slug em
-- ric_responsible_ids, sem mudar o resto do processo.
--
-- Aditiva e idempotente. Sem permissao nova: a matriz segue 63 x 7.
-- SCHEMA_MIGRATION continua 0057 ate Marcelo rodar esta migration.
-- Ordem: rodar este SQL antes de subir o codigo que depende dele.

-- ---------------------------------------------------------------------
-- 1. Colunas novas em ideas
-- ---------------------------------------------------------------------
alter table public.ideas
  add column if not exists adopter_id uuid
    references public.profiles (id) on delete set null,
  add column if not exists change_type text,
  add column if not exists impact_categories text[] not null default '{}',
  add column if not exists estimated_cost numeric(12,2),
  add column if not exists cost_links text,
  add column if not exists objective text,
  add column if not exists next_steps text,
  add column if not exists assistance_needed text,
  add column if not exists implementation_date date,
  add column if not exists action_steps text,
  add column if not exists presentation_event_id uuid
    references public.events (id) on delete set null,
  add column if not exists import_key text;

alter table public.ideas drop constraint if exists ideas_change_type_check;
alter table public.ideas add constraint ideas_change_type_check
  check (change_type is null or change_type in (
    'design_projeto', 'processo', 'ferramenta_dispositivo',
    'politica_estatuto'));

alter table public.ideas drop constraint if exists ideas_impact_check;
alter table public.ideas add constraint ideas_impact_check
  check (impact_categories <@ array[
    'custo', 'performance', 'marketing', 'qualidade', 'manufatura',
    'organizacional']::text[]);

alter table public.ideas drop constraint if exists ideas_estimated_cost_check;
alter table public.ideas add constraint ideas_estimated_cost_check
  check (estimated_cost is null or estimated_cost >= 0);

-- Status ganha rejeitada: a decisao da reuniao pode rejeitar com
-- motivo, como na aba Rejeitadas da planilha antiga.
alter table public.ideas drop constraint if exists ideas_status_check;
alter table public.ideas add constraint ideas_status_check
  check (status in ('em_espera', 'desenvolvimento', 'execucao', 'velha',
                    'implementada', 'rejeitada'));

create index if not exists ideas_adopter_idx on public.ideas (adopter_id);
create index if not exists ideas_change_type_idx
  on public.ideas (change_type);
create index if not exists ideas_impact_idx
  on public.ideas using gin (impact_categories);
create unique index if not exists ideas_import_key_idx
  on public.ideas (import_key) where import_key is not null;

comment on column public.ideas.change_type is
  'Tipo da alteracao (0058): design_projeto, processo, '
  'ferramenta_dispositivo ou politica_estatuto. Era a categoria do '
  'formulario antigo, que se perdia na transferencia para a planilha.';
comment on column public.ideas.impact_categories is
  'Categorias de impacto do template (0058): custo, performance, '
  'marketing, qualidade, manufatura, organizacional. Escolha multipla.';
comment on column public.ideas.import_key is
  'Chave estavel da linha sem numero oficial na importacao conferida '
  '(0058): reimportar a mesma linha atualiza, nunca duplica.';
comment on column public.ideas.adopter_id is
  'Adotante vinculado ao membro (0058). adopter_name e adopter_role '
  'sao o retrato historico, inclusive da importacao.';

-- ---------------------------------------------------------------------
-- 2. Historico da ideia e materiais anexados
-- ---------------------------------------------------------------------
create table if not exists public.idea_events (
  id uuid primary key default gen_random_uuid(),
  idea_id uuid not null references public.ideas (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  event_type text not null check (event_type in (
    'submetida', 'adotada', 'status', 'decisao', 'feedback',
    'apresentacao', 'importada', 'reativada')),
  decision text check (decision is null or decision in (
    'aprovada', 'rejeitada', 'ajustes')),
  detail text not null,
  created_at timestamptz not null default now()
);
create index if not exists idea_events_idea_idx
  on public.idea_events (idea_id, created_at);

create table if not exists public.idea_attachments (
  id uuid primary key default gen_random_uuid(),
  idea_id uuid not null references public.ideas (id) on delete cascade,
  kind text not null check (kind in (
    'apresentacao', 'foto', 'video', 'cad', 'referencia',
    'documento_final')),
  file_name text not null,
  storage_path text not null unique,
  mime_type text,
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  uploaded_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idea_attachments_idea_idx
  on public.idea_attachments (idea_id, created_at);

comment on table public.idea_events is
  'Historico da ideia do RIC (0058): submissao, adocao, status, '
  'decisao e feedbacks da reuniao, apresentacao e importacao. '
  'Escrita so por RPC ou gatilho.';
comment on table public.idea_attachments is
  'Materiais da ideia (0058) no bucket privado ric-materiais, no '
  'lugar das pastas numeradas do Drive.';

alter table public.idea_events enable row level security;
alter table public.idea_attachments enable row level security;

revoke all on public.idea_events from anon, authenticated;
grant select on public.idea_events to authenticated;
revoke all on public.idea_attachments from anon, authenticated;
grant select, insert, delete on public.idea_attachments to authenticated;

drop policy if exists idea_events_select on public.idea_events;
create policy idea_events_select on public.idea_events
  for select to authenticated
  using (auth.uid() is not null and public.is_member());

drop policy if exists idea_attachments_select on public.idea_attachments;
create policy idea_attachments_select on public.idea_attachments
  for select to authenticated
  using (auth.uid() is not null and public.is_member());
drop policy if exists idea_attachments_insert on public.idea_attachments;
create policy idea_attachments_insert on public.idea_attachments
  for insert to authenticated
  with check (auth.uid() is not null and public.is_member()
              and uploaded_by = auth.uid());
drop policy if exists idea_attachments_delete on public.idea_attachments;
create policy idea_attachments_delete on public.idea_attachments
  for delete to authenticated
  using (uploaded_by = auth.uid()
         or public.has_permission('knowledge.manage'));

-- Adotante vinculado edita a ideia que adotou (campos do template),
-- alem de autor e de quem modera. O gatilho continua protegendo
-- numero, adocao e transicoes fora do fluxo.
drop policy if exists ideas_update on public.ideas;
create policy ideas_update on public.ideas for update to authenticated
  using (auth.uid() is not null
    and (author_id = auth.uid() or adopter_id = auth.uid()
         or public.has_permission('knowledge.manage')))
  with check (auth.uid() is not null
    and (author_id = auth.uid() or adopter_id = auth.uid()
         or public.has_permission('knowledge.manage')));

drop trigger if exists audit_idea_attachments on public.idea_attachments;
create trigger audit_idea_attachments
  after insert or delete on public.idea_attachments
  for each row execute function public.log_audit();

-- ---------------------------------------------------------------------
-- 3. Bucket privado dos materiais
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('ric-materiais', 'ric-materiais', false, 52428800)
on conflict (id) do nothing;

drop policy if exists "ric_materiais_select" on storage.objects;
create policy "ric_materiais_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'ric-materiais' and public.is_member());
drop policy if exists "ric_materiais_insert" on storage.objects;
create policy "ric_materiais_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'ric-materiais' and public.is_member()
              and name like 'ideias/%');
drop policy if exists "ric_materiais_delete" on storage.objects;
create policy "ric_materiais_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'ric-materiais'
         and (owner = auth.uid()
              or public.has_permission('knowledge.manage')));

-- ---------------------------------------------------------------------
-- 4. Responsavel do RIC por funcao e notificacoes do processo
-- ---------------------------------------------------------------------
create or replace function public.ric_responsible_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  with leaders as (
    select nm.user_id
    from public.nucleo_members nm
    join public.gestao_nucleos gn on gn.id = nm.nucleo_id
    join public.profiles p on p.id = nm.user_id
    where gn.slug = 'qualidade-processos-gestao-conhecimento'
      and gn.is_active and nm.is_leader and p.status = 'ativo'
  )
  select user_id from leaders
  union all
  select ur.user_id
  from public.user_roles ur
  join public.roles r on r.id = ur.role_id
  join public.profiles p on p.id = ur.user_id
  where r.slug in ('capitania', 'vice-capitania') and p.status = 'ativo'
    and not exists (select 1 from leaders)
$$;

revoke execute on function public.ric_responsible_ids()
  from public, anon;
grant execute on function public.ric_responsible_ids()
  to authenticated, service_role;

comment on function public.ric_responsible_ids() is
  'Responsavel do RIC (0058): lideranca atual do nucleo Qualidade, '
  'Processos e Gestao do Conhecimento. Sem lideranca, Capitania e '
  'Vice-capitania recebem os avisos do processo.';

create or replace function public.ric_notify(
  p_user_ids uuid[], p_title text, p_body text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notifications (user_id, title, body, href)
  select distinct u, p_title, p_body, '/ideias'
  from unnest(coalesce(p_user_ids, '{}'::uuid[])) as u
  where u is not null and u is distinct from auth.uid();
end;
$$;

revoke execute on function public.ric_notify(uuid[], text, text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. Gatilho de integridade: transicoes guardadas e historico
--    Substitui o guard_ric_idea da 0007 mantendo as regras dela.
-- ---------------------------------------------------------------------
create or replace function public.guard_ric_idea()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_import boolean := coalesce(
    current_setting('app.ric_import', true), '') = 'on';
begin
  if tg_op = 'UPDATE' and new.ric_number is distinct from old.ric_number
     and not v_import then
    raise exception 'O Nº do RIC é sequencial e não pode ser alterado.';
  end if;

  if tg_op = 'UPDATE' and new.import_key is distinct from old.import_key
     and not v_import
     and not coalesce(public.has_permission('knowledge.manage'), false) then
    raise exception 'A chave de importação do RIC não pode ser alterada.';
  end if;

  -- Transicoes guardadas do processo. Importacao conferida e quem
  -- modera com knowledge.manage podem corrigir o passado; o caminho
  -- comum segue o fluxo.
  if tg_op = 'UPDATE' and new.status is distinct from old.status
     and not v_import
     and coalesce(current_setting('app.ric_decision', true), '') <> 'on'
     and not coalesce(public.has_permission('knowledge.manage'), false)
     and not (
       (old.status = 'em_espera'
         and new.status in ('desenvolvimento', 'velha', 'rejeitada'))
       or (old.status = 'desenvolvimento'
         and new.status in ('execucao', 'em_espera', 'rejeitada'))
       or (old.status = 'execucao'
         and new.status in ('implementada', 'desenvolvimento'))
       or (old.status = 'velha'
         and new.status in ('em_espera', 'desenvolvimento', 'rejeitada'))
       or (old.status = 'rejeitada' and new.status = 'em_espera')
     ) then
    raise exception 'Transição de status fora do fluxo do RIC: % para %.',
      old.status, new.status;
  end if;

  if new.status = 'em_espera'
     and (tg_op = 'INSERT' or old.status is distinct from 'em_espera') then
    new.waiting_since := coalesce(new.waiting_since, now());
    if tg_op = 'UPDATE' and not v_import then
      new.waiting_since := now();
    end if;
  end if;

  if tg_op = 'UPDATE'
     and (new.adopter_id is distinct from old.adopter_id
       or new.adopter_name is distinct from old.adopter_name
       or new.adopter_role is distinct from old.adopter_role
       or new.adopted_at is distinct from old.adopted_at)
     and coalesce(current_setting('app.ric_adoption', true), '') <> 'on'
     and not v_import
     and coalesce(current_setting('app.ric_decision', true), '') <> 'on'
     and not coalesce(public.has_permission('knowledge.manage'), false) then
    raise exception 'Adoção só pela ação "Adotar ideia" (RPC adopt_idea) ou por quem modera o RIC.';
  end if;

  if new.adopter_name is not null and new.adopted_at is null then
    new.adopted_at := now();
  end if;

  -- Impacto sem duplicidade, ordem estavel.
  if new.impact_categories is not null then
    select coalesce(array_agg(distinct x order by x), '{}')
      into new.impact_categories
      from unnest(new.impact_categories) as x;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists guard_ric_idea on public.ideas;
create trigger guard_ric_idea
  before insert or update on public.ideas
  for each row execute function public.guard_ric_idea();

-- Historico e avisos: submissao avisa o responsavel; mudanca de
-- status avisa autor e adotante. Importacao grava o proprio evento.
create or replace function public.ric_idea_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(current_setting('app.ric_import', true), '') = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    insert into public.idea_events (idea_id, actor_id, event_type, detail)
    values (new.id, auth.uid(), 'submetida',
            'Ideia submetida no Calangoverso.');
    perform public.ric_notify(
      array(select public.ric_responsible_ids()),
      'Nova ideia no RIC',
      'RIC nº ' || new.ric_number || ': ' || new.title);
  elsif new.status is distinct from old.status
     and coalesce(current_setting('app.ric_decision', true), '') <> 'on'
     and coalesce(current_setting('app.ric_adoption', true), '') <> 'on' then
    insert into public.idea_events (idea_id, actor_id, event_type, detail)
    values (new.id, auth.uid(), 'status',
            'Status mudou de ' || old.status || ' para ' || new.status || '.');
    perform public.ric_notify(
      array[new.author_id, new.adopter_id],
      'Status atualizado no RIC',
      'RIC nº ' || new.ric_number || ' agora está em ' || new.status || '.');
  end if;
  return new;
end;
$$;

revoke execute on function public.ric_idea_history()
  from public, anon, authenticated;

drop trigger if exists ric_idea_history on public.ideas;
create trigger ric_idea_history
  after insert or update on public.ideas
  for each row execute function public.ric_idea_history();

-- Apoio reativa ideia velha: o relogio dos 30 dias recomeca.
create or replace function public.ric_vote_reactivates()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_idea public.ideas;
begin
  select * into v_idea from public.ideas where id = new.idea_id for update;
  if v_idea.status = 'em_espera'
     and coalesce(v_idea.waiting_since, v_idea.created_at)
         <= now() - interval '30 days' then
    update public.ideas set waiting_since = now() where id = new.idea_id;
    insert into public.idea_events (idea_id, actor_id, event_type, detail)
    values (new.idea_id, new.user_id, 'reativada',
            'Apoio reativou a ideia velha: o relógio dos 30 dias recomeçou.');
  end if;
  return new;
end;
$$;

revoke execute on function public.ric_vote_reactivates()
  from public, anon, authenticated;

drop trigger if exists ric_vote_reactivates on public.idea_votes;
create trigger ric_vote_reactivates
  after insert on public.idea_votes
  for each row execute function public.ric_vote_reactivates();

-- ---------------------------------------------------------------------
-- 6. Adocao vinculada ao membro (substitui a RPC da 0007)
--    Nome e cargo vem do perfil de quem chama, nao de parametro.
-- ---------------------------------------------------------------------
create or replace function public.adopt_idea(
  p_idea_id uuid,
  p_adopter_name text default null,
  p_adopter_role text default null
)
returns public.ideas
language plpgsql
security definer
set search_path = public
as $$
declare
  v_idea public.ideas;
  v_name text;
  v_role text;
begin
  if auth.uid() is null or not coalesce(public.is_member(), false) then
    raise exception 'É preciso estar logado como membro ativo para adotar uma ideia.';
  end if;

  select coalesce(nullif(btrim(p.display_name), ''), p.full_name),
         case r.slug
           when 'capitania' then 'capitao'
           when 'vice-capitania' then 'capitao'
           when 'gerente' then 'gerente'
           when 'lider_subsistema' then 'lider'
           when 'trainee' then 'trainee'
           else 'membro'
         end
    into v_name, v_role
  from public.profiles p
  left join public.user_roles ur on ur.user_id = p.id
  left join public.roles r on r.id = ur.role_id
  where p.id = auth.uid();

  select * into v_idea from public.ideas where id = p_idea_id for update;
  if not found then
    raise exception 'Ideia não encontrada.';
  end if;
  if v_idea.status in ('execucao', 'implementada', 'rejeitada')
     or (v_idea.status = 'desenvolvimento'
         and (v_idea.adopter_id is not null
              or v_idea.adopter_name is not null)) then
    raise exception 'Esta ideia não está disponível para adoção.';
  end if;

  perform set_config('app.ric_adoption', 'on', true);
  update public.ideas
     set status = 'desenvolvimento',
         adopter_id = auth.uid(),
         adopter_name = coalesce(v_name, nullif(btrim(p_adopter_name), '')),
         adopter_role = coalesce(v_role, p_adopter_role, 'membro'),
         adopted_at = now()
   where id = p_idea_id
  returning * into v_idea;

  insert into public.idea_events (idea_id, actor_id, event_type, detail)
  values (p_idea_id, auth.uid(), 'adotada',
          'Adotada por ' || coalesce(v_idea.adopter_name, 'membro')
          || ': agora está em Desenvolvimento.');
  perform public.ric_notify(
    array[v_idea.author_id] || array(select public.ric_responsible_ids()),
    'Ideia adotada no RIC',
    'RIC nº ' || v_idea.ric_number || ' foi adotada e entrou em Desenvolvimento.');
  return v_idea;
end;
$$;

revoke execute on function public.adopt_idea(uuid, text, text)
  from public, anon;
grant execute on function public.adopt_idea(uuid, text, text)
  to authenticated;

-- ---------------------------------------------------------------------
-- 7. Apresentacao no Calendario e decisao registrada na ideia
-- ---------------------------------------------------------------------
create or replace function public.schedule_ric_presentation(
  p_idea_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz default null,
  p_location text default null
)
returns public.ideas
language plpgsql
security definer
set search_path = public
as $$
declare
  v_idea public.ideas;
  v_event_id uuid;
begin
  if auth.uid() is null or not coalesce(public.is_member(), false) then
    raise exception 'É preciso estar logado como membro ativo.';
  end if;
  if p_starts_at is null then
    raise exception 'Informe a data e a hora da apresentação.';
  end if;
  select * into v_idea from public.ideas where id = p_idea_id for update;
  if not found then
    raise exception 'Ideia não encontrada.';
  end if;
  if not (v_idea.author_id = auth.uid()
          or v_idea.adopter_id = auth.uid()
          or coalesce(public.has_permission('knowledge.manage'), false)) then
    raise exception 'Só autor, adotante ou quem modera o RIC reserva a apresentação.';
  end if;

  insert into public.events (
    title, description, category, starts_at, ends_at, location,
    subsystem_id, created_by)
  values (
    'Apresentação RIC nº ' || v_idea.ric_number || ': ' || v_idea.title,
    'Pauta do RIC gerada pelo Calangoverso.',
    'Reunião', p_starts_at, p_ends_at,
    nullif(btrim(coalesce(p_location, '')), ''),
    v_idea.subsystem_id, auth.uid())
  returning id into v_event_id;

  update public.ideas
     set presentation_event_id = v_event_id
   where id = p_idea_id
  returning * into v_idea;

  insert into public.idea_events (idea_id, actor_id, event_type, detail)
  values (p_idea_id, auth.uid(), 'apresentacao',
          'Apresentação reservada no Calendário para '
          || to_char(p_starts_at at time zone 'America/Bahia',
                     'DD/MM/YYYY HH24:MI') || '.');
  perform public.ric_notify(
    array(select public.ric_responsible_ids()),
    'Apresentação do RIC reservada',
    'RIC nº ' || v_idea.ric_number || ' entrou na pauta da reunião.');
  return v_idea;
end;
$$;

revoke execute on function public.schedule_ric_presentation(
  uuid, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.schedule_ric_presentation(
  uuid, timestamptz, timestamptz, text) to authenticated;

create or replace function public.record_ric_decision(
  p_idea_id uuid,
  p_decision text,
  p_detail text
)
returns public.ideas
language plpgsql
security definer
set search_path = public
as $$
declare
  v_idea public.ideas;
  v_status text;
begin
  if auth.uid() is null or not coalesce(public.is_member(), false) then
    raise exception 'É preciso estar logado como membro ativo.';
  end if;
  if not (auth.uid() in (select public.ric_responsible_ids())
          or coalesce(public.has_permission('knowledge.manage'), false)) then
    raise exception 'Decisão do RIC é registrada pelo responsável ou por quem modera.';
  end if;
  if p_decision not in ('aprovada', 'rejeitada', 'ajustes') then
    raise exception 'Decisão inválida: aprovada, rejeitada ou ajustes.';
  end if;
  if p_detail is null or btrim(p_detail) = '' then
    raise exception 'Registre a decisão e os feedbacks da reunião.';
  end if;

  select * into v_idea from public.ideas where id = p_idea_id for update;
  if not found then
    raise exception 'Ideia não encontrada.';
  end if;
  v_status := case p_decision
    when 'aprovada' then 'execucao'
    when 'rejeitada' then 'rejeitada'
    else 'desenvolvimento'
  end;

  perform set_config('app.ric_decision', 'on', true);
  update public.ideas set status = v_status where id = p_idea_id
  returning * into v_idea;

  insert into public.idea_events (
    idea_id, actor_id, event_type, decision, detail)
  values (p_idea_id, auth.uid(), 'decisao', p_decision, btrim(p_detail));
  perform public.ric_notify(
    array[v_idea.author_id, v_idea.adopter_id],
    'Decisão registrada no RIC',
    'RIC nº ' || v_idea.ric_number || ': decisão ' || p_decision || '.');
  return v_idea;
end;
$$;

revoke execute on function public.record_ric_decision(uuid, text, text)
  from public, anon;
grant execute on function public.record_ric_decision(uuid, text, text)
  to authenticated;

create or replace function public.add_ric_feedback(
  p_idea_id uuid,
  p_detail text
)
returns public.idea_events
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event public.idea_events;
begin
  if auth.uid() is null or not coalesce(public.is_member(), false) then
    raise exception 'É preciso estar logado como membro ativo.';
  end if;
  if p_detail is null or btrim(p_detail) = '' then
    raise exception 'Escreva o feedback.';
  end if;
  if not exists (select 1 from public.ideas where id = p_idea_id) then
    raise exception 'Ideia não encontrada.';
  end if;
  insert into public.idea_events (idea_id, actor_id, event_type, detail)
  values (p_idea_id, auth.uid(), 'feedback', btrim(p_detail))
  returning * into v_event;
  return v_event;
end;
$$;

revoke execute on function public.add_ric_feedback(uuid, text)
  from public, anon;
grant execute on function public.add_ric_feedback(uuid, text)
  to authenticated;

-- ---------------------------------------------------------------------
-- 8. Importacao conferida da planilha, idempotente pelo numero
--    Recebe a previa confirmada na tela. Numero oficial preservado,
--    autor e desenvolvedor como texto historico, categoria recuperada
--    quando a aba de respostas a traz. Rodar de novo atualiza a
--    mesma ideia, nunca duplica. Sem numero, nasce numerada e guarda
--    a chave estavel da linha: reimportar atualiza a mesma ideia.
-- ---------------------------------------------------------------------
create or replace function public.import_ric_ideas(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row jsonb;
  v_created integer := 0;
  v_updated integer := 0;
  v_skipped integer := 0;
  v_id uuid;
  v_number integer;
  v_import_key text;
begin
  if auth.uid() is null
     or not coalesce(public.has_permission('knowledge.manage'), false) then
    raise exception 'Importação do RIC é de quem modera (knowledge.manage), com prévia conferida.';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Importação espera a lista de ideias da prévia.';
  end if;

  perform set_config('app.ric_import', 'on', true);
  for v_row in select value from jsonb_array_elements(p_rows) loop
    if coalesce(btrim(v_row ->> 'title'), '') = '' then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    v_number := nullif(v_row ->> 'ric_number', '')::integer;
    v_import_key := nullif(btrim(coalesce(v_row ->> 'import_key', '')), '');
    v_id := null;
    if v_number is not null then
      select id into v_id from public.ideas where ric_number = v_number;
    elsif v_import_key is not null then
      select id into v_id from public.ideas where import_key = v_import_key;
    end if;

    if v_id is null then
      insert into public.ideas (
        ric_number, title, description, author_name, author_role,
        change_type, impact_categories, estimated_cost, status,
        adopter_name, adopter_role, waiting_since, created_at, import_key)
      values (
        coalesce(v_number,
          nextval('public.ideas_ric_number_seq')),
        btrim(v_row ->> 'title'),
        nullif(btrim(coalesce(v_row ->> 'description', '')), ''),
        nullif(btrim(coalesce(v_row ->> 'author_name', '')), ''),
        nullif(v_row ->> 'author_role', ''),
        nullif(v_row ->> 'change_type', ''),
        coalesce(
          array(select jsonb_array_elements_text(
            coalesce(v_row -> 'impact_categories', '[]'::jsonb))),
          '{}'),
        nullif(v_row ->> 'estimated_cost', '')::numeric,
        coalesce(nullif(v_row ->> 'status', ''), 'em_espera'),
        nullif(btrim(coalesce(v_row ->> 'adopter_name', '')), ''),
        case when nullif(btrim(coalesce(v_row ->> 'adopter_name', '')), '')
                  is not null then 'membro' end,
        coalesce(nullif(v_row ->> 'created_at', '')::timestamptz, now()),
        coalesce(nullif(v_row ->> 'created_at', '')::timestamptz, now()),
        case when v_number is null then v_import_key end)
      returning id into v_id;
      v_created := v_created + 1;
    else
      update public.ideas set
        title = btrim(v_row ->> 'title'),
        description = coalesce(
          nullif(btrim(coalesce(v_row ->> 'description', '')), ''),
          description),
        author_name = coalesce(
          nullif(btrim(coalesce(v_row ->> 'author_name', '')), ''),
          author_name),
        author_role = coalesce(
          nullif(v_row ->> 'author_role', ''), author_role),
        change_type = coalesce(
          nullif(v_row ->> 'change_type', ''), change_type),
        impact_categories = case
          when jsonb_array_length(
                 coalesce(v_row -> 'impact_categories', '[]'::jsonb)) > 0
          then array(select jsonb_array_elements_text(
                 v_row -> 'impact_categories'))
          else impact_categories end,
        estimated_cost = coalesce(
          nullif(v_row ->> 'estimated_cost', '')::numeric,
          estimated_cost),
        status = coalesce(nullif(v_row ->> 'status', ''), status),
        adopter_name = coalesce(
          nullif(btrim(coalesce(v_row ->> 'adopter_name', '')), ''),
          adopter_name),
        adopter_role = coalesce(adopter_role,
          case when nullif(btrim(coalesce(v_row ->> 'adopter_name', '')), '')
                    is not null then 'membro' end),
        created_at = coalesce(
          nullif(v_row ->> 'created_at', '')::timestamptz, created_at),
        import_key = coalesce(import_key,
          case when v_number is null then v_import_key end)
      where id = v_id;
      v_updated := v_updated + 1;
    end if;

    insert into public.idea_events (idea_id, actor_id, event_type, detail)
    values (v_id, auth.uid(), 'importada',
            'Importada da planilha do RIC com prévia conferida.');
  end loop;

  -- A sequencia continua depois do maior numero oficial importado.
  perform setval('public.ideas_ric_number_seq',
    coalesce((select max(ric_number) from public.ideas), 0) + 1, false);

  return jsonb_build_object(
    'created', v_created, 'updated', v_updated, 'skipped', v_skipped);
end;
$$;

revoke execute on function public.import_ric_ideas(jsonb)
  from public, anon;
grant execute on function public.import_ric_ideas(jsonb)
  to authenticated;

comment on function public.import_ric_ideas(jsonb) is
  'Importacao conferida da planilha do RIC (0058): previa humana na '
  'tela, numero oficial preservado, idempotente pelo numero e, sem '
  'numero, pela chave estavel da linha. '
  'So knowledge.manage.';

-- Reversao manual, se um dia precisar: as colunas novas podem ficar
-- sem uso; idea_events e idea_attachments guardam historico e
-- materiais, apagar perde os dois. O bucket ric-materiais idem.
