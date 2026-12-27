-- Calangoverso: 0064, compras com data e automacoes enxutas (C5 dos
-- cronogramas micro e macro, aprovada por Marcelo em 2026-12-27).
--
-- Data de necessidade e previsao de entrega na compra: entrega
-- depois da necessidade ou do marco ligado aparece como risco
-- declarado e avisa solicitante e dono do projeto. Dependencia
-- liberada avisa quem esperava. Marco aberto vencendo em sete dias
-- ou vencido avisa o dono do projeto ao ser cadastrado ou remarcado.
-- Automacao nao le lembrete de ninguem e nao remarca prazo sozinha:
-- mostra o impacto, quem decide e a pessoa.
--
-- Limite declarado: aviso por passagem do tempo (prazo que entra na
-- janela sem nenhuma escrita) pede rotina agendada e nao entra aqui;
-- os avisos nascem de escrita no registro, na hora.
--
-- Aditiva e idempotente. Sem permissao nova: a matriz segue 63 x 7.
-- Ordem: depois da 0063, antes de subir o codigo. E a ultima das
-- cinco: rodadas as 0060 a 0064 nesta ordem, o codigo pode subir.

alter table public.purchase_requests
  add column if not exists needed_by date,
  add column if not exists expected_delivery_at date;

create index if not exists purchase_requests_needed_by_idx
  on public.purchase_requests (needed_by)
  where needed_by is not null;

comment on column public.purchase_requests.needed_by is
  'Data de necessidade do material (0064, C5). Sem data, a compra '
  'fica fora do cronograma, declarada como buraco.';
comment on column public.purchase_requests.expected_delivery_at is
  'Previsao de entrega (0064, C5). Depois da necessidade ou do '
  'marco ligado, vira risco declarado, nunca remarcacao automatica.';

-- ---------------------------------------------------------------------
-- Dependencia liberada: tarefa concluida avisa responsaveis de quem
-- esperava so por ela e agora esta liberado.
-- ---------------------------------------------------------------------
create or replace function public.notify_dependency_released()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'concluido'
     and (tg_op = 'INSERT' or old.status is distinct from 'concluido') then
    insert into public.notifications (user_id, title, body, href)
    select distinct u, 'Dependência liberada',
      '"' || dependent.title || '" não espera mais "' || new.title || '".',
      '/projetos?tarefa=' || dependent.id
      from public.tasks dependent
      cross join lateral unnest(dependent.assignee_ids) as u
     where dependent.status <> 'concluido'
       and new.id = any (dependent.depends_on_ids)
       and not exists (
         select 1 from public.tasks dep
          where dep.id = any (dependent.depends_on_ids)
            and dep.status <> 'concluido')
       and u is distinct from auth.uid();
  end if;
  return new;
end;
$$;

revoke execute on function public.notify_dependency_released()
  from public, anon, authenticated;

drop trigger if exists notify_dependency_released on public.tasks;
create trigger notify_dependency_released
  after insert or update of status on public.tasks
  for each row execute function public.notify_dependency_released();

-- ---------------------------------------------------------------------
-- Marco em risco: marco aberto vencido ou vencendo em sete dias
-- avisa o dono do projeto ao nascer ou ser remarcado.
-- ---------------------------------------------------------------------
create or replace function public.notify_milestone_risk()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_owner uuid;
  v_today date := (now() at time zone 'America/Bahia')::date;
begin
  if new.is_milestone and new.status <> 'concluido'
     and new.due_at is not null
     and (new.due_at at time zone 'America/Bahia')::date
       <= v_today + 7
     and (tg_op = 'INSERT'
       or old.due_at is distinct from new.due_at
       or old.is_milestone is distinct from new.is_milestone
       or old.status is distinct from new.status) then
    select owner_id into v_owner from public.projects
     where id = new.project_id;
    if v_owner is not null and v_owner is distinct from auth.uid() then
      insert into public.notifications (user_id, title, body, href)
      values (v_owner, 'Marco em risco',
        '"' || new.title || '" vence em '
        || to_char((new.due_at at time zone 'America/Bahia')::date,
             'DD/MM/YYYY')
        || '. Confira o cronograma do projeto.',
        '/projetos?visao=macro');
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.notify_milestone_risk()
  from public, anon, authenticated;

drop trigger if exists notify_milestone_risk on public.tasks;
create trigger notify_milestone_risk
  after insert or update of due_at, is_milestone, status on public.tasks
  for each row execute function public.notify_milestone_risk();

-- ---------------------------------------------------------------------
-- Compra que chega depois da necessidade ou do prazo ligado avisa
-- solicitante e dono do projeto. Risco declarado, sem remarcacao.
-- ---------------------------------------------------------------------
create or replace function public.notify_purchase_schedule_risk()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_reference date;
  v_owner uuid;
begin
  if new.status in ('recebida', 'rejeitada', 'cancelada')
     or new.expected_delivery_at is null then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and old.expected_delivery_at is not distinct from new.expected_delivery_at
     and old.needed_by is not distinct from new.needed_by
     and old.task_id is not distinct from new.task_id
     and old.project_id is not distinct from new.project_id then
    return new;
  end if;
  select least(
    new.needed_by,
    (select (t.due_at at time zone 'America/Bahia')::date
       from public.tasks t where t.id = new.task_id),
    (select (p.ends_at at time zone 'America/Bahia')::date
       from public.projects p where p.id = new.project_id))
    into v_reference;
  if v_reference is not null
     and new.expected_delivery_at > v_reference then
    select owner_id into v_owner from public.projects
     where id = new.project_id;
    insert into public.notifications (user_id, title, body, href)
    select distinct u, 'Compra chega depois do necessário',
      '"' || new.title || '" tem entrega prevista para '
      || to_char(new.expected_delivery_at, 'DD/MM/YYYY')
      || ', depois de ' || to_char(v_reference, 'DD/MM/YYYY') || '.',
      '/financeiro?aba=compras'
      from unnest(array[new.requested_by, v_owner]) as u
     where u is not null and u is distinct from auth.uid();
  end if;
  return new;
end;
$$;

revoke execute on function public.notify_purchase_schedule_risk()
  from public, anon, authenticated;

drop trigger if exists notify_purchase_schedule_risk
  on public.purchase_requests;
create trigger notify_purchase_schedule_risk
  after insert or update of expected_delivery_at, needed_by,
    task_id, project_id, status
  on public.purchase_requests
  for each row execute function public.notify_purchase_schedule_risk();

-- Rollback: dropar gatilhos e colunas apaga datas e avisos novos;
-- compras e tarefas continuam existindo.
