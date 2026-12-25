-- Calangoverso — verificação SOMENTE LEITURA pós-baseline (R2)
-- Rode no SQL Editor do projeto de TESTE depois da baseline.
-- Esperado (inventário mecânico): 69 tabelas, 120 policies, 36 funções,
-- 36 triggers, 57 índices no schema public (índices de PK/unique contam
-- à parte no Postgres; compare a ordem de grandeza e a lista de tabelas).

select count(*) as tabelas_public
from information_schema.tables where table_schema = 'public';

select tablename, rowsecurity
from pg_tables where schemaname = 'public' order by tablename;
-- Esperado: rowsecurity = true em todas as tabelas de dados.

select count(*) as policies from pg_policies where schemaname = 'public';

select routine_name from information_schema.routines
where routine_schema = 'public' order by routine_name;

select trigger_name, event_object_table from information_schema.triggers
where trigger_schema = 'public' order by 2, 1;

-- Permissões e cargos semeados
select count(*) as permissoes from public.permissions;      -- esperado: 62
select count(*) as cargos from public.roles;                 -- esperado: 9
select r.slug, count(*) as permissoes_do_cargo
from public.role_permissions rp join public.roles r on r.id = rp.role_id
group by r.slug order by r.slug;

-- Nenhum dado demo deve existir num banco recém-criado sem seed:
select count(*) as prototipos_demo from public.prototypes where name like '%[DEMO]%';

-- Ficha obrigatória (0032): coluna do modelo de identidade existe e é
-- anulável; a view de completude expõe só percentual/status/categorias
-- genéricas (nenhuma coluna de documento/saúde).
select column_name, is_nullable from information_schema.columns
where table_schema = 'public' and table_name = 'member_personal_data'
  and column_name = 'identity_model';  -- esperado: 1 linha, YES

select column_name from information_schema.columns
where table_schema = 'public'
  and table_name = 'member_directory_completeness'
order by ordinal_position;
-- esperado: id, member_id, percent, status, missing_categories,
-- last_updated_at, created_at (nada além disso)
