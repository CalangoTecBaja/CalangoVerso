-- Calangoverso: 0036, gatilhos da cerca de escopo H3 por tabela.
-- Aplicar depois da 0035 (base: configuração, avisos, função de
-- escopo e políticas de núcleo).
--
-- Enforcement: gatilho BEFORE INSERT/UPDATE/DELETE em cada tabela
-- cercada, chamando scope_actor_in_scope (0035). Gatilho, e não só
-- RLS, porque em modo aviso a escrita fora do escopo precisa ser
-- PERMITIDA e REGISTRADA na mesma transação: política de RLS só sabe
-- permitir ou negar, não grava aviso. Em modo trava o mesmo gatilho
-- recusa com mensagem em português, sem nome de tabela.
--
-- RPCs operacionais (op_*, inventory_move, delete_inventory_item,
-- delete_task, set_current_cad_model e as do CalangoGPT que escrevem
-- com a sessão da pessoa) passam pelos mesmos gatilhos: a ação
-- principal é cercada com o escopo de quem chamou, e o efeito
-- colateral do sistema não gera aviso duplicado (lançamento ligado à
-- compra aprovada, saldo de estoque movimentado, status da
-- necessidade refrescado pelo fluxo).
--
-- Áreas cercadas: projeto, tarefa (com checklist, link e
-- dependência), compra (pedido, cotação, fornecedor, necessidade de
-- material), financeiro (lançamento e orçamento), estoque (cadastro,
-- ajuste e exclusão de item), oficina (ferramenta com subsistema),
-- engenharia (documento, versão, mudança, CAD, BOM), qualidade
-- (requisito, validação, não conformidade), membros (ficha
-- institucional e dado pessoal/sensível, sem afrouxar o que já era
-- fechado), patrocínio, comunicado, calendário (evento e reunião),
-- conhecimento e seletivo. Fora da cerca, com motivo, em
-- docs/CERCA-H3.md.
--
-- Exceções sem aviso: dependência entre subsistemas, tarefa atribuída
-- à pessoa, compra ligada à tarefa/projeto do subsistema dela ou à
-- tarefa atribuída (aprovar continua cercado), não conformidade
-- crítica (emergência detectável), próprio registro ao editar/excluir
-- e movimentação de estoque (retirada, devolução, entrada: só o saldo
-- muda). Orientador publica comunicado e calendário.

create or replace function public.scope_fence_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_area text := tg_argv[0];
  v_actor uuid := auth.uid();
  v_row jsonb;
  v_old jsonb;
  v_action text;
  v_record_id text;
  v_label text;
  v_subsystem_id uuid;
  v_old_subsystem_id uuid;
  v_nucleo_id uuid;
  v_owner_id uuid;
  v_assignees uuid[];
  v_linked_subsystem_id uuid;
  v_target_subs uuid[];
  v_in_scope boolean;
  v_mode text;
  v_subsystem_name text;
  v_area_label text;
begin
  -- Sessão nula é caminho de sistema (SQL direto, service role,
  -- migration, seed): a cerca vale para pessoa autenticada.
  if v_actor is null then
    return coalesce(new, old);
  end if;

  v_row := to_jsonb(coalesce(new, old));
  v_old := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  v_action := case tg_op
    when 'INSERT' then 'criar'
    when 'DELETE' then 'excluir'
    else 'editar'
  end;
  v_record_id := v_row ->> 'id';
  v_label := coalesce(
    v_row ->> 'title', v_row ->> 'name', v_row ->> 'full_name',
    v_row ->> 'code', v_row ->> 'description');

  -- Exceções de efeito colateral e de emergência, antes do escopo.
  if tg_table_name = 'inventory_items' and tg_op = 'UPDATE'
     and (v_row - 'quantity' - 'updated_at')
         = (v_old - 'quantity' - 'updated_at') then
    -- Retirada, devolução e entrada mudam só o saldo: livres entre
    -- subsistemas. Cadastro, ajuste e exclusão seguem a cerca.
    return new;
  end if;
  if tg_table_name = 'tasks' and tg_op = 'UPDATE'
     and (v_row - 'depends_on_ids' - 'updated_at')
         = (v_old - 'depends_on_ids' - 'updated_at') then
    -- Sincronização de dependências pelo sistema.
    return new;
  end if;
  if tg_table_name = 'material_needs' and tg_op = 'UPDATE'
     and coalesce(current_setting('app.op_rpc', true), '') = 'on'
     and (v_row - 'status' - 'updated_at')
         = (v_old - 'status' - 'updated_at') then
    -- Status da necessidade refrescado pelo fluxo operacional.
    return new;
  end if;
  if tg_table_name = 'financial_transactions'
     and (v_row ->> 'purchase_request_id') is not null
     and coalesce(current_setting('app.op_rpc', true), '') = 'on' then
    -- Lançamento nascido da aprovação da compra: compra ligada ao
    -- fluxo operacional. A decisão da compra em si é cercada.
    return coalesce(new, old);
  end if;
  if tg_table_name = 'cad_models' and tg_op = 'UPDATE'
     and (v_row ->> 'is_current') = 'false'
     and (v_row - 'is_current' - 'updated_at')
         = (v_old - 'is_current' - 'updated_at') then
    -- Desativar o modelo anterior ao trocar o atual: a ativação do
    -- novo é a ação cercada, sem aviso duplicado.
    return new;
  end if;
  if tg_table_name = 'nonconformities' and tg_op <> 'DELETE'
     and (v_row ->> 'severity') = 'critica' then
    -- Emergência detectável: não conformidade crítica se registra
    -- primeiro e se confere depois.
    return new;
  end if;

  -- Subsistema, núcleo, dono e vínculos do registro.
  v_subsystem_id := nullif(v_row ->> 'subsystem_id', '')::uuid;
  v_nucleo_id := nullif(v_row ->> 'nucleo_id', '')::uuid;
  v_owner_id := coalesce(
    nullif(v_row ->> 'owner_id', '')::uuid,
    nullif(v_row ->> 'author_id', '')::uuid,
    nullif(v_row ->> 'requested_by', '')::uuid,
    nullif(v_row ->> 'member_id', '')::uuid,
    nullif(v_row ->> 'uploaded_by', '')::uuid,
    nullif(v_row ->> 'responsible_id', '')::uuid,
    nullif(v_row ->> 'created_by', '')::uuid);

  if tg_table_name = 'tasks' then
    select coalesce(array_agg(x::uuid), '{}')
      into v_assignees
      from jsonb_array_elements_text(
        coalesce(v_row -> 'assignee_ids', '[]'::jsonb)) as x;
    if tg_op = 'UPDATE' then
      select coalesce(array_agg(distinct x::uuid), '{}')
        into v_assignees
        from (
          select jsonb_array_elements_text(
            coalesce(v_row -> 'assignee_ids', '[]'::jsonb)) as x
          union
          select jsonb_array_elements_text(
            coalesce(v_old -> 'assignee_ids', '[]'::jsonb))
        ) s;
    end if;
  elsif tg_table_name in ('task_checklist_items', 'task_links') then
    select t.subsystem_id, t.nucleo_id, t.assignee_ids
      into v_subsystem_id, v_nucleo_id, v_assignees
      from public.tasks t
     where t.id = nullif(v_row ->> 'task_id', '')::uuid;
  elsif tg_table_name = 'task_dependencies' then
    declare
      v_pred_sub uuid;
      v_succ_sub uuid;
    begin
      select subsystem_id into v_pred_sub from public.tasks
       where id = nullif(v_row ->> 'predecessor_id', '')::uuid;
      select subsystem_id into v_succ_sub from public.tasks
       where id = nullif(v_row ->> 'successor_id', '')::uuid;
      if v_pred_sub is not null and v_succ_sub is not null
         and v_pred_sub <> v_succ_sub then
        -- Dependência entre subsistemas é integração, sem aviso.
        return coalesce(new, old);
      end if;
      v_subsystem_id := coalesce(v_pred_sub, v_succ_sub);
    end;
  elsif tg_table_name = 'document_versions' then
    select d.subsystem_id into v_subsystem_id
      from public.documents d
     where d.id = nullif(v_row ->> 'document_id', '')::uuid;
  elsif tg_table_name = 'quotations' then
    select pr.subsystem_id into v_subsystem_id
      from public.purchase_requests pr
     where pr.id = nullif(v_row ->> 'purchase_request_id', '')::uuid;
  elsif tg_table_name = 'purchase_requests' then
    if tg_op = 'UPDATE'
       and (v_row ->> 'status') in ('aprovada', 'rejeitada')
       and (v_old ->> 'status') is distinct from (v_row ->> 'status')
    then
      v_action := 'aprovar';
    end if;
    select t.subsystem_id, t.assignee_ids
      into v_linked_subsystem_id, v_assignees
      from public.tasks t
     where t.id = nullif(v_row ->> 'task_id', '')::uuid;
    if v_linked_subsystem_id is null then
      select pr.subsystem_id into v_linked_subsystem_id
        from public.projects pr
       where pr.id = nullif(v_row ->> 'project_id', '')::uuid;
    end if;
    if v_linked_subsystem_id is null
       and (v_row ->> 'material_need_id') is not null then
      select t.subsystem_id, t.assignee_ids
        into v_linked_subsystem_id, v_assignees
        from public.material_needs mn
        join public.tasks t on t.id = mn.task_id
       where mn.id = nullif(v_row ->> 'material_need_id', '')::uuid;
    end if;
  elsif tg_table_name = 'material_needs' then
    select t.subsystem_id, t.assignee_ids
      into v_linked_subsystem_id, v_assignees
      from public.tasks t
     where t.id = nullif(v_row ->> 'task_id', '')::uuid;
    v_subsystem_id := coalesce(v_subsystem_id, v_linked_subsystem_id);
  elsif tg_table_name = 'candidates' then
    select s.id into v_subsystem_id
      from public.subsystems s
     where lower(s.name) = lower(coalesce(v_row ->> 'subsystem_interest', ''))
        or s.slug = (v_row ->> 'subsystem_interest')
     limit 1;
  elsif tg_table_name = 'cad_component_links'
        and v_subsystem_id is null then
    select s.id into v_subsystem_id
      from public.subsystems s
     where s.slug = (v_row ->> 'subsystem_slug')
     limit 1;
  elsif tg_table_name = 'profiles' then
    v_owner_id := nullif(v_row ->> 'id', '')::uuid;
    v_target_subs := public.actor_subsystem_ids(v_owner_id);
    v_subsystem_id := nullif(v_row ->> 'primary_subsystem_id', '')::uuid;
  elsif tg_table_name in (
      'member_personal_data', 'member_health_data',
      'member_emergency_contacts') then
    v_target_subs := public.actor_subsystem_ids(v_owner_id);
    select p.primary_subsystem_id into v_subsystem_id
      from public.profiles p where p.id = v_owner_id;
  end if;

  v_in_scope := public.scope_actor_in_scope(
    v_area, v_action, v_subsystem_id, v_nucleo_id, v_owner_id,
    v_assignees, v_linked_subsystem_id, v_target_subs);

  -- Mover o registro para outro subsistema confere os dois lados:
  -- tirar do subsistema alheio também é escrita fora do escopo.
  if v_in_scope and tg_op = 'UPDATE' then
    v_old_subsystem_id := nullif(v_old ->> 'subsystem_id', '')::uuid;
    if v_old_subsystem_id is not null
       and v_old_subsystem_id is distinct from v_subsystem_id
       and not public.scope_actor_in_scope(
         v_area, v_action, v_old_subsystem_id, v_nucleo_id, v_owner_id,
         v_assignees, v_linked_subsystem_id, v_target_subs) then
      v_in_scope := false;
      v_subsystem_id := v_old_subsystem_id;
    end if;
  end if;

  if v_in_scope then
    return coalesce(new, old);
  end if;

  v_mode := public.scope_fence_mode();
  if v_mode = 'trava' then
    select name into v_subsystem_name
      from public.subsystems where id = v_subsystem_id;
    v_area_label := case v_area
      when 'projeto' then 'projeto'
      when 'tarefa' then 'tarefa'
      when 'compra' then 'compra'
      when 'financeiro' then 'financeiro'
      when 'estoque' then 'estoque'
      when 'oficina' then 'oficina'
      when 'engenharia' then 'engenharia'
      when 'qualidade' then 'qualidade'
      when 'membros' then 'membros'
      when 'patrocinio' then 'patrocínio'
      when 'comunicado' then 'comunicado'
      when 'calendario' then 'calendário'
      when 'conhecimento' then 'conhecimento'
      when 'seletivo' then 'processo seletivo'
      else 'registro'
    end;
    raise exception
      'Ação recusada pela cerca de escopo: este registro de % %fora do seu escopo. Peça a quem é do subsistema ou à Capitania.',
      v_area_label,
      case when v_subsystem_name is not null
        then 'é do subsistema ' || v_subsystem_name || ', '
        else 'está ' end;
  end if;

  insert into public.scope_fence_warnings (
    actor_id, area, action, table_name, record_id, record_label,
    subsystem_id, nucleo_id, actor_subsystem_ids, actor_nucleo_ids,
    mode)
  values (
    v_actor, v_area, v_action, tg_table_name, v_record_id,
    left(v_label, 200), v_subsystem_id, v_nucleo_id,
    public.actor_subsystem_ids(v_actor),
    public.actor_nucleo_ids(v_actor), 'aviso');

  return coalesce(new, old);
end;
$$;

revoke execute on function public.scope_fence_trigger()
  from public, anon, authenticated;

comment on function public.scope_fence_trigger() is
  'Gatilho da cerca de escopo H3 (0036): modo aviso registra em '
  'scope_fence_warnings, modo trava recusa em português.';

-- Gatilhos por tabela cercada (área no argumento).
drop trigger if exists scope_fence_projects on public.projects;
create trigger scope_fence_projects
  before insert or update or delete on public.projects
  for each row execute function public.scope_fence_trigger('projeto');
drop trigger if exists scope_fence_tasks on public.tasks;
create trigger scope_fence_tasks
  before insert or update or delete on public.tasks
  for each row execute function public.scope_fence_trigger('tarefa');
drop trigger if exists scope_fence_task_checklist_items on public.task_checklist_items;
create trigger scope_fence_task_checklist_items
  before insert or update or delete on public.task_checklist_items
  for each row execute function public.scope_fence_trigger('tarefa');
drop trigger if exists scope_fence_task_links on public.task_links;
create trigger scope_fence_task_links
  before insert or update or delete on public.task_links
  for each row execute function public.scope_fence_trigger('tarefa');
drop trigger if exists scope_fence_task_dependencies on public.task_dependencies;
create trigger scope_fence_task_dependencies
  before insert or update or delete on public.task_dependencies
  for each row execute function public.scope_fence_trigger('tarefa');
drop trigger if exists scope_fence_purchase_requests on public.purchase_requests;
create trigger scope_fence_purchase_requests
  before insert or update or delete on public.purchase_requests
  for each row execute function public.scope_fence_trigger('compra');
drop trigger if exists scope_fence_quotations on public.quotations;
create trigger scope_fence_quotations
  before insert or update or delete on public.quotations
  for each row execute function public.scope_fence_trigger('compra');
drop trigger if exists scope_fence_suppliers on public.suppliers;
create trigger scope_fence_suppliers
  before insert or update or delete on public.suppliers
  for each row execute function public.scope_fence_trigger('compra');
drop trigger if exists scope_fence_material_needs on public.material_needs;
create trigger scope_fence_material_needs
  before insert or update or delete on public.material_needs
  for each row execute function public.scope_fence_trigger('compra');
drop trigger if exists scope_fence_financial_transactions on public.financial_transactions;
create trigger scope_fence_financial_transactions
  before insert or update or delete on public.financial_transactions
  for each row execute function public.scope_fence_trigger('financeiro');
drop trigger if exists scope_fence_budgets on public.budgets;
create trigger scope_fence_budgets
  before insert or update or delete on public.budgets
  for each row execute function public.scope_fence_trigger('financeiro');
drop trigger if exists scope_fence_inventory_items on public.inventory_items;
create trigger scope_fence_inventory_items
  before insert or update or delete on public.inventory_items
  for each row execute function public.scope_fence_trigger('estoque');
drop trigger if exists scope_fence_tools on public.tools;
create trigger scope_fence_tools
  before insert or update or delete on public.tools
  for each row execute function public.scope_fence_trigger('oficina');
drop trigger if exists scope_fence_bom_items on public.bom_items;
create trigger scope_fence_bom_items
  before insert or update or delete on public.bom_items
  for each row execute function public.scope_fence_trigger('engenharia');
drop trigger if exists scope_fence_documents on public.documents;
create trigger scope_fence_documents
  before insert or update or delete on public.documents
  for each row execute function public.scope_fence_trigger('engenharia');
drop trigger if exists scope_fence_document_versions on public.document_versions;
create trigger scope_fence_document_versions
  before insert or update or delete on public.document_versions
  for each row execute function public.scope_fence_trigger('engenharia');
drop trigger if exists scope_fence_engineering_changes on public.engineering_changes;
create trigger scope_fence_engineering_changes
  before insert or update or delete on public.engineering_changes
  for each row execute function public.scope_fence_trigger('engenharia');
drop trigger if exists scope_fence_cad_models on public.cad_models;
create trigger scope_fence_cad_models
  before insert or update or delete on public.cad_models
  for each row execute function public.scope_fence_trigger('engenharia');
drop trigger if exists scope_fence_cad_component_links on public.cad_component_links;
create trigger scope_fence_cad_component_links
  before insert or update or delete on public.cad_component_links
  for each row execute function public.scope_fence_trigger('engenharia');
drop trigger if exists scope_fence_requirements on public.requirements;
create trigger scope_fence_requirements
  before insert or update or delete on public.requirements
  for each row execute function public.scope_fence_trigger('qualidade');
drop trigger if exists scope_fence_validation_records on public.validation_records;
create trigger scope_fence_validation_records
  before insert or update or delete on public.validation_records
  for each row execute function public.scope_fence_trigger('qualidade');
drop trigger if exists scope_fence_nonconformities on public.nonconformities;
create trigger scope_fence_nonconformities
  before insert or update or delete on public.nonconformities
  for each row execute function public.scope_fence_trigger('qualidade');
drop trigger if exists scope_fence_profiles on public.profiles;
create trigger scope_fence_profiles
  before insert or update or delete on public.profiles
  for each row execute function public.scope_fence_trigger('membros');
drop trigger if exists scope_fence_member_personal_data on public.member_personal_data;
create trigger scope_fence_member_personal_data
  before insert or update or delete on public.member_personal_data
  for each row execute function public.scope_fence_trigger('membros');
drop trigger if exists scope_fence_member_health_data on public.member_health_data;
create trigger scope_fence_member_health_data
  before insert or update or delete on public.member_health_data
  for each row execute function public.scope_fence_trigger('membros');
drop trigger if exists scope_fence_member_emergency_contacts on public.member_emergency_contacts;
create trigger scope_fence_member_emergency_contacts
  before insert or update or delete on public.member_emergency_contacts
  for each row execute function public.scope_fence_trigger('membros');
drop trigger if exists scope_fence_sponsors on public.sponsors;
create trigger scope_fence_sponsors
  before insert or update or delete on public.sponsors
  for each row execute function public.scope_fence_trigger('patrocinio');
drop trigger if exists scope_fence_sponsorship_interactions on public.sponsorship_interactions;
create trigger scope_fence_sponsorship_interactions
  before insert or update or delete on public.sponsorship_interactions
  for each row execute function public.scope_fence_trigger('patrocinio');
drop trigger if exists scope_fence_announcements on public.announcements;
create trigger scope_fence_announcements
  before insert or update or delete on public.announcements
  for each row execute function public.scope_fence_trigger('comunicado');
drop trigger if exists scope_fence_events on public.events;
create trigger scope_fence_events
  before insert or update or delete on public.events
  for each row execute function public.scope_fence_trigger('calendario');
drop trigger if exists scope_fence_meetings on public.meetings;
create trigger scope_fence_meetings
  before insert or update or delete on public.meetings
  for each row execute function public.scope_fence_trigger('calendario');
drop trigger if exists scope_fence_knowledge_articles on public.knowledge_articles;
create trigger scope_fence_knowledge_articles
  before insert or update or delete on public.knowledge_articles
  for each row execute function public.scope_fence_trigger('conhecimento');
drop trigger if exists scope_fence_candidates on public.candidates;
create trigger scope_fence_candidates
  before insert or update or delete on public.candidates
  for each row execute function public.scope_fence_trigger('seletivo');
drop trigger if exists scope_fence_recruitment_processes on public.recruitment_processes;
create trigger scope_fence_recruitment_processes
  before insert or update or delete on public.recruitment_processes
  for each row execute function public.scope_fence_trigger('seletivo');
