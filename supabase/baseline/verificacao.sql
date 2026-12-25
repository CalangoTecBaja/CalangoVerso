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
select count(*) as permissoes from public.permissions;      -- esperado: 63 (62 + members.approve)
select count(*) as cargos from public.roles;                 -- esperado: 7 (hierarquia H1+H2)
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

-- Hierarquia H1+H2 (0033/0034): matriz por cargo, selo, piloto, núcleos.
-- Esperado por cargo: capitania 61, vice-capitania 56, gerente 47,
-- lider_subsistema 37, membro 22, orientador 27, trainee 12.
-- (A consulta de permissoes_do_cargo acima mostra os mesmos números.)
select slug, label from public.roles order by slug;
-- esperado: capitania, gerente, lider_subsistema (Líder), membro,
-- orientador, trainee, vice-capitania. Sem administrador/piloto/
-- conselheiro como cargo.

select count(*) as admin_access_em_cargo
from public.role_permissions rp
join public.permissions p on p.id = rp.permission_id
where p.slug in ('admin.access', 'settings.manage');
-- esperado: 0 (derivam só do selo técnico em system_admins)

select r.slug as members_approve_quem
from public.roles r
join public.role_permissions rp on rp.role_id = r.id
join public.permissions p on p.id = rp.permission_id
where p.slug = 'members.approve' order by r.slug;
-- esperado: capitania, vice-capitania

select count(*) as nucleos_gestao from public.gestao_nucleos
where is_active;  -- esperado: 6

select slug, name, sort_order from public.gestao_nucleos
order by sort_order;
-- esperado: recursos-humanos, patrocinios-parcerias,
-- marketing-comunicacao-eventos, financeiro-compras-logistica,
-- planejamento-estrategico-gestao-projetos,
-- qualidade-processos-gestao-conhecimento

select column_name, is_nullable, column_default
from information_schema.columns
where table_schema = 'public' and table_name = 'profiles'
  and column_name = 'is_pilot';
-- esperado: 1 linha, NO, false (função Piloto)

-- Transição da 0033 em banco que já tinha pessoas: quem era
-- administrador ativo e não trainee tem selo; administrador arquivado
-- ou trainee NÃO ganhou selo de propósito (decisão nomeada pendente se
-- a equipe quiser conceder depois, pela RPC grant_system_admin).
select p.full_name, p.status,
  exists (select 1 from public.system_admins sa where sa.user_id = p.id)
    as tem_selo,
  p.is_pilot
from public.profiles p order by p.full_name;

-- Ninguém ativo sem cargo depois da transição:
select count(*) as ativos_sem_cargo
from public.profiles p
where p.status = 'ativo'
  and not exists (select 1 from public.user_roles ur
                   where ur.user_id = p.id);
-- esperado: 0

-- Selo em trainee ou arquivado não pode existir:
select count(*) as selo_invalido
from public.system_admins sa
join public.profiles p on p.id = sa.user_id
where p.status <> 'ativo'
   or exists (select 1 from public.user_roles ur
              join public.roles r on r.id = ur.role_id
              where ur.user_id = sa.user_id and r.slug = 'trainee');
-- esperado: 0

-- Cerca de escopo H3 (0035/0036): modo nasce em aviso, gatilhos nas
-- 34 tabelas cercadas, avisos legíveis só por Capitania e Vice.
select mode, updated_by, updated_at from public.scope_fence_settings;
-- esperado: 1 linha, aviso

select count(*) as gatilhos_cerca
from pg_trigger
where tgname like 'scope_fence_%' and not tgisinternal;
-- esperado: 34

select count(*) as avisos_cerca from public.scope_fence_warnings;
-- esperado: 0 num banco novo; em produção, cresce com escrita fora
-- do escopo em modo aviso, para conferência do comando
