import { HUBS, type Hub } from './nav';

// Fonte única do estado declarado na aba Administração › Status.
// Atualizar SCHEMA_MIGRATION a cada migration aplicada em produção:
// código e banco precisam andar juntos, e a aba declara até onde o
// esquema foi. Nada aqui é segredo nem estado inventado: o que o
// navegador não verifica entra como pendência conhecida, declarada.

export const SCHEMA_MIGRATION = '0047';

export interface HubStatusSummary {
  hub: Hub;
  total: number;
  completo: number;
  parcial: number;
  planejado: number;
}

/** Resumo por hub com contagem real, no lugar da lista das 33 abas. */
export function hubStatusSummary(hubs: Hub[] = HUBS): HubStatusSummary[] {
  return hubs.map((hub) => ({
    hub,
    total: hub.tabs.length,
    completo: hub.tabs.filter((t) => t.status === 'completo').length,
    parcial: hub.tabs.filter((t) => t.status === 'parcial').length,
    planejado: hub.tabs.filter((t) => t.status === 'planejado').length,
  }));
}

/** Abas genuinamente parciais, com o limite declarado na descrição. */
export function partialTabs(hubs: Hub[] = HUBS) {
  return hubs.flatMap((hub) => hub.tabs
    .filter((tab) => tab.status !== 'completo')
    .map((tab) => ({ hub, tab })));
}

// Decisões da equipe, não defeitos: a aba lista para quem administra
// enxergar o que falta decidir, sem fingir que é lacuna de código.
export const PENDING_DECISIONS: { title: string; detail: string }[] = [
  {
    title: 'LGPD: base legal e retenção',
    detail: 'Definir por categoria sensível antes de cadastro real em massa.',
  },
  {
    title: 'Subsistemas: 5 ou 7',
    detail: 'Cronograma tem 5; a plataforma tem 7, com Cálculo Estrutural.',
  },
  {
    title: 'Importar as 62 tarefas do cronograma',
    detail: 'Importar com conferência de responsáveis ou começar do zero.',
  },
  {
    title: 'Permissões enxutas',
    detail: 'Proposta de reduzir de 62 para cerca de 30, item a item.',
  },
  {
    title: 'Piloto com grupo pequeno',
    detail: 'Dado real com poucos membros antes da abertura geral.',
  },
];
