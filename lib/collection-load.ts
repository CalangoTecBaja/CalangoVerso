// Verdade dos números (OR3): leitura paginada com ordenação estável
// e estado parcial declarado. Antes, cada coleção parava em 500
// linhas sem ordem e sem aviso: acima disso, lista, indicador, busca
// e relatório viravam subconjunto arbitrário apresentado como total.
//
// Regra nova, única para carga inicial, preguiçosas, fluxo
// operacional e ferramentas do CalangoGPT no servidor:
// - páginas de PAGE_SIZE por range, ordenação estável
//   (created_at + id; views por member_id), até esgotar a coleção;
// - teto de segurança MAX_ROWS_PER_COLLECTION para não carregar sem
//   limite coleção que cresce sem teto (mensagens, auditoria): ao
//   bater nele, o estado é 'parcial' declarado, com total exato
//   quando o banco informa a contagem, e a interface mostra o aviso
//   em vez de apresentar o subconjunto como total;
// - erro de leitura é estado próprio ('erro'), distinto de vazio:
//   coleção vazia conferida é 'carregada' com zero linhas.
//
// Este módulo é puro e testável (scripts/test-refinamento-numeros.mjs):
// quem chama fornece a busca de uma página.

export const COLLECTION_PAGE_SIZE = 500;
export const MAX_ROWS_PER_COLLECTION = 5000;

export type CollectionLoadState = 'carregada' | 'parcial' | 'erro';

export interface CollectionLoadInfo {
  state: CollectionLoadState;
  /** Linhas efetivamente em memória. */
  loaded: number;
  /** Total visível para quem lê, quando o banco informa (count
   *  exato). Null quando desconhecido: parcial sem total continua
   *  declarado, só sem o "de Y". */
  total: number | null;
}

export interface PagedResult<Row> {
  rows: Row[];
  info: CollectionLoadInfo;
}

export interface PageResult<Row> {
  rows: Row[] | null;
  /** Contagem exata do total visível, se a consulta pediu. */
  count?: number | null;
  error: { message: string } | null;
}

/**
 * Busca páginas por range até esgotar ou bater no teto de segurança.
 * `fetchPage(from, to)` devolve o intervalo inclusivo pedido, já com
 * ordenação estável aplicada por quem chama. Erro em qualquer página
 * aborta com 'erro' e nenhuma linha parcial disfarçada de completa:
 * quem chama mantém o estado anterior e declara a falha.
 */
export async function fetchPagedRows<Row>(
  fetchPage: (from: number, to: number) => Promise<PageResult<Row>>,
  opts: { pageSize?: number; maxRows?: number } = {},
): Promise<PagedResult<Row> & { error: { message: string } | null }> {
  const pageSize = opts.pageSize ?? COLLECTION_PAGE_SIZE;
  const maxRows = opts.maxRows ?? MAX_ROWS_PER_COLLECTION;
  const rows: Row[] = [];
  let total: number | null = null;
  for (let from = 0; ; from = rows.length) {
    // Uma linha além do teto prova que há mais sem carregar tudo:
    // a última página pede no máximo até maxRows (inclusive a sonda).
    const to = Math.min(from + pageSize - 1, maxRows);
    let page: PageResult<Row>;
    try {
      page = await fetchPage(from, to);
    } catch {
      // Rejeição de rede também é erro de leitura; jamais apresentar
      // páginas anteriores como uma coleção completa ou vazar a exceção.
      return {
        rows: [],
        info: { state: 'erro', loaded: 0, total },
        error: { message: 'Não foi possível concluir a leitura da coleção.' },
      };
    }
    if (page.error) {
      return {
        rows: [],
        info: { state: 'erro', loaded: 0, total },
        error: page.error,
      };
    }
    if (typeof page.count === 'number') total = page.count;
    const batch = page.rows ?? [];
    rows.push(...batch);
    const exhausted = batch.length < (to - from + 1);
    if (rows.length > maxRows) {
      // Sonda confirmou registro além do teto: parcial declarado,
      // nunca subconjunto apresentado como total.
      const kept = rows.slice(0, maxRows);
      return {
        rows: kept,
        info: { state: 'parcial', loaded: kept.length, total },
        error: null,
      };
    }
    if (total !== null && rows.length >= total) {
      return {
        rows,
        info: { state: 'carregada', loaded: rows.length, total },
        error: null,
      };
    }
    // Um servidor pode limitar o tamanho da página abaixo do range pedido.
    // Contagem exata maior prova que uma página curta não é o fim.
    if (exhausted && (total === null || batch.length === 0)) {
      return {
        rows,
        info: { state: total !== null && rows.length < total ? 'parcial' : 'carregada',
          loaded: rows.length, total: total ?? rows.length },
        error: null,
      };
    }
    if (rows.length >= maxRows && total !== null && rows.length < total) {
      return { rows, info: { state: 'parcial', loaded: rows.length, total }, error: null };
    }
  }
}

/** Ordenação estável por coleção/tabela. Padrão created_at + id;
 *  views de membro não têm id próprio e ordenam por member_id. */
export function stableOrderColumns(table: string): string[] {
  if (table === 'member_birthdays' || table === 'member_directory_completeness') {
    return ['member_id'];
  }
  if (table === 'gestao_nucleos') return ['sort_order', 'id'];
  if (table === 'nucleo_members') return ['user_id', 'nucleo_id'];
  if (table === 'system_admins') return ['created_at', 'user_id'];
  return ['created_at', 'id'];
}

/** Rótulos em português para o aviso de leitura parcial ou com erro.
 *  Sem travessão, como todo texto da interface. */
export const COLLECTION_LABELS: Record<string, string> = {
  members: 'membros',
  seasons: 'temporadas',
  prototypes: 'protótipos',
  subsystems: 'subsistemas',
  projects: 'projetos',
  tasks: 'atividades',
  task_comments: 'comentários de atividade',
  task_checklist_items: 'itens de checklist',
  task_links: 'vínculos de atividade',
  task_history: 'histórico de atividades',
  announcements: 'comunicados',
  events: 'eventos',
  inventory_items: 'itens de estoque',
  inventory_transactions: 'movimentações de estoque',
  tools: 'ferramentas',
  purchase_requests: 'solicitações de compra',
  financial_transactions: 'lançamentos financeiros',
  finance_goals: 'metas de arrecadação',
  finance_goal_history: 'histórico da meta',
  sponsors: 'patrocinadores',
  sponsor_contacts: 'contatos de patrocinadores',
  sponsorship_contributions: 'contribuições de patrocínio',
  sponsorship_financial_amounts: 'valores de patrocínio',
  sponsor_status_history: 'histórico de patrocinadores',
  sponsorship_plans: 'planos de patrocínio',
  sponsorship_plan_amounts: 'valores esperados dos planos',
  sponsorship_plan_counterparties: 'contrapartidas dos planos',
  sponsor_plan_history: 'histórico de planos',
  sponsor_plan_counterparties: 'checklist de contrapartidas do plano',
  competitions: 'competições',
  competition_entries: 'participações do carro',
  competition_results: 'resultados por prova',
  competition_awards: 'premiações',
  prototype_photos: 'fotos de protótipos',
  competition_checklists: 'checklists de competição',
  competition_participants: 'participantes de competição',
  driver_records: 'registros de pilotos',
  recruitment_processes: 'processos seletivos',
  candidates: 'candidatos',
  knowledge_articles: 'artigos de conhecimento',
  documents: 'documentos',
  suppliers: 'fornecedores',
  validation_records: 'validações',
  nonconformities: 'não conformidades',
  notifications: 'notificações',
  ideas: 'ideias do RIC',
  idea_votes: 'votos do RIC',
  idea_events: 'histórico do RIC',
  idea_attachments: 'materiais do RIC',
  reminders: 'lembretes',
  entity_relationships: 'relações do mapa',
  task_dependencies: 'dependências de atividade',
  graph_views: 'visões do mapa',
  graph_node_positions: 'posições do mapa',
  impact_simulations: 'simulações de impacto',
  member_personal_data: 'seus dados pessoais',
  member_health_data: 'seus dados de saúde',
  member_emergency_contacts: 'seus contatos de emergência',
  member_history: 'histórico de membros',
  member_trajectory: 'trajetória na equipe',
  sensitive_access_logs: 'logs de acesso sensível',
  member_data_requests: 'solicitações de dados',
  member_completeness: 'completude das fichas',
  member_birthdays: 'aniversários',
  ai_conversations: 'conversas do CalangoGPT',
  ai_messages: 'mensagens do CalangoGPT',
  ai_memories: 'memórias do CalangoGPT',
  ai_action_runs: 'ações do CalangoGPT',
  ai_audit_logs: 'auditoria do CalangoGPT',
  ai_usage_records: 'uso do CalangoGPT',
  ai_knowledge_chunks: 'base indexada do CalangoGPT',
  ai_drafts: 'rascunhos do CalangoGPT',
  ai_settings: 'configurações do CalangoGPT',
  material_needs: 'necessidades de material',
  inventory_reservations: 'reservas de estoque',
  purchase_receipts: 'recebimentos de compra',
  operational_events: 'eventos do fluxo operacional',
};

export function collectionLabel(collection: string): string {
  return COLLECTION_LABELS[collection] ?? collection;
}

/** Frase do aviso parcial: quantos estão em tela e quantos existem. */
export function partialNoticeText(
  collection: string, info: CollectionLoadInfo,
): string {
  const label = collectionLabel(collection);
  return info.total !== null && info.total > info.loaded
    ? `${label}: mostrando ${info.loaded} de ${info.total} registros`
    : `${label}: mostrando os primeiros ${info.loaded} registros, pode haver mais`;
}

/** Coleções em estado parcial ou erro, para o aviso propagado à UI.
 *  Erro e parcial são listas separadas: falha de leitura não é
 *  truncamento, e truncamento não é falha. */
export function summarizeCollectionLoad(
  infos: Readonly<Partial<Record<string, CollectionLoadInfo>>>,
): { partial: string[]; failed: string[] } {
  const partial: string[] = [];
  const failed: string[] = [];
  for (const [collection, info] of Object.entries(infos)) {
    if (!info) continue;
    if (info.state === 'parcial') {
      partial.push(partialNoticeText(collection, info));
    } else if (info.state === 'erro') {
      failed.push(collectionLabel(collection));
    }
  }
  return { partial: partial.sort(), failed: failed.sort() };
}

// ---------------------------------------------------------------------------
// Porta de entrada do perfil: falha de leitura não vira aguardando
// aprovação. Sem perfil só é fila de aprovação quando o diretório foi
// lido com sucesso e a pessoa realmente não está nele (ou está sem
// cargo com a leitura de cargos íntegra).
// ---------------------------------------------------------------------------

export type ProfileGate =
  | 'carregando'
  | 'sem-sessao'
  | 'erro-perfil'
  | 'aguardando-aprovacao'
  | 'arquivado'
  | 'ok';

export function profileGate(input: {
  loading: boolean;
  authUserId: string | null;
  hasProfile: boolean;
  profileStatus?: string | null;
  roleCount?: number;
  /** Estado da leitura do diretório e dos cargos ('members'). */
  membersState?: CollectionLoadState;
  demo?: boolean;
}): ProfileGate {
  if (input.loading) return 'carregando';
  if (!input.hasProfile) {
    if (!input.authUserId && !input.demo) return 'sem-sessao';
    // Diretório não lido, com erro ou parcial (perfil pode estar
    // fora do recorte): não dá para afirmar fila de aprovação.
    if (!input.demo && input.membersState !== 'carregada') {
      return 'erro-perfil';
    }
    return 'aguardando-aprovacao';
  }
  if (input.profileStatus === 'arquivado') return 'arquivado';
  if (input.profileStatus === 'pendente' || (input.roleCount ?? 0) === 0) {
    // Sem cargo por falha na leitura de cargos também não é fila.
    if (!input.demo && input.membersState === 'erro') return 'erro-perfil';
    return 'aguardando-aprovacao';
  }
  return 'ok';
}
