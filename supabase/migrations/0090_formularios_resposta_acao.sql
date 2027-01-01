-- Calangoverso: 0090, formularios onda M3, resposta virando acao.
--
-- Revisao REVISAO-FORMULARIOS-MELHORIAS.md (2026-12-31), onda M3
-- somente, sobre M1 (0087), M2 (0088) e M4 (0089): disponibilidade
-- com mapa de calor e recorte por subsistema virando evento no
-- calendario no horario escolhido, com respondentes convidados;
-- contagem de tamanhos com conferencia de quem falta virando
-- lista de compra em rascunho para revisao antes de virar pedido;
-- ponto mais fraco do feedback virando tarefa proposta com
-- titulo editavel, responsavel e prazo; presenca com vaga da M2
-- alimentando o evento do calendario sem segunda lista; comparar
-- edicoes do mesmo modelo e leitura da tela, sobre o resumo que
-- ja existe, sem objeto novo. M5 nao entra: sem quiz nem coeditor.
--
-- Acao sempre proposta confirmada por pessoa, nunca automatica:
-- nada aqui roda sozinho a partir de resposta. Cada RPC e o ato
-- de confirmacao de quem comanda o formulario, e a permissao do
-- modulo destino e conferida no servidor no mesmo ato:
-- calendar.manage para evento, purchases.request para a lista de
-- compra em rascunho e tasks.manage para a tarefa. Criador que
-- indicou outro responsavel le respostas sem comandar e nao gera
-- acao. Selo tecnico sozinho nao le resposta e nao gera acao.
--
-- Pesquisa anonima so gera acao agregada: com menos de 5
-- respostas nenhuma acao sai, convite nominal e recusado, nome
-- de quem falta nao entra em descricao nenhuma e o recorte do
-- mapa de calor por subsistema so detalha celula com o minimo de
-- 5 respostas no recorte, como o cruzamento da M4. A resposta
-- anonima continua sem vinculo com a pessoa.
--
-- Portas existentes reaproveitadas, sem duplicar: evento e a
-- tabela events do Calendario, convidado e presenca sao a tabela
-- attendance que ja existia sem tela, compra e purchase_requests
-- de Compras com status novo rascunho (revisao de quem pediu,
-- antes de virar pedido) e tarefa e tasks de Projetos. O vinculo
-- form_action_links declara o que ja virou acao e sustenta a
-- presenca: vaga confirmada ou em espera alimenta attendance do
-- evento ligado por trigger, entao promocao, desistencia e
-- edicao para fora refletem no evento sem segunda lista.
--
-- Aditiva e idempotente: rodar duas vezes nao duplica nada.
-- Aplicar depois da 0089, antes do deploy do codigo que depende
-- dela. SCHEMA_MIGRATION e a ultima migration versionada no
-- codigo, nao a versao medida no banco.

-- ---------------------------------------------------------------------
-- 1. Attendance vira convite e presenca do evento
-- ---------------------------------------------------------------------
-- Status novos: convidado (disponibilidade), confirmado e espera
-- (presenca com vaga). Presente, ausente e justificado seguem
-- para a conferencia no dia. Uma linha por pessoa e evento: a
-- duplicata antiga, se houver, fica a mais antiga.

delete from public.attendance a
using public.attendance b
where a.event_id is not null
  and a.event_id = b.event_id
  and a.user_id = b.user_id
  and (a.created_at, a.id) > (b.created_at, b.id);

alter table public.attendance
  drop constraint if exists attendance_status_check;
alter table public.attendance
  add constraint attendance_status_check
  check (status in ('presente', 'ausente', 'justificado',
                    'convidado', 'confirmado', 'espera'));

create unique index if not exists attendance_event_user_unique
  on public.attendance (event_id, user_id)
  where event_id is not null;

comment on table public.attendance is
  'Convite e presenca de evento do calendario. Na M3 de '
  'formularios, convidado nasce da disponibilidade confirmada e '
  'confirmado ou espera nasce da vaga do formulario, alimentado '
  'por trigger sem segunda lista. Leitura com calendar.view, '
  'escrita com calendar.manage, como ja era.';

-- ---------------------------------------------------------------------
-- 2. Compra em rascunho: revisao de quem pediu, antes do pedido
-- ---------------------------------------------------------------------

alter table public.purchase_requests
  drop constraint if exists purchase_requests_status_check;
alter table public.purchase_requests
  add constraint purchase_requests_status_check
  check (status in ('rascunho', 'solicitada', 'em_cotacao',
                    'aprovada', 'rejeitada', 'comprada',
                    'recebida', 'cancelada'));

-- Guard da compra (0030) com o rascunho: nasce rascunho ou
-- solicitada, sem carimbo de aprovacao vindo do cliente, e
-- rascunho so vira pedido (solicitada) ou cancela, nunca pula
-- para aprovacao. O resto da maquina de estados segue igual.
create or replace function public.guard_linked_purchase()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_has_live_financial boolean;
  v_valid boolean;
begin
  if coalesce(current_setting('app.op_rpc', true), '') = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if tg_op = 'DELETE' then
    if old.material_need_id is not null then
      raise exception 'Compra ligada a necessidade não pode ser excluída. Cancele pelo fluxo operacional (Integração operacional, Cancelar compra) para estornar o financeiro e recalcular a necessidade.';
    end if;
    if exists (select 1 from public.financial_transactions
                where purchase_request_id = old.id
                  and status <> 'cancelado') then
      raise exception 'Compra com lançamento financeiro ligado não pode ser excluída. Cancele pelo fluxo operacional para estornar o financeiro na mesma transação.';
    end if;
    if exists (select 1 from public.purchase_receipts
                where purchase_request_id = old.id) then
      raise exception 'Compra com recebimento registrado não pode ser excluída; o recebimento já entrou no estoque.';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.material_need_id is not null then
      raise exception 'Compra ligada a necessidade nasce pelo fluxo operacional (op_request_purchase_for_need).';
    end if;
    -- Compra avulsa nasce solicitada, ou rascunho em revisao de
    -- quem pediu (M3), sem carimbo de aprovacao ou de compra
    -- vindo do cliente.
    if new.status is distinct from 'rascunho' then
      new.status := 'solicitada';
    end if;
    new.approved_by := null;
    new.approved_at := null;
    new.purchased_at := null;
    return new;
  end if;

  -- UPDATE
  if pg_trigger_depth() > 1
     and new.status = old.status
     and new.estimated_value = old.estimated_value
     and new.quantity_requested is not distinct from old.quantity_requested
     and (new.material_need_id is null
          or new.material_need_id = old.material_need_id)
     and (new.task_id is null or new.task_id = old.task_id)
     and (new.inventory_item_id is null
          or new.inventory_item_id = old.inventory_item_id) then
    return new;
  end if;
  if new.material_need_id is distinct from old.material_need_id then
    raise exception 'Vínculo compra e necessidade só muda pelo fluxo operacional.';
  end if;

  if old.material_need_id is not null then
    if new.status is distinct from old.status then
      raise exception 'Compra ligada a necessidade muda de status pelo fluxo operacional (aprovação gera o financeiro; cancelamento estorna; recebimento dá entrada no estoque).';
    end if;
    if old.status in ('aprovada', 'comprada', 'recebida', 'cancelada')
       and (new.estimated_value is distinct from old.estimated_value
         or new.quantity_requested is distinct from old.quantity_requested
         or new.task_id is distinct from old.task_id
         or new.inventory_item_id is distinct from old.inventory_item_id
         or new.unit is distinct from old.unit) then
      raise exception 'Compra ligada já aprovada tem valor, quantidade, tarefa, item e unidade congelados fora do fluxo operacional. Para corrigir, cancele a compra pelo fluxo e solicite de novo.';
    end if;
    return new;
  end if;

  -- Compra não ligada: máquina de estados, sem salto nem reabertura.
  if new.status is distinct from old.status then
    v_valid := case
      when old.status = 'rascunho'
        then new.status in ('solicitada', 'cancelada')
      when old.status = 'solicitada'
        then new.status in ('em_cotacao', 'aprovada', 'rejeitada', 'cancelada')
      when old.status = 'em_cotacao'
        then new.status in ('aprovada', 'rejeitada', 'cancelada')
      when old.status = 'aprovada'
        then new.status in ('comprada', 'cancelada')
      when old.status = 'comprada'
        then new.status in ('recebida')
      else false
    end;
    if not v_valid then
      if old.status = 'comprada' and new.status = 'cancelada' then
        raise exception 'Compra já comprada só cancela pelo fluxo operacional (op_cancel_purchase), que estorna o financeiro ligado na mesma transação.';
      end if;
      raise exception 'Transição de compra inválida: % para %. O fluxo é rascunho em revisão, depois solicitada ou em cotação, depois aprovada, rejeitada ou cancelada; aprovada vira comprada ou cancelada; comprada vira recebida no recebimento.',
        old.status, new.status;
    end if;
    if new.status = 'cancelada' then
      select exists (select 1 from public.financial_transactions
                      where purchase_request_id = old.id
                        and status <> 'cancelado')
        into v_has_live_financial;
      if v_has_live_financial then
        raise exception 'Compra com financeiro ligado cancela pelo fluxo operacional (op_cancel_purchase), para estornar o lançamento na mesma transação.';
      end if;
    end if;
    if new.status = 'aprovada' then
      new.approved_by := auth.uid();
      new.approved_at := now();
    end if;
    if new.status = 'comprada' then
      new.purchased_at := coalesce(new.purchased_at, now());
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_linked_purchase
  on public.purchase_requests;
create trigger guard_linked_purchase
  before insert or update or delete on public.purchase_requests
  for each row execute function public.guard_linked_purchase();

-- Quem pediu revisa o proprio rascunho, envia como pedido ou
-- cancela, e exclui o rascunho. Pedido enviado volta a ser so de
-- quem aprova, como ja era.
drop policy if exists purchases_update on public.purchase_requests;
create policy purchases_update on public.purchase_requests
  for update to authenticated
  using (public.has_permission('purchases.approve')
         or (requested_by = auth.uid() and status = 'rascunho'))
  with check (public.has_permission('purchases.approve')
         or (requested_by = auth.uid()
             and status in ('rascunho', 'solicitada', 'cancelada')));
drop policy if exists purchases_delete on public.purchase_requests;
create policy purchases_delete on public.purchase_requests
  for delete to authenticated
  using (public.has_permission('purchases.approve')
         or (requested_by = auth.uid() and status = 'rascunho'));

-- ---------------------------------------------------------------------
-- 3. Vinculo da acao gerada
-- ---------------------------------------------------------------------

create table if not exists public.form_action_links (
  id uuid primary key default gen_random_uuid(),
  form_id uuid not null
    references public.form_surveys (id) on delete cascade,
  kind text not null
    check (kind in ('evento_disponibilidade', 'evento_presenca',
                    'lista_compra', 'tarefa_feedback')),
  question_key text not null,
  option_value text,
  event_id uuid references public.events (id) on delete cascade,
  purchase_request_id uuid
    references public.purchase_requests (id) on delete cascade,
  task_id uuid references public.tasks (id) on delete cascade,
  created_by uuid references public.profiles (id)
    on delete set null,
  created_at timestamptz not null default now(),
  check ((kind in ('evento_disponibilidade', 'evento_presenca')
            and event_id is not null)
         or (kind = 'lista_compra'
             and purchase_request_id is not null)
         or (kind = 'tarefa_feedback' and task_id is not null))
);
create index if not exists form_action_links_form_idx
  on public.form_action_links (form_id, created_at desc);
-- Presenca tem um evento por pergunta e opcao: sem segunda lista
-- e sem segundo evento da mesma presenca.
create unique index if not exists form_action_links_presenca_unique
  on public.form_action_links (form_id, question_key, option_value)
  where kind = 'evento_presenca';

comment on table public.form_action_links is
  'Acao gerada a partir de resposta de formulario (0090, M3), '
  'sempre depois de confirmacao de pessoa: evento de '
  'disponibilidade ou de presenca no calendario, lista de compra '
  'em rascunho ou tarefa de feedback. Nao guarda resposta nem '
  'nome de respondente. Escrita so pelas RPCs form_action_*.';

alter table public.form_action_links enable row level security;
revoke all on public.form_action_links from anon, authenticated;
grant select on public.form_action_links to authenticated;
drop policy if exists form_action_links_select
  on public.form_action_links;
create policy form_action_links_select
  on public.form_action_links
  for select to authenticated
  using (public.form_can_read_responses(form_id));

-- ---------------------------------------------------------------------
-- 4. Apoio: cerca da acao e pergunta do formulario
-- ---------------------------------------------------------------------

-- Quem gera acao comanda o formulario e tem a permissao do
-- modulo destino. Formulario em rascunho ou arquivado nao gera
-- acao. Anonima com menos de 5 respostas nao gera acao nenhuma.
create or replace function public.form_action_check(
  p_form_id uuid, p_permission text
)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_actor uuid := public.form_actor_id();
  v_form public.form_surveys%rowtype;
  v_responses integer;
begin
  if v_actor is null then
    raise exception 'Conta sem acesso ativo para gerar ação de formulário.';
  end if;
  select * into v_form from public.form_surveys where id = p_form_id;
  if not found then
    raise exception 'Formulário não encontrado.';
  end if;
  if not public.form_can_command(p_form_id) then
    raise exception 'Só quem comanda o formulário gera ação a partir das respostas. Quem só lê respostas não comanda.';
  end if;
  if not public.has_permission(p_permission) then
    raise exception 'Gerar esta ação pede a permissão % do módulo destino.', p_permission;
  end if;
  if v_form.status not in ('aberto', 'fechado') then
    raise exception 'Formulário em rascunho ou arquivado não gera ação.';
  end if;
  if v_form.anonymous then
    select count(*) into v_responses
      from public.form_responses where form_id = p_form_id;
    if v_responses < 5 then
      raise exception 'Pesquisa anônima com % resposta(s): ação agregada só com 5 respostas ou mais, como o resumo.', v_responses;
    end if;
  end if;
  return v_actor;
end;
$$;

create or replace function public.form_action_question(
  p_form_id uuid, p_question_key text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_question jsonb;
begin
  select q into v_question
    from public.form_surveys f,
         jsonb_array_elements(f.questions) q
   where f.id = p_form_id
     and q ->> 'key' = p_question_key
     and coalesce((q ->> 'archived')::boolean, false) = false
   limit 1;
  if v_question is null then
    raise exception 'Pergunta não encontrada neste formulário.';
  end if;
  return v_question;
end;
$$;

revoke execute on function public.form_action_check(uuid, text)
  from public, anon, authenticated;
revoke execute on function public.form_action_question(uuid, text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. Mapa de calor da grade, com recorte por subsistema
-- ---------------------------------------------------------------------
-- Leitura de quem le respostas. Na identificada o rotulo do
-- recorte e o carimbo do envio ou, em resposta anterior a M4, o
-- subsistema principal atual. Na anonima so o carimbo, agregado,
-- e recorte com menos de 5 respostas na grade nao detalha celula.

create or replace function public.form_grid_heatmap(
  p_form_id uuid, p_question_key text, p_subsystem text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_question jsonb;
  v_anonymous boolean;
  v_rows text[];
  v_columns text[];
  v_total integer;
  v_suppressed boolean;
  v_cells jsonb;
  v_best jsonb;
begin
  if public.form_actor_id() is null
     or not public.form_can_read_responses(p_form_id) then
    raise exception 'Sem leitura das respostas deste formulário.';
  end if;
  v_question := public.form_action_question(p_form_id, p_question_key);
  if v_question ->> 'type' <> 'grade' then
    raise exception 'Mapa de calor é da pergunta de grade de dias e turnos.';
  end if;
  select anonymous into v_anonymous
    from public.form_surveys where id = p_form_id;
  select coalesce(array_agg(value order by ordinality), '{}')
    into v_rows
    from jsonb_array_elements_text(
      coalesce(v_question -> 'rows', '[]'::jsonb))
      with ordinality;
  select coalesce(array_agg(value order by ordinality), '{}')
    into v_columns
    from jsonb_array_elements_text(
      coalesce(v_question -> 'columns', '[]'::jsonb))
      with ordinality;

  with scoped as (
    select r.answers
      from public.form_responses r
     where r.form_id = p_form_id
       and r.answers -> p_question_key is not null
       and r.answers -> p_question_key <> '{}'::jsonb
       and (nullif(btrim(coalesce(p_subsystem, '')), '') is null
            or coalesce(
                 nullif(btrim(coalesce(r.cross_subsystem, '')), ''),
                 case when r.member_id is not null
                      then (select l.subsystem
                              from public.form_cross_labels(
                                r.member_id) l)
                 end) = p_subsystem)
  )
  select count(*) into v_total from scoped;

  v_suppressed := v_anonymous
    and nullif(btrim(coalesce(p_subsystem, '')), '') is not null
    and v_total < 5;

  with scoped as (
    select r.answers
      from public.form_responses r
     where r.form_id = p_form_id
       and r.answers -> p_question_key is not null
       and r.answers -> p_question_key <> '{}'::jsonb
       and (nullif(btrim(coalesce(p_subsystem, '')), '') is null
            or coalesce(
                 nullif(btrim(coalesce(r.cross_subsystem, '')), ''),
                 case when r.member_id is not null
                      then (select l.subsystem
                              from public.form_cross_labels(
                                r.member_id) l)
                 end) = p_subsystem)
  ),
  cells as (
    select row_label, column_label,
           case when v_suppressed then 0
                else (select count(*) from scoped s
                       where s.answers -> p_question_key
                               -> row_label
                             @> jsonb_build_array(column_label))
           end as count
      from unnest(v_rows) as row_label
      cross join unnest(v_columns) as column_label
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'row', row_label,
           'column', column_label,
           'count', count,
           'percent', case when v_total = 0 or v_suppressed then 0
                           else round(count * 100.0 / v_total)
                      end)
         order by array_position(v_rows, row_label),
                  array_position(v_columns, column_label)),
         '[]'::jsonb)
    into v_cells
    from cells;

  select cell into v_best
    from jsonb_array_elements(v_cells) cell
   where (cell ->> 'count')::integer > 0
   order by (cell ->> 'count')::integer desc
   limit 1;

  perform public.form_log_event(
    p_form_id, public.form_actor_id(), 'leitura_mapa_calor',
    'Mapa de calor da grade ' || p_question_key
    || case when nullif(btrim(coalesce(p_subsystem, '')), '')
                 is null
            then ', sem recorte.'
            else ', recorte ' || p_subsystem || '.'
       end);

  return jsonb_build_object(
    'total', v_total,
    'suppressed', v_suppressed,
    'rows', to_jsonb(v_rows),
    'columns', to_jsonb(v_columns),
    'cells', v_cells,
    'best', v_best);
end;
$$;

-- ---------------------------------------------------------------------
-- 6. Disponibilidade virando evento, com respondentes convidados
-- ---------------------------------------------------------------------

create or replace function public.form_action_create_event(
  p_form_id uuid,
  p_question_key text,
  p_row text,
  p_column text,
  p_title text,
  p_starts_at timestamptz,
  p_ends_at timestamptz default null,
  p_location text default null,
  p_subsystem_id uuid default null,
  p_invite_respondents boolean default true,
  p_category text default 'Reunião'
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
  v_event_id uuid;
  v_invited integer := 0;
begin
  v_actor := public.form_action_check(p_form_id, 'calendar.manage');
  select * into v_form from public.form_surveys where id = p_form_id;
  v_question := public.form_action_question(p_form_id, p_question_key);
  if v_question ->> 'type' <> 'grade' then
    raise exception 'Evento de disponibilidade nasce da grade de dias e turnos.';
  end if;
  if not (coalesce(v_question -> 'rows', '[]'::jsonb)
            @> jsonb_build_array(p_row))
     or not (coalesce(v_question -> 'columns', '[]'::jsonb)
            @> jsonb_build_array(p_column)) then
    raise exception 'Dia e turno escolhidos fora da grade deste formulário.';
  end if;
  if btrim(coalesce(p_title, '')) = '' then
    raise exception 'Dê um título ao evento.';
  end if;
  if p_starts_at is null then
    raise exception 'Escolha a data e a hora do evento.';
  end if;
  if p_ends_at is not null and p_ends_at <= p_starts_at then
    raise exception 'O fim do evento precisa ser depois do início.';
  end if;
  if p_subsystem_id is not null and not exists (
    select 1 from public.subsystems where id = p_subsystem_id) then
    raise exception 'Subsistema não encontrado.';
  end if;
  if v_form.anonymous and coalesce(p_invite_respondents, false) then
    raise exception 'Pesquisa anônima não gera convite nominal: o evento sai sem convidados ou não sai.';
  end if;

  insert into public.events
    (title, description, category, starts_at, ends_at, location,
     subsystem_id, created_by)
  values
    (btrim(p_title),
     'Evento criado a partir da disponibilidade do formulário "'
       || v_form.title || '", horário ' || p_row || ', '
       || p_column || ', depois de confirmação de quem comanda.',
     coalesce(nullif(btrim(coalesce(p_category, '')), ''), 'Reunião'),
     p_starts_at, p_ends_at,
     nullif(btrim(coalesce(p_location, '')), ''),
     p_subsystem_id, v_actor)
  returning id into v_event_id;

  if coalesce(p_invite_respondents, false)
     and not v_form.anonymous then
    with invitees as (
      select distinct r.member_id
        from public.form_responses r
        join public.profiles p on p.id = r.member_id
       where r.form_id = p_form_id
         and r.member_id is not null
         and p.status = 'ativo'
         and not coalesce(p.is_hidden, false)
         and r.answers -> p_question_key -> p_row
             @> jsonb_build_array(p_column)
    ),
    inserted as (
      insert into public.attendance (event_id, user_id, status)
      select v_event_id, member_id, 'convidado' from invitees
      on conflict do nothing
      returning user_id
    )
    insert into public.notifications (user_id, title, body, href)
    select user_id,
           'Convite: ' || btrim(p_title),
           'Você marcou ' || p_row || ', ' || p_column
             || ' na disponibilidade e foi convidado para este '
             || 'evento do calendário.',
           '/inicio?aba=calendario'
      from inserted;
    get diagnostics v_invited = row_count;
  end if;

  insert into public.form_action_links
    (form_id, kind, question_key, option_value, event_id,
     created_by)
  values
    (p_form_id, 'evento_disponibilidade', p_question_key,
     p_row || ' · ' || p_column, v_event_id, v_actor);

  perform public.form_log_event(
    p_form_id, v_actor, 'acao_evento_criado',
    'Evento "' || btrim(p_title) || '" criado da disponibilidade '
    || p_row || ', ' || p_column || ', com ' || v_invited
    || ' convidado(s), depois de confirmação.');

  return jsonb_build_object(
    'event_id', v_event_id, 'invited', v_invited);
end;
$$;

-- ---------------------------------------------------------------------
-- 7. Presenca com vaga alimentando o evento, sem segunda lista
-- ---------------------------------------------------------------------

create or replace function public.form_action_presence_event(
  p_form_id uuid,
  p_question_key text,
  p_option_value text,
  p_title text,
  p_starts_at timestamptz,
  p_ends_at timestamptz default null,
  p_location text default null,
  p_subsystem_id uuid default null,
  p_category text default 'Oficina'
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
  v_event_id uuid;
  v_confirmed integer := 0;
  v_waiting integer := 0;
begin
  v_actor := public.form_action_check(p_form_id, 'calendar.manage');
  select * into v_form from public.form_surveys where id = p_form_id;
  if v_form.anonymous then
    raise exception 'Presença com vaga não existe em pesquisa anônima, porque a vaga liga a resposta à pessoa.';
  end if;
  v_question := public.form_action_question(p_form_id, p_question_key);
  if not (coalesce(v_question -> 'slot_limits', '{}'::jsonb)
            ? p_option_value) then
    raise exception 'Esta opção não tem vaga neste formulário.';
  end if;
  if exists (select 1 from public.form_action_links
              where form_id = p_form_id
                and kind = 'evento_presenca'
                and question_key = p_question_key
                and option_value = p_option_value) then
    raise exception 'Esta presença já tem evento no calendário, alimentado pelas vagas. Sem segunda lista nem segundo evento.';
  end if;
  if btrim(coalesce(p_title, '')) = '' then
    raise exception 'Dê um título ao evento.';
  end if;
  if p_starts_at is null then
    raise exception 'Escolha a data e a hora do evento.';
  end if;
  if p_ends_at is not null and p_ends_at <= p_starts_at then
    raise exception 'O fim do evento precisa ser depois do início.';
  end if;
  if p_subsystem_id is not null and not exists (
    select 1 from public.subsystems where id = p_subsystem_id) then
    raise exception 'Subsistema não encontrado.';
  end if;

  insert into public.events
    (title, description, category, starts_at, ends_at, location,
     subsystem_id, created_by)
  values
    (btrim(p_title),
     'Evento criado a partir da presença confirmada no formulário "'
       || v_form.title || '", opção ' || p_option_value
       || '. Confirmados e espera vêm das vagas do formulário, '
       || 'sem segunda lista.',
     coalesce(nullif(btrim(coalesce(p_category, '')), ''), 'Oficina'),
     p_starts_at, p_ends_at,
     nullif(btrim(coalesce(p_location, '')), ''),
     p_subsystem_id, v_actor)
  returning id into v_event_id;

  insert into public.form_action_links
    (form_id, kind, question_key, option_value, event_id,
     created_by)
  values
    (p_form_id, 'evento_presenca', p_question_key, p_option_value,
     v_event_id, v_actor);

  with claims as (
    select c.member_id, c.status
      from public.form_slot_claims c
      join public.profiles p on p.id = c.member_id
     where c.form_id = p_form_id
       and c.question_key = p_question_key
       and c.option_value = p_option_value
       and p.status = 'ativo'
       and not coalesce(p.is_hidden, false)
  ),
  inserted as (
    insert into public.attendance (event_id, user_id, status)
    select v_event_id, member_id,
           case when status = 'confirmada'
                then 'confirmado' else 'espera' end
      from claims
    on conflict do nothing
    returning user_id, status
  )
  insert into public.notifications (user_id, title, body, href)
  select user_id,
         'Presença confirmada: ' || btrim(p_title),
         'Sua vaga em ' || p_option_value
           || ' virou presença no evento do calendário.',
         '/inicio?aba=calendario'
    from inserted
   where status = 'confirmado';

  select count(*) filter (where status = 'confirmada'),
         count(*) filter (where status = 'espera')
    into v_confirmed, v_waiting
    from public.form_slot_claims
   where form_id = p_form_id
     and question_key = p_question_key
     and option_value = p_option_value;

  perform public.form_log_event(
    p_form_id, v_actor, 'acao_presenca_evento',
    'Evento "' || btrim(p_title) || '" criado da presença em '
    || p_option_value || ', com ' || v_confirmed
    || ' confirmado(s) e ' || v_waiting
    || ' em espera, depois de confirmação.');

  return jsonb_build_object(
    'event_id', v_event_id,
    'confirmed', v_confirmed,
    'waiting', v_waiting);
end;
$$;

-- Vaga muda, evento acompanha: promoção, desistência e edição
-- para fora refletem em attendance do evento ligado. É a mesma
-- lista das vagas, nunca uma segunda lista mantida na mão.
create or replace function public.form_presence_sync()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_link record;
begin
  if tg_op = 'DELETE' then
    for v_link in
      select event_id from public.form_action_links
       where form_id = old.form_id
         and kind = 'evento_presenca'
         and question_key = old.question_key
         and option_value = old.option_value
    loop
      delete from public.attendance
       where event_id = v_link.event_id
         and user_id = old.member_id;
    end loop;
    return old;
  end if;

  for v_link in
    select event_id from public.form_action_links
     where form_id = new.form_id
       and kind = 'evento_presenca'
       and question_key = new.question_key
       and option_value = new.option_value
  loop
    insert into public.attendance (event_id, user_id, status)
    values (v_link.event_id, new.member_id,
            case when new.status = 'confirmada'
                 then 'confirmado' else 'espera' end)
    on conflict (event_id, user_id) where event_id is not null
    do update set status = excluded.status;
  end loop;
  return new;
end;
$$;

revoke execute on function public.form_presence_sync()
  from public, anon, authenticated;

drop trigger if exists form_presence_sync
  on public.form_slot_claims;
create trigger form_presence_sync
  after insert or update or delete on public.form_slot_claims
  for each row execute function public.form_presence_sync();

-- ---------------------------------------------------------------------
-- 8. Tamanhos virando lista de compra em rascunho
-- ---------------------------------------------------------------------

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

  select greatest(
           (select count(*) from public.form_audience
             where form_id = p_form_id)
           - (select count(*) from public.form_response_marks
               where form_id = p_form_id), 0)
    into v_missing;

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

-- ---------------------------------------------------------------------
-- 9. Ponto mais fraco do feedback virando tarefa proposta
-- ---------------------------------------------------------------------

create or replace function public.form_action_create_task(
  p_form_id uuid,
  p_question_key text,
  p_item_label text default null,
  p_title text default null,
  p_assignee_id uuid default null,
  p_due_at timestamptz default null,
  p_subsystem_id uuid default null,
  p_project_id uuid default null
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
  v_average numeric;
  v_total integer;
  v_subsystem_id uuid := p_subsystem_id;
  v_task_id uuid;
begin
  v_actor := public.form_action_check(p_form_id, 'tasks.manage');
  select * into v_form from public.form_surveys where id = p_form_id;
  v_question := public.form_action_question(p_form_id, p_question_key);
  if v_question ->> 'type' not in ('escala', 'matriz_escala') then
    raise exception 'Tarefa de feedback nasce de pergunta de escala ou matriz de escala.';
  end if;
  if btrim(coalesce(p_title, '')) = '' then
    raise exception 'Dê um título à tarefa proposta.';
  end if;
  if p_assignee_id is null or not exists (
    select 1 from public.profiles
     where id = p_assignee_id and status = 'ativo'
       and not coalesce(is_hidden, false)) then
    raise exception 'Escolha uma pessoa ativa da equipe como responsável.';
  end if;
  if p_due_at is null then
    raise exception 'Escolha o prazo da tarefa proposta.';
  end if;
  if p_subsystem_id is not null and not exists (
    select 1 from public.subsystems where id = p_subsystem_id) then
    raise exception 'Subsistema não encontrado.';
  end if;
  if p_project_id is not null then
    select subsystem_id into v_subsystem_id
      from public.projects where id = p_project_id;
    if not found then
      raise exception 'Projeto não encontrado.';
    end if;
    v_subsystem_id := coalesce(p_subsystem_id, v_subsystem_id);
  end if;

  if v_question ->> 'type' = 'escala' then
    select avg((answers ->> p_question_key)::numeric), count(*)
      into v_average, v_total
      from public.form_responses
     where form_id = p_form_id
       and jsonb_typeof(answers -> p_question_key) = 'number';
  else
    if nullif(btrim(coalesce(p_item_label, '')), '') is null
       or not (coalesce(v_question -> 'rows', '[]'::jsonb)
                 @> jsonb_build_array(p_item_label)) then
      raise exception 'Escolha o item da matriz que é o ponto fraco.';
    end if;
    select avg((answers -> p_question_key ->> p_item_label)::numeric),
           count(*)
      into v_average, v_total
      from public.form_responses
     where form_id = p_form_id
       and jsonb_typeof(
             answers -> p_question_key -> p_item_label) = 'number';
  end if;
  if coalesce(v_total, 0) = 0 then
    raise exception 'Sem resposta nesta pergunta para propor tarefa.';
  end if;

  insert into public.tasks
    (title, description, project_id, subsystem_id, status,
     priority, assignee_ids, due_at, created_by)
  values
    (btrim(p_title),
     'Tarefa proposta a partir do ponto mais fraco do formulário "'
       || v_form.title || '", pergunta "'
       || coalesce(v_question ->> 'label', '') || '"'
       || case when nullif(btrim(coalesce(p_item_label, '')), '')
                    is not null
               then ', item "' || p_item_label || '"'
               else ''
          end
       || ': média ' || round(v_average, 2) || ' em '
       || v_total || ' resposta(s). Criada só depois de '
       || 'confirmação de quem comanda o formulário.',
     p_project_id, v_subsystem_id, 'a_fazer', 'media',
     array[p_assignee_id], p_due_at, v_actor)
  returning id into v_task_id;

  insert into public.notifications (user_id, title, body, href)
  values (
    p_assignee_id,
    'Nova tarefa: ' || btrim(p_title),
    'Tarefa criada a partir do feedback do formulário "'
      || v_form.title || '", com prazo definido por quem comanda.',
    '/projetos');

  insert into public.form_action_links
    (form_id, kind, question_key, option_value, task_id,
     created_by)
  values
    (p_form_id, 'tarefa_feedback', p_question_key,
     nullif(btrim(coalesce(p_item_label, '')), ''),
     v_task_id, v_actor);

  perform public.form_log_event(
    p_form_id, v_actor, 'acao_tarefa_feedback',
    'Tarefa "' || btrim(p_title) || '" criada do ponto fraco de '
    || p_question_key || ', média ' || round(v_average, 2)
    || ' em ' || v_total
    || ' resposta(s), depois de confirmação.');

  return jsonb_build_object(
    'task_id', v_task_id,
    'average', round(v_average, 2),
    'total', v_total);
end;
$$;

-- ---------------------------------------------------------------------
-- 10. Grants das RPCs novas
-- ---------------------------------------------------------------------

revoke execute on function public.form_grid_heatmap(
  uuid, text, text) from public, anon;
revoke execute on function public.form_action_create_event(
  uuid, text, text, text, text, timestamptz, timestamptz, text,
  uuid, boolean, text) from public, anon;
revoke execute on function public.form_action_presence_event(
  uuid, text, text, text, timestamptz, timestamptz, text, uuid,
  text) from public, anon;
revoke execute on function public.form_action_purchase_draft(
  uuid, text, text, uuid, jsonb, numeric) from public, anon;
revoke execute on function public.form_action_create_task(
  uuid, text, text, text, uuid, timestamptz, uuid, uuid)
  from public, anon;

grant execute on function public.form_grid_heatmap(
  uuid, text, text) to authenticated;
grant execute on function public.form_action_create_event(
  uuid, text, text, text, text, timestamptz, timestamptz, text,
  uuid, boolean, text) to authenticated;
grant execute on function public.form_action_presence_event(
  uuid, text, text, text, timestamptz, timestamptz, text, uuid,
  text) to authenticated;
grant execute on function public.form_action_purchase_draft(
  uuid, text, text, uuid, jsonb, numeric) to authenticated;
grant execute on function public.form_action_create_task(
  uuid, text, text, text, uuid, timestamptz, uuid, uuid)
  to authenticated;
