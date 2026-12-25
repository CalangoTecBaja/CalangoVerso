-- Calangoverso: 0027, subsistema Ergonomia vira Cálculo Estrutural
-- (2026-12-24). Correção de Marcelo: a CalangoTec não tem subsistema de
-- Ergonomia; tem Cálculo Estrutural. Renomeia a linha existente em
-- subsystems preservando id, cor roxa #A855F7 e todos os vínculos
-- (membros, tarefas, itens, projetos e demais FKs apontam para o id).
--
-- Idempotente e segura:
-- * Se só existe Ergonomia, ela vira Cálculo Estrutural (nome e slug).
-- * Se já existe Cálculo Estrutural (slug calculo-estrutural) e também
--   Ergonomia, nada é apagado nem fundido: a Ergonomia permanece para
--   Marcelo decidir a fusão manualmente, e o aviso aparece no log.
-- * Rodar de novo depois da troca não faz nada.
-- Também atualiza a categoria de estoque 'Ergonomia' e as associações
-- CAD gravadas com subsystem_slug 'ergonomia' (0021), trocando a check
-- constraint para aceitar o slug novo.

do $$
begin
  if exists (select 1 from public.subsystems where slug = 'calculo-estrutural')
     and exists (select 1 from public.subsystems where slug = 'ergonomia') then
    raise notice '0027: ja existe Calculo Estrutural e tambem Ergonomia. Nada foi fundido nem apagado; decida a fusao manualmente.';
  else
    update public.subsystems
       set name = 'Cálculo Estrutural',
           slug = 'calculo-estrutural',
           color = coalesce(nullif(color, ''), '#A855F7'),
           updated_at = now()
     where slug = 'ergonomia';
  end if;
end;
$$;

update public.inventory_items
   set category = 'Cálculo Estrutural'
 where category = 'Ergonomia';

-- Associações CAD (0021): slug gravado acompanha a troca.
alter table public.cad_component_links
  drop constraint if exists cad_component_links_subsystem_slug_check;

update public.cad_component_links
   set subsystem_slug = 'calculo-estrutural'
 where subsystem_slug = 'ergonomia';

alter table public.cad_component_links
  add constraint cad_component_links_subsystem_slug_check
  check (subsystem_slug is null or subsystem_slug in (
    'powertrain', 'suspensao-direcao', 'freios', 'eletronica',
    'estrutura', 'calculo-estrutural', 'gestao', 'completo'
  ));

-- Rollback: renomear de volta com update inverso em subsystems,
-- inventory_items.category e cad_component_links.subsystem_slug,
-- restaurando a check constraint anterior. Nenhum dado é apagado aqui.
