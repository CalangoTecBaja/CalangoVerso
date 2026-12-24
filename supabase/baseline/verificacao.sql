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
