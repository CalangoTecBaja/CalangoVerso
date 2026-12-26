// Contexto de tela único (onda B): módulo puro que deriva hub, aba,
// rótulo, permissão e especialidade sugerida do CalangoGPT a partir de
// pathname + ?aba=. Consumido pelo mascote companheiro, pelo widget do
// CalangoGPT e disponível para o botão Perguntar dos módulos e o Ctrl+K,
// para os quatro enxergarem a mesma tela do mesmo jeito.
//
// Regras:
// * Permissão manda: aba restrita/oculta/inválida não expõe slug nem
//   rótulo da aba nem especialidade dela. Só o hub aparece, sem anunciar
//   o que a pessoa não pode abrir.
// * Especialidade é sugestão de roteamento, nunca amplia acesso: quem
//   responde continua filtrando cada ferramenta pela permissão de quem
//   pergunta (lib/cali.ts).
// * Referências tipadas nascem vazias aqui. Quem está vendo uma entidade
//   (projeto, subsistema, item) acrescenta { kind, id } ao consumir; o
//   rótulo do registro é resolvido no servidor a partir do id, nunca
//   confiando em texto vindo do cliente.

import { findHubByPathname, resolveHubTab } from './nav';
import type { AiSpecialty, Permission } from './types';

export interface ScreenReference {
  kind: string;
  id: string;
}

export interface ScreenContext {
  /** Slug do hub, ou null fora dos hubs conhecidos. */
  hubSlug: string | null;
  hubLabel: string | null;
  /** Slug da aba ativa permitida, ou null sem aba permitida/resolvida. */
  tabSlug: string | null;
  tabLabel: string | null;
  /** "Hub › Aba" quando há aba permitida; senão só o hub. */
  screenLabel: string;
  /** A pessoa pode abrir a aba resolvida. */
  permitted: boolean;
  /** Especialidade sugerida do CalangoGPT, só com aba permitida. */
  suggestedSpecialty: AiSpecialty | null;
  /** Referências tipadas da entidade em tela (vazio por padrão). */
  references: ScreenReference[];
}

export interface ScreenContextInput {
  pathname: string;
  aba?: string | null;
  has: (permission: Permission) => boolean;
}

/** Especialidade sugerida por hub/aba. Sem entrada, 'geral'. */
const SPECIALTY_BY_SCREEN: Record<string, AiSpecialty> = {
  'inicio/dashboard': 'gestao',
  'inicio/minhas-atividades': 'gestao',
  'inicio/calendario': 'competicao',
  'inicio/lembretes': 'gestao',
  'projetos/projetos': 'gestao',
  'ideias/ideias': 'inovacao',
  'prototipos/prototipos': 'engenharia',
  'subsistemas/subsistemas': 'engenharia',
  'engenharia/modelo-cad': 'engenharia',
  'engenharia/documentacao': 'engenharia',
  'engenharia/mapa-dependencias': 'engenharia',
  'engenharia/testes': 'engenharia',
  'engenharia/conhecimento': 'academy',
  'oficina-estoque/oficina': 'engenharia',
  'oficina-estoque/ferramentas': 'engenharia',
  'oficina-estoque/estoque': 'engenharia',
  'financeiro/financeiro': 'financeiro',
  'financeiro/compras': 'financeiro',
  'financeiro/patrocinios': 'financeiro',
  'patrocinios/patrocinios': 'gestao',
  'equipe/membros': 'gestao',
  'equipe/pilotos': 'competicao',
  'equipe/processos-seletivos': 'gestao',
  'competicoes/competicoes': 'competicao',
  'administracao/relatorios': 'dados',
  'administracao/administracao': 'gestao',
  'administracao/status': 'dados',
};

export function screenContext(input: ScreenContextInput): ScreenContext {
  const hub = findHubByPathname(input.pathname);
  if (!hub) {
    return {
      hubSlug: null,
      hubLabel: null,
      tabSlug: null,
      tabLabel: null,
      screenLabel: 'Calangoverso',
      permitted: false,
      suggestedSpecialty: null,
      references: [],
    };
  }
  const resolution = resolveHubTab(hub.slug, input.aba, input.has);
  if (resolution?.state !== 'ok') {
    // Aba restrita/oculta/inválida: só o hub, nada da aba.
    return {
      hubSlug: hub.slug,
      hubLabel: hub.label,
      tabSlug: null,
      tabLabel: null,
      screenLabel: hub.label,
      permitted: false,
      suggestedSpecialty: null,
      references: [],
    };
  }
  const tab = resolution.active;
  return {
    hubSlug: hub.slug,
    hubLabel: hub.label,
    tabSlug: tab.slug,
    tabLabel: tab.label,
    screenLabel: hub.tabs.length > 1 && tab.label !== hub.label
      ? `${hub.label} › ${tab.label}`
      : hub.label,
    permitted: true,
    suggestedSpecialty: SPECIALTY_BY_SCREEN[`${hub.slug}/${tab.slug}`] ?? 'geral',
    references: [],
  };
}
