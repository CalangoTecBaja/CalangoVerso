-- Calangoverso: 0046, Patrocínios na Gestão com fonte única.
--
-- A Gestão passa a ser a casa do relacionamento: empresa, status
-- (ativo, em negociação, não renovou, encerrado, recusado), período,
-- contato restrito, o que foi patrocinado por tipo (financeiro,
-- materiais, licenças, mentoria, serviços, equipamentos, outro),
-- contrapartidas e histórico de status.
--
-- O Financeiro não ganha cadastro paralelo: contribuição financeira
-- confirmada ou recebida projeta um único lançamento em
-- financial_transactions, ligado por sponsorship_contribution_id e
-- travado para edição manual. Pipeline em negociação fica só como
-- valor restrito, sem inflar o previsto. Lançamento antigo de
-- categoria Patrocínio sem vínculo é preservado como legado e entra
-- uma vez nos totais; quando o valor migrado casa sem ambiguidade
-- com um lançamento existente, ele é ligado em vez de duplicado.
--
-- Leitura da equipe: empresa, status, período, tipo e descrição.
-- Contato e valor financeiro seguem restritos: contato para quem
-- gerencia patrocínio ou é do núcleo Patrocínios e Parcerias; valor
-- para finance.view, sponsors.manage ou o núcleo. Escrita cercada
-- pela H3 na área patrocinio, como patrocinador já era.
--
-- Aditiva e idempotente. SCHEMA_MIGRATION continua 0045 até Marcelo
-- aplicar e confirmar.

-- ---------------------------------------------------------------------------
-- 1. Patrocinador: status canônico e período
-- ---------------------------------------------------------------------------
alter table public.sponsors
  add column if not exists status text,
  add column if not exists starts_at date,
  add column if not exists ends_at date,
  add column if not exists renewal_at date;

update public.sponsors
   set status = case stage
     when 'fechado' then 'ativo'
     when 'encerrado' then 'encerrado'
     else 'negociacao'
   end
 where status is null;

alter table public.sponsors
  alter column status set default 'negociacao',
  alter column status set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'sponsors_status_check'
       and conrelid = 'public.sponsors'::regclass
  ) then
    alter table public.sponsors
      add constraint sponsors_status_check
      check (status in (
        'ativo', 'negociacao', 'nao_renovou', 'encerrado', 'recusado'));
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'sponsors_period_check'
       and conrelid = 'public.sponsors'::regclass
  ) then
    alter table public.sponsors
      add constraint sponsors_period_check
      check (starts_at is null or ends_at is null or ends_at >= starts_at);
  end if;
end;
$$;

create index if not exists sponsors_status_idx
  on public.sponsors (status, name);

-- ---------------------------------------------------------------------------
-- 2. Contato restrito, contribuições, valor financeiro e histórico
-- ---------------------------------------------------------------------------
create table if not exists public.sponsor_contacts (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid not null unique
    references public.sponsors (id) on delete cascade,
  contact_name text,
  contact_email text,
  contact_phone text,
  private_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sponsorship_contributions (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid not null
    references public.sponsors (id) on delete cascade,
  kind text not null check (kind in (
    'financeiro', 'materiais', 'licencas', 'mentoria',
    'servicos', 'equipamentos', 'outro')),
  description text,
  estimated_value numeric check (
    estimated_value is null or estimated_value >= 0),
  status text not null default 'previsto' check (status in (
    'previsto', 'confirmado', 'entregue', 'cancelado')),
  starts_at date,
  ends_at date,
  received_at date,
  counterparty_promised text,
  counterparty_status text not null default 'nao_aplica' check (
    counterparty_status in ('nao_aplica', 'pendente', 'entregue')),
  counterparty_due_at date,
  counterparty_delivered_at date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (starts_at is null or ends_at is null or ends_at >= starts_at),
  check (kind <> 'financeiro' or estimated_value is null)
);

create index if not exists sponsorship_contributions_sponsor_idx
  on public.sponsorship_contributions (sponsor_id, kind, status);
create index if not exists sponsorship_contributions_counterparty_idx
  on public.sponsorship_contributions (counterparty_status, counterparty_due_at);

create table if not exists public.sponsorship_financial_amounts (
  id uuid primary key default gen_random_uuid(),
  contribution_id uuid not null unique
    references public.sponsorship_contributions (id) on delete cascade,
  amount numeric not null check (amount >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sponsor_status_history (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid not null
    references public.sponsors (id) on delete cascade,
  from_status text,
  to_status text not null check (to_status in (
    'ativo', 'negociacao', 'nao_renovou', 'encerrado', 'recusado')),
  note text,
  changed_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists sponsor_status_history_sponsor_idx
  on public.sponsor_status_history (sponsor_id, created_at desc);

alter table public.financial_transactions
  add column if not exists sponsor_id uuid
    references public.sponsors (id) on delete set null,
  add column if not exists sponsorship_contribution_id uuid
    references public.sponsorship_contributions (id) on delete cascade;

create unique index if not exists financial_sponsorship_contribution_uidx
  on public.financial_transactions (sponsorship_contribution_id)
  where sponsorship_contribution_id is not null;
create index if not exists financial_sponsor_idx
  on public.financial_transactions (sponsor_id)
  where sponsor_id is not null;

comment on table public.sponsorship_contributions is
  'O que cada empresa patrocinou, por tipo (0046). Fonte unica na '
  'Gestao; financeiro confirmado ou recebido projeta um lancamento '
  'ligado no Financeiro, sem cadastro duplicado.';
comment on table public.sponsor_contacts is
  'Contato restrito do patrocinador (0046). Fora da leitura geral '
  'da equipe e fora do CalangoGPT.';
comment on table public.sponsorship_financial_amounts is
  'Valor da contribuicao financeira (0046), com a permissao do '
  'Financeiro, de quem gerencia patrocinio ou do nucleo.';

-- ---------------------------------------------------------------------------
-- 3. Migração do funil existente, sem duplicar lançamento
-- ---------------------------------------------------------------------------
insert into public.sponsor_contacts (
  sponsor_id, contact_name, contact_email, private_notes)
select id, contact_name, contact_email, notes
  from public.sponsors
 where contact_name is not null
    or contact_email is not null
    or notes is not null
on conflict (sponsor_id) do nothing;

insert into public.sponsor_status_history (
  sponsor_id, from_status, to_status, note, created_at)
select s.id, null, s.status,
       'Status migrado da etapa do funil.', s.created_at
  from public.sponsors s
 where not exists (
   select 1 from public.sponsor_status_history h
    where h.sponsor_id = s.id);

-- Valor estimado antigo vira contribuição financeira. Fechado e
-- encerrado entram como entregue; o resto é pipeline previsto.
insert into public.sponsorship_contributions (
  sponsor_id, kind, description, status, created_at)
select s.id, 'financeiro',
       'Valor estimado migrado do funil de patrocínios.',
       case when s.stage in ('fechado', 'encerrado')
         then 'entregue' else 'previsto' end,
       s.created_at
  from public.sponsors s
 where coalesce(s.estimated_value, 0) > 0
   and not exists (
     select 1 from public.sponsorship_contributions c
      where c.sponsor_id = s.id
        and c.description =
          'Valor estimado migrado do funil de patrocínios.');

insert into public.sponsorship_financial_amounts (contribution_id, amount)
select c.id, s.estimated_value
  from public.sponsorship_contributions c
  join public.sponsors s on s.id = c.sponsor_id
 where c.description = 'Valor estimado migrado do funil de patrocínios.'
   and coalesce(s.estimated_value, 0) > 0
on conflict (contribution_id) do nothing;

-- Contribuição entregue projeta lançamento. Se existe um único
-- lançamento antigo de Patrocínio com o mesmo valor realizado e um
-- único patrocinador migrado nesse valor, liga o existente. Sem
-- casamento inequívoco, cria a projeção uma vez.
do $$
declare
  r record;
  v_candidates integer;
  v_sponsors_same_amount integer;
  v_transaction_id uuid;
begin
  for r in
    select c.id as contribution_id, c.sponsor_id, s.name,
           a.amount, s.created_at
      from public.sponsorship_contributions c
      join public.sponsors s on s.id = c.sponsor_id
      join public.sponsorship_financial_amounts a
        on a.contribution_id = c.id
     where c.kind = 'financeiro'
       and c.status = 'entregue'
       and not exists (
         select 1 from public.financial_transactions t
          where t.sponsorship_contribution_id = c.id)
  loop
    select count(*) into v_candidates
      from public.financial_transactions t
     where t.sponsorship_contribution_id is null
       and t.sponsor_id is null
       and t.type = 'receita'
       and lower(translate(t.category,
             'áàâãéêíóôõúçÁÀÂÃÉÊÍÓÔÕÚÇ',
             'aaaaeeioooucAAAAEEIOOOUC')) = 'patrocinio'
       and t.status = 'realizado'
       and t.amount = r.amount;
    select count(*) into v_sponsors_same_amount
      from public.sponsorship_contributions c2
      join public.sponsorship_financial_amounts a2
        on a2.contribution_id = c2.id
     where c2.kind = 'financeiro'
       and c2.status = 'entregue'
       and a2.amount = r.amount;
    if v_candidates = 1 and v_sponsors_same_amount = 1 then
      select t.id into v_transaction_id
        from public.financial_transactions t
       where t.sponsorship_contribution_id is null
         and t.sponsor_id is null
         and t.type = 'receita'
         and lower(translate(t.category,
               'áàâãéêíóôõúçÁÀÂÃÉÊÍÓÔÕÚÇ',
               'aaaaeeioooucAAAAEEIOOOUC')) = 'patrocinio'
         and t.status = 'realizado'
         and t.amount = r.amount;
      update public.financial_transactions
         set sponsor_id = r.sponsor_id,
             sponsorship_contribution_id = r.contribution_id
       where id = v_transaction_id;
    else
      insert into public.financial_transactions (
        description, category, type, amount, status,
        sponsor_id, sponsorship_contribution_id, created_at)
      values (
        'Patrocínio de ' || r.name, 'Patrocínio', 'receita',
        r.amount, 'realizado', r.sponsor_id, r.contribution_id,
        r.created_at);
    end if;
  end loop;
end;
$$;

-- Contato, observação e valor saem da linha pública do patrocinador.
update public.sponsors
   set contact_name = null,
       contact_email = null,
       estimated_value = null,
       notes = null
 where contact_name is not null
    or contact_email is not null
    or estimated_value is not null
    or notes is not null;

-- ---------------------------------------------------------------------------
-- 4. Sincronia status/etapa, histórico e trava do lançamento ligado
-- ---------------------------------------------------------------------------
create or replace function public.sync_sponsor_status_stage()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'UPDATE'
     and new.stage is distinct from old.stage
     and new.status is not distinct from old.status then
    new.status := case new.stage
      when 'fechado' then 'ativo'
      when 'encerrado' then 'encerrado'
      else 'negociacao'
    end;
  end if;
  new.stage := case new.status
    when 'ativo' then 'fechado'
    when 'negociacao' then 'negociacao'
    else 'encerrado'
  end;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists sync_sponsor_status_stage on public.sponsors;
create trigger sync_sponsor_status_stage
  before insert or update on public.sponsors
  for each row execute function public.sync_sponsor_status_stage();

create or replace function public.record_sponsor_status_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.sponsor_status_history (
      sponsor_id, from_status, to_status, changed_by)
    values (new.id, null, new.status, auth.uid());
  elsif new.status is distinct from old.status then
    insert into public.sponsor_status_history (
      sponsor_id, from_status, to_status, changed_by)
    values (new.id, old.status, new.status, auth.uid());
  end if;
  return new;
end;
$$;

drop trigger if exists record_sponsor_status_history on public.sponsors;
create trigger record_sponsor_status_history
  after insert or update of status on public.sponsors
  for each row execute function public.record_sponsor_status_history();

create or replace function public.guard_sponsorship_financial()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if pg_trigger_depth() > 1 then
    return coalesce(new, old);
  end if;
  if coalesce(new.sponsorship_contribution_id,
              old.sponsorship_contribution_id) is not null
     and auth.uid() is not null
     and coalesce(current_setting('app.sponsorship_sync', true), '')
       <> 'on' then
    raise exception
      'Lançamento de patrocínio nasce da Gestão e não edita nem exclui no Financeiro. Ajuste a contribuição em Patrocínios.';
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists guard_sponsorship_financial
  on public.financial_transactions;
create trigger guard_sponsorship_financial
  before insert or update or delete on public.financial_transactions
  for each row execute function public.guard_sponsorship_financial();

drop trigger if exists sponsor_contacts_touch_updated_at
  on public.sponsor_contacts;
create trigger sponsor_contacts_touch_updated_at
  before update on public.sponsor_contacts
  for each row execute function public.touch_updated_at();

drop trigger if exists sponsorship_contributions_touch_updated_at
  on public.sponsorship_contributions;
create trigger sponsorship_contributions_touch_updated_at
  before update on public.sponsorship_contributions
  for each row execute function public.touch_updated_at();

drop trigger if exists sponsorship_financial_amounts_touch_updated_at
  on public.sponsorship_financial_amounts;
create trigger sponsorship_financial_amounts_touch_updated_at
  before update on public.sponsorship_financial_amounts
  for each row execute function public.touch_updated_at();

-- Cerca H3: contribuição e contato são área patrocinio. Valor e
-- histórico nascem só da RPC/gatilho da ação principal já cercada.
drop trigger if exists scope_fence_sponsorship_contributions
  on public.sponsorship_contributions;
create trigger scope_fence_sponsorship_contributions
  before insert or update or delete on public.sponsorship_contributions
  for each row execute function public.scope_fence_trigger('patrocinio');

drop trigger if exists scope_fence_sponsor_contacts
  on public.sponsor_contacts;
create trigger scope_fence_sponsor_contacts
  before insert or update or delete on public.sponsor_contacts
  for each row execute function public.scope_fence_trigger('patrocinio');

-- A projeção financeira é efeito colateral da contribuição cercada:
-- sem esta exceção, o núcleo de Patrocínios geraria aviso de
-- financeiro ou, em trava dura, não conseguiria confirmar a verba.
do $$
declare
  v_def text;
  v_needle text := '  if tg_table_name = ''cad_models''';
  v_exception text :=
    '  if tg_table_name = ''financial_transactions''' || chr(10)
    || '     and (v_row ->> ''sponsorship_contribution_id'') is not null'
    || chr(10)
    || '     and coalesce(current_setting(''app.sponsorship_sync'', true), '''') = ''on'' then'
    || chr(10)
    || '    return coalesce(new, old);' || chr(10)
    || '  end if;' || chr(10);
begin
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname = 'scope_fence_trigger'
     and p.pronargs = 0;
  if v_def is not null
     and position('sponsorship_contribution_id' in v_def) = 0 then
    if position(v_needle in v_def) = 0 then
      raise exception
        'scope_fence_trigger sem o ponto esperado para a exceção de patrocínio.';
    end if;
    execute replace(v_def, v_needle, v_exception || v_needle);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. RPCs de contribuição: escrita única com projeção financeira
-- ---------------------------------------------------------------------------
create or replace function public.save_sponsorship_contribution(
  p_id uuid,
  p_sponsor_id uuid,
  p_kind text,
  p_description text,
  p_estimated_value numeric,
  p_financial_amount numeric,
  p_status text,
  p_starts_at date,
  p_ends_at date,
  p_received_at date,
  p_counterparty_promised text,
  p_counterparty_status text,
  p_counterparty_due_at date,
  p_counterparty_delivered_at date
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := p_id;
  v_sponsor_name text;
  v_amount numeric := p_financial_amount;
  v_tx_status text;
begin
  if auth.uid() is null
     or not (
       public.has_permission('sponsors.manage')
       or public.actor_in_nucleo('patrocinios-parcerias')) then
    raise exception
      'Sem permissão para gerenciar patrocínios.';
  end if;
  select name into v_sponsor_name
    from public.sponsors where id = p_sponsor_id;
  if v_sponsor_name is null then
    raise exception 'Patrocinador não encontrado.';
  end if;
  if p_kind = 'financeiro' and v_amount is null and v_id is not null then
    select amount into v_amount
      from public.sponsorship_financial_amounts
     where contribution_id = v_id;
  end if;
  if p_kind = 'financeiro'
     and (v_amount is null or v_amount < 0) then
    raise exception 'Informe o valor da contribuição financeira.';
  end if;

  if v_id is null then
    insert into public.sponsorship_contributions (
      sponsor_id, kind, description, estimated_value, status,
      starts_at, ends_at, received_at, counterparty_promised,
      counterparty_status, counterparty_due_at,
      counterparty_delivered_at)
    values (
      p_sponsor_id, p_kind, nullif(trim(p_description), ''),
      case when p_kind = 'financeiro' then null
        else p_estimated_value end,
      p_status, p_starts_at, p_ends_at, p_received_at,
      nullif(trim(p_counterparty_promised), ''),
      coalesce(p_counterparty_status, 'nao_aplica'),
      p_counterparty_due_at, p_counterparty_delivered_at)
    returning id into v_id;
  else
    update public.sponsorship_contributions
       set sponsor_id = p_sponsor_id,
           kind = p_kind,
           description = nullif(trim(p_description), ''),
           estimated_value = case when p_kind = 'financeiro'
             then null else p_estimated_value end,
           status = p_status,
           starts_at = p_starts_at,
           ends_at = p_ends_at,
           received_at = p_received_at,
           counterparty_promised =
             nullif(trim(p_counterparty_promised), ''),
           counterparty_status =
             coalesce(p_counterparty_status, 'nao_aplica'),
           counterparty_due_at = p_counterparty_due_at,
           counterparty_delivered_at = p_counterparty_delivered_at
     where id = v_id;
    if not found then
      raise exception 'Contribuição não encontrada.';
    end if;
  end if;

  perform set_config('app.sponsorship_sync', 'on', true);
  if p_kind = 'financeiro' then
    insert into public.sponsorship_financial_amounts (
      contribution_id, amount)
    values (v_id, v_amount)
    on conflict (contribution_id)
    do update set amount = excluded.amount;

    v_tx_status := case p_status
      when 'confirmado' then 'previsto'
      when 'entregue' then 'realizado'
      when 'cancelado' then 'cancelado'
      else null
    end;
    if v_tx_status is null then
      update public.financial_transactions
         set status = 'cancelado'
       where sponsorship_contribution_id = v_id
         and status <> 'cancelado';
    else
      insert into public.financial_transactions (
        description, category, type, amount, status, due_at, paid_at,
        sponsor_id, sponsorship_contribution_id)
      values (
        'Patrocínio de ' || v_sponsor_name
          || case when nullif(trim(p_description), '') is null
               then '' else ': ' || trim(p_description) end,
        'Patrocínio', 'receita', v_amount, v_tx_status,
        case when v_tx_status = 'previsto'
          then coalesce(p_received_at, p_ends_at)::timestamptz end,
        case when v_tx_status = 'realizado'
          then coalesce(p_received_at, current_date)::timestamptz end,
        p_sponsor_id, v_id)
      on conflict (sponsorship_contribution_id)
        where sponsorship_contribution_id is not null
      do update set
        description = excluded.description,
        category = excluded.category,
        type = excluded.type,
        amount = excluded.amount,
        status = excluded.status,
        due_at = excluded.due_at,
        paid_at = excluded.paid_at,
        sponsor_id = excluded.sponsor_id;
    end if;
  else
    delete from public.sponsorship_financial_amounts
     where contribution_id = v_id;
    update public.financial_transactions
       set status = 'cancelado'
     where sponsorship_contribution_id = v_id
       and status <> 'cancelado';
  end if;
  return v_id;
end;
$$;

create or replace function public.delete_sponsorship_contribution(
  p_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null
     or not (
       public.has_permission('sponsors.manage')
       or public.actor_in_nucleo('patrocinios-parcerias')) then
    raise exception
      'Sem permissão para gerenciar patrocínios.';
  end if;
  perform set_config('app.sponsorship_sync', 'on', true);
  delete from public.sponsorship_contributions where id = p_id;
  return found;
end;
$$;

revoke execute on function public.save_sponsorship_contribution(
  uuid, uuid, text, text, numeric, numeric, text, date, date, date,
  text, text, date, date) from public, anon;
grant execute on function public.save_sponsorship_contribution(
  uuid, uuid, text, text, numeric, numeric, text, date, date, date,
  text, text, date, date) to authenticated;
revoke execute on function public.delete_sponsorship_contribution(uuid)
  from public, anon;
grant execute on function public.delete_sponsorship_contribution(uuid)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 6. RLS e grants
-- ---------------------------------------------------------------------------
alter table public.sponsor_contacts enable row level security;
alter table public.sponsorship_contributions enable row level security;
alter table public.sponsorship_financial_amounts enable row level security;
alter table public.sponsor_status_history enable row level security;

-- Leitura da equipe no relacionamento, sem contato e sem valor.
drop policy if exists sponsors_select on public.sponsors;
create policy sponsors_select on public.sponsors
  for select to authenticated
  using (
    public.has_permission('dashboard.view')
    or public.actor_in_nucleo('patrocinios-parcerias'));

drop policy if exists sponsorship_contributions_select
  on public.sponsorship_contributions;
create policy sponsorship_contributions_select
  on public.sponsorship_contributions
  for select to authenticated
  using (
    public.has_permission('dashboard.view')
    or public.actor_in_nucleo('patrocinios-parcerias'));
-- Escrita só pela RPC, que projeta o financeiro na mesma transação.

drop policy if exists sponsor_contacts_select on public.sponsor_contacts;
create policy sponsor_contacts_select on public.sponsor_contacts
  for select to authenticated
  using (
    public.has_permission('sponsors.manage')
    or public.has_permission('finance.view')
    or public.actor_in_nucleo('patrocinios-parcerias'));
drop policy if exists sponsor_contacts_insert on public.sponsor_contacts;
create policy sponsor_contacts_insert on public.sponsor_contacts
  for insert to authenticated
  with check (
    public.has_permission('sponsors.manage')
    or public.actor_in_nucleo('patrocinios-parcerias'));
drop policy if exists sponsor_contacts_update on public.sponsor_contacts;
create policy sponsor_contacts_update on public.sponsor_contacts
  for update to authenticated
  using (
    public.has_permission('sponsors.manage')
    or public.actor_in_nucleo('patrocinios-parcerias'))
  with check (
    public.has_permission('sponsors.manage')
    or public.actor_in_nucleo('patrocinios-parcerias'));
drop policy if exists sponsor_contacts_delete on public.sponsor_contacts;
create policy sponsor_contacts_delete on public.sponsor_contacts
  for delete to authenticated
  using (
    public.has_permission('sponsors.manage')
    or public.actor_in_nucleo('patrocinios-parcerias'));

drop policy if exists sponsorship_financial_amounts_select
  on public.sponsorship_financial_amounts;
create policy sponsorship_financial_amounts_select
  on public.sponsorship_financial_amounts
  for select to authenticated
  using (
    public.has_permission('finance.view')
    or public.has_permission('sponsors.manage')
    or public.actor_in_nucleo('patrocinios-parcerias'));
-- Valor só muda pela RPC da contribuição.

drop policy if exists sponsor_status_history_select
  on public.sponsor_status_history;
create policy sponsor_status_history_select
  on public.sponsor_status_history
  for select to authenticated
  using (
    public.has_permission('dashboard.view')
    or public.actor_in_nucleo('patrocinios-parcerias'));
-- Histórico nasce só do gatilho de status.

revoke all on public.sponsor_contacts from anon;
revoke all on public.sponsorship_contributions from anon;
revoke all on public.sponsorship_financial_amounts from anon;
revoke all on public.sponsor_status_history from anon;
grant select, insert, update, delete
  on public.sponsor_contacts to authenticated;
grant select on public.sponsorship_contributions to authenticated;
revoke insert, update, delete
  on public.sponsorship_contributions from authenticated;
grant select on public.sponsorship_financial_amounts to authenticated;
revoke insert, update, delete
  on public.sponsorship_financial_amounts from authenticated;
grant select on public.sponsor_status_history to authenticated;
revoke insert, update, delete
  on public.sponsor_status_history from authenticated;
grant all on public.sponsor_contacts to service_role;
grant all on public.sponsorship_contributions to service_role;
grant all on public.sponsorship_financial_amounts to service_role;
grant all on public.sponsor_status_history to service_role;

-- Rollback: a projeção financeira ligada continua em
-- financial_transactions se as tabelas novas caírem sem apagar o
-- vínculo antes. Não apagar contribuição com verba sem conferir o
-- lançamento projetado.
