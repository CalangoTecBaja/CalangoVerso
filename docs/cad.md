# Modelo CAD

Aba **Engenharia → Modelo CAD**: pré-visualização 3D/2D do carro, normal
e explodida, por subsistema, com árvore de montagem, isolamento e clique
em peça. Ver/baixar exige `engineering.view`; enviar/trocar o modelo
atual exige `engineering.manage` (sem permissão nova).

## Envio e otimização no navegador

- O GLB real da equipe passa de **100 MB** e o Storage do Supabase Free
  recusa arquivo **>50 MB**. Por isso o envio **otimiza/simplifica o GLB
  no navegador** (glTF Transform + meshoptimizer) e sobe a prévia leve
  para o bucket privado `documentos` (prefixo `modelo-cad/`).
- Homologado ao vivo em 24/12/2026: GLB real >100 MB otimizado no
  navegador, 349 peças, cores por subsistema, vista explodida, isolar e
  clicar em peça funcionando.
- Sem modelo real enviado, a aba nasce com esquemático procedural
  marcado `[DEMO]`, com peças nomeadas por subsistema — nunca apresentado
  como o carro real.

## Arquivo completo no Drive

O arquivo original completo fica no Google Drive da equipe; a plataforma
guarda o **link https** e o tamanho original (migration 0017). A prévia
no site é para visualização; engenharia de verdade usa o arquivo
completo do link.

## Unidade declarada

STL/OBJ não declaram unidade e exportadores de GLB variam. Quem envia
**declara** a unidade original — mm, cm, m, polegadas ou desconhecida
(migration 0019). Medida com unidade desconhecida nunca é apresentada
como dimensão física confiável, e a normalização visual do viewer não
altera número nenhum do arquivo.

## Árvore e associações

- Árvore de montagem por subsistema/peça (0021), com explodida e
  isolamento.
- Um componente pode ser **associado** a registros existentes: tarefa,
  compra, documento, item de estoque ou subsistema
  (`cad_component_links`; ver = `engineering.view`, criar/remover =
  `engineering.manage`).
- Versões do modelo ficam registradas em `cad_models`; a troca do modelo
  atual é RPC transacional (0008).
