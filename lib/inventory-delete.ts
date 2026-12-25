// Exclusão de item do estoque (migration 0025): lógica pura do resumo
// mostrado na confirmação e do reconhecimento de migration ausente.
// A exclusão em si é transacional no servidor (RPC delete_inventory_item,
// inventory.manage); aqui só texto/contagem, sem efeito colateral.

export interface InventoryDeleteCounts {
  /** Movimentações do histórico do item (inventory_transactions). */
  transactions: number;
  /** Reservas do fluxo operacional (inventory_reservations, 0020).
   *  null = ainda contando/indisponível; a tela declara, nunca inventa. */
  reservations: number | null;
  /** Recebimentos de compra ligados (purchase_receipts, 0020). */
  receipts: number | null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Linhas do que será apagado junto, para o modal de confirmação. */
export function inventoryDeleteSummary(counts: InventoryDeleteCounts): string[] {
  const lines = [
    `${plural(counts.transactions, 'movimentação', 'movimentações')} do histórico`,
  ];
  lines.push(counts.reservations === null
    ? 'reservas ligadas (contagem indisponível agora)'
    : `${plural(counts.reservations, 'reserva ligada', 'reservas ligadas')}`);
  lines.push(counts.receipts === null
    ? 'recebimentos de compra ligados (contagem indisponível agora)'
    : `${plural(counts.receipts, 'recebimento de compra ligado', 'recebimentos de compra ligados')}`);
  return lines;
}

/** Erro de RPC inexistente = migration 0025 ainda não aplicada. */
export function isMissingDeleteRpc(error: { code?: string; message?: string }): boolean {
  const message = (error.message ?? '').toLowerCase();
  return error.code === 'PGRST202'
    || message.includes('delete_inventory_item')
    || message.includes('schema cache');
}

export const MISSING_0025_MESSAGE =
  'Exclusão indisponível: falta aplicar a migration 0025_excluir_item_estoque.sql no Supabase.';
