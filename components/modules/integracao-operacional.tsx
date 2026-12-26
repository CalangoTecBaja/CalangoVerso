'use client';

// Integração operacional (P2 Fase 6, migration 0020): painel do fluxo
// atividade → necessidade de material → estoque/reserva/compra →
// aprovação → financeiro → recebimento parcial → entrada no estoque →
// revisão de desbloqueio, dentro da aba Estoque (sem hub/aba nova).
//
// Fonte de dados: as coleções existentes vêm do store (tarefas, itens,
// compras, financeiro); as tabelas novas da 0020 são lidas direto do
// Supabase e escritas SOMENTE pelas RPCs op_* idempotentes. Sem a
// migration aplicada, o painel avisa e desabilita as ações — o restante
// da aba Estoque segue funcionando (degradação declarada).
// Demo: necessidades/reservas/recibos/eventos vivem em localStorage
// isolado [DEMO] e os efeitos em estoque/compras/financeiro/tarefa passam
// pelo store demo, com as mesmas validações de lib/integracao-operacional.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LoadingNotice } from '@/components/brand-loading';
import { fmtDateTime, fmtMoney } from '@/lib/format';
import {
  applyIdempotent, flowStage, FLOW_STAGE_LABELS, IDEMPOTENT_REPLAY_MESSAGE, MATERIAL_NEED_STATUS_LABELS,
  isMissing0030Rpc, MISSING_0030_MESSAGE,
  needProgress, newIdempotencyKey, purchaseProgress, stockBalances,
  unlockReview, validateNeedItem, validateReceipt, validateReservation,
  type InventoryReservation, type LinkedPurchase, type MaterialNeed,
  type OperationalEvent, type PurchaseReceipt,
} from '@/lib/integracao-operacional';
import { canHierarquia as can } from '@/lib/hierarquia';
import {
  fetchPagedRows, partialNoticeText,
  type CollectionLoadInfo,
} from '@/lib/collection-load';
import { useHub } from '@/lib/store';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type { PurchaseRequest } from '@/lib/types';
import { btnGhost, btnPrimary, Field, inputCls, Modal } from '../ui';
import {
  CompactEmpty, FilterBar, IndicatorStrip, Pill, SectionBlock,
  SubsystemChip, useNames,
} from './shared';
import { ScopeNotice } from './escopo';

interface OpsState {
  needs: MaterialNeed[];
  reservations: InventoryReservation[];
  receipts: PurchaseReceipt[];
  events: OperationalEvent[];
  /** Chaves já aplicadas no demo (espelho da unique key do banco). */
  appliedKeys: string[];
}

const EMPTY_OPS: OpsState = {
  needs: [], reservations: [], receipts: [], events: [], appliedKeys: [],
};
const DEMO_OPS_KEY = 'calangoverso-integracao-demo-v1';

type LoadState = 'loading' | 'ready' | 'missing-migration' | 'error';

type ModalKind =
  | 'need' | 'reserve' | 'purchase' | 'bought' | 'receive' | 'consume'
  | 'cancel-purchase';

interface ModalState {
  kind: ModalKind;
  needId?: string;
  purchaseId?: string;
  reservationId?: string;
}

const PURCHASE_STATUS_LABELS: Record<PurchaseRequest['status'], string> = {
  solicitada: 'Solicitada', em_cotacao: 'Em cotação', aprovada: 'Aprovada',
  rejeitada: 'Rejeitada', comprada: 'Comprada', recebida: 'Recebida',
  cancelada: 'Cancelada',
};

function localId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function isMissingMigration(error: { code?: string; message?: string }): boolean {
  const message = (error.message ?? '').toLowerCase();
  return error.code === '42P01' || error.code === 'PGRST205'
    || error.code === 'PGRST202'
    || message.includes('material_needs')
    || message.includes('inventory_reservations')
    || message.includes('does not exist')
    || message.includes('schema cache');
}

export function IntegracaoOperacionalPanel() {
  const {
    mode, data, currentUser, addRecordReturning, updateRecord,
    inventoryMove, toast, refreshCollections,
  } = useHub();
  const names = useNames();
  const [ops, setOps] = useState<OpsState>(EMPTY_OPS);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [partialNotices, setPartialNotices] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | MaterialNeed['status']>('');
  const [modal, setModal] = useState<ModalState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState({
    task_id: '', item_id: '', title: '', quantity: '1', unit: 'un',
    notes: '', estimated_value: '', supplier_name: '', actual_value: '',
    unit_cost: '', mark_complete: false,
  });
  // Uma chave por intenção: retry (duplo clique, rede) reusa a chave e o
  // banco devolve o resultado original; sucesso descarta a chave.
  const keysRef = useRef(new Map<string, string>());
  const keyFor = (actionId: string): string => {
    const existing = keysRef.current.get(actionId);
    if (existing) return existing;
    const key = newIdempotencyKey();
    keysRef.current.set(actionId, key);
    return key;
  };

  const canMove = can(currentUser, 'inventory.move');
  const canRequest = can(currentUser, 'purchases.request');
  const canApprove = can(currentUser, 'purchases.approve');
  const canManageTasks = can(currentUser, 'tasks.manage');
  const myOpenTasks = data.tasks.filter(
    (t) => t.status !== 'concluido'
      && (canManageTasks || (currentUser && t.assignee_ids.includes(currentUser.id))),
  );
  const canCreateNeed = canManageTasks || myOpenTasks.length > 0;
  const ready = loadState === 'ready';

  const commitDemo = useCallback((next: OpsState) => {
    setOps(next);
    try {
      localStorage.setItem(DEMO_OPS_KEY, JSON.stringify(next));
    } catch { /* segue em memória */ }
  }, []);

  const loadSupabaseOps = useCallback(async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) { setLoadState('error'); setLoadError('Supabase indisponível.'); return; }
    // Paginação real do mais recente (OR3), sem teto silencioso de
    // 500: parcial só no teto de segurança, declarado no painel.
    const fetchOps = (table: string) =>
      fetchPagedRows<Record<string, unknown>>(async (from, to) => {
        const { data: rows, error, count } = await supabase.from(table)
          .select('*', { count: 'exact' })
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to);
        return {
          rows: (rows ?? null) as Record<string, unknown>[] | null,
          count: count ?? null, error,
        };
      });
    const tables = [
      'material_needs', 'inventory_reservations',
      'purchase_receipts', 'operational_events',
    ] as const;
    const [needs, reservations, receipts, events] = await Promise.all(
      tables.map((table) => fetchOps(table)));
    const firstError = needs.error ?? reservations.error
      ?? receipts.error ?? events.error;
    if (firstError) {
      if (isMissingMigration(firstError)) {
        setLoadState('missing-migration');
        setLoadError(null);
      } else {
        setLoadState('error');
        setLoadError(firstError.message);
      }
      return;
    }
    setPartialNotices(tables.flatMap((table, index) => {
      const info: CollectionLoadInfo =
        [needs, reservations, receipts, events][index].info;
      return info.state === 'parcial'
        ? [partialNoticeText(table, info)] : [];
    }));
    setOps({
      needs: needs.rows as unknown as MaterialNeed[],
      reservations: reservations.rows as unknown as InventoryReservation[],
      receipts: receipts.rows as unknown as PurchaseReceipt[],
      events: events.rows as unknown as OperationalEvent[],
      appliedKeys: [],
    });
    setLoadState('ready');
    setLoadError(null);
  }, []);

  useEffect(() => {
    if (mode === 'demo') {
      try {
        const raw = localStorage.getItem(DEMO_OPS_KEY);
        setOps(raw ? { ...EMPTY_OPS, ...(JSON.parse(raw) as OpsState) } : EMPTY_OPS);
      } catch { setOps(EMPTY_OPS); }
      setLoadState('ready');
    } else {
      void loadSupabaseOps();
    }
  }, [mode, loadSupabaseOps]);

  const linkedPurchases = useMemo<LinkedPurchase[]>(
    () => data.purchase_requests.filter((p) => p.material_need_id),
    [data.purchase_requests],
  );

  const demoEvent = (
    state: OpsState, need: MaterialNeed | null, eventType: string,
    detail: string, purchaseId?: string, itemId?: string,
  ): OperationalEvent[] => [{
    id: localId('ev'),
    material_need_id: need?.id ?? null,
    purchase_request_id: purchaseId ?? null,
    item_id: itemId ?? need?.inventory_item_id ?? null,
    task_id: need?.task_id ?? null,
    event_type: eventType, detail,
    actor_id: currentUser?.id ?? null,
    created_at: new Date().toISOString(),
  }, ...state.events];

  /** Status da necessidade derivado (mesma regra de op_refresh_need_status). */
  const refreshedNeeds = (
    needs: MaterialNeed[], reservations: InventoryReservation[],
    receipts: PurchaseReceipt[], purchases: LinkedPurchase[],
  ): MaterialNeed[] => needs.map((need) => {
    if (need.status === 'cancelada') return need;
    const progress = needProgress(need, reservations, receipts, purchases);
    const hasOpenPurchase = purchases.some(
      (p) => p.material_need_id === need.id
        && ['solicitada', 'em_cotacao', 'aprovada', 'comprada'].includes(p.status),
    );
    return {
      ...need,
      status: progress.isFulfilled
        ? 'atendida' as const
        : hasOpenPurchase ? 'aguardando_compra' as const : 'aberta' as const,
      updated_at: new Date().toISOString(),
    };
  });

  /**
   * Executa uma intenção idempotente nos dois modos. No Supabase chama a
   * RPC e recarrega; no demo, se a chave já foi aplicada, é replay (nada
   * reaplica) e a função demo nem roda.
   */
  const runOp = async (
    actionId: string,
    rpc: string,
    rpcArgs: Record<string, unknown>,
    demo: (key: string) => Promise<boolean>,
    successMessage: string,
  ): Promise<boolean> => {
    if (busy) return false;
    const key = keyFor(actionId);
    setBusy(actionId);
    try {
      if (mode === 'supabase') {
        const supabase = getSupabaseBrowserClient();
        if (!supabase) { toast('Supabase indisponível.', 'erro'); return false; }
        const { data: result, error } = await supabase.rpc(rpc, {
          ...rpcArgs, p_idempotency_key: key,
        });
        if (error) {
          if (rpc === 'op_cancel_purchase' && isMissing0030Rpc(error)) {
            toast(MISSING_0030_MESSAGE, 'erro');
            return false;
          }
          toast(isMissingMigration(error)
            ? 'Migration 0020 (integração operacional) ainda não aplicada neste banco.'
            : error.message, 'erro');
          if (isMissingMigration(error)) setLoadState('missing-migration');
          return false;
        }
        keysRef.current.delete(actionId);
        const replayed = Boolean(
          (result as { replayed?: boolean } | null)?.replayed);
        toast(replayed
          ? IDEMPOTENT_REPLAY_MESSAGE
          : successMessage);
        await Promise.all([
          loadSupabaseOps(),
          refreshCollections([
            'inventory_items', 'inventory_transactions',
            'purchase_requests', 'financial_transactions',
            'finance_dashboard', 'tasks', 'task_history',
            'notifications',
          ]),
        ]);
        return true;
      }
      if (ops.appliedKeys.includes(key)) {
        keysRef.current.delete(actionId);
        toast(IDEMPOTENT_REPLAY_MESSAGE);
        return true;
      }
      const ok = await demo(key);
      if (ok) {
        keysRef.current.delete(actionId);
        toast(successMessage);
      }
      return ok;
    } finally {
      setBusy(null);
    }
  };

  /** Marca a chave como aplicada no estado demo que será commitado. */
  const withKey = (state: OpsState, key: string): OpsState => ({
    ...state, appliedKeys: [key, ...state.appliedKeys].slice(0, 200),
  });

  // ---------------------------------------------------------------------
  // Ações do fluxo
  // ---------------------------------------------------------------------
  const submitNeed = async () => {
    const task = data.tasks.find((t) => t.id === form.task_id);
    const item = data.inventory_items.find((i) => i.id === form.item_id);
    const quantity = Number(form.quantity);
    if (!task || !(quantity > 0)) {
      toast('Escolha a atividade e uma quantidade maior que zero.', 'erro');
      return;
    }
    const title = form.title.trim() || item?.name || 'Material da atividade';
    const ok = await runOp('create-need', 'op_create_material_need', {
      p_task_id: task.id, p_title: title,
      p_inventory_item_id: item?.id ?? null, p_quantity: quantity,
      p_unit: form.unit || item?.unit || 'un', p_notes: form.notes || null,
    }, async (key) => {
      const need: MaterialNeed = {
        id: localId('need'), task_id: task.id, title,
        notes: form.notes || null, inventory_item_id: item?.id ?? null,
        subsystem_id: task.subsystem_id ?? null, quantity_needed: quantity,
        unit: form.unit || item?.unit || 'un', status: 'aberta',
        purchase_request_id: null, created_by: currentUser?.id ?? null,
        created_at: new Date().toISOString(),
      };
      commitDemo(withKey({
        ...ops, needs: [need, ...ops.needs],
        events: demoEvent(ops, need, 'necessidade_criada',
          `Necessidade registrada: ${quantity} ${need.unit} de "${title}" para a atividade [DEMO].`),
      }, key));
      return true;
    }, 'Necessidade de material registrada.');
    if (ok) setModal(null);
  };

  const submitReserve = async (need: MaterialNeed) => {
    const item = data.inventory_items.find((i) => i.id === form.item_id);
    const quantity = Number(form.quantity);
    if (!item) { toast('Escolha o item de estoque.', 'erro'); return; }
    const itemError = validateNeedItem(need, item);
    if (itemError) { toast(itemError, 'erro'); return; }
    const balances = stockBalances(item.quantity, ops.reservations, item.id);
    const progress = needProgress(need, ops.reservations, ops.receipts, linkedPurchases);
    const validation = validateReservation(balances, progress, quantity);
    if (!validation.ok) { toast(validation.message, 'erro'); return; }
    const ok = await runOp(`reserve-${need.id}`, 'op_reserve_material', {
      p_need_id: need.id, p_item_id: item.id, p_quantity: quantity,
    }, async (key) => {
      // Reserva não é movimentação avulsa (0030): no demo, como no
      // banco, quem registra é a reserva ligada à necessidade.
      const reservation: InventoryReservation = {
        id: localId('res'), material_need_id: need.id, item_id: item.id,
        quantity, consumed_quantity: 0, status: 'ativa',
        reserved_by: currentUser?.id ?? null,
        created_at: new Date().toISOString(),
      };
      const reservations = [reservation, ...ops.reservations];
      commitDemo(withKey({
        ...ops, reservations,
        needs: refreshedNeeds(ops.needs, reservations, ops.receipts, linkedPurchases),
        events: demoEvent(ops, need, 'reserva_criada',
          `Reservados ${quantity} ${item.unit} de "${item.name}" (${item.location}) [DEMO].`, undefined, item.id),
      }, key));
      return true;
    }, 'Material reservado para a atividade.');
    if (ok) setModal(null);
  };

  const releaseReservation = async (reservation: InventoryReservation) => {
    const need = ops.needs.find((n) => n.id === reservation.material_need_id);
    await runOp(`release-${reservation.id}`, 'op_release_reservation', {
      p_reservation_id: reservation.id,
    }, async (key) => {
      const reservations = ops.reservations.map((r) => (r.id === reservation.id
        ? {
            ...r, status: 'liberada' as const,
            released_by: currentUser?.id ?? null,
            released_at: new Date().toISOString(),
          }
        : r));
      commitDemo(withKey({
        ...ops, reservations,
        needs: refreshedNeeds(ops.needs, reservations, ops.receipts, linkedPurchases),
        events: demoEvent(ops, need ?? null, 'reserva_liberada',
          `Reserva liberada: ${reservation.quantity - reservation.consumed_quantity} devolvidos ao disponível [DEMO].`,
          undefined, reservation.item_id),
      }, key));
      return true;
    }, 'Reserva liberada; quantidade voltou ao disponível.');
  };

  const submitConsume = async (reservation: InventoryReservation) => {
    const need = ops.needs.find((n) => n.id === reservation.material_need_id);
    const item = data.inventory_items.find((i) => i.id === reservation.item_id);
    const quantity = Number(form.quantity);
    const remaining = reservation.quantity - reservation.consumed_quantity;
    if (!need || !item || !(quantity > 0) || quantity > remaining) {
      toast(`Informe uma retirada entre 0 e ${remaining}.`, 'erro');
      return;
    }
    const ok = await runOp(`consume-${reservation.id}`, 'op_consume_reservation', {
      p_reservation_id: reservation.id, p_quantity: quantity,
    }, async (key) => {
      const move = await inventoryMove(item.id, 'retirada', quantity,
        `Retirada da reserva para a necessidade "${need.title}" [DEMO]`);
      if (!move.ok) { toast(move.message, 'erro'); return false; }
      const reservations = ops.reservations.map((r) => (r.id === reservation.id
        ? {
            ...r,
            consumed_quantity: r.consumed_quantity + quantity,
            status: r.consumed_quantity + quantity >= r.quantity
              ? 'consumida' as const : 'ativa' as const,
          }
        : r));
      commitDemo(withKey({
        ...ops, reservations,
        needs: refreshedNeeds(ops.needs, reservations, ops.receipts, linkedPurchases),
        events: demoEvent(ops, need, 'reserva_consumida',
          `Retirados ${quantity} ${item.unit} de "${item.name}" para a atividade [DEMO].`,
          undefined, item.id),
      }, key));
      return true;
    }, 'Retirada registrada; necessidade atualizada.');
    if (ok) setModal(null);
  };

  const submitPurchase = async (need: MaterialNeed) => {
    const quantity = Number(form.quantity);
    const estimated = Number(form.estimated_value);
    const progress = needProgress(need, ops.reservations, ops.receipts, linkedPurchases);
    if (!(quantity > 0) || quantity > progress.toBuy) {
      toast(`Falta comprar ${progress.toBuy} ${need.unit}; ajuste a quantidade.`, 'erro');
      return;
    }
    if (!(estimated > 0)) {
      toast('Informe o valor estimado (vira o financeiro previsto na aprovação).', 'erro');
      return;
    }
    const title = form.title.trim() || need.title;
    const ok = await runOp(`purchase-${need.id}`, 'op_request_purchase_for_need', {
      p_need_id: need.id, p_title: title, p_quantity: quantity,
      p_estimated_value: estimated, p_supplier_name: form.supplier_name || null,
    }, async (key) => {
      const task = data.tasks.find((t) => t.id === need.task_id);
      const purchaseId = await addRecordReturning('purchase_requests', {
        title,
        description: `Compra para a necessidade da atividade "${task?.title ?? ''}" [DEMO].`,
        subsystem_id: need.subsystem_id ?? undefined,
        project_id: task?.project_id ?? null,
        estimated_value: estimated,
        supplier_name: form.supplier_name || undefined,
        status: 'solicitada', requested_by: currentUser?.id,
        task_id: need.task_id, material_need_id: need.id,
        inventory_item_id: need.inventory_item_id ?? null,
        quantity_requested: quantity, unit: need.unit,
      });
      if (!purchaseId) return false;
      const purchases: LinkedPurchase[] = [{
        id: purchaseId, status: 'solicitada', material_need_id: need.id,
        task_id: need.task_id, inventory_item_id: need.inventory_item_id,
        quantity_requested: quantity, unit: need.unit,
        estimated_value: estimated,
      }, ...linkedPurchases];
      commitDemo(withKey({
        ...ops,
        needs: refreshedNeeds(
          ops.needs.map((n) => (n.id === need.id
            ? { ...n, purchase_request_id: purchaseId } : n)),
          ops.reservations, ops.receipts, purchases),
        events: demoEvent(ops, need, 'compra_solicitada',
          `Compra solicitada: ${quantity} ${need.unit}, estimado ${fmtMoney(estimated)} [DEMO].`,
          purchaseId),
      }, key));
      return true;
    }, 'Compra solicitada e ligada à necessidade.');
    if (ok) setModal(null);
  };

  const decidePurchase = async (
    purchase: PurchaseRequest, decision: 'aprovada' | 'rejeitada',
  ) => {
    const need = ops.needs.find((n) => n.id === purchase.material_need_id);
    await runOp(`decide-${purchase.id}`, 'op_decide_purchase', {
      p_purchase_id: purchase.id, p_decision: decision,
    }, async (key) => {
      if (decision === 'aprovada') {
        const already = data.financial_transactions.some(
          (t) => t.purchase_request_id === purchase.id && t.status !== 'cancelado');
        if (!already) {
          const financialId = await addRecordReturning('financial_transactions', {
            description: `Compra aprovada: ${purchase.title} [DEMO]`,
            category: 'Peças', type: 'despesa',
            amount: purchase.estimated_value, status: 'previsto',
            subsystem_id: purchase.subsystem_id ?? undefined,
            purchase_request_id: purchase.id,
          });
          if (!financialId) return false;
        }
      }
      const updated = await updateRecord('purchase_requests', purchase.id, {
        status: decision,
        ...(decision === 'aprovada'
          ? { approved_by: currentUser?.id, approved_at: new Date().toISOString() }
          : {}),
      });
      if (!updated) return false;
      const purchases = linkedPurchases.map((p) => (p.id === purchase.id
        ? { ...p, status: decision } : p));
      commitDemo(withKey({
        ...ops,
        needs: refreshedNeeds(ops.needs, ops.reservations, ops.receipts, purchases),
        events: demoEvent(ops, need ?? null,
          decision === 'aprovada' ? 'compra_aprovada' : 'compra_rejeitada',
          decision === 'aprovada'
            ? `Compra aprovada; despesa prevista de ${fmtMoney(purchase.estimated_value)} lançada no financeiro [DEMO].`
            : 'Compra rejeitada; a necessidade volta a ficar aberta [DEMO].',
          purchase.id, purchase.inventory_item_id ?? undefined),
      }, key));
      return true;
    }, decision === 'aprovada'
      ? 'Compra aprovada; financeiro previsto lançado.'
      : 'Compra rejeitada.');
  };

  const submitBought = async (purchase: PurchaseRequest) => {
    const actual = form.actual_value === '' ? null : Number(form.actual_value);
    if (actual !== null && !(actual >= 0)) {
      toast('Valor real não pode ser negativo.', 'erro');
      return;
    }
    const need = ops.needs.find((n) => n.id === purchase.material_need_id);
    const ok = await runOp(`bought-${purchase.id}`, 'op_mark_purchase_bought', {
      p_purchase_id: purchase.id, p_actual_value: actual,
    }, async (key) => {
      const amount = actual ?? purchase.estimated_value;
      const existing = data.financial_transactions.find(
        (t) => t.purchase_request_id === purchase.id && t.status === 'previsto');
      const financialOk = existing
        ? await updateRecord('financial_transactions', existing.id, {
            status: 'realizado', amount, paid_at: new Date().toISOString(),
          })
        : (await addRecordReturning('financial_transactions', {
            description: `Compra realizada: ${purchase.title} [DEMO]`,
            category: 'Peças', type: 'despesa', amount, status: 'realizado',
            paid_at: new Date().toISOString(),
            subsystem_id: purchase.subsystem_id ?? undefined,
            purchase_request_id: purchase.id,
          })) !== null;
      if (!financialOk) return false;
      const updated = await updateRecord('purchase_requests', purchase.id, {
        status: 'comprada', purchased_at: new Date().toISOString(),
      });
      if (!updated) return false;
      commitDemo(withKey({
        ...ops,
        events: demoEvent(ops, need ?? null, 'compra_realizada',
          `Compra realizada; despesa de ${fmtMoney(amount)} no financeiro realizado [DEMO].`,
          purchase.id, purchase.inventory_item_id ?? undefined),
      }, key));
      return true;
    }, 'Compra marcada como comprada; financeiro realizado.');
    if (ok) setModal(null);
  };

  // Cancelar compra aprovada ou comprada sem recebimento (0030): a
  // RPC estorna o financeiro ligado e recalcula a necessidade na
  // mesma transação; sem a RPC, recusa declarando a migration 0030.
  const cancelPurchase = async (purchase: PurchaseRequest) => {
    const need = ops.needs.find((n) => n.id === purchase.material_need_id);
    const hasReceipt = ops.receipts.some(
      (r) => r.purchase_request_id === purchase.id);
    if (hasReceipt) {
      toast('Compra com recebimento registrado não pode ser cancelada; o material já entrou no estoque.', 'erro');
      return;
    }
    const ok = await runOp(`cancel-purchase-${purchase.id}`, 'op_cancel_purchase', {
      p_purchase_id: purchase.id,
    }, async (key) => {
      const financial = data.financial_transactions.find(
        (t) => t.purchase_request_id === purchase.id && t.status !== 'cancelado');
      if (financial
        && !await updateRecord('financial_transactions', financial.id, {
          status: 'cancelado',
        })) return false;
      if (!await updateRecord('purchase_requests', purchase.id, {
        status: 'cancelada',
      })) return false;
      const purchases = linkedPurchases.map((item) => (item.id === purchase.id
        ? { ...item, status: 'cancelada' as const } : item));
      commitDemo(withKey({
        ...ops,
        needs: refreshedNeeds(ops.needs, ops.reservations, ops.receipts, purchases),
        events: demoEvent(ops, need ?? null, 'compra_cancelada',
          'Compra cancelada; lançamento financeiro ligado estornado [DEMO].',
          purchase.id, purchase.inventory_item_id ?? undefined),
      }, key));
      return true;
    }, 'Compra cancelada; financeiro ligado estornado e necessidade recalculada.');
    if (ok) setModal(null);
  };

  const submitReceive = async (purchase: PurchaseRequest) => {
    const item = data.inventory_items.find((i) => i.id === form.item_id);
    const quantity = Number(form.quantity);
    const unitCost = form.unit_cost === '' ? null : Number(form.unit_cost);
    if (!item) { toast('Escolha o item que entra no estoque.', 'erro'); return; }
    const validation = validateReceipt(purchase, ops.receipts, quantity);
    if (!validation.ok) { toast(validation.message, 'erro'); return; }
    const need = ops.needs.find((n) => n.id === purchase.material_need_id);
    if (need) {
      const itemError = validateNeedItem(
        need, item, purchase.inventory_item_id ?? need.inventory_item_id);
      if (itemError) { toast(itemError, 'erro'); return; }
    } else if (purchase.inventory_item_id
      && item.id !== purchase.inventory_item_id) {
      toast('O recebimento tem de entrar no item definido na compra, não em outro item.', 'erro');
      return;
    }
    const complete = validation.completes || form.mark_complete;
    const ok = await runOp(`receive-${purchase.id}`, 'op_receive_purchase', {
      p_purchase_id: purchase.id, p_item_id: item.id, p_quantity: quantity,
      p_unit_cost: unitCost, p_mark_complete: form.mark_complete,
      p_notes: form.notes || null,
    }, async (key) => {
      const move = await inventoryMove(item.id, 'entrada', quantity,
        `Recebimento da compra "${purchase.title}" [DEMO]`);
      if (!move.ok) { toast(move.message, 'erro'); return false; }
      const receipt: PurchaseReceipt = {
        id: localId('rec'), purchase_request_id: purchase.id,
        material_need_id: purchase.material_need_id ?? null, item_id: item.id,
        quantity_received: quantity, unit_cost: unitCost,
        received_by: currentUser?.id ?? null, notes: form.notes || null,
        idempotency_key: key, created_at: new Date().toISOString(),
      };
      const applied = applyIdempotent(ops.receipts, receipt);
      if (!applied.applied) return true; // replay: entrada já registrada
      let reservations = ops.reservations;
      let reserveQty = 0;
      if (need && need.status !== 'cancelada') {
        const progress = needProgress(need, reservations, applied.records, linkedPurchases);
        reserveQty = Math.min(quantity, Math.max(
          need.quantity_needed - progress.fulfilled - progress.reservedActive, 0));
        if (reserveQty > 0) {
          reservations = [{
            id: localId('res'), material_need_id: need.id, item_id: item.id,
            quantity: reserveQty, consumed_quantity: 0, status: 'ativa',
            reserved_by: currentUser?.id ?? null,
            created_at: new Date().toISOString(),
          }, ...reservations];
        }
      }
      if (complete) {
        const updated = await updateRecord('purchase_requests', purchase.id, {
          status: 'recebida',
        });
        if (!updated) return false;
      }
      const purchases = linkedPurchases.map((p) => (p.id === purchase.id && complete
        ? { ...p, status: 'recebida' as const } : p));
      commitDemo(withKey({
        ...ops, receipts: applied.records, reservations,
        needs: refreshedNeeds(ops.needs, reservations, applied.records, purchases),
        events: demoEvent(ops, need ?? null, 'recebimento',
          `Recebidos ${quantity} ${item.unit} de "${item.name}" → estoque ${item.location} [DEMO].`
          + (reserveQty > 0 ? ` ${reserveQty} reservados para a necessidade.` : '')
          + (complete ? ' Compra completa: recebida.' : ' Recebimento parcial: compra segue aberta.'),
          purchase.id, item.id),
      }, key));
      return true;
    }, complete
      ? 'Recebimento completo: entrada no estoque e reserva para a necessidade.'
      : 'Recebimento parcial registrado: entrada no estoque e reserva para a necessidade.');
    if (ok) setModal(null);
  };

  const cancelNeed = async (need: MaterialNeed) => {
    await runOp(`cancel-${need.id}`, 'op_cancel_material_need', {
      p_need_id: need.id,
    }, async (key) => {
      const reservations = ops.reservations.map((r) => (
        r.material_need_id === need.id && r.status === 'ativa'
          ? {
              ...r, status: 'liberada' as const,
              released_by: currentUser?.id ?? null,
              released_at: new Date().toISOString(),
            }
          : r));
      const openPurchases = linkedPurchases.filter(
        (p) => p.material_need_id === need.id
          && ['solicitada', 'em_cotacao', 'aprovada', 'comprada'].includes(p.status),
      ).length;
      commitDemo(withKey({
        ...ops, reservations,
        needs: ops.needs.map((n) => (n.id === need.id
          ? { ...n, status: 'cancelada' as const } : n)),
        events: demoEvent(ops, need, 'necessidade_cancelada',
          'Necessidade cancelada; reservas liberadas [DEMO].'
          + (openPurchases
            ? ` Atenção: ${openPurchases} ${openPurchases === 1 ? 'compra ligada segue aberta' : 'compras ligadas seguem abertas'}.`
            : '')),
      }, key));
      return true;
    }, 'Necessidade cancelada; reservas liberadas.');
  };

  /** Revisão de desbloqueio: decisão humana, nunca automática. */
  const releaseTask = async (need: MaterialNeed) => {
    const task = data.tasks.find((t) => t.id === need.task_id);
    if (!task || task.status !== 'bloqueado') return;
    const review = unlockReview(
      task, data.tasks, ops.needs, ops.reservations, ops.receipts, linkedPurchases);
    if (!review.readyForReview) { toast(review.summary, 'erro'); return; }
    if (await updateRecord('tasks', task.id, { status: 'a_fazer' })) {
      toast(`Atividade "${task.title}" liberada após revisão de desbloqueio.`);
      if (mode === 'supabase') {
        await refreshCollections([
          'tasks', 'task_history', 'notifications',
        ]);
      }
    }
  };

  const openModal = (next: ModalState, defaults: Partial<typeof form>) => {
    setForm({
      task_id: '', item_id: '', title: '', quantity: '1', unit: 'un',
      notes: '', estimated_value: '', supplier_name: '', actual_value: '',
      unit_cost: '', mark_complete: false, ...defaults,
    });
    setModal(next);
  };

  const visibleNeeds = ops.needs.filter((need) => {
    if (statusFilter && need.status !== statusFilter) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const task = data.tasks.find((t) => t.id === need.task_id);
    return `${need.title} ${task?.title ?? ''}`.toLowerCase().includes(q);
  });

  const activeReservations = ops.reservations.filter((r) => r.status === 'ativa');
  const partialPurchases = linkedPurchases.filter(
    (p) => purchaseProgress(p, ops.receipts).state === 'parcial');
  const readyReviews = ops.needs.filter((need) => {
    const task = data.tasks.find((t) => t.id === need.task_id);
    return task?.status === 'bloqueado' && unlockReview(
      task, data.tasks, ops.needs, ops.reservations, ops.receipts, linkedPurchases,
    ).readyForReview;
  }).length;
  const reservedItems = data.inventory_items
    .map((item) => ({ item, balances: stockBalances(item.quantity, ops.reservations, item.id) }))
    .filter(({ balances }) => balances.reserved > 0);

  const modalNeed = modal?.needId
    ? ops.needs.find((n) => n.id === modal.needId) : undefined;
  const modalPurchase = modal?.purchaseId
    ? data.purchase_requests.find((p) => p.id === modal.purchaseId) : undefined;
  const modalReservation = modal?.reservationId
    ? ops.reservations.find((r) => r.id === modal.reservationId) : undefined;

  return (
    <SectionBlock
      title="Integração operacional"
      subtitle="Necessidade, reserva ou compra, aprovação, recebimento e desbloqueio humano. Saldos derivados; quem e quando registrados."
      action={ready && canCreateNeed ? (
        <button type="button" className={btnPrimary}
          onClick={() => openModal({ kind: 'need' }, {
            task_id: myOpenTasks[0]?.id ?? '',
          })}>
          Nova necessidade
        </button>
      ) : undefined}
    >
      {loadState === 'missing-migration' && (
        <div role="alert" className="mb-4 rounded-lg border border-yellow-500/60 bg-yellow-500/10 px-3 py-2.5 text-sm">
          <strong>Migration 0020 (integração operacional) ainda não aplicada neste banco.</strong>{' '}
          Necessidades, reservas e recebimentos ficam indisponíveis até ela rodar;
          o restante do Estoque segue funcionando normalmente.
        </div>
      )}
      {loadState === 'error' && (
        <div role="alert" className="mb-4 rounded-lg border border-red-500/60 bg-red-500/10 px-3 py-2.5 text-sm">
          <strong>Não foi possível carregar o fluxo operacional.</strong>{' '}
          {loadError} O restante do Estoque segue funcionando.
          <button type="button" className={`${btnGhost} ml-2`}
            onClick={() => void loadSupabaseOps()}>
            Tentar de novo
          </button>
        </div>
      )}
      {loadState === 'loading' && (
        <LoadingNotice message="Carregando fluxo operacional" />
      )}
      {ready && partialNotices.length > 0 && (
        <div role="status" className="mb-4 rounded-lg border border-amber-500/60 bg-amber-500/10 px-3 py-2.5 text-sm">
          Leitura parcial: {partialNotices.join('; ')}. Contagens
          deste painel são do recorte mostrado, não o total.
        </div>
      )}

      {ready && (
        <>
          <IndicatorStrip label="Fluxo em números" items={[
            {
              label: 'Necessidades abertas',
              value: ops.needs.filter((n) => n.status === 'aberta').length,
              hint: 'Aguardando reserva ou compra',
              onClick: () => setStatusFilter(statusFilter === 'aberta' ? '' : 'aberta'),
            },
            {
              label: 'Aguardando compra',
              value: ops.needs.filter((n) => n.status === 'aguardando_compra').length,
              hint: 'Com compra ligada em andamento',
              tone: 'yellow',
              onClick: () => setStatusFilter(
                statusFilter === 'aguardando_compra' ? '' : 'aguardando_compra'),
            },
            {
              label: 'Reservas ativas', value: activeReservations.length,
              hint: `${reservedItems.length} ${reservedItems.length === 1 ? 'item' : 'itens'} com saldo reservado`,
            },
            {
              label: 'Recebimentos parciais', value: partialPurchases.length,
              hint: readyReviews
                ? `${readyReviews} ${readyReviews === 1 ? 'atividade pronta' : 'atividades prontas'} para revisão de desbloqueio`
                : undefined,
              tone: readyReviews ? 'green' : 'neutral',
            },
          ]} />

          {reservedItems.length > 0 && (
            <div className="mb-4 overflow-x-auto rounded-lg border border-neutral-200 dark:border-carbon-700">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead>
                  <tr className="border-b border-neutral-200 text-[11px] uppercase tracking-widest text-neutral-600 dark:border-carbon-700 dark:text-neutral-400">
                    <th className="px-3 py-2">Item com reserva</th>
                    <th className="px-3 py-2">Físico</th>
                    <th className="px-3 py-2">Reservado</th>
                    <th className="px-3 py-2">Disponível</th>
                    <th className="px-3 py-2">Localização</th>
                  </tr>
                </thead>
                <tbody>
                  {reservedItems.map(({ item, balances }) => (
                    <tr key={item.id} className="border-b border-neutral-100 last:border-0 dark:border-carbon-800">
                      <td className="px-3 py-2 font-semibold">{item.name}</td>
                      <td className="px-3 py-2">{balances.physical} {item.unit}</td>
                      <td className="px-3 py-2">{balances.reserved} {item.unit}</td>
                      <td className="px-3 py-2 font-bold">{balances.available} {item.unit}</td>
                      <td className="px-3 py-2">{item.location}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <FilterBar
            query={query} onQuery={setQuery}
            placeholder="Buscar necessidade ou atividade…"
            searchLabel="Buscar necessidades de material"
            count={`${visibleNeeds.length} ${visibleNeeds.length === 1 ? 'necessidade' : 'necessidades'}`}
          >
            <select aria-label="Filtrar situação da necessidade" value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="min-h-10 max-w-full rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm dark:border-carbon-700 dark:bg-carbon-850">
              <option value="">Todas as situações</option>
              {Object.entries(MATERIAL_NEED_STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
            {mode === 'demo' && ops.needs.length > 0 && (
              <button type="button" className={btnGhost}
                onClick={() => { commitDemo(EMPTY_OPS); toast('Fluxo operacional [DEMO] limpo.'); }}>
                Limpar fluxo [DEMO]
              </button>
            )}
          </FilterBar>

          {visibleNeeds.length === 0 ? (
            <CompactEmpty
              title="Nenhuma necessidade de material"
              hint={canCreateNeed ? undefined : 'Sem permissão para criar necessidade.'}
              action={canCreateNeed ? (
                <button type="button" className={btnPrimary}
                  onClick={() => openModal({ kind: 'need' }, {
                    task_id: myOpenTasks[0]?.id ?? '',
                  })}>
                  Nova necessidade
                </button>
              ) : undefined}
            />
          ) : (
            <ul className="space-y-3">
              {visibleNeeds.map((need) => {
                const task = data.tasks.find((t) => t.id === need.task_id);
                const item = data.inventory_items.find(
                  (i) => i.id === need.inventory_item_id);
                const progress = needProgress(
                  need, ops.reservations, ops.receipts, linkedPurchases);
                const stage = flowStage(need, progress, linkedPurchases);
                const purchases = data.purchase_requests.filter(
                  (p) => p.material_need_id === need.id);
                const reservations = ops.reservations.filter(
                  (r) => r.material_need_id === need.id);
                const receipts = ops.receipts.filter(
                  (r) => r.material_need_id === need.id);
                const events = ops.events.filter(
                  (e) => e.material_need_id === need.id);
                const review = task ? unlockReview(
                  task, data.tasks, ops.needs, ops.reservations,
                  ops.receipts, linkedPurchases) : null;
                const balances = item
                  ? stockBalances(item.quantity, ops.reservations, item.id)
                  : null;
                const open = need.status !== 'cancelada' && need.status !== 'atendida';
                const pct = Math.min(100, Math.round(
                  ((progress.fulfilled + progress.reservedActive)
                    / Math.max(need.quantity_needed, 1e-9)) * 100));
                return (
                  <li key={need.id}
                    className="rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
                    <div className="flex flex-wrap items-start gap-2">
                      <div className="min-w-0 flex-1 basis-64">
                        <p className="break-words font-semibold leading-snug">
                          {need.title}
                          {' '}<Pill tone={need.status === 'atendida' ? 'green'
                            : need.status === 'cancelada' ? 'red' : 'yellow'}>
                            {MATERIAL_NEED_STATUS_LABELS[need.status]}
                          </Pill>{' '}
                          <Pill>{FLOW_STAGE_LABELS[stage]}</Pill>
                        </p>
                        <p className="break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                          Atividade: {task?.title ?? 'não informada'}
                          {task ? ` (${task.status.replace('_', ' ')})` : ''}
                          {' · '}registrada por {names.member(need.created_by)}
                          {' · '}{fmtDateTime(need.created_at)}
                          {need.notes ? ` · ${need.notes}` : ''}
                        </p>
                        <div className="mt-1.5"><SubsystemChip subsystemId={need.subsystem_id} /></div>
                      </div>
                      <p className="shrink-0 text-right text-sm">
                        <span className="font-display text-2xl font-bold">
                          {progress.fulfilled + progress.reservedActive}
                        </span>
                        /{need.quantity_needed} {need.unit}
                        <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                          atendido {progress.fulfilled} · reservado {progress.reservedActive}
                          {' · '}em compra {progress.onOrder} · falta {progress.shortage}
                        </span>
                      </p>
                    </div>
                    <div className="mt-2 h-2 overflow-hidden rounded-full bg-neutral-200 dark:bg-carbon-700"
                      role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}
                      aria-label={`Material garantido para ${need.title}`}>
                      <div className="h-full bg-calango" style={{ width: `${pct}%` }} />
                    </div>
                    {item && balances && (
                      <p className="mt-2 break-words text-xs text-neutral-600 dark:text-neutral-400">
                        {item.name} ({item.location}): físico {balances.physical}
                        {' · '}reservado {balances.reserved}
                        {' · '}<strong>disponível {balances.available}</strong> {item.unit}
                      </p>
                    )}

                    {review && task?.status === 'bloqueado' && (
                      <div className={`mt-2 rounded-lg border px-3 py-2 text-sm ${review.readyForReview
                        ? 'border-emerald-500/60 bg-emerald-500/10'
                        : 'border-yellow-500/60 bg-yellow-500/10'}`}>
                        <strong>Revisão de desbloqueio:</strong> {review.summary}
                        {review.readyForReview
                          && (canManageTasks
                            || (currentUser && task.assignee_ids.includes(currentUser.id))) && (
                          <button type="button"
                            className="ml-2 inline-flex min-h-10 items-center rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white"
                            disabled={busy !== null}
                            onClick={() => void releaseTask(need)}>
                            Revisar e liberar atividade
                          </button>
                        )}
                      </div>
                    )}

                    {reservations.length > 0 && (
                      <ul className="mt-2 space-y-1 text-sm">
                        {reservations.map((reservation) => {
                          const resItem = data.inventory_items.find(
                            (i) => i.id === reservation.item_id);
                          const remaining = reservation.quantity
                            - reservation.consumed_quantity;
                          return (
                            <li key={reservation.id}
                              className="flex flex-wrap items-center gap-2">
                              <Pill tone={reservation.status === 'ativa' ? 'yellow'
                                : reservation.status === 'consumida' ? 'green' : 'neutral'}>
                                Reserva {reservation.status}
                              </Pill>
                              <span>
                                {remaining} de {reservation.quantity} {resItem?.unit ?? need.unit}
                                {' '}· {resItem?.name ?? 'item'} ({resItem?.location ?? 'local não informado'})
                                {' · '}por {names.member(reservation.reserved_by)}
                                {' · '}{fmtDateTime(reservation.created_at)}
                              </span>
                              {reservation.status === 'ativa' && canMove && (
                                <>
                                  <button type="button" className={btnGhost}
                                    disabled={busy !== null}
                                    onClick={() => openModal(
                                      { kind: 'consume', reservationId: reservation.id },
                                      { quantity: String(remaining) })}>
                                    Retirar para a atividade
                                  </button>
                                  <button type="button" className={btnGhost}
                                    disabled={busy !== null}
                                    onClick={() => void releaseReservation(reservation)}>
                                    Liberar reserva
                                  </button>
                                </>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}

                    {purchases.length > 0 && (
                      <ul className="mt-2 space-y-1.5 text-sm">
                        {purchases.map((purchase) => {
                          const pProgress = purchaseProgress(purchase, ops.receipts);
                          const financial = data.financial_transactions.find(
                            (t) => t.purchase_request_id === purchase.id
                              && t.status !== 'cancelado');
                          return (
                            <li key={purchase.id}
                              className="flex flex-wrap items-center gap-2 rounded-lg bg-neutral-50 px-2.5 py-2 dark:bg-carbon-800">
                              <span className="min-w-0 flex-1 basis-56 break-words">
                                <strong>{purchase.title}</strong>
                                {' · '}{purchase.quantity_requested != null ? `${purchase.quantity_requested} ${purchase.unit ?? need.unit}` : 'quantidade não informada'}
                                {' · '}{fmtMoney(purchase.estimated_value)}
                                {purchase.supplier_name ? ` · ${purchase.supplier_name}` : ''}
                                <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                                  Recebido {pProgress.received}
                                  {pProgress.remaining !== null
                                    ? ` · falta ${pProgress.remaining}` : ''}
                                  {financial
                                    ? ` · financeiro ${financial.status} ${fmtMoney(financial.amount)}`
                                    : ' · sem lançamento financeiro ainda'}
                                  {purchase.approved_by
                                    ? ` · aprovada por ${names.member(purchase.approved_by)}`
                                    : ''}
                                </span>
                              </span>
                              <Pill tone={purchase.status === 'recebida' ? 'green'
                                : purchase.status === 'rejeitada'
                                  || purchase.status === 'cancelada' ? 'red' : 'yellow'}>
                                {PURCHASE_STATUS_LABELS[purchase.status]}
                                {pProgress.state === 'parcial' ? ' · parcial' : ''}
                              </Pill>
                              {canApprove
                                && (purchase.status === 'solicitada'
                                  || purchase.status === 'em_cotacao') && (
                                <>
                                  <button type="button"
                                    className="inline-flex min-h-10 items-center rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-bold text-white"
                                    disabled={busy !== null}
                                    onClick={() => void decidePurchase(purchase, 'aprovada')}>
                                    Aprovar
                                  </button>
                                  <button type="button"
                                    className="inline-flex min-h-10 items-center rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-bold text-white"
                                    disabled={busy !== null}
                                    onClick={() => void decidePurchase(purchase, 'rejeitada')}>
                                    Rejeitar
                                  </button>
                                </>
                              )}
                              {canApprove && purchase.status === 'aprovada' && (
                                <button type="button" className={btnGhost}
                                  disabled={busy !== null}
                                  onClick={() => openModal(
                                    { kind: 'bought', purchaseId: purchase.id },
                                    { actual_value: String(purchase.estimated_value) })}>
                                  Marcar comprada
                                </button>
                              )}
                              {canApprove
                                && (purchase.status === 'aprovada'
                                  || purchase.status === 'comprada') && (
                                <button type="button"
                                  className="inline-flex min-h-10 items-center rounded-lg border border-red-300 px-2.5 py-1.5 text-xs font-bold text-red-600 dark:border-red-900 dark:text-red-400"
                                  disabled={busy !== null}
                                  onClick={() => openModal(
                                    { kind: 'cancel-purchase', purchaseId: purchase.id },
                                    {})}>
                                  Cancelar compra
                                </button>
                              )}
                              {canMove && purchase.status === 'comprada' && (
                                <button type="button" className={btnPrimary}
                                  disabled={busy !== null}
                                  onClick={() => openModal(
                                    { kind: 'receive', purchaseId: purchase.id },
                                    {
                                      item_id: purchase.inventory_item_id
                                        ?? need.inventory_item_id ?? '',
                                      quantity: String(pProgress.remaining ?? 1),
                                    })}>
                                  Receber no estoque
                                </button>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}

                    {receipts.length > 0 && (
                      <p className="mt-2 break-words text-xs text-neutral-600 dark:text-neutral-400">
                        Recebimentos: {receipts.map((receipt) => {
                          const recItem = data.inventory_items.find(
                            (i) => i.id === receipt.item_id);
                          return `${receipt.quantity_received} ${recItem?.unit ?? need.unit} `
                            + `(${names.member(receipt.received_by)}, ${fmtDateTime(receipt.created_at)})`;
                        }).join(' · ')}
                      </p>
                    )}

                    {open && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {canMove && progress.shortage > 0 && (
                          <button type="button" className={btnGhost}
                            disabled={busy !== null}
                            onClick={() => openModal(
                              { kind: 'reserve', needId: need.id },
                              {
                                item_id: need.inventory_item_id ?? '',
                                quantity: String(Math.min(
                                  progress.shortage,
                                  balances?.available ?? progress.shortage) || progress.shortage),
                              })}>
                            Reservar do estoque
                          </button>
                        )}
                        {canRequest && progress.toBuy > 0 && (
                          <button type="button" className={btnGhost}
                            disabled={busy !== null}
                            onClick={() => openModal(
                              { kind: 'purchase', needId: need.id },
                              { title: need.title, quantity: String(progress.toBuy) })}>
                            Solicitar compra da falta ({progress.toBuy} {need.unit})
                          </button>
                        )}
                        {(need.created_by === currentUser?.id || canManageTasks) && (
                          <button type="button" className={btnGhost}
                            disabled={busy !== null}
                            onClick={() => void cancelNeed(need)}>
                            Cancelar necessidade
                          </button>
                        )}
                      </div>
                    )}

                    {events.length > 0 && (
                      <details className="mt-2 text-sm">
                        <summary className="cursor-pointer text-xs font-bold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                          Histórico do fluxo ({events.length})
                        </summary>
                        <ul className="mt-1.5 space-y-1">
                          {events.map((event) => (
                            <li key={event.id} className="break-words text-xs leading-relaxed">
                              {event.detail}{' '}
                              <span className="text-neutral-600 dark:text-neutral-400">
                                por {names.member(event.actor_id)}, {fmtDateTime(event.created_at)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      <Modal open={modal !== null} onClose={() => setModal(null)}
        title={modal?.kind === 'need' ? 'Nova necessidade de material'
          : modal?.kind === 'reserve' ? `Reservar: ${modalNeed?.title ?? ''}`
          : modal?.kind === 'purchase' ? `Comprar para: ${modalNeed?.title ?? ''}`
          : modal?.kind === 'bought' ? `Marcar comprada: ${modalPurchase?.title ?? ''}`
          : modal?.kind === 'receive' ? `Receber: ${modalPurchase?.title ?? ''}`
          : modal?.kind === 'cancel-purchase'
            ? `Cancelar compra: ${modalPurchase?.title ?? ''}`
            : 'Retirar da reserva'}>
        <div className="space-y-3">
          {modal?.kind === 'need' && (
            <>
              <Field label="Atividade *">
                <select className={inputCls} value={form.task_id}
                  onChange={(e) => setForm({ ...form, task_id: e.target.value })}>
                  <option value="">Escolha a atividade…</option>
                  {myOpenTasks.map((task) => (
                    <option key={task.id} value={task.id}>{task.title}</option>
                  ))}
                </select>
              </Field>
              <Field label="Item de estoque (se já existir)">
                <select className={inputCls} value={form.item_id}
                  onChange={(e) => {
                    const item = data.inventory_items.find((i) => i.id === e.target.value);
                    setForm({
                      ...form, item_id: e.target.value,
                      title: form.title || item?.name || '',
                      unit: item?.unit ?? form.unit,
                    });
                  }}>
                  <option value="">Material ainda sem item no estoque</option>
                  {data.inventory_items.filter((i) => i.is_active).map((item) => {
                    const balances = stockBalances(item.quantity, ops.reservations, item.id);
                    return (
                      <option key={item.id} value={item.id}>
                        {item.name}: disponível {balances.available} {item.unit} ({item.location})
                      </option>
                    );
                  })}
                </select>
              </Field>
              <Field label="Material *">
                <input className={inputCls} value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })} />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Quantidade necessária *">
                  <input type="number" min="0" step="any" className={inputCls}
                    value={form.quantity}
                    onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
                </Field>
                <Field label="Unidade">
                  <input className={inputCls} value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value })} />
                </Field>
              </div>
              <Field label="Observações">
                <textarea rows={2} className={inputCls} value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })} />
              </Field>
            </>
          )}

          {modal?.kind === 'reserve' && modalNeed && (
            <>
              <Field label="Item de estoque *">
                <select className={inputCls} value={form.item_id}
                  onChange={(e) => setForm({ ...form, item_id: e.target.value })}>
                  <option value="">Escolha o item…</option>
                  {data.inventory_items.filter((i) => i.is_active).map((item) => {
                    const balances = stockBalances(item.quantity, ops.reservations, item.id);
                    return (
                      <option key={item.id} value={item.id}>
                        {item.name}: físico {balances.physical}, reservado {balances.reserved},
                        disponível {balances.available} {item.unit} ({item.location})
                      </option>
                    );
                  })}
                </select>
              </Field>
              <Field label={`Quantidade a reservar (${modalNeed.unit}) *`}>
                <input type="number" min="0" step="any" className={inputCls}
                  value={form.quantity}
                  onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
              </Field>
              <p className="text-xs text-neutral-600 dark:text-neutral-400">
                Reserva não baixa o físico: ela separa do disponível para esta
                atividade até a retirada ou a liberação.
              </p>
            </>
          )}

          {modal?.kind === 'purchase' && modalNeed && (
            <>
              <Field label="O que comprar *">
                <input className={inputCls} value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })} />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={`Quantidade (${modalNeed.unit}) *`}>
                  <input type="number" min="0" step="any" className={inputCls}
                    value={form.quantity}
                    onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
                </Field>
                <Field label="Valor estimado total (R$) *">
                  <input type="number" min="0" step="0.01" className={inputCls}
                    value={form.estimated_value}
                    onChange={(e) => setForm({ ...form, estimated_value: e.target.value })} />
                </Field>
              </div>
              <Field label="Fornecedor sugerido">
                <input className={inputCls} value={form.supplier_name}
                  list="fornecedores-cadastrados-integracao"
                  onChange={(e) => setForm({ ...form, supplier_name: e.target.value })} />
                <datalist id="fornecedores-cadastrados-integracao">
                  {(data.suppliers ?? []).filter((supplier) => supplier.is_active).map((supplier) => (
                    <option key={supplier.id} value={supplier.name} />
                  ))}
                </datalist>
              </Field>
              <p className="text-xs text-neutral-600 dark:text-neutral-400">
                Ao aprovar, o valor estimado vira despesa prevista no financeiro
                automaticamente (um lançamento por compra).
              </p>
            </>
          )}

          {modal?.kind === 'bought' && modalPurchase && (
            <>
              <Field label="Valor real pago (R$)">
                <input type="number" min="0" step="0.01" className={inputCls}
                  value={form.actual_value}
                  onChange={(e) => setForm({ ...form, actual_value: e.target.value })} />
              </Field>
              <p className="text-xs text-neutral-600 dark:text-neutral-400">
                O lançamento previsto vira realizado por este valor
                (estimado: {fmtMoney(modalPurchase.estimated_value)}).
                Depois é o recebimento, que pode ser parcial.
              </p>
            </>
          )}

          {modal?.kind === 'receive' && modalPurchase && (
            <>
              <Field label="Item que entra no estoque *">
                <select className={inputCls} value={form.item_id}
                  onChange={(e) => setForm({ ...form, item_id: e.target.value })}>
                  <option value="">Escolha o item…</option>
                  {data.inventory_items.filter((i) => i.is_active).map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}: saldo {item.quantity} {item.unit} ({item.location})
                    </option>
                  ))}
                </select>
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Quantidade recebida *">
                  <input type="number" min="0" step="any" className={inputCls}
                    value={form.quantity}
                    onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
                </Field>
                <Field label="Custo unitário (R$)">
                  <input type="number" min="0" step="0.01" className={inputCls}
                    value={form.unit_cost}
                    onChange={(e) => setForm({ ...form, unit_cost: e.target.value })} />
                </Field>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={form.mark_complete}
                  onChange={(e) => setForm({ ...form, mark_complete: e.target.checked })} />
                Este recebimento completa a compra, mesmo sendo parcial
              </label>
              <Field label="Observações do recebimento">
                <input className={inputCls} value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })} />
              </Field>
              <p className="text-xs text-neutral-600 dark:text-neutral-400">
                Recebimento parcial mantém a compra aberta. O que entra é
                reservado automaticamente para a necessidade, até a falta dela.
              </p>
            </>
          )}

          {modal?.kind === 'cancel-purchase' && modalPurchase && (
            <p className="text-sm text-neutral-600 dark:text-neutral-300">
              Cancelar esta compra ({fmtMoney(modalPurchase.estimated_value)})
              estorna o lançamento financeiro ligado na mesma transação e
              devolve a falta para a necessidade de material. Compra com
              recebimento registrado não cancela.
            </p>
          )}

          {modal?.kind === 'consume' && modalReservation && (
            <>
              <Field label="Quantidade a retirar *">
                <input type="number" min="0" step="any" className={inputCls}
                  value={form.quantity}
                  onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
              </Field>
              <p className="text-xs text-neutral-600 dark:text-neutral-400">
                Restam {modalReservation.quantity - modalReservation.consumed_quantity} nesta
                reserva. A retirada baixa o saldo físico e atende a necessidade.
              </p>
            </>
          )}

          {modal && (() => {
            const taskId = modal.kind === 'need'
              ? form.task_id
              : modalNeed?.task_id ?? modalPurchase?.task_id ?? '';
            const task = data.tasks.find((t) => t.id === taskId);
            const item = data.inventory_items.find(
              (i) => i.id === (form.item_id || modalReservation?.item_id));
            if (modal.kind === 'consume' || modal.kind === 'reserve') {
              return (
                <ScopeNotice target={{
                  area: 'estoque', action: 'registrar',
                  subsystemId: item?.subsystem_id ?? task?.subsystem_id ?? null,
                  inventoryMoveType: modal.kind === 'consume' ? 'retirada' : 'reserva',
                }} />
              );
            }
            return (
              <ScopeNotice target={{
                area: 'compra',
                action: modal.kind === 'purchase' || modal.kind === 'need'
                  ? 'criar' : 'editar',
                subsystemId: modalPurchase?.subsystem_id
                  ?? modalNeed?.subsystem_id ?? task?.subsystem_id ?? null,
                ownerId: modalPurchase?.requested_by ?? null,
                linkedSubsystemId: task?.subsystem_id ?? null,
                assigneeIds: task?.assignee_ids,
              }} />
            );
          })()}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className={btnGhost} onClick={() => setModal(null)}>
              Cancelar
            </button>
            <button type="button" className={btnPrimary} disabled={busy !== null}
              onClick={() => {
                if (modal?.kind === 'need') void submitNeed();
                else if (modal?.kind === 'reserve' && modalNeed) void submitReserve(modalNeed);
                else if (modal?.kind === 'purchase' && modalNeed) void submitPurchase(modalNeed);
                else if (modal?.kind === 'bought' && modalPurchase) void submitBought(modalPurchase);
                else if (modal?.kind === 'receive' && modalPurchase) void submitReceive(modalPurchase);
                else if (modal?.kind === 'consume' && modalReservation) void submitConsume(modalReservation);
                else if (modal?.kind === 'cancel-purchase' && modalPurchase) void cancelPurchase(modalPurchase);
              }}>
              {busy ? 'Registrando…'
                : modal?.kind === 'cancel-purchase' ? 'Cancelar compra'
                  : 'Registrar'}
            </button>
          </div>
        </div>
      </Modal>
    </SectionBlock>
  );
}
