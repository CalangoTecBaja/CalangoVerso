-- Calangoverso: 0072, classificacao completa do RIC.
--
-- Preenche beneficio esperado e subsistema das 53 ideias da planilha
-- 2026.2 pelo numero oficial, conforme a tabela conferida e aprovada
-- por Marcelo em 2026-12-29 (CLASSIFICACAO-RIC-COMPLETA.md).
-- Distribuicao: beneficio Qualidade 39, Tempo 27, Performance 13,
-- Formacao 11, Custo 6 e Visibilidade 2, ate 2 por ideia; subsistema
-- Gestao 20, Geral sem subsistema 15, Suspensão e Direção 8,
-- Powertrain 4, Freios 3, Estrutura 2, Eletrônica 1 e Cálculo
-- Estrutural 0. Tipo mantem o da 0071, nenhum status muda e ideias
-- encerradas entram para o historico ficar completo.
--
-- Protecao do preenchimento humano: beneficio so entra onde esta
-- vazio e subsistema so entra onde esta nulo. Quem preencheu a mao
-- depois da importacao nao e sobrescrito, e o evento no historico
-- declara o que foi preenchido e o que foi preservado. Rodar de novo
-- nao muda nada nem duplica evento, porque nada mais esta vazio.
--
-- Aditiva e idempotente. Aplicar depois da 0071. SCHEMA_MIGRATION e
-- a ultima migration versionada no codigo, nao a versao medida no
-- banco.

with classified (ric_number, benefits, subsystem_slug) as (
  values
    (1, array['tempo', 'qualidade']::text[], 'gestao'),
    (2, array['formacao', 'qualidade']::text[], 'gestao'),
    (3, array['qualidade', 'tempo']::text[], null),
    (4, array['performance']::text[], 'suspensao-direcao'),
    (5, array['custo', 'qualidade']::text[], 'gestao'),
    (6, array['custo']::text[], 'gestao'),
    (7, array['tempo']::text[], 'gestao'),
    (8, array['qualidade', 'tempo']::text[], 'gestao'),
    (9, array['formacao', 'qualidade']::text[], 'gestao'),
    (10, array['performance', 'qualidade']::text[], 'eletronica'),
    (11, array['qualidade', 'performance']::text[], 'freios'),
    (12, array['qualidade', 'tempo']::text[], null),
    (13, array['qualidade', 'formacao']::text[], null),
    (14, array['tempo', 'qualidade']::text[], null),
    (15, array['formacao', 'tempo']::text[], 'gestao'),
    (16, array['qualidade', 'tempo']::text[], 'gestao'),
    (17, array['performance', 'qualidade']::text[], 'estrutura'),
    (18, array['performance', 'custo']::text[], 'estrutura'),
    (19, array['tempo', 'formacao']::text[], null),
    (20, array['tempo']::text[], 'gestao'),
    (21, array['performance', 'formacao']::text[], 'suspensao-direcao'),
    (22, array['formacao', 'qualidade']::text[], 'gestao'),
    (23, array['tempo', 'qualidade']::text[], null),
    (24, array['tempo', 'qualidade']::text[], 'suspensao-direcao'),
    (25, array['qualidade']::text[], 'powertrain'),
    (26, array['formacao', 'qualidade']::text[], null),
    (27, array['tempo', 'qualidade']::text[], null),
    (28, array['qualidade', 'performance']::text[], 'suspensao-direcao'),
    (29, array['custo', 'qualidade']::text[], 'gestao'),
    (30, array['performance', 'qualidade']::text[], 'suspensao-direcao'),
    (31, array['tempo', 'qualidade']::text[], 'freios'),
    (32, array['qualidade', 'tempo']::text[], 'freios'),
    (33, array['tempo', 'qualidade']::text[], null),
    (34, array['formacao', 'performance']::text[], 'suspensao-direcao'),
    (35, array['qualidade', 'performance']::text[], 'suspensao-direcao'),
    (36, array['tempo', 'qualidade']::text[], null),
    (37, array['visibilidade']::text[], 'gestao'),
    (38, array['qualidade']::text[], 'gestao'),
    (39, array['tempo', 'qualidade']::text[], null),
    (40, array['performance', 'qualidade']::text[], 'powertrain'),
    (41, array['tempo', 'qualidade']::text[], null),
    (42, array['tempo', 'qualidade']::text[], 'gestao'),
    (43, array['formacao', 'tempo']::text[], 'gestao'),
    (44, array['tempo', 'qualidade']::text[], 'gestao'),
    (45, array['tempo', 'qualidade']::text[], 'gestao'),
    (46, array['tempo', 'qualidade']::text[], null),
    (47, array['tempo', 'custo']::text[], null),
    (48, array['qualidade']::text[], 'powertrain'),
    (49, array['performance', 'qualidade']::text[], 'powertrain'),
    (50, array['qualidade', 'tempo']::text[], 'gestao'),
    (51, array['performance', 'qualidade']::text[], 'suspensao-direcao'),
    (52, array['tempo', 'custo']::text[], null),
    (53, array['visibilidade', 'formacao']::text[], 'gestao')
),
target as (
  select
    i.id,
    c.benefits,
    s.id as subsystem_id,
    s.name as subsystem_name,
    coalesce(cardinality(i.impact_categories), 0) = 0 as fill_benefit,
    i.subsystem_id is null and s.id is not null as fill_subsystem,
    coalesce(cardinality(i.impact_categories), 0) > 0 as keep_benefit,
    i.subsystem_id is not null as keep_subsystem
  from public.ideas i
  join classified c on c.ric_number = i.ric_number
  left join public.subsystems s on s.slug = c.subsystem_slug
),
changed as (
  select * from target where fill_benefit or fill_subsystem
),
events as (
  insert into public.idea_events (idea_id, actor_id, event_type, detail)
  select
    id,
    null,
    'classificacao',
    'Classificação completa do RIC (0072): '
    || case when fill_benefit
         then 'benefício esperado preenchido com ['
              || array_to_string(benefits, ', ') || ']. '
         else '' end
    || case when fill_subsystem
         then 'Subsistema preenchido com ' || subsystem_name || '. '
         else '' end
    || case when keep_benefit
         then 'Benefício já preenchido foi preservado. '
         else '' end
    || case when keep_subsystem
         then 'Subsistema já preenchido foi preservado. '
         else '' end
    || 'Tipo mantido, conforme a tabela aprovada por Marcelo.'
  from changed
  returning idea_id
)
update public.ideas i
   set impact_categories = case when c.fill_benefit
         then c.benefits else i.impact_categories end,
       subsystem_id = case when c.fill_subsystem
         then c.subsystem_id else i.subsystem_id end
  from changed c
 where i.id = c.id
   and exists (select 1 from events e where e.idea_id = c.id);

-- Reversao manual, se um dia precisar: os eventos classificacao da
-- 0072 dizem o que foi preenchido em cada ideia. Limpar beneficio e
-- subsistema so das ideias com esse evento devolve o estado anterior,
-- sem tocar em preenchimento humano posterior conferido a mao.
