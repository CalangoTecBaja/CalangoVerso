// Mapa de Dependências, lógica pura (sem React, sem Supabase).
// OR7: a implementação vive em módulos por responsabilidade e este
// arquivo só re-exporta, para nenhum import existente quebrar:
// - graph-base.ts: rótulos, permissões, links e tipos
// - graph-montagem.ts: montagem do grafo com permissão antes
// - graph-espera.ts: quem trava quem e frases de resposta
// - graph-analise.ts: ciclos, filtros, impacto, CPM e simulação
// - graph-layout.ts: layout, indicadores e exportação
// - graph-entrada.ts: clusters, presets, URL, busca e hover
// - graph-portas.ts: porta por estado e histórico fora do padrão
// Convenções que valem para todos: nó é entidade real cadastrada,
// aresta derivada nasce de FK ou depends_on_ids e não é recadastrada,
// permissão é aplicada antes de montar o grafo e área restrita não
// vaza por grafo, busca, impacto ou exportação.
export * from './graph-base';
export * from './graph-montagem';
export * from './graph-espera';
export * from './graph-analise';
export * from './graph-layout';
export * from './graph-entrada';
export * from './graph-portas';
