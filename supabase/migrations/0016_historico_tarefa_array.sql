-- Calangoverso — 0016: corrige log_task_history (homologação 2026-12-24).
-- text[] || 'texto' era interpretado como literal de array e quebrava
-- qualquer edição de tarefa ("malformed array literal"). array_append resolve.
create or replace function public.log_task_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_changed text[] := '{}';
begin
  if tg_op = 'INSERT' then
    insert into public.task_history (task_id, actor_id, event_type, detail)
    values (new.id, auth.uid(), 'criada', 'Tarefa criada.');
    return new;
  end if;

  if old.status is distinct from new.status then
    insert into public.task_history (task_id, actor_id, event_type, detail)
    values (
      new.id, auth.uid(),
      case
        when new.status = 'concluido' then 'concluida'
        when old.status = 'concluido' then 'reaberta'
        else 'status'
      end,
      'Status: ' || old.status || ' → ' || new.status || '.'
    );
  end if;

  if old.title is distinct from new.title then v_changed := array_append(v_changed, 'título'); end if;
  if old.description is distinct from new.description then v_changed := array_append(v_changed, 'descrição'); end if;
  if old.priority is distinct from new.priority then v_changed := array_append(v_changed, 'prioridade'); end if;
  if old.due_at is distinct from new.due_at then v_changed := array_append(v_changed, 'prazo'); end if;
  if old.starts_at is distinct from new.starts_at then v_changed := array_append(v_changed, 'início'); end if;
  if old.project_id is distinct from new.project_id then v_changed := array_append(v_changed, 'projeto'); end if;
  if old.subsystem_id is distinct from new.subsystem_id then v_changed := array_append(v_changed, 'subsistema'); end if;
  if old.assignee_ids is distinct from new.assignee_ids then v_changed := array_append(v_changed, 'responsáveis'); end if;
  if old.depends_on_ids is distinct from new.depends_on_ids then v_changed := array_append(v_changed, 'dependências'); end if;
  if old.is_milestone is distinct from new.is_milestone then v_changed := array_append(v_changed, 'marco'); end if;

  if array_length(v_changed, 1) is not null then
    insert into public.task_history (task_id, actor_id, event_type, detail)
    values (new.id, auth.uid(), 'editada',
            'Editou: ' || array_to_string(v_changed, ', ') || '.');
  end if;
  return new;
end;
$$;
