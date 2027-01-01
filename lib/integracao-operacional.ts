// Integração operacional (P2 Fase 6, migration 0020): lógica DERIVADA pura
// do fluxo atividade → necessidade de material → estoque/reserva/compra →
// aprovação → financeiro → recebimento → entrada no estoque → revisão de
// desbloqueio. Nada aqui grava: quem grava é a RPC transacional no Supabase
// (0020) ou o espelho demo no componente. As fórmulas abaixo são as MESMAS
// das RPCs — saldo físico/reservado/disponível, progresso da necessidade,
// recebimento parcial e revisão de desbloqueio nunca são status digitado.
//
// Definições (idênticas no SQL):
// - físico      = inventory_items.quantity (muda só por movimentação).
// - reservado   = Σ (quantity − consumed_quantity) das reservas ATIVAS.
//   A transação legada inventory_transactions.type='reserva' (0004) NÃO
//   entra: ela registrava intenção sem vínculo; reserva de verdade é
//   inventory_reservations (0020).
// - disponível  = físico − reservado (nunca negativo: retirada/ajuste
//   abaixo do reservado é bloqueado na RPC inventory_move da 0020).
// - atendido    = Σ consumed_quantity das reservas da necessidade
//   (material que saiu do estoque para a atividade).
// - recebido    = Σ purchase_receipts da necessidade (entrou no estoque e
//   foi reservado automaticamente para ela; vira "atendido" ao consumir).
// - falta comprar = necessário − atendido − reservado ativo −
//   Σ quantity_requested das compras ligadas ainda abertas
//   (solicitada/em_cotacao/aprovada/comprada), nunca abaixo de zero.

export type MaterialNeedStatus =
  | 'aberta' | 'aguardando_compra' | 'atendida' | 'cancelada';

export const MATERIAL_NEED_STATUS_LABELS: Record<MaterialNeedStatus, string> = {
  aberta: 'Aberta',
  aguardando_compra: 'Aguardando compra',
  atendida: 'Atendida',
  cancelada: 'Cancelada',
};

export interface MaterialNeed {
  id: string;
  task_id: string;
  title: string;
  notes?: string | null;
  inventory_item_id?: string | null;
  subsystem_id?: string | null;
  quantity_needed: number;
  unit: string;
  status: MaterialNeedStatus;
  purchase_request_id?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at?: string;
}

export type InventoryReservationStatus = 'ativa' | 'consumida' | 'liberada';

export interface InventoryReservation {
  id: string;
  material_need_id: string;
  item_id: string;
  quantity: number;
  consumed_quantity: number;
  status: InventoryReservationStatus;
  reserved_by?: string | null;
  released_by?: string | null;
  released_at?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface PurchaseReceipt {
  id: string;
  purchase_request_id: string;
  material_need_id?: string | null;
  item_id: string;
  quantity_received: number;
  unit_cost?: number | null;
  inventory_transaction_id?: string | null;
  received_by?: string | null;
  notes?: string | null;
  idempotency_key: string;
  created_at: string;
}

export interface OperationalEvent {
  id: string;
  material_need_id?: string | null;
  purchase_request_id?: string | null;
  item_id?: string | null;
  task_id?: string | null;
  event_type: string;
  detail: string;
  actor_id?: string | null;
  created_at: string;
}

export type PurchaseStatus =
  | 'rascunho' | 'solicitada' | 'em_cotacao' | 'aprovada' | 'rejeitada'
  | 'comprada' | 'recebida' | 'cancelada';

/**
 * Máquina de estados da compra (migration 0030, trigger
 * guard_linked_purchase). Vale para a compra não ligada no CRUD
 * genérico e espelha o que as RPCs op_* fazem na ligada: sem salto,
 * sem reabertura livre, rejeitada/recebida/cancelada são finais.
 * Cancelar aprovada com financeiro vivo e cancelar comprada só pela
 * RPC op_cancel_purchase (estorna o financeiro); a tela oferece o
 * botão de cancelamento com confirmação nesses casos.
 */
export const PURCHASE_STATUS_TRANSITIONS: Record<PurchaseStatus, PurchaseStatus[]> = {
  // Rascunho (0090, M3) é revisão de quem pediu: só vira pedido
  // (solicitada) ou cancela, nunca pula para aprovação.
  rascunho: ['solicitada', 'cancelada'],
  solicitada: ['em_cotacao', 'aprovada', 'rejeitada', 'cancelada'],
  em_cotacao: ['aprovada', 'rejeitada', 'cancelada'],
  aprovada: ['comprada', 'cancelada'],
  comprada: ['recebida'],
  rejeitada: [],
  recebida: [],
  cancelada: [],
};

export function nextPurchaseStatuses(from: PurchaseStatus): PurchaseStatus[] {
  return PURCHASE_STATUS_TRANSITIONS[from] ?? [];
}

export function canTransitionPurchase(
  from: PurchaseStatus, to: PurchaseStatus,
): boolean {
  return from === to || nextPurchaseStatuses(from).includes(to);
}

/** Compra ligada (campos da 0020 sobre purchase_requests existente). */
export interface LinkedPurchase {
  id: string;
  status: PurchaseStatus;
  material_need_id?: string | null;
  task_id?: string | null;
  inventory_item_id?: string | null;
  quantity_requested?: number | null;
  unit?: string | null;
  estimated_value: number;
}

const EPS = 1e-9;
export const roundQty = (n: number): number => Math.round(n * 1e6) / 1e6;
const clamp0 = (n: number): number => (n <= EPS ? 0 : roundQty(n));

export interface StockBalances {
  physical: number;
  reserved: number;
  available: number;
}

/** Saldos derivados de um item a partir das reservas ativas. */
export function stockBalances(
  physical: number,
  reservations: Pick<InventoryReservation, 'item_id' | 'quantity' | 'consumed_quantity' | 'status'>[],
  itemId: string,
): StockBalances {
  const reserved = reservations
    .filter((r) => r.item_id === itemId && r.status === 'ativa')
    .reduce((sum, r) => sum + Math.max(0, r.quantity - r.consumed_quantity), 0);
  return {
    physical: roundQty(physical),
    reserved: roundQty(reserved),
    // Clamp só de exibição: a RPC impede físico < reservado; se um dado
    // legado violar, disponível 0 (nunca negativo na tela).
    available: clamp0(physical - reserved),
  };
}

export interface NeedProgress {
  needed: number;
  /** Saiu do estoque para a atividade (consumo de reserva). */
  fulfilled: number;
  /** Reservado ativo aguardando retirada. */
  reservedActive: number;
  /** Entrou no estoque por recebimento ligado à necessidade. */
  received: number;
  /** Quantidade em compras ligadas ainda abertas. */
  onOrder: number;
  /** needed − fulfilled − reservedActive (o que ainda falta garantir). */
  shortage: number;
  /** shortage − onOrder: o que ainda falta PEDIR. */
  toBuy: number;
  /** fulfilled >= needed. */
  isFulfilled: boolean;
  /** fulfilled + reservedActive >= needed (material garantido). */
  isCovered: boolean;
}

const OPEN_PURCHASE_STATUSES = new Set(['solicitada', 'em_cotacao', 'aprovada', 'comprada']);

export function needProgress(
  need: Pick<MaterialNeed, 'id' | 'quantity_needed'>,
  reservations: InventoryReservation[],
  receipts: PurchaseReceipt[],
  purchases: LinkedPurchase[],
): NeedProgress {
  const own = reservations.filter((r) => r.material_need_id === need.id);
  const fulfilled = own.reduce((s, r) => s + r.consumed_quantity, 0);
  const reservedActive = own
    .filter((r) => r.status === 'ativa')
    .reduce((s, r) => s + Math.max(0, r.quantity - r.consumed_quantity), 0);
  const received = receipts
    .filter((r) => r.material_need_id === need.id)
    .reduce((s, r) => s + r.quantity_received, 0);
  const onOrder = purchases
    .filter((p) => p.material_need_id === need.id && OPEN_PURCHASE_STATUSES.has(p.status))
    .reduce((s, p) => s + (p.quantity_requested ?? 0), 0);
  const needed = need.quantity_needed;
  const shortage = clamp0(needed - fulfilled - reservedActive);
  return {
    needed: roundQty(needed),
    fulfilled: roundQty(fulfilled),
    reservedActive: roundQty(reservedActive),
    received: roundQty(received),
    onOrder: roundQty(onOrder),
    shortage,
    toBuy: clamp0(shortage - onOrder),
    isFulfilled: fulfilled + EPS >= needed,
    isCovered: fulfilled + reservedActive + EPS >= needed,
  };
}

export type ReceiptState = 'sem_recebimento' | 'parcial' | 'completo' | 'excedente';

export interface PurchaseProgress {
  requested: number | null;
  received: number;
  remaining: number | null;
  state: ReceiptState;
}

/** Recebimento parcial derivado dos recibos (nunca de status digitado). */
export function purchaseProgress(
  purchase: Pick<LinkedPurchase, 'id' | 'quantity_requested'>,
  receipts: PurchaseReceipt[],
): PurchaseProgress {
  const received = roundQty(receipts
    .filter((r) => r.purchase_request_id === purchase.id)
    .reduce((s, r) => s + r.quantity_received, 0));
  const requested = purchase.quantity_requested ?? null;
  if (requested === null) {
    // Compra legada sem quantidade: desde a 0030 ela não aceita
    // recebimento (sem teto não há recebimento seguro); o estado aqui
    // é só exibição do que já foi recebido antes da trava.
    return { requested, received, remaining: null, state: received > 0 ? 'parcial' : 'sem_recebimento' };
  }
  const remaining = roundQty(requested - received);
  const state: ReceiptState = received <= EPS
    ? 'sem_recebimento'
    : remaining < -EPS
      ? 'excedente'
      : remaining <= EPS
        ? 'completo'
        : 'parcial';
  return { requested, received, remaining: clamp0(remaining), state };
}

/** Valida um recebimento contra o restante (espelho da RPC). */
export function validateReceipt(
  purchase: Pick<LinkedPurchase, 'id' | 'quantity_requested' | 'status'>,
  receipts: PurchaseReceipt[],
  quantity: number,
): { ok: true; completes: boolean } | { ok: false; message: string } {
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { ok: false, message: 'Informe uma quantidade recebida maior que zero.' };
  }
  if (purchase.status !== 'comprada') {
    return { ok: false, message: 'Recebimento só depois da compra estar marcada como comprada.' };
  }
  // 0030: sem quantidade pedida não há teto; o banco recusa o
  // recebimento e a tela declara o caminho antes de tentar.
  if (purchase.quantity_requested == null) {
    return {
      ok: false,
      message: 'Compra sem quantidade pedida registrada não aceita recebimento. Cancele a compra pelo fluxo operacional e solicite de novo, com a quantidade.',
    };
  }
  const progress = purchaseProgress(purchase, receipts);
  if (progress.remaining !== null && quantity > progress.remaining + EPS) {
    return {
      ok: false,
      message: `Recebimento excede o restante da compra (${progress.remaining}).`,
    };
  }
  return {
    ok: true,
    completes: progress.remaining !== null
      && quantity + EPS >= progress.remaining,
  };
}

/**
 * Item e unidade da reserva/recebimento (0030, espelho das RPCs):
 * necessidade que define item só reserva/recebe esse item, e a
 * unidade do item é a unidade da necessidade. Retorna a mensagem de
 * recusa ou null quando está tudo certo.
 */
export function validateNeedItem(
  need: Pick<MaterialNeed, 'inventory_item_id' | 'unit'>,
  item: { id: string; unit: string } | null | undefined,
  expectedItemId?: string | null,
): string | null {
  if (!item) return 'Escolha o item de estoque.';
  const expected = expectedItemId ?? need.inventory_item_id ?? null;
  if (expected && item.id !== expected) {
    return 'A necessidade define o item de estoque dela; use esse item, não outro.';
  }
  if (item.unit.trim().toLowerCase() !== need.unit.trim().toLowerCase()) {
    return `Unidade diferente: a necessidade é em ${need.unit} e o item é em ${item.unit}. Use item na mesma unidade.`;
  }
  return null;
}

/** Erro de RPC inexistente das travas = migration 0030 não aplicada. */
export function isMissing0030Rpc(
  error: { code?: string; message?: string },
): boolean {
  const message = (error.message ?? '').toLowerCase();
  return error.code === 'PGRST202'
    || message.includes('delete_task')
    || message.includes('op_cancel_purchase')
    || message.includes('p_idempotency_key')
    || message.includes('schema cache');
}

export const MISSING_0030_MESSAGE =
  'Ação indisponível: falta aplicar a migration 0030_integracao_travas.sql no Supabase. Nada foi gravado.';

/** Contagens que impedem excluir a tarefa (0030, RPC delete_task). */
export interface TaskDeleteCounts {
  activeNeeds: number;
  activeReservations: number;
  openPurchases: number;
}

/** Linhas do que está ligado à tarefa, para o modal de exclusão. */
export function taskDeleteSummary(counts: TaskDeleteCounts): string[] {
  const line = (n: number, one: string, many: string) =>
    `${n} ${n === 1 ? one : many}`;
  return [
    line(counts.activeNeeds, 'necessidade de material ativa', 'necessidades de material ativas'),
    line(counts.activeReservations, 'reserva de estoque ativa', 'reservas de estoque ativas'),
    line(counts.openPurchases, 'compra aberta ligada', 'compras abertas ligadas'),
  ];
}

/** Mensagem de recusa quando há vínculo aberto; null quando pode excluir. */
export function taskDeleteBlocker(counts: TaskDeleteCounts): string | null {
  const blockers = taskDeleteSummary(counts)
    .filter((_, i) => [counts.activeNeeds, counts.activeReservations,
      counts.openPurchases][i] > 0);
  if (blockers.length === 0) return null;
  return `Tarefa não pode ser excluída: há ${blockers.join(', ')}. `
    + 'Cancele a necessidade, libere a reserva ou decida a compra no fluxo operacional antes de excluir.';
}

/** Valida reserva contra disponível e falta da necessidade (espelho da RPC). */
export function validateReservation(
  balances: StockBalances,
  progress: NeedProgress,
  quantity: number,
): { ok: true } | { ok: false; message: string } {
  if (!Number.isFinite(quantity) || quantity <= 0) {
    return { ok: false, message: 'Informe uma quantidade maior que zero.' };
  }
  if (quantity > balances.available + EPS) {
    return {
      ok: false,
      message: `Disponível insuficiente: físico ${balances.physical}, reservado ${balances.reserved}, disponível ${balances.available}.`,
    };
  }
  if (quantity > progress.shortage + EPS) {
    return {
      ok: false,
      message: `A necessidade só falta ${progress.shortage}; reservar mais criaria sobra presa.`,
    };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Idempotência: a chave nasce na intenção (abrir o formulário/clicar) e é
// REUSADA em retry da mesma intenção; sucesso descarta a chave. No banco,
// operational_idempotency_keys garante que a mesma chave+operação+ator
// devolve o resultado original sem reaplicar efeito (0020).
// ---------------------------------------------------------------------------

/** Toast de replay idempotente (2.16 item 11): conceito mantido, sem jargão. */
export const IDEMPOTENT_REPLAY_MESSAGE = 'Já executada, sem duplicar.';

export function isValidIdempotencyKey(key: unknown): key is string {
  return typeof key === 'string' && key.trim().length >= 8 && key.length <= 128;
}

export function newIdempotencyKey(): string {
  const cryptoObj = globalThis.crypto as Crypto | undefined;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  return `op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Aplica um registro idempotente a uma lista (espelho demo da unique key):
 * mesma chave já presente = replay, lista intacta e applied=false.
 */
export function applyIdempotent<T extends { idempotency_key: string }>(
  records: T[],
  record: T,
): { records: T[]; applied: boolean; existing?: T } {
  const existing = records.find((r) => r.idempotency_key === record.idempotency_key);
  if (existing) return { records, applied: false, existing };
  return { records: [record, ...records], applied: true };
}

// ---------------------------------------------------------------------------
// Revisão de desbloqueio: material atendido NÃO desbloqueia sozinho.
// A revisão cruza necessidades da tarefa + dependências (depends_on_ids)
// e diz se uma pessoa pode liberar a tarefa bloqueada. Quem decide e
// clica é a pessoa (tasks.manage/responsável); nada muda status sozinho.
// ---------------------------------------------------------------------------

export interface UnlockReview {
  taskId: string;
  needsTotal: number;
  needsFulfilled: number;
  /** Necessidades ainda não atendidas (nem canceladas). */
  pendingNeeds: MaterialNeed[];
  /** Dependências ainda não concluídas ou removidas. */
  pendingDependencyIds: string[];
  /** Material garantido (atendido ou reservado) em todas as necessidades. */
  materialCovered: boolean;
  /** Pronta para a pessoa revisar e liberar (material + dependências). */
  readyForReview: boolean;
  summary: string;
}

export function unlockReview(
  task: { id: string; status: string; depends_on_ids?: string[] },
  allTasks: { id: string; status: string }[],
  needs: MaterialNeed[],
  reservations: InventoryReservation[],
  receipts: PurchaseReceipt[],
  purchases: LinkedPurchase[],
): UnlockReview {
  const own = needs.filter((n) => n.task_id === task.id && n.status !== 'cancelada');
  const pendingNeeds: MaterialNeed[] = [];
  let needsFulfilled = 0;
  let materialCovered = true;
  for (const need of own) {
    const progress = needProgress(need, reservations, receipts, purchases);
    if (progress.isFulfilled) needsFulfilled += 1;
    else pendingNeeds.push(need);
    if (!progress.isCovered) materialCovered = false;
  }
  const byId = new Map(allTasks.map((t) => [t.id, t]));
  const pendingDependencyIds = (task.depends_on_ids ?? []).filter((id) => {
    const dep = byId.get(id);
    return !dep || dep.status !== 'concluido';
  });
  const readyForReview = own.length > 0
    && pendingNeeds.length === 0
    && pendingDependencyIds.length === 0;
  const summary = own.length === 0
    ? 'Sem necessidade de material registrada para esta atividade.'
    : readyForReview
      ? 'Material atendido e dependências concluídas: pronta para revisão de desbloqueio.'
      : [
          pendingNeeds.length
            ? `${pendingNeeds.length} ${pendingNeeds.length === 1 ? 'necessidade de material pendente' : 'necessidades de material pendentes'}`
            : null,
          pendingDependencyIds.length
            ? `${pendingDependencyIds.length} ${pendingDependencyIds.length === 1 ? 'dependência pendente' : 'dependências pendentes'}`
            : null,
        ].filter(Boolean).join(' · ') + '.';
  return {
    taskId: task.id,
    needsTotal: own.length,
    needsFulfilled,
    pendingNeeds,
    pendingDependencyIds,
    materialCovered,
    readyForReview,
    summary,
  };
}

/** Etapa do fluxo derivada para exibição (nunca gravada). */
export type FlowStage =
  | 'necessidade' | 'reserva' | 'compra' | 'aprovacao' | 'financeiro'
  | 'recebimento' | 'estoque' | 'desbloqueio' | 'concluido' | 'cancelado';

export const FLOW_STAGE_LABELS: Record<FlowStage, string> = {
  necessidade: 'Necessidade registrada',
  reserva: 'Reservar do estoque',
  compra: 'Solicitar compra',
  aprovacao: 'Aguardando aprovação',
  financeiro: 'Aprovada · financeiro previsto',
  recebimento: 'Comprada · aguardando recebimento',
  estoque: 'Recebido · retirar da reserva',
  desbloqueio: 'Revisão de desbloqueio',
  concluido: 'Atendida',
  cancelado: 'Cancelada',
};

export function flowStage(
  need: MaterialNeed,
  progress: NeedProgress,
  purchases: LinkedPurchase[],
): FlowStage {
  if (need.status === 'cancelada') return 'cancelado';
  if (progress.isFulfilled) return 'concluido';
  const linked = purchases.filter((p) => p.material_need_id === need.id);
  if (linked.some((p) => p.status === 'comprada')) return 'recebimento';
  if (linked.some((p) => p.status === 'aprovada')) return 'financeiro';
  if (linked.some((p) => p.status === 'solicitada' || p.status === 'em_cotacao')) {
    return 'aprovacao';
  }
  if (progress.reservedActive > 0) return 'estoque';
  if (progress.toBuy > 0 && need.inventory_item_id) return 'reserva';
  if (progress.toBuy > 0) return 'compra';
  return 'necessidade';
}
