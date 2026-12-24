-- Calangoverso — 0023: Membros/LGPD, Fase 7 (2026-12-24).
-- Aditiva. Fecha três lacunas reais do módulo de Membros sem enfraquecer
-- nada da 0012/0018:
--
-- 1. Solicitações do titular com fluxo completo e decisão registrada:
--    member_data_requests ganha status 'em_analise' e os campos de decisão
--    (decision_note/decided_by/decided_at). Um trigger impõe as transições
--    no banco (espelho de canTransitionDataRequest em lib/members.ts):
--    decidida é imutável; o titular só conclui a própria solicitação de
--    ATUALIZAÇÃO (nunca decide a própria correção/exclusão — a policy de
--    update da 0012 permitia isso); decisão de EXCLUSÃO é só da Capitania
--    (guardiã dos dados sensíveis; nem Administrador/Gerente); decisão da
--    gestão exige justificativa. Nada é apagado pela solicitação: atender
--    uma exclusão registra a DECISÃO; a remoção é ato separado.
--    Sem policy de delete (como na 0012): solicitação não se apaga.
--
-- 2. Política de privacidade declarada e configurável:
--    member_privacy_policy (linha única) com finalidade, retenção e base
--    legal VISÍVEIS para qualquer membro ativo e editáveis só pela
--    Capitania. O texto semeado NÃO inventa prazo nem base legal: declara
--    "ainda não definido" até a equipe decidir (pendência registrada).
--
-- Sem permissão nova: tratativa usa members.manage (0012) e a decisão de
-- exclusão/política usa o cargo capitania, como a guarda de saúde já faz.

-- ---------------------------------------------------------------------------
-- 1. Decisão registrada nas solicitações do titular
-- ---------------------------------------------------------------------------
alter table public.member_data_requests
  add column if not exists decision_note text,
  add column if not exists decided_by uuid
    references public.profiles (id) on delete set null,
  add column if not exists decided_at timestamptz;

alter table public.member_data_requests
  drop constraint if exists member_data_requests_status_check;
alter table public.member_data_requests
  add constraint member_data_requests_status_check
    check (status in ('aberta', 'em_analise', 'atendida', 'recusada'));

create or replace function public.guard_member_data_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_is_self boolean;
  v_can_manage boolean;
  v_is_capitania boolean;
begin
  if tg_op = 'INSERT' then
    -- Solicitação nasce aberta e sem decisão, venha de onde vier.
    if new.status <> 'aberta'
       or new.decision_note is not null
       or new.decided_by is not null
       or new.decided_at is not null then
      raise exception 'Solicitação de dados nasce aberta e sem decisão.';
    end if;
    return new;
  end if;

  -- Identidade da solicitação é imutável.
  if new.member_id is distinct from old.member_id
     or new.requested_by is distinct from old.requested_by
     or new.kind is distinct from old.kind
     or new.message is distinct from old.message
     or new.created_at is distinct from old.created_at then
    raise exception 'Solicitação de dados: titular, tipo e mensagem são imutáveis.';
  end if;

  -- Decidida não muda mais (histórico da decisão é permanente).
  if old.status in ('atendida', 'recusada') then
    raise exception 'Solicitação já decidida (%) é imutável.', old.status;
  end if;
  if new.status = 'aberta' or new.status = old.status then
    raise exception 'Transição de solicitação inválida: % -> %.',
      old.status, new.status;
  end if;

  -- Sessão nula = service_role/manutenção: transições acima valem, o
  -- recorte por ator abaixo é de usuário autenticado.
  if v_actor is not null then
    v_is_self := v_actor = old.member_id;
    v_can_manage := public.has_permission('members.manage');
    select exists (
      select 1
      from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      join public.profiles p on p.id = ur.user_id
      where ur.user_id = v_actor and r.slug = 'capitania'
        and p.status = 'ativo'
    ) into v_is_capitania;

    if v_is_self and not v_can_manage then
      -- Titular só conclui a própria atualização de cadastro.
      if not (old.kind = 'atualizacao' and new.status = 'atendida') then
        raise exception
          'O titular não decide a própria solicitação de correção/exclusão.';
      end if;
    elsif not v_can_manage then
      raise exception 'Sem permissão para tratar solicitações de dados.';
    elsif old.kind = 'exclusao' and new.status <> 'em_analise'
          and not v_is_capitania then
      raise exception 'Decisão de exclusão de dados é só da Capitania.';
    end if;

    -- Decisão da gestão exige justificativa registrada (sem valor de dado).
    if new.status in ('atendida', 'recusada') and not v_is_self
       and coalesce(btrim(new.decision_note), '') = '' then
      raise exception 'Decisão de solicitação exige justificativa registrada.';
    end if;
  end if;

  if new.status in ('atendida', 'recusada') then
    -- Autor/data da decisão são do servidor, nunca do cliente.
    new.decided_by := coalesce(v_actor, new.decided_by);
    new.decided_at := now();
  else
    new.decision_note := null;
    new.decided_by := null;
    new.decided_at := null;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

revoke execute on function public.guard_member_data_request()
  from anon, public;

drop trigger if exists guard_member_data_request_trg
  on public.member_data_requests;
create trigger guard_member_data_request_trg
  before insert or update on public.member_data_requests
  for each row execute function public.guard_member_data_request();

comment on column public.member_data_requests.decision_note is
  'Justificativa da decisão (0023). Nunca contém o valor de nenhum dado.';
comment on column public.member_data_requests.decided_by is
  'Quem decidiu (gravado pelo trigger a partir de auth.uid()).';
comment on column public.member_data_requests.decided_at is
  'Quando foi decidida (gravado pelo trigger).';

-- ---------------------------------------------------------------------------
-- 2. Política de privacidade declarada (linha única, só Capitania edita)
-- ---------------------------------------------------------------------------
create table if not exists public.member_privacy_policy (
  id boolean primary key default true check (id),
  purpose_text text not null,
  retention_text text not null,
  legal_basis_text text not null,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

-- Texto inicial honesto: finalidade real do módulo; retenção e base legal
-- declaradas como NÃO definidas (a equipe decide e a Capitania registra).
insert into public.member_privacy_policy
  (id, purpose_text, retention_text, legal_basis_text)
values (
  true,
  'Gestão interna da equipe e segurança em oficina, viagem e competição: '
  || 'identificação, contato, e — só com permissão própria — documentos, '
  || 'saúde autodeclarada e contato de emergência.',
  'Prazo de retenção ainda não definido pela equipe. Até a definição, '
  || 'nenhum dado é apagado automaticamente e toda exclusão exige decisão '
  || 'registrada da Capitania.',
  'Base legal ainda não definida pela equipe (a registrar aqui após a '
  || 'decisão, sem presumir enquadramento).'
)
on conflict (id) do nothing;

alter table public.member_privacy_policy enable row level security;

-- Política é para ser lida: qualquer membro autenticado vê o texto vigente.
drop policy if exists member_privacy_policy_select
  on public.member_privacy_policy;
create policy member_privacy_policy_select on public.member_privacy_policy
  for select to authenticated
  using (auth.uid() is not null);

-- Só a Capitania (cargo ativo) cria/edita. Sem policy de delete.
drop policy if exists member_privacy_policy_insert
  on public.member_privacy_policy;
create policy member_privacy_policy_insert on public.member_privacy_policy
  for insert to authenticated
  with check (auth.uid() is not null and exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = auth.uid() and r.slug = 'capitania'
      and p.status = 'ativo'));

drop policy if exists member_privacy_policy_update
  on public.member_privacy_policy;
create policy member_privacy_policy_update on public.member_privacy_policy
  for update to authenticated
  using (auth.uid() is not null and exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = auth.uid() and r.slug = 'capitania'
      and p.status = 'ativo'))
  with check (auth.uid() is not null and exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = auth.uid() and r.slug = 'capitania'
      and p.status = 'ativo'));

-- Grants explícitos (a 0014 já cobre via default privileges; aqui fica
-- declarado e sem delete para authenticated).
revoke all on public.member_privacy_policy from anon;
grant select, insert, update on public.member_privacy_policy
  to authenticated;
grant all on public.member_privacy_policy to service_role;

comment on table public.member_privacy_policy is
  'Política de privacidade declarada dos dados de membros (0023): '
  'finalidade, retenção e base legal visíveis à equipe; só a Capitania '
  'edita. Texto inicial declara retenção/base legal como não definidas.';
