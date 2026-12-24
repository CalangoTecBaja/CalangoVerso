-- Calangoverso — 0007: Repositório de Ideias (RIC) da CalangoTec (2026-12-23).
-- Rode DEPOIS de 0001 → 0002 → 0003 → 0004 → 0005 → 0006. Não quebra as
-- anteriores: só adiciona colunas/sequence/trigger/RPC em public.ideas e
-- migra os valores de status. Nenhuma permissão nova (matriz segue 9 cargos
-- / 44 permissões; Financeiro/Pilotos restritos como estão).
--
-- Conteúdo:
--   1. Nº do RIC sequencial e visível (sequence + unique + imutável).
--   2. Autor nome + cargo (Trainee/Membro/Líder/Gerente/Capitão), como no
--      formulário "Submeter RIC" (autor pode não ter conta na plataforma).
--   3. Adoção: adotante nome + cargo + data (formulário "Adote uma ideia":
--      Nome e Sobrenome, Cargo, Nº do RIC) via RPC adopt_idea, que move a
--      ideia para 'desenvolvimento'. Quem adota em geral não é o autor, por
--      isso a RPC é security definer com is_member() — a RLS de update de
--      ideas continua autor/knowledge.manage.
--   4. Status do RIC substituindo os genéricos da 0006, com migração:
--        nova       → em_espera       (aguardando triagem do responsável)
--        em_analise → desenvolvimento (já sendo trabalhada/avaliada)
--        aprovada   → execucao        (aprovada em reunião entra em prática)
--        arquivada  → velha           (saiu de circulação sem implementar)
--      Novos: em_espera, desenvolvimento, execucao, velha, implementada.
--      "Velha" também é DERIVADA na aplicação (lib/ric.ts): ideia gravada
--      como em_espera há 30 dias ou mais (waiting_since) aparece como
--      Velha sem rotina manual; 'velha' gravado é a marcação explícita.
--      "Implementada" sai da lista ativa para a aba Implementadas (UI).
--   5. RLS coerente com a 0006 e sessão nula explicitamente negada;
--      auditoria pelo mesmo trigger log_audit() da 0004.
-- As 6 URLs externas do RIC (botões/formulários Google) são configuração da
-- aplicação (lib/ric.ts), não do banco.

-- ---------------------------------------------------------------------------
-- 1. Colunas novas
-- ---------------------------------------------------------------------------
alter table public.ideas
  add column if not exists ric_number integer,
  add column if not exists author_name text,
  add column if not exists author_role text,
  add column if not exists adopter_name text,
  add column if not exists adopter_role text,
  add column if not exists adopted_at timestamptz,
  add column if not exists waiting_since timestamptz;

-- Cargos dos formulários do RIC.
alter table public.ideas drop constraint if exists ideas_author_role_check;
alter table public.ideas add constraint ideas_author_role_check
  check (author_role is null
    or author_role in ('trainee', 'membro', 'lider', 'gerente', 'capitao'));
alter table public.ideas drop constraint if exists ideas_adopter_role_check;
alter table public.ideas add constraint ideas_adopter_role_check
  check (adopter_role is null
    or adopter_role in ('trainee', 'membro', 'lider', 'gerente', 'capitao'));

-- Adoção é tudo-ou-nada: nome, cargo e data juntos (ou nenhum).
alter table public.ideas drop constraint if exists ideas_adoption_complete;
alter table public.ideas add constraint ideas_adoption_complete check (
  (adopter_name is null and adopter_role is null and adopted_at is null)
  or (adopter_name is not null and adopter_role is not null and adopted_at is not null)
);

-- ---------------------------------------------------------------------------
-- 2. Nº do RIC sequencial: backfill em ordem de criação + sequence
-- ---------------------------------------------------------------------------
create sequence if not exists public.ideas_ric_number_seq;

with base as (
  select coalesce(max(ric_number), 0) as offset_n from public.ideas
), numbered as (
  select id, row_number() over (order by created_at, id) as n
  from public.ideas
  where ric_number is null
)
update public.ideas i
   set ric_number = numbered.n + base.offset_n
  from numbered, base
 where numbered.id = i.id;

select setval(
  'public.ideas_ric_number_seq',
  coalesce((select max(ric_number) from public.ideas), 0) + 1,
  false
);

alter table public.ideas
  alter column ric_number set default nextval('public.ideas_ric_number_seq'),
  alter column ric_number set not null;
alter sequence public.ideas_ric_number_seq owned by public.ideas.ric_number;

create unique index if not exists ideas_ric_number_key
  on public.ideas (ric_number);

-- Base da regra dos 30 dias para registros antigos.
update public.ideas set waiting_since = created_at where waiting_since is null;

-- ---------------------------------------------------------------------------
-- 3. Status do RIC (migração dos genéricos da 0006)
-- ---------------------------------------------------------------------------
alter table public.ideas drop constraint if exists ideas_status_check;

update public.ideas set status = case status
    when 'nova' then 'em_espera'
    when 'em_analise' then 'desenvolvimento'
    when 'aprovada' then 'execucao'
    when 'arquivada' then 'velha'
    else status
  end
where status in ('nova', 'em_analise', 'aprovada', 'arquivada');

alter table public.ideas alter column status set default 'em_espera';
alter table public.ideas add constraint ideas_status_check
  check (status in ('em_espera', 'desenvolvimento', 'execucao', 'velha', 'implementada'));

create index if not exists ideas_waiting_idx
  on public.ideas (waiting_since) where status = 'em_espera';

-- ---------------------------------------------------------------------------
-- 4. Trigger de integridade do RIC
--    * ric_number é imutável depois de atribuído;
--    * entrar em 'em_espera' (insert ou transição, inclusive reabrir uma
--      Velha derivada) reinicia waiting_since — a contagem dos 30 dias;
--    * campos de adoção só mudam pela RPC adopt_idea (flag de sessão) ou
--      por quem modera (knowledge.manage); adotante sem data ganha now().
-- ---------------------------------------------------------------------------
create or replace function public.guard_ric_idea()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and new.ric_number is distinct from old.ric_number then
    raise exception 'O Nº do RIC é sequencial e não pode ser alterado.';
  end if;

  if new.status = 'em_espera'
     and (tg_op = 'INSERT' or old.status is distinct from 'em_espera') then
    new.waiting_since := coalesce(new.waiting_since, now());
    if tg_op = 'UPDATE' then
      new.waiting_since := now();
    end if;
  end if;

  if tg_op = 'UPDATE'
     and (new.adopter_name is distinct from old.adopter_name
       or new.adopter_role is distinct from old.adopter_role
       or new.adopted_at is distinct from old.adopted_at)
     and coalesce(current_setting('app.ric_adoption', true), '') <> 'on'
     and not coalesce(public.has_permission('knowledge.manage'), false) then
    raise exception 'Adoção só pela ação "Adotar ideia" (RPC adopt_idea) ou por quem modera o RIC.';
  end if;

  if new.adopter_name is not null and new.adopted_at is null then
    new.adopted_at := now();
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists guard_ric_idea on public.ideas;
create trigger guard_ric_idea
  before insert or update on public.ideas
  for each row execute function public.guard_ric_idea();

-- ---------------------------------------------------------------------------
-- 5. RPC de adoção (Nome e Sobrenome, Cargo, Nº do RIC → Desenvolvimento)
-- ---------------------------------------------------------------------------
create or replace function public.adopt_idea(
  p_idea_id uuid,
  p_adopter_name text,
  p_adopter_role text
)
returns public.ideas
language plpgsql
security definer
set search_path = public
as $$
declare
  v_idea public.ideas;
begin
  -- Sessão nula negada explicitamente (auth.uid() nulo não adota nada).
  if auth.uid() is null or not coalesce(public.is_member(), false) then
    raise exception 'É preciso estar logado como membro ativo para adotar uma ideia.';
  end if;
  if p_adopter_name is null or btrim(p_adopter_name) = '' then
    raise exception 'Informe Nome e Sobrenome de quem adota.';
  end if;
  if p_adopter_role not in ('trainee', 'membro', 'lider', 'gerente', 'capitao') then
    raise exception 'Cargo inválido: use Trainee, Membro, Líder, Gerente ou Capitão.';
  end if;

  select * into v_idea from public.ideas where id = p_idea_id for update;
  if not found then
    raise exception 'Ideia não encontrada.';
  end if;
  -- Adotável: Em espera/Velha, ou em Desenvolvimento ainda sem adotante
  -- (mesma regra de canAdoptRicIdea em lib/ric.ts). Execução/Implementada
  -- e ideia já adotada não são readotadas por esta via.
  if v_idea.status in ('execucao', 'implementada')
     or (v_idea.status = 'desenvolvimento' and v_idea.adopter_name is not null) then
    raise exception 'Esta ideia não está disponível para adoção.';
  end if;

  perform set_config('app.ric_adoption', 'on', true);
  update public.ideas
     set status = 'desenvolvimento',
         adopter_name = btrim(p_adopter_name),
         adopter_role = p_adopter_role,
         adopted_at = now()
   where id = p_idea_id
  returning * into v_idea;
  return v_idea;
end;
$$;

revoke execute on function public.adopt_idea(uuid, text, text) from anon;
grant execute on function public.adopt_idea(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. RLS (mesma regra da 0006, sessão nula explícita) + auditoria
-- ---------------------------------------------------------------------------
alter table public.ideas enable row level security;

drop policy if exists ideas_select on public.ideas;
create policy ideas_select on public.ideas for select to authenticated
  using (auth.uid() is not null and public.is_member());
drop policy if exists ideas_insert on public.ideas;
create policy ideas_insert on public.ideas for insert to authenticated
  with check (auth.uid() is not null and public.is_member() and author_id = auth.uid());
drop policy if exists ideas_update on public.ideas;
create policy ideas_update on public.ideas for update to authenticated
  using (auth.uid() is not null
    and (author_id = auth.uid() or public.has_permission('knowledge.manage')))
  with check (auth.uid() is not null
    and (author_id = auth.uid() or public.has_permission('knowledge.manage')));
drop policy if exists ideas_delete on public.ideas;
create policy ideas_delete on public.ideas for delete to authenticated
  using (auth.uid() is not null
    and (author_id = auth.uid() or public.has_permission('knowledge.manage')));

-- Auditoria (mesmo trigger da 0004, já ligado na 0006; religado por garantia).
drop trigger if exists audit_ideas on public.ideas;
create trigger audit_ideas after insert or update or delete on public.ideas
  for each row execute function public.log_audit();
