-- Calangoverso: 0035, cerca de escrita por subsistema e núcleo (H3).
-- Base da cerca: configuração de modo, tabela de avisos, função de
-- escopo reutilizável e escrita dos núcleos de Gestão nas áreas deles.
-- Os gatilhos por tabela vêm na 0036. Aplicar depois da 0034.
--
-- Desenho aprovado (proposta de hierarquia, seção 3 item 6): a cerca
-- entra primeiro em MODO AVISO. Escrita fora do escopo é permitida e
-- registrada em scope_fence_warnings (quem, quando, área, ação,
-- registro, subsistema do registro, subsistemas e núcleos da pessoa).
-- A chave scope_fence_settings.mode troca para 'trava' (recusa) sem
-- nova migration; só Capitania com o selo técnico troca, auditado.
--
-- Leitura não ganha cerca nova: segue a matriz vigente (financeiro e
-- dado sensível continuam fechados como já estavam; a cerca não abre
-- leitura nem afrouxa permissão de cargo). A cerca só decide escrita
-- de quem já passou pela permissão do cargo na RLS.
--
-- Escopo de escrita:
--   Capitania e Vice-capitania: equipe toda.
--   Gerente e Líder: próprio subsistema.
--   Membro: próprio subsistema e próprias tarefas.
--   Orientador e Trainee: sem escrita operacional (a matriz já nega;
--     a cerca não afrouxa). Orientador publica comunicado e calendário.
--   Gestão: Financeiro e Recursos Humanos fechados, Marketing aberto;
--     líder de núcleo escreve no núcleo, Gerente de Gestão em todos,
--     membro de Gestão nos núcleos dele.
-- Exceções sem aviso: dependência entre subsistemas, tarefa atribuída
-- à pessoa, compra ligada ao fluxo operacional, emergência detectável
-- (não conformidade crítica), próprio registro e retirada/devolução
-- de estoque. Detalhe por tabela na 0036 e em docs/CERCA-H3.md.
--
-- Contrato com a interface (lib/escopo.ts): scope_fence_settings
-- (linha única legível por pessoa autenticada), scope_fence_warnings
-- (leitura só Capitania e Vice-capitania, escrita só pelo banco) e
-- set_scope_fence_mode(p_mode).

-- ---------------------------------------------------------------------------
-- 1. Colunas de núcleo e de subsistema onde faltavam
-- ---------------------------------------------------------------------------
-- Projeto e tarefa de Gestão nascem ligados a um núcleo (opcional).
alter table public.projects
  add column if not exists nucleo_id uuid
    references public.gestao_nucleos (id) on delete set null;
alter table public.tasks
  add column if not exists nucleo_id uuid
    references public.gestao_nucleos (id) on delete set null;
-- Ferramenta pode pertencer a um subsistema; sem subsistema, a oficina
-- fica fora da cerca (cerca só onde há subsistema do item).
alter table public.tools
  add column if not exists subsystem_id uuid
    references public.subsystems (id) on delete set null;

create index if not exists projects_nucleo_idx
  on public.projects (nucleo_id) where nucleo_id is not null;
create index if not exists tasks_nucleo_idx
  on public.tasks (nucleo_id) where nucleo_id is not null;
create index if not exists tools_subsystem_idx
  on public.tools (subsystem_id) where subsystem_id is not null;

-- ---------------------------------------------------------------------------
-- 2. Configuração do modo (linha única, nasce em aviso)
-- ---------------------------------------------------------------------------
create table if not exists public.scope_fence_settings (
  id boolean primary key default true check (id),
  mode text not null default 'aviso' check (mode in ('aviso', 'trava')),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.scope_fence_settings (id, mode)
values (true, 'aviso')
on conflict (id) do nothing;

alter table public.scope_fence_settings enable row level security;

drop policy if exists scope_fence_settings_select
  on public.scope_fence_settings;
create policy scope_fence_settings_select on public.scope_fence_settings for select to authenticated
  using (auth.uid() is not null);
-- Sem policy de escrita: o modo só muda pela RPC auditada abaixo.

revoke all on public.scope_fence_settings from public, anon;
revoke insert, update, delete on public.scope_fence_settings
  from authenticated;
grant select on public.scope_fence_settings to authenticated;

comment on table public.scope_fence_settings is
  'Modo da cerca de escopo H3 (0035): aviso registra, trava recusa. '
  'Linha única; troca só por set_scope_fence_mode, auditada.';

-- ---------------------------------------------------------------------------
-- 3. Avisos de cerca (escrita fora do escopo em modo aviso)
-- ---------------------------------------------------------------------------
create table if not exists public.scope_fence_warnings (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  area text not null,
  action text not null
    check (action in ('criar', 'editar', 'excluir', 'aprovar')),
  table_name text not null,
  record_id text,
  record_label text,
  subsystem_id uuid references public.subsystems (id) on delete set null,
  nucleo_id uuid references public.gestao_nucleos (id) on delete set null,
  actor_subsystem_ids uuid[] not null default '{}',
  actor_nucleo_ids uuid[] not null default '{}',
  mode text not null default 'aviso' check (mode in ('aviso', 'trava')),
  created_at timestamptz not null default now()
);

create index if not exists scope_fence_warnings_created_idx
  on public.scope_fence_warnings (created_at desc);
create index if not exists scope_fence_warnings_actor_idx
  on public.scope_fence_warnings (actor_id, created_at desc);

alter table public.scope_fence_warnings enable row level security;

-- A policy de leitura dos avisos chama governance_actor_has_role:
-- quem consulta precisa de execute nela (ela só revela os cargos da
-- própria sessão). Sem o grant, a leitura dos avisos quebra com
-- permission denied mesmo para Capitania e Vice.
grant execute on function public.governance_actor_has_role(text[])
  to authenticated;

drop policy if exists scope_fence_warnings_select
  on public.scope_fence_warnings;
create policy scope_fence_warnings_select on public.scope_fence_warnings for select to authenticated
  using (public.governance_actor_has_role(
    array['capitania', 'vice-capitania']));
-- Sem policy de escrita: aviso nasce só do gatilho da cerca (0036),
-- na mesma transação da ação. Aviso não se edita nem se apaga pela API.

revoke all on public.scope_fence_warnings from public, anon;
revoke insert, update, delete on public.scope_fence_warnings
  from authenticated;
grant select on public.scope_fence_warnings to authenticated;

comment on table public.scope_fence_warnings is
  'Avisos da cerca de escopo H3 (0035): escrita fora do escopo em '
  'modo aviso. Leitura só Capitania e Vice-capitania.';

-- ---------------------------------------------------------------------------
-- 4. Helpers de escopo da pessoa da sessão
-- ---------------------------------------------------------------------------
create or replace function public.scope_fence_mode()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select mode from public.scope_fence_settings where id), 'aviso');
$$;

revoke execute on function public.scope_fence_mode() from public, anon;
grant execute on function public.scope_fence_mode() to authenticated;

-- Subsistemas da pessoa: vínculos + subsistema principal da ficha.
create or replace function public.actor_subsystem_ids(p_user uuid)
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(distinct sid), '{}'::uuid[])
  from (
    select sm.subsystem_id as sid
      from public.subsystem_members sm
     where sm.user_id = p_user
    union
    select p.primary_subsystem_id
      from public.profiles p
     where p.id = p_user and p.primary_subsystem_id is not null
  ) s;
$$;

revoke execute on function public.actor_subsystem_ids(uuid)
  from public, anon;
grant execute on function public.actor_subsystem_ids(uuid)
  to authenticated;

create or replace function public.actor_nucleo_ids(p_user uuid)
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(distinct nm.nucleo_id), '{}'::uuid[])
    from public.nucleo_members nm
   where nm.user_id = p_user;
$$;

revoke execute on function public.actor_nucleo_ids(uuid) from public, anon;
grant execute on function public.actor_nucleo_ids(uuid) to authenticated;

-- Gerente do subsistema Gestão comanda os seis núcleos.
create or replace function public.actor_is_gestao_gerente()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.governance_actor_has_role(array['gerente'])
    and exists (
      select 1
        from public.subsystems s
       where s.slug = 'gestao'
         and s.id = any (public.actor_subsystem_ids(auth.uid())));
$$;

revoke execute on function public.actor_is_gestao_gerente()
  from public, anon;
grant execute on function public.actor_is_gestao_gerente()
  to authenticated;

-- A pessoa da sessão escreve neste núcleo de Gestão? Vale vínculo de
-- membro ou de líder do núcleo; Gerente de Gestão vale para todos.
-- Trainee nunca escreve por núcleo, mesmo vinculado para treinar.
create or replace function public.actor_in_nucleo(p_slug text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select p.status = 'ativo'
      and not exists (
        select 1 from public.user_roles ur
        join public.roles r on r.id = ur.role_id
        where ur.user_id = p.id and r.slug = 'trainee')
      and (
        public.actor_is_gestao_gerente()
        or exists (
          select 1
            from public.nucleo_members nm
            join public.gestao_nucleos gn on gn.id = nm.nucleo_id
           where nm.user_id = p.id and gn.slug = p_slug
             and gn.is_active))
    from public.profiles p
    where p.id = auth.uid()
  ), false);
$$;

revoke execute on function public.actor_in_nucleo(text) from public, anon;
grant execute on function public.actor_in_nucleo(text) to authenticated;

comment on function public.actor_in_nucleo(text) is
  'Escrita por núcleo de Gestão (0035): vínculo no núcleo ou Gerente '
  'de Gestão; trainee nunca escreve por núcleo.';

-- Líder deste núcleo específico (registro ligado a núcleo).
create or replace function public.actor_leads_nucleo(p_nucleo_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_nucleo_id is not null
    and coalesce((
      select p.status = 'ativo'
        and not exists (
          select 1 from public.user_roles ur
          join public.roles r on r.id = ur.role_id
          where ur.user_id = p.id and r.slug = 'trainee')
        and (
          public.actor_is_gestao_gerente()
          or exists (
            select 1 from public.nucleo_members nm
             where nm.user_id = p.id
               and nm.nucleo_id = p_nucleo_id
               and nm.is_leader))
      from public.profiles p
      where p.id = auth.uid()
    ), false);
$$;

revoke execute on function public.actor_leads_nucleo(uuid)
  from public, anon;
grant execute on function public.actor_leads_nucleo(uuid)
  to authenticated;

-- Núcleo dono de cada área fechada de Gestão (null = área sem núcleo).
create or replace function public.scope_area_nucleo_slug(p_area text)
returns text
language sql
immutable
as $$
  select case p_area
    when 'financeiro' then 'financeiro-compras-logistica'
    when 'compra' then 'financeiro-compras-logistica'
    when 'patrocinio' then 'patrocinios-parcerias'
    when 'comunicado' then 'marketing-comunicacao-eventos'
    when 'calendario' then 'marketing-comunicacao-eventos'
    when 'membros' then 'recursos-humanos'
    when 'seletivo' then 'recursos-humanos'
    when 'qualidade' then 'qualidade-processos-gestao-conhecimento'
    when 'conhecimento' then 'qualidade-processos-gestao-conhecimento'
    else null
  end;
$$;

revoke execute on function public.scope_area_nucleo_slug(text)
  from public, anon;
grant execute on function public.scope_area_nucleo_slug(text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Função de escopo reutilizável (espelho de lib/escopo.ts)
-- ---------------------------------------------------------------------------
-- Decide se a escrita da sessão está dentro do escopo. Permissão de
-- cargo é outra camada (RLS/matriz): aqui só entra a cerca. Sessão
-- nula (SQL direto, service role, migration) não é cercada, como nos
-- demais caminhos de sistema; a cerca vale para pessoa autenticada.
create or replace function public.scope_actor_in_scope(
  p_area text,
  p_action text,
  p_subsystem_id uuid,
  p_nucleo_id uuid,
  p_owner_id uuid,
  p_assignee_ids uuid[],
  p_linked_subsystem_id uuid,
  p_target_subsystem_ids uuid[]
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_roles text[];
  v_own_subs uuid[];
  v_gestao_id uuid;
  v_area_nucleo text := public.scope_area_nucleo_slug(p_area);
  v_operational boolean;
begin
  if v_actor is null then
    return true;
  end if;

  select coalesce(array_agg(r.slug), '{}')
    into v_roles
    from public.profiles p
    join public.user_roles ur on ur.user_id = p.id
    join public.roles r on r.id = ur.role_id
   where p.id = v_actor and p.status = 'ativo';
  if v_roles is null or cardinality(v_roles) = 0 then
    return false;
  end if;

  -- Comando escreve na equipe toda, em qualquer área.
  if v_roles && array['capitania', 'vice-capitania'] then
    return true;
  end if;

  -- Próprio registro: editar ou excluir o que é seu não gera aviso.
  -- Criar registro novo em outro subsistema não vira próprio só
  -- porque a pessoa é a autora. Na área de membros, a própria ficha
  -- é exceção em qualquer ação.
  if p_owner_id is not null and p_owner_id = v_actor
     and (p_action <> 'criar' or p_area = 'membros') then
    return true;
  end if;

  v_operational := v_roles && array['gerente', 'lider_subsistema', 'membro'];

  -- Tarefa atribuída à pessoa, mesmo de outro subsistema: mover e
  -- concluir a própria tarefa é exceção. Criar tarefa nova em outro
  -- subsistema se atribuindo não é.
  if p_area = 'tarefa' and v_operational and p_action <> 'criar'
     and p_assignee_ids is not null and v_actor = any (p_assignee_ids) then
    return true;
  end if;

  -- Compra ligada: compra da tarefa ou do projeto do subsistema da
  -- pessoa, ou da tarefa atribuída a ela, acompanha o trabalho dela.
  -- Aprovar compra continua cercado pelo subsistema da compra.
  if p_area = 'compra' and v_operational and p_action <> 'aprovar' then
    v_own_subs := public.actor_subsystem_ids(v_actor);
    if (p_linked_subsystem_id is not null
          and p_linked_subsystem_id = any (v_own_subs))
       or (p_assignee_ids is not null
          and v_actor = any (p_assignee_ids)) then
      return true;
    end if;
  end if;

  -- Orientador publica comunicado e calendário, sem escrita
  -- operacional. Trainee aprende e não escreve nestas áreas.
  if 'orientador' = any (v_roles)
     and p_area in ('comunicado', 'calendario') then
    return true;
  end if;
  if not v_operational then
    return false;
  end if;

  v_own_subs := public.actor_subsystem_ids(v_actor);
  select id into v_gestao_id from public.subsystems where slug = 'gestao';

  -- Gerente de Gestão comanda os seis núcleos: área fechada de Gestão,
  -- registro do subsistema Gestão ou de qualquer núcleo estão no
  -- escopo dele. Registro operacional de outro subsistema, não.
  if public.actor_is_gestao_gerente()
     and (v_area_nucleo is not null
          or (v_gestao_id is not null and p_subsystem_id = v_gestao_id)
          or p_nucleo_id is not null) then
    return true;
  end if;

  -- Núcleo da área fechada: Financeiro lança e aprova, Recursos
  -- Humanos cuida de pessoas e seletivos, Patrocínios cuida de
  -- patrocínio, Marketing publica, Qualidade cuida de qualidade e
  -- conhecimento. A área é da equipe: vale também para registro
  -- ligado a outro subsistema (lançamento do caixa, ficha de membro
  -- de Freios pelo RH), porque quem cuida da área é o núcleo.
  -- Compra é a exceção parcial: núcleo Financeiro aprova e acompanha
  -- compra de qualquer subsistema; pedir compra continua sendo do
  -- subsistema que pede (criar fora do próprio subsistema avisa).
  if v_area_nucleo is not null
     and public.actor_in_nucleo(v_area_nucleo)
     and not (p_area = 'compra' and p_action = 'criar'
              and p_subsystem_id is not null
              and not (p_subsystem_id = any (v_own_subs))) then
    return true;
  end if;

  -- Marketing aberto: comunicado e calendário da equipe também são de
  -- qualquer pessoa de Gestão, não só do núcleo de Marketing.
  if p_area in ('comunicado', 'calendario')
     and v_gestao_id is not null
     and v_gestao_id = any (v_own_subs) then
    return true;
  end if;

  -- Planejamento organiza projeto e tarefa de integração: registro
  -- sem subsistema ou de Gestão. Excluir projeto de outro subsistema
  -- continua fora.
  if p_area in ('projeto', 'tarefa') and p_action <> 'excluir'
     and public.actor_in_nucleo(
       'planejamento-estrategico-gestao-projetos')
     and (p_subsystem_id is null
          or (v_gestao_id is not null and p_subsystem_id = v_gestao_id)) then
    return true;
  end if;

  -- Registro ligado a núcleo: quem é do núcleo escreve nele.
  if p_nucleo_id is not null
     and p_nucleo_id = any (public.actor_nucleo_ids(v_actor)) then
    return true;
  end if;

  -- Conhecimento é escrita da equipe para quem já escreve: artigo de
  -- outro subsistema continua aberto, como a proposta prevê.
  if p_area = 'conhecimento' then
    return true;
  end if;

  -- Oficina sem subsistema do item fica fora da cerca.
  if p_area = 'oficina' and p_subsystem_id is null then
    return true;
  end if;

  -- Próprio subsistema: Gerente, Líder e Membro no subsistema deles.
  -- Na área de membros, basta a pessoa alvo ser de um subsistema do
  -- ator (Gerente acompanha o time dele).
  if p_subsystem_id is not null and p_subsystem_id = any (v_own_subs) then
    return true;
  end if;
  if p_area = 'membros' and p_target_subsystem_ids is not null
     and p_target_subsystem_ids && v_own_subs then
    return true;
  end if;

  return false;
end;
$$;

revoke execute on function public.scope_actor_in_scope(
  text, text, uuid, uuid, uuid, uuid[], uuid, uuid[])
  from public, anon;
grant execute on function public.scope_actor_in_scope(
  text, text, uuid, uuid, uuid, uuid[], uuid, uuid[])
  to authenticated;

comment on function public.scope_actor_in_scope(
  text, text, uuid, uuid, uuid, uuid[], uuid, uuid[]) is
  'Cerca de escopo H3 (0035): a escrita da sessão está dentro do '
  'escopo? Espelho de lib/escopo.ts; permissão de cargo é a RLS.';

-- ---------------------------------------------------------------------------
-- 6. Troca de modo: só Capitania com o selo técnico, auditada
-- ---------------------------------------------------------------------------
create or replace function public.set_scope_fence_mode(p_mode text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_before text;
begin
  if v_actor is null then
    raise exception 'Sessão necessária para trocar o modo.';
  end if;
  if p_mode not in ('aviso', 'trava') then
    raise exception 'Modo inválido. Use aviso ou trava.';
  end if;
  if not public.governance_actor_has_role(array['capitania'])
     or not public.is_system_admin(v_actor) then
    raise exception
      'Só a Capitania com o selo técnico de Administrador troca o modo.';
  end if;

  select mode into v_before
    from public.scope_fence_settings where id for update;
  if v_before is null then
    insert into public.scope_fence_settings (id, mode, updated_by)
    values (true, p_mode, v_actor);
    v_before := 'aviso';
  else
    update public.scope_fence_settings
       set mode = p_mode, updated_by = v_actor, updated_at = now()
     where id;
  end if;

  insert into public.audit_logs
    (actor_id, table_name, record_id, action, details)
  values (
    v_actor, 'scope_fence_settings', 'mode', 'set_scope_fence_mode',
    jsonb_build_object('antes', v_before, 'depois', p_mode));

  return p_mode;
end;
$$;

revoke execute on function public.set_scope_fence_mode(text)
  from public, anon;
grant execute on function public.set_scope_fence_mode(text)
  to authenticated;

comment on function public.set_scope_fence_mode(text) is
  'Troca o modo da cerca H3 (0035): só Capitania com selo técnico, '
  'auditado. aviso registra, trava recusa.';

-- ---------------------------------------------------------------------------
-- 7. Escrita dos núcleos nas áreas deles (políticas adicionais)
-- ---------------------------------------------------------------------------
-- A matriz por cargo não expressa núcleo: sem estas políticas, membro
-- do núcleo Financeiro não lançaria financeiro e o de Patrocínios não
-- gerenciaria patrocínio. São políticas permissivas ADICIONAIS, só
-- para quem é do núcleo dono da área (ou Gerente de Gestão). Não
-- afrouxam sensível: saúde, emergência e documentos seguem a matriz.
-- A cerca (0036) continua registrando/recusando escrita fora do
-- escopo de quem escreve por cargo.

-- Financeiro fechado: núcleo Financeiro, Compras e Logística.
drop policy if exists financial_transactions_nucleo_select
  on public.financial_transactions;
create policy financial_transactions_nucleo_select on public.financial_transactions for select to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists financial_transactions_nucleo_insert
  on public.financial_transactions;
create policy financial_transactions_nucleo_insert on public.financial_transactions for insert to authenticated
  with check (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists financial_transactions_nucleo_update
  on public.financial_transactions;
create policy financial_transactions_nucleo_update on public.financial_transactions for update to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'))
  with check (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists financial_transactions_nucleo_delete
  on public.financial_transactions;
create policy financial_transactions_nucleo_delete on public.financial_transactions for delete to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'));

drop policy if exists budgets_nucleo_select on public.budgets;
create policy budgets_nucleo_select on public.budgets for select to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists budgets_nucleo_insert on public.budgets;
create policy budgets_nucleo_insert on public.budgets for insert to authenticated
  with check (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists budgets_nucleo_update on public.budgets;
create policy budgets_nucleo_update on public.budgets for update to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'))
  with check (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists budgets_nucleo_delete on public.budgets;
create policy budgets_nucleo_delete on public.budgets for delete to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'));

-- Compras: núcleo Financeiro vê e decide (aprovar/rejeitar pelo fluxo
-- ou pela escrita direta); excluir compra continua de quem aprova
-- por cargo.
drop policy if exists purchase_requests_nucleo_select
  on public.purchase_requests;
create policy purchase_requests_nucleo_select on public.purchase_requests for select to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists purchase_requests_nucleo_update
  on public.purchase_requests;
create policy purchase_requests_nucleo_update on public.purchase_requests for update to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'))
  with check (public.actor_in_nucleo('financeiro-compras-logistica'));

drop policy if exists suppliers_nucleo_select on public.suppliers;
create policy suppliers_nucleo_select on public.suppliers for select to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists suppliers_nucleo_insert on public.suppliers;
create policy suppliers_nucleo_insert on public.suppliers for insert to authenticated
  with check (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists suppliers_nucleo_update on public.suppliers;
create policy suppliers_nucleo_update on public.suppliers for update to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'))
  with check (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists suppliers_nucleo_delete on public.suppliers;
create policy suppliers_nucleo_delete on public.suppliers for delete to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'));

drop policy if exists quotations_nucleo_select on public.quotations;
create policy quotations_nucleo_select on public.quotations for select to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists quotations_nucleo_insert on public.quotations;
create policy quotations_nucleo_insert on public.quotations for insert to authenticated
  with check (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists quotations_nucleo_update on public.quotations;
create policy quotations_nucleo_update on public.quotations for update to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'))
  with check (public.actor_in_nucleo('financeiro-compras-logistica'));
drop policy if exists quotations_nucleo_delete on public.quotations;
create policy quotations_nucleo_delete on public.quotations for delete to authenticated
  using (public.actor_in_nucleo('financeiro-compras-logistica'));

-- Patrocínios: núcleo Patrocínios e Parcerias, sem lançar financeiro.
drop policy if exists sponsors_nucleo_select on public.sponsors;
create policy sponsors_nucleo_select on public.sponsors for select to authenticated
  using (public.actor_in_nucleo('patrocinios-parcerias'));
drop policy if exists sponsors_nucleo_insert on public.sponsors;
create policy sponsors_nucleo_insert on public.sponsors for insert to authenticated
  with check (public.actor_in_nucleo('patrocinios-parcerias'));
drop policy if exists sponsors_nucleo_update on public.sponsors;
create policy sponsors_nucleo_update on public.sponsors for update to authenticated
  using (public.actor_in_nucleo('patrocinios-parcerias'))
  with check (public.actor_in_nucleo('patrocinios-parcerias'));
drop policy if exists sponsors_nucleo_delete on public.sponsors;
create policy sponsors_nucleo_delete on public.sponsors for delete to authenticated
  using (public.actor_in_nucleo('patrocinios-parcerias'));

drop policy if exists sponsorship_interactions_nucleo_select
  on public.sponsorship_interactions;
create policy sponsorship_interactions_nucleo_select on public.sponsorship_interactions for select to authenticated
  using (public.actor_in_nucleo('patrocinios-parcerias'));
drop policy if exists sponsorship_interactions_nucleo_insert
  on public.sponsorship_interactions;
create policy sponsorship_interactions_nucleo_insert on public.sponsorship_interactions for insert to authenticated
  with check (public.actor_in_nucleo('patrocinios-parcerias'));
drop policy if exists sponsorship_interactions_nucleo_update
  on public.sponsorship_interactions;
create policy sponsorship_interactions_nucleo_update on public.sponsorship_interactions for update to authenticated
  using (public.actor_in_nucleo('patrocinios-parcerias'))
  with check (public.actor_in_nucleo('patrocinios-parcerias'));
drop policy if exists sponsorship_interactions_nucleo_delete
  on public.sponsorship_interactions;
create policy sponsorship_interactions_nucleo_delete on public.sponsorship_interactions for delete to authenticated
  using (public.actor_in_nucleo('patrocinios-parcerias'));

-- Marketing aberto: núcleo Marketing publica comunicado e calendário.
drop policy if exists announcements_nucleo_insert
  on public.announcements;
create policy announcements_nucleo_insert on public.announcements for insert to authenticated
  with check (public.actor_in_nucleo('marketing-comunicacao-eventos'));
drop policy if exists announcements_nucleo_update
  on public.announcements;
create policy announcements_nucleo_update on public.announcements for update to authenticated
  using (public.actor_in_nucleo('marketing-comunicacao-eventos'))
  with check (public.actor_in_nucleo('marketing-comunicacao-eventos'));
drop policy if exists announcements_nucleo_delete
  on public.announcements;
create policy announcements_nucleo_delete on public.announcements for delete to authenticated
  using (public.actor_in_nucleo('marketing-comunicacao-eventos'));

drop policy if exists events_nucleo_insert on public.events;
create policy events_nucleo_insert on public.events for insert to authenticated
  with check (public.actor_in_nucleo('marketing-comunicacao-eventos'));
drop policy if exists events_nucleo_update on public.events;
create policy events_nucleo_update on public.events for update to authenticated
  using (public.actor_in_nucleo('marketing-comunicacao-eventos'))
  with check (public.actor_in_nucleo('marketing-comunicacao-eventos'));
drop policy if exists events_nucleo_delete on public.events;
create policy events_nucleo_delete on public.events for delete to authenticated
  using (public.actor_in_nucleo('marketing-comunicacao-eventos'));

drop policy if exists meetings_nucleo_insert on public.meetings;
create policy meetings_nucleo_insert on public.meetings for insert to authenticated
  with check (public.actor_in_nucleo('marketing-comunicacao-eventos'));
drop policy if exists meetings_nucleo_update on public.meetings;
create policy meetings_nucleo_update on public.meetings for update to authenticated
  using (public.actor_in_nucleo('marketing-comunicacao-eventos'))
  with check (public.actor_in_nucleo('marketing-comunicacao-eventos'));
drop policy if exists meetings_nucleo_delete on public.meetings;
create policy meetings_nucleo_delete on public.meetings for delete to authenticated
  using (public.actor_in_nucleo('marketing-comunicacao-eventos'));

-- RH fechado: núcleo Recursos Humanos acompanha seletivos e edita a
-- ficha institucional, sem saúde, emergência nem documentos de
-- terceiros (essas policies não mudam).
drop policy if exists recruitment_processes_nucleo_select
  on public.recruitment_processes;
create policy recruitment_processes_nucleo_select on public.recruitment_processes for select to authenticated
  using (public.actor_in_nucleo('recursos-humanos'));
drop policy if exists recruitment_processes_nucleo_insert
  on public.recruitment_processes;
create policy recruitment_processes_nucleo_insert on public.recruitment_processes for insert to authenticated
  with check (public.actor_in_nucleo('recursos-humanos'));
drop policy if exists recruitment_processes_nucleo_update
  on public.recruitment_processes;
create policy recruitment_processes_nucleo_update on public.recruitment_processes for update to authenticated
  using (public.actor_in_nucleo('recursos-humanos'))
  with check (public.actor_in_nucleo('recursos-humanos'));
drop policy if exists recruitment_processes_nucleo_delete
  on public.recruitment_processes;
create policy recruitment_processes_nucleo_delete on public.recruitment_processes for delete to authenticated
  using (public.actor_in_nucleo('recursos-humanos'));

drop policy if exists candidates_nucleo_select on public.candidates;
create policy candidates_nucleo_select on public.candidates for select to authenticated
  using (public.actor_in_nucleo('recursos-humanos'));
drop policy if exists candidates_nucleo_insert on public.candidates;
create policy candidates_nucleo_insert on public.candidates for insert to authenticated
  with check (public.actor_in_nucleo('recursos-humanos'));
drop policy if exists candidates_nucleo_update on public.candidates;
create policy candidates_nucleo_update on public.candidates for update to authenticated
  using (public.actor_in_nucleo('recursos-humanos'))
  with check (public.actor_in_nucleo('recursos-humanos'));
drop policy if exists candidates_nucleo_delete on public.candidates;
create policy candidates_nucleo_delete on public.candidates for delete to authenticated
  using (public.actor_in_nucleo('recursos-humanos'));

drop policy if exists profiles_nucleo_rh_update on public.profiles;
create policy profiles_nucleo_rh_update on public.profiles for update to authenticated
  using (public.actor_in_nucleo('recursos-humanos'))
  with check (public.actor_in_nucleo('recursos-humanos'));

-- Qualidade: núcleo Qualidade, Processos e Gestão do Conhecimento
-- cuida de não conformidades, requisitos, validações e base de
-- conhecimento.
drop policy if exists nonconformities_nucleo_insert
  on public.nonconformities;
create policy nonconformities_nucleo_insert on public.nonconformities for insert to authenticated
  with check (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'));
drop policy if exists nonconformities_nucleo_update
  on public.nonconformities;
create policy nonconformities_nucleo_update on public.nonconformities for update to authenticated
  using (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'))
  with check (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'));
drop policy if exists nonconformities_nucleo_delete
  on public.nonconformities;
create policy nonconformities_nucleo_delete on public.nonconformities for delete to authenticated
  using (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'));

drop policy if exists requirements_nucleo_insert on public.requirements;
create policy requirements_nucleo_insert on public.requirements for insert to authenticated
  with check (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'));
drop policy if exists requirements_nucleo_update on public.requirements;
create policy requirements_nucleo_update on public.requirements for update to authenticated
  using (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'))
  with check (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'));
drop policy if exists requirements_nucleo_delete on public.requirements;
create policy requirements_nucleo_delete on public.requirements for delete to authenticated
  using (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'));

drop policy if exists validation_records_nucleo_insert
  on public.validation_records;
create policy validation_records_nucleo_insert on public.validation_records for insert to authenticated
  with check (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'));
drop policy if exists validation_records_nucleo_update
  on public.validation_records;
create policy validation_records_nucleo_update on public.validation_records for update to authenticated
  using (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'))
  with check (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'));
drop policy if exists validation_records_nucleo_delete
  on public.validation_records;
create policy validation_records_nucleo_delete on public.validation_records for delete to authenticated
  using (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'));

drop policy if exists knowledge_articles_nucleo_insert
  on public.knowledge_articles;
create policy knowledge_articles_nucleo_insert on public.knowledge_articles for insert to authenticated
  with check (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'));
drop policy if exists knowledge_articles_nucleo_update
  on public.knowledge_articles;
create policy knowledge_articles_nucleo_update on public.knowledge_articles for update to authenticated
  using (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'))
  with check (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'));
drop policy if exists knowledge_articles_nucleo_delete
  on public.knowledge_articles;
create policy knowledge_articles_nucleo_delete on public.knowledge_articles for delete to authenticated
  using (public.actor_in_nucleo(
    'qualidade-processos-gestao-conhecimento'));

-- Projetos e tarefas de núcleo: líder do núcleo escreve no projeto do
-- núcleo dele; Planejamento organiza projeto de integração (sem
-- subsistema ou de Gestão). Excluir projeto não ganha política nova.
drop policy if exists projects_nucleo_insert on public.projects;
create policy projects_nucleo_insert on public.projects for insert to authenticated
  with check (
    public.actor_leads_nucleo(nucleo_id)
    or (public.actor_in_nucleo(
          'planejamento-estrategico-gestao-projetos')
        and (subsystem_id is null
             or subsystem_id = (
               select id from public.subsystems where slug = 'gestao'))));
drop policy if exists projects_nucleo_update on public.projects;
create policy projects_nucleo_update on public.projects for update to authenticated
  using (
    public.actor_leads_nucleo(nucleo_id)
    or (public.actor_in_nucleo(
          'planejamento-estrategico-gestao-projetos')
        and (subsystem_id is null
             or subsystem_id = (
               select id from public.subsystems where slug = 'gestao'))))
  with check (
    public.actor_leads_nucleo(nucleo_id)
    or (public.actor_in_nucleo(
          'planejamento-estrategico-gestao-projetos')
        and (subsystem_id is null
             or subsystem_id = (
               select id from public.subsystems where slug = 'gestao'))));

drop policy if exists tasks_nucleo_insert on public.tasks;
create policy tasks_nucleo_insert on public.tasks for insert to authenticated
  with check (
    nucleo_id is not null
    and nucleo_id = any (public.actor_nucleo_ids(auth.uid()))
    and public.has_permission('tasks.manage'));
drop policy if exists tasks_nucleo_update on public.tasks;
create policy tasks_nucleo_update on public.tasks for update to authenticated
  using (
    nucleo_id is not null
    and nucleo_id = any (public.actor_nucleo_ids(auth.uid()))
    and public.has_permission('tasks.manage'))
  with check (
    nucleo_id is not null
    and nucleo_id = any (public.actor_nucleo_ids(auth.uid()))
    and public.has_permission('tasks.manage'));

-- Ficha institucional pelo núcleo de Recursos Humanos (0035): RH edita
-- entrada, temporada e subsistema principal de terceiros, mas não
-- e-mail, status (arquivar é comando) nem função Piloto. Sem
-- members.manage e sem RH, a guarda continua a da 0033.
create or replace function public.guard_profile_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.is_pilot is distinct from old.is_pilot
     and coalesce(current_setting('app.governance_rpc', true), '') <> 'on' then
    if old.id = auth.uid() then
      raise exception 'Função Piloto não é concedida nem removida pela própria pessoa. Peça a Capitania ou à Vice-capitania.';
    end if;
    if not public.governance_actor_has_role(
         array['capitania', 'vice-capitania']) then
      raise exception 'Função Piloto só é concedida ou removida pela Capitania ou pela Vice-capitania.';
    end if;
  end if;
  if not public.has_permission('members.manage') then
    if public.actor_in_nucleo('recursos-humanos')
       and old.id <> auth.uid() then
      -- RH em ficha de terceiro: institucional sim, identidade e
      -- status não.
      if new.email is distinct from old.email
         or new.id is distinct from old.id
         or new.status is distinct from old.status then
        raise exception 'Recursos Humanos edita a ficha institucional, mas não e-mail nem status do membro. Arquivar é decisão da Capitania ou da Vice-capitania.';
      end if;
    elsif new.email is distinct from old.email
       or new.id is distinct from old.id
       or new.entry_date is distinct from old.entry_date
       or new.entry_season_id is distinct from old.entry_season_id
       or new.primary_subsystem_id is distinct from old.primary_subsystem_id
       or (new.status is distinct from old.status
           and new.status <> 'arquivado')
       or (new.status is distinct from old.status
           and old.id <> auth.uid()) then
      raise exception 'Sem permissão para alterar dados institucionais do perfil.';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
