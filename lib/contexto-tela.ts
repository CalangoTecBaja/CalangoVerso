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
// * Referências tipadas da entidade em tela (G3): o módulo que está
//   mostrando a entidade registra { kind, id } no registro abaixo, sem
//   botão de perguntar próprio. O launcher lê o registro e envia só
//   kind + id; o rótulo do registro é resolvido contra o dado real e
//   revalidado no servidor, nunca confiando em texto do cliente.
//   Referência é recorte, nunca instrução e nunca amplia acesso.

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
  /** Entidade em tela registrada pelo módulo (só kind + id). */
  entityReferences?: ScreenReference[];
}

// Registro da entidade em tela (G3): mapa por fonte (módulo), para um
// módulo desmontar sem apagar a referência de outro. Só kind + id
// moram aqui: nenhum nome de registro, nenhum dado sensível. Quem lê
// é o launcher; quem escreve é o módulo via hook em
// components/contexto-entidade.tsx. Sem porta duplicada de perguntar:
// a única porta continua sendo o launcher.
export const SCREEN_ENTITY_EVENT = 'calangoverso:entidade-em-tela';

const entityRegistry = new Map<string, ScreenReference[]>();

export function setScreenEntityReferences(
  source: string, references: ScreenReference[],
): void {
  const clean = references
    .filter((ref) => ref.kind && ref.id)
    .slice(0, 6)
    .map((ref) => ({ kind: ref.kind, id: ref.id }));
  const before = JSON.stringify(entityRegistry.get(source) ?? []);
  if (clean.length) entityRegistry.set(source, clean);
  else entityRegistry.delete(source);
  if (JSON.stringify(clean) !== before
    && typeof window !== 'undefined') {
    window.dispatchEvent(new Event(SCREEN_ENTITY_EVENT));
  }
}

export function screenEntityReferences(): ScreenReference[] {
  const seen = new Set<string>();
  const out: ScreenReference[] = [];
  for (const refs of entityRegistry.values()) {
    for (const ref of refs) {
      const key = `${ref.kind}:${ref.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(ref);
    }
  }
  return out.slice(0, 6);
}

/** Especialidade sugerida por hub/aba (G6: explícita para toda aba,
 *  conferida contra lib/cali-cobertura.ts na CI; o padrão 'geral'
 *  abaixo é só rede de segurança, nunca declaração de cobertura). */
export const SPECIALTY_BY_SCREEN: Record<string, AiSpecialty> = {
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
  'projetos/mapa-dependencias': 'gestao',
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
  'regulamento/regulamento': 'competicao',
  'documentos-assinaturas/para-assinar': 'geral',
  'documentos-assinaturas/meus-documentos': 'geral',
  'documentos-assinaturas/coletas': 'geral',
  'documentos-assinaturas/modelos': 'geral',
  'formularios-pesquisas/para-responder': 'geral',
  'formularios-pesquisas/meus-formularios': 'geral',
  'formularios-pesquisas/modelos': 'geral',
  'inicio/comunicados': 'geral',
  'naab/naab': 'geral',
  'cali/conversa': 'geral',
  'cali/memoria': 'geral',
  'cali/rascunhos': 'geral',
  'cali/base-indexada': 'academy',
  'cali/controle': 'dados',
  'administracao/configuracoes': 'geral',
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
    references: (input.entityReferences ?? [])
      .filter((ref) => ref.kind && ref.id)
      .slice(0, 6),
  };
}
