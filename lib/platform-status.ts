import { HUBS, type Hub } from './nav';

// Última migration VERSIONADA no repositório, não medição do banco.
// A aplicação em cada ambiente precisa ser conferida por responsável
// autorizado. A suíte test:status compara com a pasta migrations.
export const SCHEMA_MIGRATION = '0095';

export interface HubStatusSummary {
  hub: Hub;
  total: number;
  completo: number;
  parcial: number;
  planejado: number;
}

/** Resumo por hub com contagem real, no lugar da lista das 42 abas. */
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
    detail: 'Proposta de reduzir de 69 para cerca de 30, item a item.',
  },
  {
    title: 'Piloto com grupo pequeno',
    detail: 'Dado real com poucos membros antes da abertura geral.',
  },
];

/** Configuração observada, não teste de disponibilidade ou de qualidade. */
export type CaliStatusState =
  | { state: 'carregando' }
  | { state: 'erro'; message: string }
  | {
      state: 'ok';
      mode: 'local' | 'provedor';
      provider?: string;
      model?: string;
      externalSearchConfigured: boolean;
      embeddingsConfigured: boolean;
    };

export function caliStatusPresentation(cali: CaliStatusState) {
  if (cali.state === 'carregando') return {
    label: 'Verificando…', value: 'Verificando',
    detail: 'Configuração ainda não consultada.',
  };
  if (cali.state === 'erro') return {
    label: `Não verificado (${cali.message})`, value: 'Não verificado',
    detail: 'Não foi possível confirmar a configuração; não significa que o provedor esteja desligado.',
  };
  if (cali.mode === 'provedor') return {
    label: `Provedor configurado: ${cali.provider ?? 'provedor'} · ${cali.model ?? 'modelo não informado'}`,
    value: 'Configurado',
    detail: 'Chave só no servidor. Disponibilidade e qualidade das respostas não verificadas por esta tela.',
  };
  return {
    label: 'Modo local, sem provedor da equipe', value: 'Modo local',
    detail: 'Modo local declarado pelo servidor. Provedor é decisão de conta e custo da equipe.',
  };
}
