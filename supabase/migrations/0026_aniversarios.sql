-- Calangoverso — 0026: data de nascimento e aniversários (2026-12-24).
-- Pedido de Marcelo: ficha com data de nascimento e idade ao lado,
-- aniversário no Calendário e aniversariantes do mês no dashboard.
--
-- PRIVACIDADE (decisão declarada):
-- * A data COMPLETA vive em member_personal_data, sob a RLS que já existe
--   (própria pessoa, Capitania e Gerente). Nenhuma policy nova, nenhuma
--   permissão nova; saúde/emergência seguem Capitania/Orientador e o
--   Administrador geral continua fora do sensível.
-- * Calendário e dashboard leem a view member_birthdays, que expõe só
--   member_id, dia e mês — NUNCA o ano de nascimento de terceiros.
--   Leitura da view exige members.view_directory (ou ser a própria
--   pessoa); sem essa permissão a view devolve zero linhas.
-- * Idade calculada só aparece na ficha para quem já pode ver dados
--   pessoais (ou para a própria pessoa), derivada na tela.
-- * Só membros ativos aparecem nos aniversários da equipe (filtro na
--   view e também na tela).
--
-- Regra do 29/02: em ano não bissexto o aniversário é comemorado em
-- 28/02 (lib/birthdays.ts). A view guarda o dia real (29); quem observa
-- a data no ano é a tela.

alter table public.member_personal_data
  add column if not exists birth_date date
    check (birth_date is null
      or (birth_date <= current_date
        and birth_date >= current_date - interval '120 years'));

comment on column public.member_personal_data.birth_date is
  'Data de nascimento completa (0026). Dado pessoal: RLS da tabela '
  '(propria pessoa, Capitania, Gerente). Calendario/dashboard leem so '
  'dia/mes pela view member_birthdays, nunca o ano.';

-- View roda com os direitos do dono (padrão do Postgres, mesmo desenho de
-- member_directory_completeness da 0012) e por isso enxerga a tabela
-- sensível; a cláusula where é a fronteira: sem members.view_directory
-- (e não sendo a própria pessoa) nenhuma linha sai. security_barrier
-- impede que funções do cliente empurrem predicados para dentro da view.
create or replace view public.member_birthdays
with (security_barrier = true) as
select
  pd.member_id,
  extract(day from pd.birth_date)::int as birth_day,
  extract(month from pd.birth_date)::int as birth_month
from public.member_personal_data pd
join public.profiles p on p.id = pd.member_id
where pd.birth_date is not null
  and p.status = 'ativo'
  and (pd.member_id = auth.uid()
    or public.has_permission('members.view_directory'));

comment on view public.member_birthdays is
  'Aniversarios da equipe (0026): member_id, dia e mes, nunca o ano. '
  'Leitura exige members.view_directory ou ser a propria pessoa; so '
  'membros ativos.';

revoke all on public.member_birthdays from anon;
grant select on public.member_birthdays to authenticated;

-- Rollback: drop view public.member_birthdays;
--           alter table public.member_personal_data drop column birth_date;
-- (o rollback da coluna apaga as datas cadastradas; a view sozinha pode
-- cair sem perda, a tela degrada sem aniversários no calendário/dashboard).
