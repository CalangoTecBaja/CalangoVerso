-- Calangoverso: 0051, planos de patrocínio Bronze, Prata, Ouro e
-- Diamante vinculados às empresas na aba Patrocínios da Gestão.
--
-- Catálogo fixo de quatro planos, editável por quem gerencia
-- patrocínios: nível de contribuição esperado em texto qualitativo,
-- cor de identidade, ordem e contrapartidas do plano. Nenhum valor
-- é inventado: descrição e contrapartidas nascem vazias, declaradas
-- na tela para a equipe preencher. O valor esperado em dinheiro,
-- quando a equipe definir, mora em tabela restrita com a mesma
-- leitura do valor financeiro da 0046, nunca na linha pública do
-- plano.
--
-- Empresa ganha plan_id e histórico de troca de plano por gatilho.
-- As contrapartidas ativas do plano aderido viram checklist da
-- empresa por gatilho, com título em retrato: marcar entregue ou
-- pendente não apaga contrapartida própria já registrada nas
-- contribuições, e trocar de plano soma as contrapartidas novas sem
-- apagar as já herdadas nem o estado delas.
--
-- Valor financeiro continua fonte única no Financeiro (0046): plano
-- não projeta lançamento nem expõe valor para quem não tem acesso.
-- Escrita cercada pela H3 na área patrocinio.
--
-- Aditiva e idempotente. SCHEMA_MIGRATION continua 0050 até Marcelo
-- aplicar e confirmar.

-- ---------------------------------------------------------------------------
-- 1. Catálogo de planos, valor esperado restrito e contrapartidas
-- ---------------------------------------------------------------------------
create table if not exists public.sponsorship_plans (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug in (
    'bronze', 'prata', 'ouro', 'diamante')),
  name text not null,
  sort_order integer not null,
  color text not null check (color ~ '^#[0-9A-Fa-f]{6}$'),
  contribution_description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sponsorship_plan_amounts (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null unique
    references public.sponsorship_plans (id) on delete cascade,
  expected_amount numeric not null check (expected_amount >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sponsorship_plan_counterparties (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null
    references public.sponsorship_plans (id) on delete cascade,
  title text not null check (length(trim(title)) > 0),
  description text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists sponsorship_plan_counterparties_title_uidx
  on public.sponsorship_plan_counterparties (plan_id, lower(trim(title)));
create index if not exists sponsorship_plan_counterparties_plan_idx
  on public.sponsorship_plan_counterparties (plan_id, sort_order);

-- Quatro planos sem valor nem contrapartida inventados: a equipe
-- preenche nível esperado e contrapartidas na aba.
insert into public.sponsorship_plans (slug, name, sort_order, color)
values
  ('bronze', 'Bronze', 1, '#CD7F32'),
  ('prata', 'Prata', 2, '#9CA3AF'),
  ('ouro', 'Ouro', 3, '#D4AF37'),
  ('diamante', 'Diamante', 4, '#38BDF8')
on conflict (slug) do nothing;

comment on table public.sponsorship_plans is
  'Planos de patrocinio Bronze, Prata, Ouro e Diamante (0051). '
  'Catalogo editavel por quem gerencia patrocinios; nivel esperado '
  'em texto qualitativo, sem valor na linha publica.';
comment on table public.sponsorship_plan_amounts is
  'Valor esperado do plano (0051), com a leitura restrita do valor '
  'financeiro. Plano nao projeta lancamento no Financeiro.';
comment on table public.sponsorship_plan_counterparties is
  'Contrapartidas do plano (0051), herdadas como checklist da '
  'empresa vinculada sem apagar contrapartida propria.';

-- ---------------------------------------------------------------------------
-- 2. Vínculo da empresa, histórico e checklist herdado
-- ---------------------------------------------------------------------------
alter table public.sponsors
  add column if not exists plan_id uuid
    references public.sponsorship_plans (id) on delete set null;

create index if not exists sponsors_plan_idx
  on public.sponsors (plan_id, status, name);

create table if not exists public.sponsor_plan_history (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid not null
    references public.sponsors (id) on delete cascade,
  from_plan_id uuid
    references public.sponsorship_plans (id) on delete set null,
  to_plan_id uuid
    references public.sponsorship_plans (id) on delete set null,
  note text,
  changed_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists sponsor_plan_history_sponsor_idx
  on public.sponsor_plan_history (sponsor_id, created_at desc);

create table if not exists public.sponsor_plan_counterparties (
  id uuid primary key default gen_random_uuid(),
  sponsor_id uuid not null
    references public.sponsors (id) on delete cascade,
  plan_counterparty_id uuid
    references public.sponsorship_plan_counterparties (id)
    on delete set null,
  title text not null check (length(trim(title)) > 0),
  status text not null default 'pendente' check (status in (
    'pendente', 'entregue', 'nao_aplica')),
  due_at date,
  delivered_at date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists sponsor_plan_counterparties_link_uidx
  on public.sponsor_plan_counterparties (sponsor_id, plan_counterparty_id)
  where plan_counterparty_id is not null;
create index if not exists sponsor_plan_counterparties_sponsor_idx
  on public.sponsor_plan_counterparties (sponsor_id, status);

comment on table public.sponsor_plan_history is
  'Historico de troca de plano do patrocinador (0051), gravado pelo '
  'banco a cada vinculo ou troca.';
comment on table public.sponsor_plan_counterparties is
  'Checklist de contrapartidas herdadas do plano (0051), com titulo '
  'em retrato. Contrapartida propria das contribuicoes nao e tocada.';

-- Herda as contrapartidas ativas do plano para uma empresa, sem
-- duplicar nem apagar linha ou estado já existente.
create or replace function public.inherit_sponsor_plan_counterparties(
  p_sponsor_id uuid,
  p_plan_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_sponsor_id is null or p_plan_id is null then
    return;
  end if;
  insert into public.sponsor_plan_counterparties (
    sponsor_id, plan_counterparty_id, title)
  select p_sponsor_id, pc.id, pc.title
    from public.sponsorship_plan_counterparties pc
   where pc.plan_id = p_plan_id
     and pc.is_active
  on conflict (sponsor_id, plan_counterparty_id)
    where plan_counterparty_id is not null
  do nothing;
end;
$$;

revoke execute on function public.inherit_sponsor_plan_counterparties(
  uuid, uuid) from public, anon, authenticated;

create or replace function public.record_sponsor_plan_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.plan_id is not null then
      insert into public.sponsor_plan_history (
        sponsor_id, from_plan_id, to_plan_id, changed_by)
      values (new.id, null, new.plan_id, auth.uid());
      perform public.inherit_sponsor_plan_counterparties(
        new.id, new.plan_id);
    end if;
  elsif new.plan_id is distinct from old.plan_id then
    insert into public.sponsor_plan_history (
      sponsor_id, from_plan_id, to_plan_id, changed_by)
    values (new.id, old.plan_id, new.plan_id, auth.uid());
    perform public.inherit_sponsor_plan_counterparties(
      new.id, new.plan_id);
  end if;
  return new;
end;
$$;

drop trigger if exists record_sponsor_plan_change on public.sponsors;
create trigger record_sponsor_plan_change
  after insert or update of plan_id on public.sponsors
  for each row execute function public.record_sponsor_plan_change();

-- Contrapartida nova ou reativada no plano entra no checklist de
-- quem já aderiu; título editado atualiza o retrato sem mexer no
-- estado. Desativar ou excluir não apaga checklist já herdado.
create or replace function public.sync_plan_counterparty_checklist()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
begin
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.is_active
      and (not old.is_active or new.plan_id is distinct from old.plan_id)) then
    for r in
      select id from public.sponsors where plan_id = new.plan_id
    loop
      perform public.inherit_sponsor_plan_counterparties(r.id, new.plan_id);
    end loop;
  end if;
  if tg_op = 'UPDATE' and new.title is distinct from old.title then
    update public.sponsor_plan_counterparties
       set title = new.title
     where plan_counterparty_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists sync_plan_counterparty_checklist
  on public.sponsorship_plan_counterparties;
create trigger sync_plan_counterparty_checklist
  after insert or update on public.sponsorship_plan_counterparties
  for each row execute function public.sync_plan_counterparty_checklist();

drop trigger if exists sponsorship_plans_touch_updated_at
  on public.sponsorship_plans;
create trigger sponsorship_plans_touch_updated_at
  before update on public.sponsorship_plans
  for each row execute function public.touch_updated_at();

drop trigger if exists sponsorship_plan_amounts_touch_updated_at
  on public.sponsorship_plan_amounts;
create trigger sponsorship_plan_amounts_touch_updated_at
  before update on public.sponsorship_plan_amounts
  for each row execute function public.touch_updated_at();

drop trigger if exists sponsorship_plan_counterparties_touch_updated_at
  on public.sponsorship_plan_counterparties;
create trigger sponsorship_plan_counterparties_touch_updated_at
  before update on public.sponsorship_plan_counterparties
  for each row execute function public.touch_updated_at();

drop trigger if exists sponsor_plan_counterparties_touch_updated_at
  on public.sponsor_plan_counterparties;
create trigger sponsor_plan_counterparties_touch_updated_at
  before update on public.sponsor_plan_counterparties
  for each row execute function public.touch_updated_at();

-- Cerca H3: plano, contrapartida do plano e checklist são área
-- patrocinio. Valor esperado e histórico nascem da RPC ou do
-- gatilho da ação principal já cercada.
drop trigger if exists scope_fence_sponsorship_plans
  on public.sponsorship_plans;
create trigger scope_fence_sponsorship_plans
  before insert or update or delete on public.sponsorship_plans
  for each row execute function public.scope_fence_trigger('patrocinio');

drop trigger if exists scope_fence_sponsorship_plan_counterparties
  on public.sponsorship_plan_counterparties;
create trigger scope_fence_sponsorship_plan_counterparties
  before insert or update or delete
  on public.sponsorship_plan_counterparties
  for each row execute function public.scope_fence_trigger('patrocinio');

drop trigger if exists scope_fence_sponsor_plan_counterparties
  on public.sponsor_plan_counterparties;
create trigger scope_fence_sponsor_plan_counterparties
  before insert or update or delete on public.sponsor_plan_counterparties
  for each row execute function public.scope_fence_trigger('patrocinio');

-- ---------------------------------------------------------------------------
-- 3. RPC de edição do plano: catálogo e valor restrito numa transação
-- ---------------------------------------------------------------------------
create or replace function public.save_sponsorship_plan(
  p_plan_id uuid,
  p_name text,
  p_color text,
  p_contribution_description text,
  p_expected_amount numeric,
  p_counterparties text[],
  p_clear_expected boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_title text;
  v_order integer := 0;
begin
  if auth.uid() is null
     or not (
       public.has_permission('sponsors.manage')
       or public.actor_in_nucleo('patrocinios-parcerias')) then
    raise exception
      'Sem permissão para gerenciar planos de patrocínio.';
  end if;
  if not exists (
    select 1 from public.sponsorship_plans where id = p_plan_id) then
    raise exception 'Plano de patrocínio não encontrado.';
  end if;
  if p_color is null or p_color !~ '^#[0-9A-Fa-f]{6}$' then
    raise exception 'Informe a cor do plano em hexadecimal.';
  end if;
  if p_expected_amount is not null and p_expected_amount < 0 then
    raise exception 'O valor esperado do plano não pode ser negativo.';
  end if;

  update public.sponsorship_plans
     set name = coalesce(nullif(trim(p_name), ''), name),
         color = p_color,
         contribution_description =
           nullif(trim(p_contribution_description), '')
   where id = p_plan_id;

  -- Nulo sem p_clear_expected mantem o valor: quem edita o plano sem
  -- acesso ao Financeiro nao apaga o que nao pode ver.
  if p_expected_amount is null and p_clear_expected then
    delete from public.sponsorship_plan_amounts
     where plan_id = p_plan_id;
  elsif p_expected_amount is not null then
    insert into public.sponsorship_plan_amounts (
      plan_id, expected_amount)
    values (p_plan_id, p_expected_amount)
    on conflict (plan_id)
    do update set expected_amount = excluded.expected_amount;
  end if;

  -- Contrapartidas do plano: a lista enviada é a vigente. Título que
  -- saiu desativa em vez de apagar, preservando checklist herdado;
  -- título novo entra e o gatilho herda para quem já aderiu.
  update public.sponsorship_plan_counterparties pc
     set is_active = false
   where pc.plan_id = p_plan_id
     and pc.is_active
     and not exists (
       select 1 from unnest(coalesce(p_counterparties, '{}')) as t(title)
        where lower(trim(t.title)) = lower(trim(pc.title)));
  foreach v_title in array coalesce(p_counterparties, '{}')
  loop
    v_title := trim(v_title);
    if v_title = '' then
      continue;
    end if;
    v_order := v_order + 1;
    insert into public.sponsorship_plan_counterparties (
      plan_id, title, sort_order, is_active)
    values (p_plan_id, v_title, v_order, true)
    on conflict (plan_id, lower(trim(title)))
    do update set is_active = true,
                  sort_order = excluded.sort_order;
  end loop;
  return p_plan_id;
end;
$$;

revoke execute on function public.save_sponsorship_plan(
  uuid, text, text, text, numeric, text[], boolean) from public, anon;
grant execute on function public.save_sponsorship_plan(
  uuid, text, text, text, numeric, text[], boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. RLS e grants
-- ---------------------------------------------------------------------------
alter table public.sponsorship_plans enable row level security;
alter table public.sponsorship_plan_amounts enable row level security;
alter table public.sponsorship_plan_counterparties
  enable row level security;
alter table public.sponsor_plan_history enable row level security;
alter table public.sponsor_plan_counterparties enable row level security;

-- Leitura da equipe: plano, contrapartidas do plano, vínculo,
-- histórico e checklist. Valor esperado segue restrito.
drop policy if exists sponsorship_plans_select
  on public.sponsorship_plans;
create policy sponsorship_plans_select on public.sponsorship_plans
  for select to authenticated
  using (
    public.has_permission('dashboard.view')
    or public.actor_in_nucleo('patrocinios-parcerias'));
-- Escrita só pela RPC, que grava valor restrito na mesma transação.

drop policy if exists sponsorship_plan_amounts_select
  on public.sponsorship_plan_amounts;
create policy sponsorship_plan_amounts_select
  on public.sponsorship_plan_amounts
  for select to authenticated
  using (
    public.has_permission('finance.view')
    or public.has_permission('sponsors.manage')
    or public.actor_in_nucleo('patrocinios-parcerias'));
-- Valor esperado só muda pela RPC do plano.

drop policy if exists sponsorship_plan_counterparties_select
  on public.sponsorship_plan_counterparties;
create policy sponsorship_plan_counterparties_select
  on public.sponsorship_plan_counterparties
  for select to authenticated
  using (
    public.has_permission('dashboard.view')
    or public.actor_in_nucleo('patrocinios-parcerias'));
-- Escrita só pela RPC do plano.

drop policy if exists sponsor_plan_history_select
  on public.sponsor_plan_history;
create policy sponsor_plan_history_select
  on public.sponsor_plan_history
  for select to authenticated
  using (
    public.has_permission('dashboard.view')
    or public.actor_in_nucleo('patrocinios-parcerias'));
-- Histórico nasce só do gatilho de troca de plano.

drop policy if exists sponsor_plan_counterparties_select
  on public.sponsor_plan_counterparties;
create policy sponsor_plan_counterparties_select
  on public.sponsor_plan_counterparties
  for select to authenticated
  using (
    public.has_permission('dashboard.view')
    or public.actor_in_nucleo('patrocinios-parcerias'));
drop policy if exists sponsor_plan_counterparties_insert
  on public.sponsor_plan_counterparties;
create policy sponsor_plan_counterparties_insert
  on public.sponsor_plan_counterparties
  for insert to authenticated
  with check (
    public.has_permission('sponsors.manage')
    or public.actor_in_nucleo('patrocinios-parcerias'));
drop policy if exists sponsor_plan_counterparties_update
  on public.sponsor_plan_counterparties;
create policy sponsor_plan_counterparties_update
  on public.sponsor_plan_counterparties
  for update to authenticated
  using (
    public.has_permission('sponsors.manage')
    or public.actor_in_nucleo('patrocinios-parcerias'))
  with check (
    public.has_permission('sponsors.manage')
    or public.actor_in_nucleo('patrocinios-parcerias'));
drop policy if exists sponsor_plan_counterparties_delete
  on public.sponsor_plan_counterparties;
create policy sponsor_plan_counterparties_delete
  on public.sponsor_plan_counterparties
  for delete to authenticated
  using (
    public.has_permission('sponsors.manage')
    or public.actor_in_nucleo('patrocinios-parcerias'));

revoke all on public.sponsorship_plans from anon;
revoke all on public.sponsorship_plan_amounts from anon;
revoke all on public.sponsorship_plan_counterparties from anon;
revoke all on public.sponsor_plan_history from anon;
revoke all on public.sponsor_plan_counterparties from anon;
grant select on public.sponsorship_plans to authenticated;
revoke insert, update, delete
  on public.sponsorship_plans from authenticated;
grant select on public.sponsorship_plan_amounts to authenticated;
revoke insert, update, delete
  on public.sponsorship_plan_amounts from authenticated;
grant select on public.sponsorship_plan_counterparties to authenticated;
revoke insert, update, delete
  on public.sponsorship_plan_counterparties from authenticated;
grant select on public.sponsor_plan_history to authenticated;
revoke insert, update, delete
  on public.sponsor_plan_history from authenticated;
grant select, insert, update, delete
  on public.sponsor_plan_counterparties to authenticated;
grant all on public.sponsorship_plans to service_role;
grant all on public.sponsorship_plan_amounts to service_role;
grant all on public.sponsorship_plan_counterparties to service_role;
grant all on public.sponsor_plan_history to service_role;
grant all on public.sponsor_plan_counterparties to service_role;

-- Rollback: remover plan_id de sponsors apaga o vínculo, não as
-- empresas nem a verba. Checklist e histórico caem com as tabelas
-- novas; contrapartida própria das contribuições fica intacta.
