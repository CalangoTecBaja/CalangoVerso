// Coleções sob demanda (Fase 10 — modularização/performance).
//
// A carga inicial do login (lib/store.tsx) busca só o que as superfícies
// sempre presentes consomem: dashboard (lib/dashboard.ts), busca global
// Ctrl+K (components/global-search.tsx), badges/sidebar/cabeçalho
// (components/shell.tsx) e o painel rápido do CalangoGPT
// (answerLocal em lib/cali.ts, aberto de qualquer tela). Essas coleções
// continuam na carga inicial — tirar qualquer uma quebraria ou
// esvaziaria silenciosamente uma dessas superfícies.
//
// O que sai da carga inicial é o que só um módulo/aba lê: comentários e
// links de tarefa (Projetos), ferramentas (Oficina/Ferramentas),
// patrocínios, pilotos, processos seletivos, votos do RIC, metadados do
// Mapa de Dependências e todas as coleções ai_* do CalangoGPT
// (conversas/mensagens/chunks/auditoria/uso crescem sem teto e pesam).
// Elas entram quando o hub+aba que as consome abre, via
// ensureCollections no store, disparado pela casca do hub
// (components/hub-view.tsx) — módulo de conteúdo não muda.
//
// Sensíveis de membro NÃO estão aqui: leitura por alvo e categoria
// pela RPC auditada (0048), fora do estado global. member_completeness
// também fica na
// carga inicial de propósito: sem as linhas da view, normalizeData
// derivaria a completude só da própria linha sensível e o diretório
// mostraria percentual errado até a carga chegar.
//
// Demo: o seed [DEMO] inteiro já está em memória; ensureCollections é
// no-op e nada aqui muda o comportamento da demonstração.

import type { Collection } from './types';

export const LAZY_COLLECTIONS: readonly Collection[] = [
  'task_comments',
  'task_links',
  'tools',
  'sponsors',
  'sponsor_contacts',
  'sponsorship_contributions',
  'sponsorship_financial_amounts',
  'sponsor_status_history',
  'sponsorship_plans',
  'sponsorship_plan_amounts',
  'sponsorship_plan_counterparties',
  'sponsor_plan_history',
  'sponsor_plan_counterparties',
  'driver_records',
  'member_trajectory',
  'recruitment_processes',
  'idea_votes',
  'idea_events',
  'idea_attachments',
  'graph_views',
  'graph_node_positions',
  'impact_simulations',
  'ai_conversations',
  'ai_messages',
  'ai_memories',
  'ai_action_runs',
  'ai_audit_logs',
  'ai_usage_records',
  'ai_knowledge_chunks',
  'ai_knowledge_extractions',
  'ai_drafts',
  'ai_settings',
];

const LAZY_SET: ReadonlySet<Collection> = new Set(LAZY_COLLECTIONS);

export function isLazyCollection(collection: Collection): boolean {
  return LAZY_SET.has(collection);
}

/**
 * Coleções preguiçosas que um hub+aba consome. `tabSlug` é a aba ativa
 * já resolvida pela casca (permissão conferida antes: aba restrita não
 * busca nada). `pathname` distingue rotas de detalhe dentro do hub
 * (perfil do membro lê driver_records mesmo com a aba padrão Membros).
 * Hub/aba sem coleção preguiçosa devolve [] — a casca nem espera.
 */
export function collectionsForHub(
  hubSlug: string,
  tabSlug: string | null | undefined,
  pathname?: string | null,
): Collection[] {
  switch (hubSlug) {
    case 'projetos':
      // Aba Mapa (veio de Engenharia em 2026-12-27): metadados do grafo.
      if (tabSlug === 'mapa-dependencias') {
        return ['graph_views', 'graph_node_positions', 'impact_simulations'];
      }
      // Lista e detalhe (/projetos/<id>): comentários e links de tarefa.
      return ['task_comments', 'task_links'];
    case 'ideias':
      return ['idea_votes', 'idea_events', 'idea_attachments'];
    case 'cali':
      switch (tabSlug) {
        case 'memoria':
          return ['ai_memories'];
        case 'rascunhos':
          return ['ai_drafts'];
        case 'base-indexada':
          return ['ai_knowledge_chunks', 'ai_knowledge_extractions'];
        case 'controle':
          // Control Center também conta memórias pendentes e trechos.
          return [
            'ai_settings', 'ai_audit_logs', 'ai_usage_records',
            'ai_memories', 'ai_knowledge_chunks',
            'ai_knowledge_extractions',
          ];
        default:
          // Conversa (aba padrão).
          return [
            'ai_conversations', 'ai_messages', 'ai_action_runs',
            'ai_settings',
          ];
      }
    case 'oficina-estoque':
      // Oficina lista ferramentas/responsáveis; Estoque não lê `tools`.
      return tabSlug === 'estoque' ? [] : ['tools'];
    case 'financeiro':
      return tabSlug === 'patrocinios'
        ? ['sponsors', 'sponsorship_contributions',
          'sponsorship_financial_amounts', 'sponsorship_plans']
        : [];
    case 'patrocinios':
      return ['sponsors', 'sponsor_contacts',
        'sponsorship_contributions', 'sponsorship_financial_amounts',
        'sponsor_status_history', 'sponsorship_plans',
        'sponsorship_plan_amounts',
        'sponsorship_plan_counterparties', 'sponsor_plan_history',
        'sponsor_plan_counterparties'];
    case 'equipe':
      // Trajetória (0056) não bloqueia o perfil: o componente busca
      // a coleção e declara a falta se a migration não chegou.
      if (pathname?.startsWith('/equipe/membros/')) return ['driver_records'];
      if (tabSlug === 'pilotos') return ['driver_records'];
      if (tabSlug === 'processos-seletivos') return ['recruitment_processes'];
      return [];
    case 'administracao':
      // Status da Plataforma lê o interruptor de pesquisa externa.
      return tabSlug === 'status' ? ['ai_settings'] : [];
    default:
      return [];
  }
}
