-- Calangoverso: 0060, RIC vira projeto de execucao (C1 dos
-- cronogramas micro e macro, aprovada por Marcelo em 2026-12-27).
--
-- Ideia aprovada em Execucao ganha projeto com confirmacao humana:
-- vinculo unico ideia e projeto, passos do template virando tarefas
-- rascunho sem prazo nem responsavel inventados, dependencia em
-- cadeia como sugestao desligavel. Nada nasce sozinho e nada e
-- comprado por automacao. O RIC continua dono da ideia; Projetos e
-- dono da execucao.
--
-- Aditiva e idempotente. Sem permissao nova: a matriz segue 63 x 7.
-- SCHEMA_MIGRATION continua 0059 ate Marcelo rodar as migrations
-- 0060 a 0064, nesta ordem, antes de subir o codigo.

alter table public.ideas
  add column if not exists project_id uuid
    references public.projects (id) on delete set null;

create unique index if not exists ideas_project_unique_idx
  on public.ideas (project_id) where project_id is not null;

comment on column public.ideas.project_id is
  'Projeto de execucao nascido da ideia (0060, C1): vinculo unico, '
  'criado so com confirmacao humana pela RPC create_project_from_idea.';

-- Historico ganha o evento do projeto de execucao.
alter table public.idea_events
  drop constraint if exists idea_events_event_type_check;
alter table public.idea_events
  add constraint idea_events_event_type_check
  check (event_type in (
    'submetida', 'adotada', 'status', 'decisao', 'feedback',
    'apresentacao', 'importada', 'reativada', 'projeto'));

-- ---------------------------------------------------------------------
-- Criacao do projeto a partir da ideia aprovada
-- Quem pode: projects.manage, knowledge.manage, adotante ou autor.
-- A ideia precisa estar em Execucao e ainda sem projeto. Os passos
-- do mapeamento da acao viram tarefas rascunho em backlog, sem prazo
-- e sem responsavel: quem cria distribui datas e pessoas depois.
-- ---------------------------------------------------------------------
create or replace function public.create_project_from_idea(
  p_idea_id uuid,
  p_prototype_id uuid default null,
  p_chain boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_idea public.ideas%rowtype;
  v_project_id uuid;
  v_step text;
  v_task_id uuid;
  v_previous_id uuid := null;
  v_count integer := 0;
  v_name text;
begin
  if auth.uid() is null or not public.is_member() then
    raise exception 'Projeto da ideia exige membro ativo logado.';
  end if;
  select * into v_idea from public.ideas
   where id = p_idea_id for update;
  if not found then
    raise exception 'Ideia nao encontrada.';
  end if;
  if v_idea.project_id is not null then
    raise exception 'Esta ideia ja tem projeto de execucao ligado.';
  end if;
  if v_idea.status <> 'execucao' then
    raise exception 'Projeto nasce de ideia aprovada em Execucao.';
  end if;
  if not (
    coalesce(public.has_permission('projects.manage'), false)
    or coalesce(public.has_permission('knowledge.manage'), false)
    or coalesce(v_idea.adopter_id = auth.uid(), false)
    or coalesce(v_idea.author_id = auth.uid(), false)
  ) then
    raise exception
      'Criar o projeto e de quem gerencia projetos, modera o RIC, adotou ou submeteu a ideia.';
  end if;
  if p_prototype_id is not null and not exists (
    select 1 from public.prototypes
     where id = p_prototype_id and status <> 'Aposentado'
  ) then
    raise exception 'Prototipo ativo nao encontrado para o projeto.';
  end if;

  v_name := case when v_idea.ric_number is not null
    then 'RIC nº ' || v_idea.ric_number || ': ' || v_idea.title
    else 'RIC: ' || v_idea.title end;

  insert into public.projects (
    name, description, subsystem_id, prototype_id, status,
    owner_id, starts_at, ends_at)
  values (
    v_name,
    coalesce(v_idea.objective, v_idea.description),
    v_idea.subsystem_id,
    p_prototype_id,
    'Planejado',
    v_idea.adopter_id,
    null,
    case when v_idea.implementation_date is not null
      then (v_idea.implementation_date::timestamp + interval '12 hours')
        at time zone 'America/Bahia'
      else null end)
  returning id into v_project_id;

  for v_step in
    select btrim(regexp_replace(line, '^\s*(?:[-*•]|\d+\s*[.)-])\s*', ''))
      from regexp_split_to_table(
        coalesce(v_idea.action_steps, ''), E'\r?\n') as line
     where btrim(line) <> ''
  loop
    insert into public.tasks (
      title, project_id, subsystem_id, status, priority,
      assignee_ids, due_at, starts_at, is_milestone,
      depends_on_ids, created_by)
    values (
      left(v_step, 280), v_project_id, v_idea.subsystem_id,
      'backlog', 'media', '{}', null, null, false,
      case when coalesce(p_chain, true) and v_previous_id is not null
        then array[v_previous_id] else '{}'::uuid[] end,
      auth.uid())
    returning id into v_task_id;
    v_previous_id := v_task_id;
    v_count := v_count + 1;
  end loop;

  update public.ideas set project_id = v_project_id
   where id = v_idea.id;

  insert into public.idea_events (idea_id, actor_id, event_type, detail)
  values (v_idea.id, auth.uid(), 'projeto',
    'Projeto de execucao criado com ' || v_count
    || ' tarefas rascunho dos passos do template, sem prazo nem responsavel inventados.');

  insert into public.notifications (user_id, title, body, href)
  select distinct u, 'Projeto do RIC criado',
    v_name || ' entrou em Projetos com ' || v_count || ' tarefas rascunho.',
    '/projetos/' || v_project_id
    from unnest(array[v_idea.author_id, v_idea.adopter_id]) as u
   where u is not null and u is distinct from auth.uid();

  return v_project_id;
end;
$$;

revoke execute on function public.create_project_from_idea(uuid, uuid, boolean)
  from public, anon;
grant execute on function public.create_project_from_idea(uuid, uuid, boolean)
  to authenticated;

comment on function public.create_project_from_idea(uuid, uuid, boolean) is
  'Cria o projeto de execucao da ideia aprovada (0060, C1), com '
  'confirmacao humana, passos virando tarefas rascunho sem prazo nem '
  'responsavel inventados e vinculo unico na ideia.';

-- Rollback: dropar a RPC e a coluna apaga so o vinculo; projeto e
-- tarefas criados continuam existindo como registros comuns.
