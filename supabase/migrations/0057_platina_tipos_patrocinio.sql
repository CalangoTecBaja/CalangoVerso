-- Calangoverso: 0057, plano Platina e tipos de patrocínio da empresa.
--
-- Platina entra entre Ouro e Diamante no catálogo fixo de planos:
-- Bronze, Prata, Ouro, Platina e Diamante. Nível de contribuição,
-- valor esperado e contrapartidas da Platina nascem vazios, como os
-- demais planos, para a equipe preencher sem número inventado.
--
-- A empresa passa a declarar os tipos de patrocínio que fornece,
-- com seleção múltipla: dinheiro, peças, ferramentas, licença de
-- software, serviços, descontos em produtos, descontos em serviços
-- e treinamentos. O cadastro existente é migrado a partir das
-- contribuições já registradas, sem apagar contribuição, vínculo
-- nem lançamento: financeiro vira dinheiro, materiais vira peças,
-- licenças vira licença de software, mentoria vira treinamentos,
-- serviços continua serviços e equipamentos vira ferramentas.
-- Contribuição do tipo outro continua registrada como apoio, sem
-- tipo da empresa correspondente inventado.
--
-- Tipo da empresa é classificação do relacionamento, não fonte de
-- valor: dinheiro marcado aqui não cria lançamento. A verba continua
-- nascendo só da contribuição financeira confirmada ou recebida na
-- Gestão (0046), projetada uma vez no Financeiro. Contribuição nova
-- soma o tipo correspondente à empresa, sem remover seleção manual.
--
-- Aditiva e idempotente. SCHEMA_MIGRATION continua 0056 até Marcelo
-- aplicar e confirmar.

-- ---------------------------------------------------------------------------
-- 1. Platina entre Ouro e Diamante
-- ---------------------------------------------------------------------------
alter table public.sponsorship_plans
  drop constraint if exists sponsorship_plans_slug_check;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'sponsorship_plans_slug_check'
       and conrelid = 'public.sponsorship_plans'::regclass
  ) then
    alter table public.sponsorship_plans
      add constraint sponsorship_plans_slug_check
      check (slug in (
        'bronze', 'prata', 'ouro', 'platina', 'diamante'));
  end if;
end;
$$;

insert into public.sponsorship_plans (slug, name, sort_order, color)
values ('platina', 'Platina', 4, '#B8C9D9')
on conflict (slug) do nothing;

update public.sponsorship_plans
   set sort_order = case slug
     when 'bronze' then 1
     when 'prata' then 2
     when 'ouro' then 3
     when 'platina' then 4
     when 'diamante' then 5
     else sort_order
   end
 where slug in ('bronze', 'prata', 'ouro', 'platina', 'diamante');

comment on table public.sponsorship_plans is
  'Planos de patrocinio Bronze, Prata, Ouro, Platina e Diamante '
  '(0051 e 0057). Catalogo editavel por quem gerencia patrocinios; '
  'nivel esperado em texto qualitativo, sem valor na linha publica.';

-- ---------------------------------------------------------------------------
-- 2. Tipos de patrocínio fornecidos pela empresa, seleção múltipla
-- ---------------------------------------------------------------------------
alter table public.sponsors
  add column if not exists sponsorship_types text[] not null
    default '{}'::text[];

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'sponsors_sponsorship_types_check'
       and conrelid = 'public.sponsors'::regclass
  ) then
    alter table public.sponsors
      add constraint sponsors_sponsorship_types_check
      check (sponsorship_types <@ array[
        'dinheiro', 'pecas', 'ferramentas', 'licenca_software',
        'servicos', 'desconto_produtos', 'desconto_servicos',
        'treinamentos']::text[]);
  end if;
end;
$$;

create index if not exists sponsors_sponsorship_types_idx
  on public.sponsors using gin (sponsorship_types);

comment on column public.sponsors.sponsorship_types is
  'Tipos de patrocinio que a empresa fornece (0057), selecao '
  'multipla: dinheiro, pecas, ferramentas, licenca de software, '
  'servicos, descontos em produtos, descontos em servicos e '
  'treinamentos. Classificacao do relacionamento; dinheiro aqui '
  'nao cria lancamento, a verba nasce da contribuicao financeira.';

-- Normaliza a seleção na ordem do catálogo, sem duplicidade, e
-- recusa valor fora da lista mesmo se a constraint for removida.
create or replace function public.normalize_sponsor_sponsorship_types()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_catalog text[] := array[
    'dinheiro', 'pecas', 'ferramentas', 'licenca_software',
    'servicos', 'desconto_produtos', 'desconto_servicos',
    'treinamentos'];
  v_invalid text;
begin
  new.sponsorship_types := coalesce(new.sponsorship_types, '{}'::text[]);
  select t into v_invalid
    from unnest(new.sponsorship_types) as t
   where t is null or not (t = any (v_catalog))
   limit 1;
  if found then
    raise exception 'Tipo de patrocínio inválido: %.', coalesce(v_invalid, 'vazio');
  end if;
  select coalesce(array_agg(t order by array_position(v_catalog, t)),
                  '{}'::text[])
    into new.sponsorship_types
    from (select distinct unnest(new.sponsorship_types) as t) picked;
  return new;
end;
$$;

drop trigger if exists normalize_sponsor_sponsorship_types
  on public.sponsors;
create trigger normalize_sponsor_sponsorship_types
  before insert or update of sponsorship_types on public.sponsors
  for each row
  execute function public.normalize_sponsor_sponsorship_types();

-- Migração do existente: soma o tipo correspondente de cada
-- contribuição não cancelada ao que a empresa já tiver, sem apagar
-- contribuição, vínculo com plano ou lançamento projetado.
update public.sponsors s
   set sponsorship_types = (
     select coalesce(array_agg(t order by array_position(
              array['dinheiro', 'pecas', 'ferramentas',
                    'licenca_software', 'servicos',
                    'desconto_produtos', 'desconto_servicos',
                    'treinamentos'], t)), '{}'::text[])
       from (
         select distinct t
           from (
             select unnest(s.sponsorship_types) as t
             union all
             select case c.kind
                      when 'financeiro' then 'dinheiro'
                      when 'materiais' then 'pecas'
                      when 'licencas' then 'licenca_software'
                      when 'mentoria' then 'treinamentos'
                      when 'servicos' then 'servicos'
                      when 'equipamentos' then 'ferramentas'
                    end
               from public.sponsorship_contributions c
              where c.sponsor_id = s.id
                and c.status <> 'cancelado'
                and c.kind <> 'outro'
           ) all_types
          where t is not null
       ) picked)
 where exists (
   select 1 from public.sponsorship_contributions c
    where c.sponsor_id = s.id
      and c.status <> 'cancelado'
      and c.kind <> 'outro');

-- Contribuição nova ou reclassificada soma o tipo correspondente à
-- empresa. Nunca remove: a seleção manual pode declarar tipo ainda
-- sem contribuição registrada, e excluir apoio não apaga a
-- classificação que a equipe fez.
create or replace function public.sync_sponsor_type_from_contribution()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type text := case new.kind
    when 'financeiro' then 'dinheiro'
    when 'materiais' then 'pecas'
    when 'licencas' then 'licenca_software'
    when 'mentoria' then 'treinamentos'
    when 'servicos' then 'servicos'
    when 'equipamentos' then 'ferramentas'
    else null
  end;
begin
  if v_type is not null and new.status <> 'cancelado' then
    update public.sponsors
       set sponsorship_types = sponsorship_types || v_type
     where id = new.sponsor_id
       and not (v_type = any (sponsorship_types));
  end if;
  return new;
end;
$$;

revoke execute on function
  public.sync_sponsor_type_from_contribution()
  from public, anon, authenticated;

drop trigger if exists sync_sponsor_type_from_contribution
  on public.sponsorship_contributions;
create trigger sync_sponsor_type_from_contribution
  after insert or update of sponsor_id, kind, status
  on public.sponsorship_contributions
  for each row
  execute function public.sync_sponsor_type_from_contribution();

-- Rollback: remover sponsorship_types apaga só a classificação da
-- empresa; contribuições, planos e verba projetada ficam. Remover a
-- Platina exige antes desvincular empresa que tiver aderido a ela.
