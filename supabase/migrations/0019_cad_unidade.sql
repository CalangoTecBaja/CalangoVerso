-- Calangoverso — 0019: unidade original do Modelo CAD (2026-12-24).
-- STL/OBJ não declaram unidade e exportadores de GLB variam: a unidade é
-- DECLARADA por quem envia (mm/cm/m/polegadas) ou fica 'desconhecida', e
-- medida com unidade desconhecida nunca é apresentada como dimensão
-- física confiável na tela. A escala original do arquivo é preservada
-- (a normalização visual do viewer não altera número nenhum).
--
-- Coluna nova em cad_models (aditiva, nada destrutivo):
--   unit  unidade original declarada do arquivo; editável depois por quem
--         tem engineering.manage (a policy cad_models_update da 0008 já
--         cobre; o guard_cad_model NÃO lista unit entre os metadados de
--         origem imutáveis de propósito — corrigir a unidade declarada
--         não exige reenviar o arquivo). Versões antigas nascem
--         'desconhecida' até alguém declarar a unidade delas.
-- Sem permissão nova: ver = engineering.view, declarar/corrigir =
-- engineering.manage, como o restante do Modelo CAD.

alter table public.cad_models
  add column if not exists unit text not null default 'desconhecida'
    check (unit in ('mm', 'cm', 'm', 'in', 'desconhecida'));

comment on column public.cad_models.unit is
  'Unidade original declarada do arquivo CAD (mm/cm/m/in/desconhecida). '
  'Editável por engineering.manage; desconhecida = medida sem unidade '
  'confiável, nunca apresentada como dimensão física.';
