'use client';

import { Download, History, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react';
import {
  civilDateOf, civilMonthStart, civilToday, fmtDate, fmtDateTime,
  fmtMoney, fmtMonthYear,
} from '@/lib/format';
import { purchaseRisk } from '@/lib/cronogramas';
import {
  inventoryDeleteSummary, type InventoryDeleteCounts,
} from '@/lib/inventory-delete';
import {
  isMissing0030Rpc, MISSING_0030_MESSAGE, newIdempotencyKey,
  nextPurchaseStatuses,
} from '@/lib/integracao-operacional';
import { downloadCsv } from '@/lib/csv';
import { toolStatusPatch } from '@/lib/escritas-seguras';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { canHierarquia as can } from '@/lib/hierarquia';
import {
  financeYears, FINANCE_FULL_ACCESS_LABEL,
  FINANCIAL_MANUAL_CATEGORIES, FINANCIAL_TRANSACTION_STATUSES,
  FINANCIAL_TRANSACTION_TYPES, financialTransactionStatusLabel,
  financialTransactionTypeLabel, isIncomeTransaction,
  normalizeFinanceDashboard, resolveFinanceDashboard,
  sortFinancialTransactions,
  type FinanceDashboard, type FinancialTransactionType,
} from '@/lib/financeiro';
import { MISSING_0047_MESSAGE, useHub } from '@/lib/store';
import { purchaseGroups } from '@/lib/schedule';
import {
  INVENTORY_CATEGORIES, type InventoryItem, type InventoryMoveType, type PurchaseRequest,
} from '@/lib/types';
import { tabHeader } from '@/lib/nav';
import { IntegracaoOperacionalPanel } from './integracao-operacional';
import { btnGhost, btnPrimary, cardCls, chipCls, Field, inputCls, Modal, PageHeader, RestrictedNotice } from '../ui';
import {
  CompactEmpty, CrudNewButton, FilterBar, IndicatorStrip, Pill, SectionBlock,
  SimpleCrud, SubsystemChip, SubsystemDot, useNames, ViewInMapLink, type Rec,
} from './shared';
import { ScopeNotice } from './escopo';

const MOVE_LABELS: Record<InventoryMoveType, string> = {
  entrada: 'Entrada', retirada: 'Retirada', devolucao: 'Devolução',
  reserva: 'Reserva', ajuste: 'Ajuste autorizado',
};

export function EstoqueModule() {
  const {
    mode, data, currentUser, addRecord, updateRecord, inventoryMove,
    deleteInventoryItem, toast,
  } = useHub();
  const names = useNames();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [subsystemId, setSubsystemId] = useState('');
  const [status, setStatus] = useState<'' | 'low' | 'ok' | 'zero'>('');
  const [onlyMineOpen, setOnlyMineOpen] = useState(false);
  const [itemOpen, setItemOpen] = useState(false);
  const [editing, setEditing] = useState<InventoryItem | null>(null);
  const [moveItem, setMoveItem] = useState<InventoryItem | null>(null);
  const [historyItem, setHistoryItem] = useState<InventoryItem | null>(null);
  const [deleteItem, setDeleteItem] = useState<InventoryItem | null>(null);
  const [deleteCounts, setDeleteCounts] = useState<InventoryDeleteCounts | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [moving, setMoving] = useState(false);
  const [moveForm, setMoveForm] = useState({ type: 'retirada' as InventoryMoveType, quantity: '1', reason: '' });
  const [itemForm, setItemForm] = useState({
    name: '', sku: '', category: 'Outros', unit: 'un', quantity: '0',
    min_quantity: '0', location: '', subsystem_id: '', notes: '',
  });
  const canMove = can(currentUser, 'inventory.move');
  const canManage = can(currentUser, 'inventory.manage');
  const canAdjust = can(currentUser, 'inventory.adjust');

  // Retiradas em aberto derivadas do histórico: por pessoa+item,
  // retiradas − devoluções da própria pessoa (nunca abaixo de zero).
  // Só leitura para indicador/filtro — regra de movimentação intacta.
  const openByUserItem = useMemo(() => {
    const map = new Map<string, number>();
    for (const tx of data.inventory_transactions) {
      if (!tx.performed_by || (tx.type !== 'retirada' && tx.type !== 'devolucao')) continue;
      const key = `${tx.performed_by}:${tx.item_id}`;
      const delta = tx.type === 'retirada' ? tx.quantity : -tx.quantity;
      map.set(key, (map.get(key) ?? 0) + delta);
    }
    return map;
  }, [data]);
  const myOpenItemIds = useMemo(() => new Set(
    [...openByUserItem.entries()]
      .filter(([key, qty]) => qty > 0 && key.startsWith(`${currentUser?.id}:`))
      .map(([key]) => key.split(':').slice(1).join(':')),
  ), [openByUserItem, currentUser]);
  const openWithdrawals = [...openByUserItem.values()].filter((qty) => qty > 0).length;

  const items = useMemo(() => data.inventory_items.filter((i) => {
    if (!i.is_active) return false;
    if (category && i.category !== category) return false;
    if (subsystemId && (i.subsystem_id ?? '') !== subsystemId) return false;
    if (status === 'low' && i.quantity > i.min_quantity) return false;
    if (status === 'ok' && i.quantity <= i.min_quantity) return false;
    if (status === 'zero' && i.quantity !== 0) return false;
    if (onlyMineOpen && !myOpenItemIds.has(i.id)) return false;
    const q = query.trim().toLowerCase();
    return !q || [i.name, i.sku ?? '', i.location, i.category].join(' ').toLowerCase().includes(q);
  }), [data, query, category, subsystemId, status, onlyMineOpen, myOpenItemIds]);

  const activeItems = data.inventory_items.filter((i) => i.is_active);
  const lowCount = activeItems.filter((i) => i.quantity <= i.min_quantity).length;
  const clearFilters = () => {
    setQuery(''); setCategory(''); setSubsystemId(''); setStatus(''); setOnlyMineOpen(false);
  };

  const exportCsv = () => {
    // CSV único com antifórmula e BOM (lib/csv.ts), mesmos filtros.
    downloadCsv('calangoverso-estoque.csv',
      ['nome', 'sku', 'categoria', 'quantidade', 'unidade', 'minimo',
        'localizacao', 'subsistema'],
      items.map((i) => [
        i.name, i.sku ?? '', i.category, i.quantity, i.unit,
        i.min_quantity, i.location, names.subsystem(i.subsystem_id),
      ]));
    toast(`CSV exportado com ${items.length} ${items.length === 1 ? 'item' : 'itens'}.`);
  };

  const openNewItem = () => {
    setEditing(null);
    setItemForm({ name: '', sku: '', category: 'Outros', unit: 'un', quantity: '0', min_quantity: '0', location: '', subsystem_id: '', notes: '' });
    setItemOpen(true);
  };
  const openEditItem = (item: InventoryItem) => {
    setEditing(item);
    setItemForm({
      name: item.name, sku: item.sku ?? '', category: item.category, unit: item.unit,
      quantity: String(item.quantity), min_quantity: String(item.min_quantity),
      location: item.location, subsystem_id: item.subsystem_id ?? '', notes: item.notes ?? '',
    });
    setItemOpen(true);
  };

  const submitItem = async () => {
    if (!itemForm.name.trim() || !itemForm.location.trim()) {
      toast('Preencha nome e localização física.', 'erro');
      return;
    }
    const base = {
      name: itemForm.name, sku: itemForm.sku || undefined, category: itemForm.category,
      unit: itemForm.unit || 'un', min_quantity: Number(itemForm.min_quantity) || 0,
      location: itemForm.location, subsystem_id: itemForm.subsystem_id || undefined,
      notes: itemForm.notes || undefined,
    };
    if (editing) {
      // Saldo só muda por movimentação (histórico), nunca por edição direta.
      const ok = await updateRecord('inventory_items', editing.id, base);
      if (ok) { toast('Item atualizado. Saldo só muda por movimentação.'); setItemOpen(false); }
    } else {
      const ok = await addRecord('inventory_items', {
        ...base, quantity: 0, is_active: true,
      });
      if (ok) {
        toast('Item criado com saldo zero. Registre uma entrada para dar saldo.');
        setItemOpen(false);
      }
    }
  };

  const submitMove = async () => {
    if (!moveItem || moving) return;
    setMoving(true);
    try {
      const result = await inventoryMove(
        moveItem.id, moveForm.type, Number(moveForm.quantity), moveForm.reason || undefined,
      );
      toast(result.message, result.ok ? 'ok' : 'erro');
      if (result.ok) setMoveItem(null);
    } finally {
      setMoving(false);
    }
  };

  const history = historyItem
    ? data.inventory_transactions.filter((tx) => tx.item_id === historyItem.id)
    : [];

  // Contagens reais para a confirmação de exclusão (0025): movimentações
  // vêm do store; reservas/recebimentos do fluxo (0020) são contados na
  // abertura do modal. Falha de contagem vira "indisponível", nunca zero
  // inventado — a RPC apaga tudo de qualquer forma, em transação.
  useEffect(() => {
    if (!deleteItem) { setDeleteCounts(null); return; }
    const transactions = data.inventory_transactions
      .filter((tx) => tx.item_id === deleteItem.id).length;
    setDeleteCounts({ transactions, reservations: null, receipts: null });
    let cancelled = false;
    void (async () => {
      if (mode === 'demo') {
        try {
          const raw = localStorage.getItem('calangoverso-integracao-demo-v1');
          const ops = raw ? JSON.parse(raw) as {
            reservations?: Array<{ item_id?: string }>;
            receipts?: Array<{ item_id?: string }>;
          } : {};
          if (!cancelled) {
            setDeleteCounts({
              transactions,
              reservations: (ops.reservations ?? []).filter((r) => r.item_id === deleteItem.id).length,
              receipts: (ops.receipts ?? []).filter((r) => r.item_id === deleteItem.id).length,
            });
          }
        } catch { /* contagem segue indisponível */ }
        return;
      }
      const supabase = getSupabaseBrowserClient();
      if (!supabase) return;
      const [reservations, receipts] = await Promise.all([
        supabase.from('inventory_reservations')
          .select('id', { count: 'exact', head: true }).eq('item_id', deleteItem.id),
        supabase.from('purchase_receipts')
          .select('id', { count: 'exact', head: true }).eq('item_id', deleteItem.id),
      ]);
      if (!cancelled) {
        setDeleteCounts({
          transactions,
          reservations: reservations.error ? null : (reservations.count ?? null),
          receipts: receipts.error ? null : (receipts.count ?? null),
        });
      }
    })();
    return () => { cancelled = true; };
  }, [deleteItem, data.inventory_transactions, mode]);

  const submitDelete = async () => {
    if (!deleteItem || deleting) return;
    setDeleting(true);
    const result = await deleteInventoryItem(deleteItem.id);
    setDeleting(false);
    toast(result.message, result.ok ? 'ok' : 'erro');
    if (result.ok) setDeleteItem(null);
  };

  return (
    <div>
      <PageHeader
        {...tabHeader('oficina-estoque', 'estoque')}
        actions={(
          <>
            <button type="button" className={btnGhost} onClick={exportCsv}>
              <Download size={16} /> Exportar CSV
            </button>
            {canManage && (
              <button type="button" className={btnPrimary} onClick={openNewItem}>
                <Plus size={16} /> Novo item
              </button>
            )}
          </>
        )}
      />
      <IndicatorStrip label="Estoque em números" items={[
        {
          label: 'Itens ativos', value: activeItems.length,
          hint: `${new Set(activeItems.map((i) => i.category)).size} ${new Set(activeItems.map((i) => i.category)).size === 1 ? 'categoria' : 'categorias'} em uso`,
          onClick: clearFilters,
        },
        {
          label: 'No/abaixo do mínimo', value: lowCount,
          tone: lowCount ? 'red' : 'green',
          onClick: () => { setStatus(status === 'low' ? '' : 'low'); setOnlyMineOpen(false); },
        },
        {
          label: 'Minhas retiradas em aberto', value: myOpenItemIds.size,
          tone: myOpenItemIds.size ? 'yellow' : 'neutral',
          onClick: () => { setOnlyMineOpen(!onlyMineOpen); setStatus(''); },
        },
        {
          label: 'Retiradas em aberto (equipe)', value: openWithdrawals,
          hint: `${data.inventory_transactions.length} ${data.inventory_transactions.length === 1 ? 'movimentação' : 'movimentações'} no histórico`,
        },
      ]} />
      <SectionBlock title="Itens" subtitle="Confira a localização física antes de movimentar.">
      <FilterBar
        query={query} onQuery={setQuery}
        placeholder="Buscar nome, SKU, localização…"
        searchLabel="Buscar no estoque"
        count={`${items.length} ${items.length === 1 ? 'item' : 'itens'}`}
      >
        <select aria-label="Filtrar categoria" value={category} onChange={(e) => setCategory(e.target.value)}
          className="min-h-10 max-w-full rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm dark:border-carbon-700 dark:bg-carbon-850">
          <option value="">Todas as categorias</option>
          {INVENTORY_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select aria-label="Filtrar subsistema" value={subsystemId} onChange={(e) => setSubsystemId(e.target.value)}
          className="min-h-10 max-w-full rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm dark:border-carbon-700 dark:bg-carbon-850">
          <option value="">Todos os subsistemas</option>
          {data.subsystems.map((sub) => <option key={sub.id} value={sub.id}>{sub.name}</option>)}
        </select>
        <select aria-label="Filtrar situação do saldo" value={status}
          onChange={(e) => { setStatus(e.target.value as typeof status); setOnlyMineOpen(false); }}
          className="min-h-10 max-w-full rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm dark:border-carbon-700 dark:bg-carbon-850">
          <option value="">Qualquer saldo</option>
          <option value="low">No/abaixo do mínimo</option>
          <option value="zero">Saldo zero</option>
          <option value="ok">Acima do mínimo</option>
        </select>
        {onlyMineOpen && (
          <button type="button" className={btnGhost} onClick={() => setOnlyMineOpen(false)}>
            Minhas retiradas em aberto ×
          </button>
        )}
      </FilterBar>

      {items.length === 0 ? (
        <CompactEmpty title="Nenhum item encontrado" />
      ) : (
        <>
        {/* Celular: cartão por item, localização e Movimentar sempre alcançáveis. */}
        <ul className="grid gap-2 md:hidden">
          {items.map((item) => {
            const low = item.quantity <= item.min_quantity;
            return (
              <li key={item.id} className="min-w-0 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-words font-semibold leading-snug">{item.name}</p>
                    <p className="break-words text-xs text-neutral-600 dark:text-neutral-400">
                      {item.category}{item.sku ? ` · ${item.sku}` : ''}
                    </p>
                  </div>
                  <p className="shrink-0 text-right">
                    <span className={`font-display text-3xl font-bold leading-none ${low ? 'text-red-600 dark:text-red-400' : ''}`}>
                      {item.quantity}
                    </span>{' '}
                    <span className="text-sm">{item.unit}</span>
                    <span className="block text-xs text-neutral-600 dark:text-neutral-400">mínimo {item.min_quantity}</span>
                  </p>
                </div>
                <p className="mt-2 break-words text-sm">
                  <span className="font-bold">Localização:</span> {item.location}
                  {low && <> <Pill tone="red">repor</Pill></>}
                </p>
                <div className="mt-2"><SubsystemChip subsystemId={item.subsystem_id} /></div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {canMove && (
                    <button type="button"
                      className="inline-flex min-h-10 flex-1 items-center justify-center rounded-lg bg-calango px-3 py-2 text-sm font-bold text-black hover:bg-calango-light"
                      onClick={() => { setMoveItem(item); setMoveForm({ type: 'retirada', quantity: '1', reason: '' }); }}>
                      Movimentar
                    </button>
                  )}
                  <button type="button" aria-label={`Histórico de ${item.name}`}
                    className="grid h-10 w-10 place-items-center rounded-lg border border-neutral-300 dark:border-carbon-700"
                    onClick={() => setHistoryItem(item)}>
                    <History size={15} />
                  </button>
                  {canManage && (
                    <button type="button" className="inline-flex min-h-10 items-center rounded-lg border border-neutral-300 px-2.5 py-1.5 text-sm dark:border-carbon-700"
                      onClick={() => openEditItem(item)}>
                      Editar
                    </button>
                  )}
                  {canManage && (
                    <button type="button" aria-label={`Excluir ${item.name}`}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-red-300 px-2.5 py-1.5 text-sm font-semibold text-red-600 dark:border-red-900 dark:text-red-400"
                      onClick={() => setDeleteItem(item)}>
                      <Trash2 size={15} /> Excluir
                    </button>
                  )}
                  <ViewInMapLink type="item_estoque" id={item.id} compact />
                </div>
              </li>
            );
          })}
        </ul>
        <div className="hidden overflow-x-auto rounded-lg border border-neutral-200 dark:border-carbon-700 md:block">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr className="border-b border-neutral-200 text-[11px] uppercase tracking-widest text-neutral-600 dark:border-carbon-700 dark:text-neutral-400">
                <th className="px-4 py-3">Item</th><th className="px-4 py-3">Categoria</th>
                <th className="px-4 py-3">Saldo</th><th className="px-4 py-3">Localização física</th>
                <th className="px-4 py-3">Subsistema</th><th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const low = item.quantity <= item.min_quantity;
                return (
                  <tr key={item.id} className="border-b border-neutral-100 last:border-0 dark:border-carbon-800">
                    <td className="min-w-36 break-words px-4 py-3">
                      <span className="font-semibold">{item.name}</span>
                      {item.sku && <span className="block break-words text-xs text-neutral-600 dark:text-neutral-400">{item.sku}</span>}
                    </td>
                    <td className="break-words px-4 py-3">{item.category}</td>
                    <td className="px-4 py-3">
                      <span className={`font-display text-2xl font-bold ${low ? 'text-red-600 dark:text-red-400' : ''}`}>
                        {item.quantity}
                      </span>{' '}
                      {item.unit}
                      <span className="block text-xs text-neutral-600 dark:text-neutral-400">mínimo {item.min_quantity}</span>
                      {low && <Pill tone="red">repor</Pill>}
                    </td>
                    <td className="min-w-32 break-words px-4 py-3 font-medium">{item.location}</td>
                    <td className="px-4 py-3"><SubsystemChip subsystemId={item.subsystem_id} /></td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <ViewInMapLink type="item_estoque" id={item.id} compact />
                        {canMove && (
                          <button type="button" className="inline-flex min-h-10 items-center rounded-lg bg-calango px-3 py-1.5 text-sm font-bold text-black hover:bg-calango-light"
                            onClick={() => { setMoveItem(item); setMoveForm({ type: 'retirada', quantity: '1', reason: '' }); }}>
                            Movimentar
                          </button>
                        )}
                        <button type="button" aria-label={`Histórico de ${item.name}`}
                          className="grid h-10 w-10 place-items-center rounded-lg border border-neutral-300 dark:border-carbon-700"
                          onClick={() => setHistoryItem(item)}>
                          <History size={15} />
                        </button>
                        {canManage && (
                          <button type="button" className="inline-flex min-h-10 items-center rounded-lg border border-neutral-300 px-2.5 py-1.5 text-sm dark:border-carbon-700"
                            onClick={() => openEditItem(item)}>
                            Editar
                          </button>
                        )}
                        {canManage && (
                          <button type="button" aria-label={`Excluir ${item.name}`}
                            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-red-300 px-2.5 py-1.5 text-sm font-semibold text-red-600 dark:border-red-900 dark:text-red-400"
                            onClick={() => setDeleteItem(item)}>
                            <Trash2 size={15} /> Excluir
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}
      </SectionBlock>

      {/* P2 Fase 6 (0020): fluxo atividade → necessidade → reserva/compra →
          aprovação → financeiro → recebimento → estoque → desbloqueio. */}
      <div className="mt-4">
        <IntegracaoOperacionalPanel />
      </div>

      <Modal open={moveItem !== null} onClose={() => setMoveItem(null)} title={`Movimentar: ${moveItem?.name ?? ''}`}>
        {moveItem && (
          <div className="space-y-3">
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Saldo atual: <strong>{moveItem.quantity} {moveItem.unit}</strong> · {moveItem.location}
            </p>
            <Field label="Tipo de movimentação">
              <select className={inputCls} value={moveForm.type}
                onChange={(e) => setMoveForm({ ...moveForm, type: e.target.value as InventoryMoveType })}>
                {(Object.keys(MOVE_LABELS) as InventoryMoveType[])
                  .filter((t) => t !== 'reserva' && (t !== 'ajuste' || canAdjust))
                  .map((t) => <option key={t} value={t}>{MOVE_LABELS[t]}</option>)}
              </select>
            </Field>
            <Field label={moveForm.type === 'ajuste' ? 'Novo saldo (ajuste autorizado)' : `Quantidade (${moveItem.unit})`}>
              <input type="number" min="0" step="any" className={inputCls} value={moveForm.quantity}
                onChange={(e) => setMoveForm({ ...moveForm, quantity: e.target.value })} />
            </Field>
            <Field label="Motivo">
              <input className={inputCls} value={moveForm.reason} placeholder="Ex.: montagem do chassi"
                onChange={(e) => setMoveForm({ ...moveForm, reason: e.target.value })} />
            </Field>
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              Retirada acima do saldo é bloqueada. Reserva para atividade é pelo fluxo operacional, na necessidade de material.
            </p>
            <ScopeNotice target={{
              area: 'estoque', action: 'registrar',
              subsystemId: moveItem.subsystem_id ?? null,
              inventoryMoveType: moveForm.type,
            }} />
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className={btnGhost} disabled={moving} onClick={() => setMoveItem(null)}>Cancelar</button>
              <button type="button" className={btnPrimary} disabled={moving} onClick={() => void submitMove()}>
                {moving ? 'Registrando…' : 'Registrar'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={itemOpen} onClose={() => setItemOpen(false)} title={editing ? 'Editar item' : 'Novo item de estoque'}>
        <div className="space-y-3">
          <Field label="Nome *">
            <input className={inputCls} value={itemForm.name} onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="SKU / código">
              <input className={inputCls} value={itemForm.sku} onChange={(e) => setItemForm({ ...itemForm, sku: e.target.value })} />
            </Field>
            <Field label="Categoria">
              <select className={inputCls} value={itemForm.category} onChange={(e) => setItemForm({ ...itemForm, category: e.target.value })}>
                {INVENTORY_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="Unidade">
              <input className={inputCls} value={itemForm.unit} onChange={(e) => setItemForm({ ...itemForm, unit: e.target.value })} />
            </Field>
            <Field label="Estoque mínimo">
              <input type="number" min="0" step="any" className={inputCls} value={itemForm.min_quantity}
                onChange={(e) => setItemForm({ ...itemForm, min_quantity: e.target.value })} />
            </Field>
            <Field label="Localização física *">
              <input className={inputCls} value={itemForm.location} placeholder="Ex.: Gaveta A1, prateleira 2"
                onChange={(e) => setItemForm({ ...itemForm, location: e.target.value })} />
            </Field>
            <Field label="Subsistema">
              <select className={inputCls} value={itemForm.subsystem_id} onChange={(e) => setItemForm({ ...itemForm, subsystem_id: e.target.value })}>
                <option value="">Geral</option>
                {data.subsystems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Observações">
            <textarea rows={2} className={inputCls} value={itemForm.notes} onChange={(e) => setItemForm({ ...itemForm, notes: e.target.value })} />
          </Field>
          {!editing && <p className="text-xs text-neutral-600 dark:text-neutral-400">Saldo inicial zero. Dê entrada por movimentação.</p>}
          <ScopeNotice target={{
            area: 'estoque',
            action: editing ? 'editar' : 'criar',
            subsystemId: itemForm.subsystem_id || null,
          }} />
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className={btnGhost} onClick={() => setItemOpen(false)}>Cancelar</button>
            <button type="button" className={btnPrimary} onClick={submitItem}>Salvar</button>
          </div>
        </div>
      </Modal>

      <Modal open={historyItem !== null} onClose={() => setHistoryItem(null)} title={`Histórico: ${historyItem?.name ?? ''}`} wide>
        {history.length === 0 ? (
          <CompactEmpty title="Sem movimentações neste item" />
        ) : (
          <ul className="space-y-2.5 text-sm">
            {history.map((tx) => (
              <li key={tx.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 pb-2 last:border-0 dark:border-carbon-800">
                <span>
                  <Pill tone="yellow">{MOVE_LABELS[tx.type]}</Pill>{' '}
                  <strong>{tx.quantity}</strong> → saldo {tx.balance_after}
                  {tx.reason ? <span className="block text-xs text-neutral-600 dark:text-neutral-400">{tx.reason}</span> : null}
                </span>
                <span className="text-right text-xs text-neutral-600 dark:text-neutral-400">
                  {names.member(tx.performed_by)}<br />{fmtDateTime(tx.created_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Modal>

      <Modal open={deleteItem !== null} onClose={() => { if (!deleting) setDeleteItem(null); }}
        title="Excluir item do estoque?">
        {deleteItem && (
          <div className="space-y-3">
            <p className="text-sm text-neutral-600 dark:text-neutral-300">
              Excluir <strong className="break-words">{deleteItem.name}</strong>
              {deleteItem.sku ? <> ({deleteItem.sku})</> : null}: saldo atual{' '}
              <strong>{deleteItem.quantity} {deleteItem.unit}</strong>, em {deleteItem.location}.
            </p>
            <p className="text-sm text-neutral-600 dark:text-neutral-300">
              Serão apagados junto, sem volta:
            </p>
            <ul className="list-disc space-y-1 pl-5 text-sm text-neutral-600 dark:text-neutral-300">
              {(deleteCounts
                ? inventoryDeleteSummary(deleteCounts)
                : ['contando movimentações, reservas e recebimentos ligados…']
              ).map((line) => <li key={line}>{line}</li>)}
            </ul>
            <p className="text-xs text-neutral-600 dark:text-neutral-400">
              Item com saldo, reserva ativa, recebimento ou compra e
              necessidade abertas ligadas não é excluído. Exclusão
              registrada em auditoria, com quem excluiu.
            </p>
            <ScopeNotice target={{
              area: 'estoque', action: 'excluir',
              subsystemId: deleteItem.subsystem_id ?? null,
            }} />
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className={btnGhost} disabled={deleting}
                onClick={() => setDeleteItem(null)}>
                Cancelar
              </button>
              <button type="button" disabled={deleting}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-60"
                onClick={() => void submitDelete()}>
                <Trash2 size={15} /> {deleting ? 'Excluindo…' : 'Excluir item'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

/**
 * OR6: Oficina e Ferramentas fundidas numa aba só. Antes eram duas
 * listas do mesmo ferramental: Oficina mostrava situação e
 * responsável, Ferramentas cadastrava e editava. Agora é uma lista
 * só, com filtro por situação, troca de situação inline
 * (workshop.manage) e cadastro, edição e exclusão (tools.manage),
 * sem perder função nem dado. Descrição honesta: não há rotina de
 * bancadas nem reservas na plataforma, e nenhuma foi criada aqui.
 */
export function OficinaFerramentasModule() {
  const { data, currentUser, updateRecord, toast } = useHub();
  const names = useNames();
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const canWorkshop = can(currentUser, 'workshop.manage');
  const byStatus = (status: string) =>
    data.tools.filter((t) => t.status === status).length;
  const visible = statusFilter
    ? data.tools.filter((t) => t.status === statusFilter)
    : data.tools;
  const statusTone = {
    disponivel: 'green', em_uso: 'yellow',
    manutencao: 'red', indisponivel: 'neutral',
  } as const;
  const indicator = (
    label: string, value: number, status: string | null,
    tone?: 'neutral' | 'red' | 'yellow' | 'green', hint?: string,
  ) => ({
    label, value, tone, hint,
    active: statusFilter === status,
    onClick: () => setStatusFilter(status),
  });
  return (
    <div>
      <PageHeader {...tabHeader('oficina-estoque', 'oficina')}
        actions={can(currentUser, 'tools.manage') && (
          <CrudNewButton collection="tools" newLabel="Nova ferramenta" />
        )} />
      <IndicatorStrip label="Ferramental por situação" items={[
        indicator('Ferramentas', data.tools.length, null, 'neutral',
          `${new Set(data.tools.map((t) => t.category)).size} ${new Set(data.tools.map((t) => t.category)).size === 1 ? 'categoria cadastrada' : 'categorias cadastradas'}`),
        indicator('Disponíveis', byStatus('disponivel'), 'disponivel', 'green'),
        indicator('Em uso', byStatus('em_uso'), 'em_uso', 'yellow'),
        indicator('Em manutenção', byStatus('manutencao'), 'manutencao',
          byStatus('manutencao') > 0 ? 'red' : 'neutral'),
        indicator('Indisponíveis', byStatus('indisponivel'), 'indisponivel'),
      ]} />
      <SectionBlock
        title="Ferramental"
        subtitle={statusFilter
          ? `${visible.length} de ${data.tools.length} neste recorte`
          : undefined}
      >
      <SimpleCrud
        collection="tools"
        rows={visible as unknown as Rec[]}
        searchKeys={['name', 'category', 'location']}
        canManage={can(currentUser, 'tools.manage')}
        newLabel="Nova ferramenta" newInHeader
        emptyTitle={statusFilter
          ? 'Nenhuma ferramenta neste recorte'
          : 'Nenhuma ferramenta cadastrada'}
        emptyHint={statusFilter
          ? 'Limpe o filtro de situação para ver o ferramental inteiro.'
          : can(currentUser, 'tools.manage')
            ? 'Cadastre a primeira em Nova ferramenta, com categoria e localização.'
            : 'Quem gerencia a oficina cadastra o ferramental aqui.'}
        columns={[
          { key: 'name', label: 'Ferramenta', render: (r) => <span className="font-semibold">{String(r.name)}</span> },
          { key: 'category', label: 'Categoria' },
          { key: 'location', label: 'Localização' },
          {
            key: 'status', label: 'Situação',
            render: (r) => canWorkshop ? (
              <select
                aria-label={`Situação de ${String(r.name)}`}
                className={`${inputCls} min-w-36`}
                value={String(r.status)}
                onChange={async (e) => {
                  const status = e.target.value as keyof typeof statusTone;
                  const ok = await updateRecord('tools', r.id,
                    toolStatusPatch(status, currentUser?.id));
                  if (ok) toast('Situação atualizada.');
                }}
              >
                <option value="disponivel">disponível</option>
                <option value="em_uso">em uso (comigo)</option>
                <option value="manutencao">manutenção</option>
                <option value="indisponivel">indisponível</option>
              </select>
            ) : (
              <Pill tone={statusTone[r.status as keyof typeof statusTone] ?? 'neutral'}>
                {String(r.status).replace('_', ' ')}
              </Pill>
            ),
          },
          { key: 'responsible_id', label: 'Responsável', render: (r) => names.member(r.responsible_id as string) },
          { key: 'notes', label: 'Observações' },
        ]}
        fields={[
          { key: 'name', label: 'Nome', required: true },
          { key: 'category', label: 'Categoria', required: true },
          { key: 'location', label: 'Localização', required: true },
          { key: 'status', label: 'Situação', type: 'select', required: true, options: [{ value: 'disponivel', label: 'disponível' }, { value: 'em_uso', label: 'em uso' }, { value: 'manutencao', label: 'manutenção' }, { value: 'indisponivel', label: 'indisponível' }] },
          { key: 'notes', label: 'Observações', type: 'textarea' },
        ]}
        defaults={{ status: 'disponivel' }}
        transformPayload={(payload) => (payload.status !== 'em_uso'
          ? { ...payload, responsible_id: null }
          : payload)}
      />
      </SectionBlock>
    </div>
  );
}

const PURCHASE_STATUS_LABELS: Record<PurchaseRequest['status'], string> = {
  rascunho: 'Rascunho em revisão', solicitada: 'Solicitada', em_cotacao: 'Em cotação', aprovada: 'Aprovada',
  rejeitada: 'Rejeitada', comprada: 'Comprada', recebida: 'Recebida',
  cancelada: 'Cancelada',
};

/** Compras por subsistema (cor fixa), total estimado geral e por grupo
 *  derivados dos registros (rejeitadas fora do total), status inline para
 *  quem aprova, mantendo o fluxo solicitação → aprovação → recebimento. */
export function ComprasModule() {
  const {
    mode, data, currentUser, addRecord, updateRecord, removeRecord,
    toast, refreshCollections,
  } = useHub();
  const names = useNames();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | 'rascunho' | 'aguardando' | 'aprovada' | 'compradas' | 'rejeitada' | 'cancelada'>('');
  const [editing, setEditing] = useState<PurchaseRequest | 'new' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<PurchaseRequest | null>(null);
  const [confirmCancel, setConfirmCancel] = useState<PurchaseRequest | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const cancelKeysRef = useRef(new Map<string, string>());
  const [form, setForm] = useState({
    title: '', description: '', subsystem_id: '', project_id: '',
    estimated_value: '', supplier_name: '',
    needed_by: '', expected_delivery_at: '',
  });
  const canRequest = can(currentUser, 'purchases.request') || can(currentUser, 'purchases.approve');
  const canApprove = can(currentUser, 'purchases.approve');
  if (!can(currentUser, 'purchases.view') && !canRequest) {
    return (
      <div>
        <PageHeader title={tabHeader('financeiro', 'compras').title} />
        <RestrictedNotice what="ver as compras da equipe" />
      </div>
    );
  }
  const visible = data.purchase_requests.filter((r) => {
    if (statusFilter === 'rascunho' && r.status !== 'rascunho') return false;
    if (statusFilter === 'aguardando' && r.status !== 'solicitada' && r.status !== 'em_cotacao') return false;
    if (statusFilter === 'aprovada' && r.status !== 'aprovada') return false;
    if (statusFilter === 'compradas' && r.status !== 'comprada' && r.status !== 'recebida') return false;
    if (statusFilter === 'rejeitada' && r.status !== 'rejeitada') return false;
    if (statusFilter === 'cancelada' && r.status !== 'cancelada') return false;
    return !query.trim() || r.title.toLowerCase().includes(query.trim().toLowerCase());
  });
  const { groups, grandTotal } = purchaseGroups(visible, data.subsystems);
  const openCount = data.purchase_requests.filter(
    (r) => r.status === 'solicitada' || r.status === 'em_cotacao').length;

  const openForm = (row: PurchaseRequest | 'new') => {
    setForm(row === 'new'
      ? { title: '', description: '', subsystem_id: '', project_id: '', estimated_value: '', supplier_name: '', needed_by: '', expected_delivery_at: '' }
      : {
          title: row.title, description: row.description ?? '',
          subsystem_id: row.subsystem_id ?? '',
          project_id: row.project_id ?? '',
          estimated_value: String(row.estimated_value),
          supplier_name: row.supplier_name ?? '',
          needed_by: row.needed_by?.slice(0, 10) ?? '',
          expected_delivery_at: row.expected_delivery_at?.slice(0, 10) ?? '',
        });
    setEditing(row);
  };
  const submit = async () => {
    if (!form.title.trim() || form.estimated_value === '') {
      toast('Preencha o que comprar e o valor estimado.', 'erro');
      return;
    }
    const payload = {
      title: form.title,
      description: form.description || undefined,
      subsystem_id: form.subsystem_id || undefined,
      // null explícito desvincula do projeto no update.
      project_id: form.project_id || null,
      estimated_value: Number(form.estimated_value) || 0,
      supplier_name: form.supplier_name || undefined,
      needed_by: form.needed_by || null,
      expected_delivery_at: form.expected_delivery_at || null,
    };
    const ok = editing === 'new'
      ? await addRecord('purchase_requests', {
          ...payload, status: 'solicitada' as const, requested_by: currentUser?.id,
        })
      : await updateRecord('purchase_requests', (editing as PurchaseRequest).id, payload);
    if (ok) { toast(editing === 'new' ? 'Solicitação criada.' : 'Solicitação atualizada.'); setEditing(null); }
  };
  const setStatus = async (row: PurchaseRequest, status: PurchaseRequest['status']) => {
    if (await updateRecord('purchase_requests', row.id, { status })) {
      toast(`"${row.title}" → ${PURCHASE_STATUS_LABELS[status]}.`);
    }
  };

  const hasLiveFinancial = (row: PurchaseRequest) =>
    data.financial_transactions.some(
      (t) => t.purchase_request_id === row.id && t.status !== 'cancelado');

  // Cancelar aprovada ou comprada sem recebimento (0030): no Supabase
  // só pela RPC op_cancel_purchase, que estorna o financeiro ligado e
  // recalcula a necessidade na mesma transação. Sem a RPC, recusa
  // declarando a migration 0030, sem fallback genérico. Demo espelha.
  const cancelPurchase = async (row: PurchaseRequest) => {
    if (cancelling) return;
    setCancelling(true);
    try {
      if (mode === 'supabase') {
        const supabase = getSupabaseBrowserClient();
        if (!supabase) { toast('Supabase indisponível.', 'erro'); return; }
        const key = cancelKeysRef.current.get(row.id) ?? newIdempotencyKey();
        cancelKeysRef.current.set(row.id, key);
        const { error } = await supabase.rpc('op_cancel_purchase', {
          p_purchase_id: row.id, p_idempotency_key: key,
        });
        if (error) {
          toast(isMissing0030Rpc(error)
            ? MISSING_0030_MESSAGE
            : error.message, 'erro');
          return;
        }
        cancelKeysRef.current.delete(row.id);
        await refreshCollections([
          'purchase_requests', 'financial_transactions',
          'finance_dashboard', 'notifications',
        ]);
      } else {
        const financial = data.financial_transactions.find(
          (t) => t.purchase_request_id === row.id && t.status !== 'cancelado');
        if (financial
          && !await updateRecord('financial_transactions', financial.id, {
            status: 'cancelado',
          })) return;
        if (!await updateRecord('purchase_requests', row.id, {
          status: 'cancelada',
        })) return;
      }
      toast(`"${row.title}" cancelada; financeiro ligado estornado.`);
      setConfirmCancel(null);
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div>
      <PageHeader {...tabHeader('financeiro', 'compras')}
        actions={canRequest && (
          <button type="button" className={btnPrimary} onClick={() => openForm('new')}>
            <Plus size={16} /> Nova solicitação
          </button>
        )} />
      <IndicatorStrip label="Compras em números" items={[
        {
          label: 'Total estimado', value: fmtMoney(grandTotal),
          hint: 'Exceto rascunhos, rejeitadas e canceladas',
        },
        {
          label: 'Aguardando aprovação', value: openCount,
          hint: 'Solicitadas ou em cotação',
          tone: openCount ? 'yellow' : 'neutral',
          onClick: () => setStatusFilter(statusFilter === 'aguardando' ? '' : 'aguardando'),
        },
        {
          label: 'Aprovadas',
          value: data.purchase_requests.filter((r) => r.status === 'aprovada').length,
          hint: 'Liberadas, ainda não compradas',
          onClick: () => setStatusFilter(statusFilter === 'aprovada' ? '' : 'aprovada'),
        },
        {
          label: 'Compradas/recebidas',
          value: data.purchase_requests.filter((r) => r.status === 'comprada' || r.status === 'recebida').length,
          hint: `${groups.length} ${groups.length === 1 ? 'subsistema' : 'subsistemas'} com compras visíveis`,
          tone: 'green',
          onClick: () => setStatusFilter(statusFilter === 'compradas' ? '' : 'compradas'),
        },
      ]} />
      <FilterBar
        query={query} onQuery={setQuery}
        placeholder="Buscar solicitação…" searchLabel="Buscar compras"
        count={`${visible.length} ${visible.length === 1 ? 'solicitação' : 'solicitações'}`}
      >
        <select aria-label="Filtrar situação da compra" value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          className="min-h-10 max-w-full rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm dark:border-carbon-700 dark:bg-carbon-850">
          <option value="">Todas as situações</option>
          <option value="rascunho">Rascunhos em revisão</option>
          <option value="aguardando">Aguardando aprovação</option>
          <option value="aprovada">Aprovadas</option>
          <option value="compradas">Compradas/recebidas</option>
          <option value="rejeitada">Rejeitadas</option>
          <option value="cancelada">Canceladas</option>
        </select>
      </FilterBar>
      {groups.length === 0 ? (
        <CompactEmpty title="Nenhuma solicitação de compra"
          action={(
            <button type="button" className={btnGhost}
              onClick={() => { setQuery(''); setStatusFilter(''); }}>
              Limpar filtros
            </button>
          )} />
      ) : (
        <div className="space-y-4">
          {groups.map((group) => (
            <section key={group.subsystem?.id ?? 'geral'} className={`${cardCls} overflow-hidden`}>
              <header className="flex flex-wrap items-center gap-2 px-4 py-3"
                style={{ borderLeft: `6px solid ${group.color}` }}>
                <SubsystemDot subsystemId={group.subsystem?.id} size={12} />
                <h2 className="min-w-0 font-title text-xl leading-tight ">
                  {group.subsystem?.name ?? 'Geral'}
                </h2>
                <span className="text-xs text-neutral-600 dark:text-neutral-400">
                  {group.items.length} {group.items.length === 1 ? 'item' : 'itens'}
                </span>
                <span className="ml-auto font-display text-2xl font-bold text-neutral-900 dark:text-neutral-50">
                  {fmtMoney(group.total)}
                </span>
              </header>
              {canApprove && (
                <div className="px-4 pt-3">
                  <ScopeNotice target={{
                    area: 'compra', action: 'aprovar',
                    subsystemId: group.subsystem?.id ?? null,
                  }} />
                </div>
              )}
              <ul className="divide-y divide-neutral-100 dark:divide-carbon-800">
                {group.items.map((row) => (
                  <li key={row.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-sm">
                    <div className="min-w-0 flex-1 basis-52">
                      <p className="break-words font-semibold leading-snug">{row.title}</p>
                      <p className="break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                        {names.member(row.requested_by)}
                        {row.supplier_name ? ` · ${row.supplier_name}` : ''}
                        {row.project_id ? ` · projeto: ${names.project(row.project_id)}` : ''}
                        {row.description ? ` · ${row.description}` : ''}
                        {row.needed_by ? ` · precisa ${fmtDate(row.needed_by)}` : ''}
                        {row.expected_delivery_at ? ` · entrega prevista ${fmtDate(row.expected_delivery_at)}` : ''}
                      </p>
                      {(() => {
                        const risk = purchaseRisk(row, data.tasks, data.projects);
                        if (risk.late) {
                          return (
                            <p className="text-xs font-bold text-red-700 dark:text-red-300">
                              Entrega {risk.daysLate} dias depois de {risk.referenceLabel}.
                            </p>
                          );
                        }
                        if (risk.undated) {
                          return (
                            <p className="text-xs text-neutral-600 dark:text-neutral-400">
                              Sem data de necessidade ou entrega: fora do cronograma.
                            </p>
                          );
                        }
                        return null;
                      })()}
                    </div>
                    <span className="font-display text-xl font-bold">{fmtMoney(Number(row.estimated_value ?? 0))}</span>
                    {canApprove && !row.material_need_id && row.status !== 'rascunho' ? (
                      <select
                        aria-label={`Status de ${row.title}`}
                        className="min-h-10 max-w-full rounded-md border border-neutral-300 bg-white px-1.5 py-1 text-xs dark:border-carbon-700 dark:bg-carbon-850"
                        value={row.status}
                        onChange={(e) => void setStatus(row, e.target.value as PurchaseRequest['status'])}
                      >
                        {[row.status, ...nextPurchaseStatuses(row.status)
                          .filter((next) => next !== 'cancelada'
                            || row.status === 'solicitada'
                            || row.status === 'em_cotacao')]
                          .map((v) => (
                            <option key={v} value={v}>{PURCHASE_STATUS_LABELS[v]}</option>
                          ))}
                      </select>
                    ) : (
                      <Pill tone={row.status === 'aprovada' || row.status === 'recebida' ? 'green' : row.status === 'rejeitada' || row.status === 'cancelada' ? 'red' : 'yellow'}>
                        {PURCHASE_STATUS_LABELS[row.status]}
                      </Pill>
                    )}
                    {row.material_need_id && (
                      <a href="/oficina-e-estoque?aba=estoque"
                        className="text-xs font-bold text-yellow-800 hover:underline dark:text-calango">
                        Decidir na Integração operacional
                      </a>
                    )}
                    {row.status === 'rascunho' && row.requested_by === currentUser?.id && (
                      <button type="button" className="inline-flex min-h-10 items-center rounded-lg bg-calango px-2.5 py-1.5 text-xs font-bold text-neutral-900"
                        onClick={() => void setStatus(row, 'solicitada')}>
                        Enviar como pedido
                      </button>
                    )}
                    {canApprove && !row.material_need_id && (row.status === 'solicitada' || row.status === 'em_cotacao') && (
                      <>
                        <button type="button" className="inline-flex min-h-10 items-center rounded-lg bg-emerald-700 px-2.5 py-1.5 text-xs font-bold text-white"
                          onClick={() => void setStatus(row, 'aprovada')}>
                          Aprovar
                        </button>
                        <button type="button" className="inline-flex min-h-10 items-center rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-bold text-white"
                          onClick={() => void setStatus(row, 'rejeitada')}>
                          Rejeitar
                        </button>
                      </>
                    )}
                    {canApprove
                      && (row.status === 'aprovada' || row.status === 'comprada') && (
                      <button type="button" className="inline-flex min-h-10 items-center rounded-lg border border-red-300 px-2.5 py-1.5 text-xs font-bold text-red-600 dark:border-red-900 dark:text-red-400"
                        onClick={() => setConfirmCancel(row)}>
                        Cancelar compra
                      </button>
                    )}
                    <ViewInMapLink type="compra" id={row.id} compact />
                    {(canApprove || row.requested_by === currentUser?.id) && (
                      <>
                        {!row.material_need_id && (
                        <button type="button" aria-label={`Editar ${row.title}`}
                          className="grid h-10 w-10 place-items-center rounded-lg border border-neutral-300 dark:border-carbon-700"
                          onClick={() => openForm(row)}>
                          <Pencil size={15} />
                        </button>
                        )}
                        {!row.material_need_id && !hasLiveFinancial(row) && (
                        <button type="button" aria-label={`Excluir ${row.title}`}
                          className="grid h-10 w-10 place-items-center rounded-lg border border-neutral-300 text-red-600 dark:border-carbon-700 dark:text-red-400"
                          onClick={() => setConfirmDelete(row)}>
                          <Trash2 size={15} />
                        </button>
                        )}
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      <Modal open={editing !== null} onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Nova solicitação de compra' : 'Editar solicitação'}>
        <div className="space-y-3">
          <Field label="O que comprar *">
            <input className={inputCls} value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </Field>
          <Field label="Justificativa">
            <textarea rows={3} className={inputCls} value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Subsistema">
              <select className={inputCls} value={form.subsystem_id}
                onChange={(e) => setForm({ ...form, subsystem_id: e.target.value })}>
                <option value="">Geral</option>
                {data.subsystems.map((sub) => <option key={sub.id} value={sub.id}>{sub.name}</option>)}
              </select>
            </Field>
            <Field label="Valor estimado (R$) *">
              <input type="number" min="0" step="0.01" className={inputCls} value={form.estimated_value}
                onChange={(e) => setForm({ ...form, estimated_value: e.target.value })} />
            </Field>
          </div>
          <Field label="Projeto ligado">
            <select className={inputCls} value={form.project_id}
              onChange={(e) => {
                const project = data.projects.find((p) => p.id === e.target.value);
                setForm({
                  ...form, project_id: e.target.value,
                  subsystem_id: project?.subsystem_id ?? form.subsystem_id,
                });
              }}>
              <option value="">Sem projeto</option>
              {data.projects.filter((p) => p.status !== 'Arquivado').map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Data de necessidade">
              <input type="date" className={inputCls} value={form.needed_by}
                onChange={(e) => setForm({ ...form, needed_by: e.target.value })} />
            </Field>
            <Field label="Previsão de entrega">
              <input type="date" className={inputCls}
                value={form.expected_delivery_at}
                onChange={(e) => setForm({
                  ...form, expected_delivery_at: e.target.value,
                })} />
            </Field>
          </div>
          <Field label="Fornecedor sugerido">
            <input className={inputCls} value={form.supplier_name} list="fornecedores-cadastrados"
              onChange={(e) => setForm({ ...form, supplier_name: e.target.value })} />
            <datalist id="fornecedores-cadastrados">
              {(data.suppliers ?? []).filter((supplier) => supplier.is_active).map((supplier) => (
                <option key={supplier.id} value={supplier.name} />
              ))}
            </datalist>
          </Field>
          <ScopeNotice target={{
            area: 'compra',
            action: editing === 'new' ? 'criar' : 'editar',
            subsystemId: form.subsystem_id || null,
            ownerId: editing === 'new' ? null : editing?.requested_by ?? null,
            linkedSubsystemId: data.projects.find(
              (p) => p.id === form.project_id)?.subsystem_id ?? null,
            assigneeIds: editing !== 'new' && editing?.task_id
              ? data.tasks.find((t) => t.id === editing.task_id)?.assignee_ids
              : undefined,
          }} />
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className={btnGhost} onClick={() => setEditing(null)}>Cancelar</button>
            <button type="button" className={btnPrimary} onClick={submit}>Salvar</button>
          </div>
        </div>
      </Modal>
      <Modal open={confirmCancel !== null}
        onClose={() => { if (!cancelling) setConfirmCancel(null); }}
        title="Cancelar compra?">
        {confirmCancel && (
          <div className="space-y-3">
            <p className="text-sm text-neutral-600 dark:text-neutral-300">
              Cancelar <strong className="break-words">{confirmCancel.title}</strong>{' '}
              ({fmtMoney(confirmCancel.estimated_value)}) estorna o lançamento
              financeiro ligado na mesma transação e devolve a falta para a
              necessidade de material, quando houver. Compra com recebimento
              registrado não cancela.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className={btnGhost} disabled={cancelling}
                onClick={() => setConfirmCancel(null)}>
                Voltar
              </button>
              <button type="button" disabled={cancelling}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-60"
                onClick={() => void cancelPurchase(confirmCancel)}>
                {cancelling ? 'Cancelando…' : 'Cancelar compra'}
              </button>
            </div>
          </div>
        )}
      </Modal>
      <Modal open={confirmDelete !== null} onClose={() => setConfirmDelete(null)} title="Excluir solicitação?">
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className={btnGhost} onClick={() => setConfirmDelete(null)}>Cancelar</button>
          <button type="button"
            className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700"
            onClick={async () => {
              if (confirmDelete && await removeRecord('purchase_requests', confirmDelete.id)) {
                toast('Solicitação excluída.');
              }
              setConfirmDelete(null);
            }}>
            Excluir
          </button>
        </div>
      </Modal>
    </div>
  );
}

/** Gastos por subsistema no ano. Despesa sem subsistema fica fora
 *  do ranking e aparece só como parcela declarada do total do
 *  ano. Percentuais sobre o total com subsistema. */
function SpendingBySubsystemBlock({ rows, total, withoutTotal, year,
  action }: {
  rows: FinanceDashboard['subsystem_spending']; total: number;
  withoutTotal: number; year: number;
  action?: ReactNode;
}) {
  const withTotal = rows.reduce((sum, row) => sum + row.total, 0);
  return (
    <SectionBlock
      title={`Gastos por subsistema em ${year}`}
      subtitle="Despesas realizadas com subsistema, acumuladas no ano. Percentuais sobre esse recorte."
      action={action}>
      {rows.length === 0 ? (
        <CompactEmpty title={total > 0
          ? 'Nenhuma despesa com subsistema neste ano'
          : 'Nenhuma despesa realizada neste ano'} />
      ) : (
        <ul className="space-y-3">
          {rows.map((row) => (
            <li key={row.subsystem_id ?? 'sem-subsistema'}>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <SubsystemDot subsystemId={row.subsystem_id} />
                  {row.subsystem_name}
                </span>
                <span>
                  {fmtMoney(row.total)} · {Math.round(row.share * 100)}% com subsistema
                </span>
              </div>
              <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-carbon-700"
                role="img"
                aria-label={`${row.subsystem_name}: ${fmtMoney(row.total)} acumulados em ${year}`}>
                <div className="h-full rounded-full bg-calango"
                  style={{ width: `${Math.max(Math.round(row.share * 100), 2)}%` }} />
              </div>
              <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                Acumulado até dezembro: {fmtMoney(row.cumulative_by_month[11])}
              </p>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-sm text-neutral-600 dark:text-neutral-400">
        Total do ano: {fmtMoney(total)}
        {withoutTotal > 0 && (
          <>
            , sendo {fmtMoney(withoutTotal)} sem subsistema, fora do
            ranking acima
            {withTotal > 0
              ? `, e ${fmtMoney(withTotal)} com subsistema`
              : ''}
          </>
        )}
        .
      </p>
    </SectionBlock>
  );
}

export function FinanceiroModule() {
  const {
    mode, data, currentUser, addRecord, updateRecord,
    refreshCollections, toast,
    collectionLoadInfo,
  } = useHub();
  const names = useNames();
  const fullAccess = can(currentUser, 'finance.view');
  const canManage = can(currentUser, 'finance.manage');
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  // Agregado de outro ano, guardado com o ano dele: trocar de ano
  // nunca mostra dado do ano anterior sob o rótulo novo (OR3).
  const [remote, setRemote] = useState<{
    year: number; dashboard: FinanceDashboard | null;
    error: string | null;
  } | null>(null);
  const [goalInput, setGoalInput] = useState('');
  const [savingGoal, setSavingGoal] = useState(false);
  const [typeFilter, setTypeFilter] = useState<
    '' | FinancialTransactionType>('');
  // Ordem declarada no subtítulo (L2): previstos por vencimento,
  // realizados recentes, cancelados por último.
  const visibleTransactions = sortFinancialTransactions(typeFilter
    ? data.financial_transactions.filter((t) => t.type === typeFilter)
    : data.financial_transactions);

  // Fonte única (OR3): o agregado do ano corrente vem da carga
  // inicial (RPC finance_dashboard), o mesmo de Início, Relatórios e
  // CalangoGPT. Outro ano busca a mesma RPC. Erro vira indisponível
  // declarado, nunca zero. No demo, o mesmo cálculo roda sobre o
  // seed fictício inteiro.
  useEffect(() => {
    if (mode !== 'supabase' || year === currentYear) return;
    let cancelled = false;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    void supabase.rpc('finance_dashboard', { p_year: year })
      .then(({ data: row, error }) => {
        if (cancelled) return;
        if (error) {
          setRemote({
            year, dashboard: null,
            error: /finance_dashboard|schema cache|does not exist|42P01|PGRST|Could not find the function/i
              .test(error.message)
              ? MISSING_0047_MESSAGE
              : `Dashboard do Financeiro indisponível: ${error.message}`,
          });
          return;
        }
        setRemote({
          year,
          dashboard: normalizeFinanceDashboard(row, year),
          error: null,
        });
      });
    return () => { cancelled = true; };
  }, [mode, year, currentYear, data.finance_dashboard]);

  const yearLoading = mode === 'supabase' && year !== currentYear
    && remote?.year !== year;
  const resolved = resolveFinanceDashboard({
    dashboard: mode === 'supabase'
      ? (year === currentYear
        ? data.finance_dashboard
        : remote?.year === year ? remote.dashboard : null)
      : null,
    dashboardError: mode === 'supabase' && !yearLoading
      ? (year === currentYear
        ? data.finance_dashboard_error
        : remote?.year === year ? remote.error : null)
      : null,
    demoTransactions: mode === 'demo'
      ? data.financial_transactions : undefined,
    subsystems: data.subsystems,
    goals: data.finance_goals,
    fullAccess, year,
  });
  const dashboard = yearLoading ? null : resolved.dashboard;
  const remoteError = yearLoading ? null : resolved.unavailable;
  const goal = dashboard?.goal;
  const monthLabel = goal?.month
    ? fmtMonthYear(new Date(`${goal.month}T12:00:00`))
    : '';
  // Anos do agregado (0049): quem só tem agregado também troca de
  // ano, sem depender de enxergar lançamento individual.
  const years = financeYears(
    data.finance_dashboard ?? dashboard, currentYear, year);

  const saveGoal = async () => {
    const amount = Number(goalInput.replace(',', '.'));
    if (!Number.isFinite(amount) || amount < 0) {
      toast('Informe a meta de arrecadação do mês em reais, zero ou mais.', 'erro');
      return;
    }
    const month = civilMonthStart();
    setSavingGoal(true);
    try {
      if (mode === 'supabase') {
        const supabase = getSupabaseBrowserClient();
        if (!supabase) return;
        const { error } = await supabase.rpc('set_finance_goal', {
          p_month: month, p_amount: amount,
        });
        if (error) {
          toast(/set_finance_goal|schema cache|does not exist|42P01|PGRST|Could not find the function/i
            .test(error.message)
            ? MISSING_0047_MESSAGE
            : `Meta não gravada: ${error.message}`, 'erro');
          return;
        }
        await refreshCollections([
          'finance_goals', 'finance_goal_history', 'finance_dashboard',
        ]);
      } else {
        const existing = data.finance_goals.find(
          (g) => g.month.slice(0, 10) === month);
        const ok = existing
          ? await updateRecord('finance_goals', existing.id, { amount })
          : await addRecord('finance_goals', { month, amount });
        if (!ok) return;
        await addRecord('finance_goal_history', {
          month,
          previous_amount: existing?.amount ?? null,
          amount,
          changed_by: currentUser?.id ?? null,
        });
      }
      setGoalInput('');
      toast('Meta de arrecadação do mês atualizada.');
    } finally {
      setSavingGoal(false);
    }
  };

  // Totais do detalhe vêm do agregado (0049), não da soma da coleção
  // em memória: saldo do detalhe e saldo do dashboard são o mesmo
  // número por construção. Sem totals (RPC anterior à 0049), o
  // detalhe declara indisponível em vez de somar subconjunto.
  const totals = dashboard?.totals ?? null;
  const transactionsInfo = collectionLoadInfo.financial_transactions;

  return (
    <div>
      {/* Linha dinâmica de estado por acesso: exceção declarada da
          fonte única (a regra muda com quem olha). */}
      <PageHeader {...tabHeader('financeiro', 'financeiro')}
        description={fullAccess
          ? 'Dashboard da equipe e lançamentos completos. Saldo só com realizados.'
          : 'Visão geral da equipe. Lançamentos individuais restritos.'}
        actions={fullAccess && canManage && (
          <CrudNewButton collection="financial_transactions" newLabel="Novo lançamento" />
        )} />
      {remoteError && (
        <p role="alert" className="mb-4 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
          {remoteError}
        </p>
      )}
      {!dashboard && (
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <Field label="Ano">
            <select className={inputCls} value={year}
              onChange={(event) => setYear(Number(event.target.value))}>
              {years.map((value) => (
                <option key={value} value={value}>{value}</option>
              ))}
            </select>
          </Field>
          {!remoteError && (
            <CompactEmpty title={`Carregando o dashboard do Financeiro de ${year}`} />
          )}
        </div>
      )}
      {dashboard && goal && (
        <>
          <IndicatorStrip label="Financeiro em números" items={[
            {
              label: 'Saldo atual em caixa', value: fmtMoney(dashboard.balance),
              hint: 'Receitas e arrecadações realizadas menos despesas realizadas',
              tone: dashboard.balance < 0 ? 'red' : 'green',
            },
            {
              label: 'Despesas da semana',
              value: fmtMoney(dashboard.week_expenses.total),
              hint: `${fmtDate(dashboard.week_expenses.starts_at)} a ${fmtDate(dashboard.week_expenses.ends_at)}, realizadas`,
              tone: dashboard.week_expenses.total ? 'red' : 'neutral',
            },
          ]} />
          <div className="mb-4 grid gap-4 lg:grid-cols-2">
            <SectionBlock title="Meta de arrecadação do mês"
              subtitle="Progresso só pelas arrecadações realizadas do mês.">
              {goal.amount === null ? (
                <CompactEmpty title="Meta ainda não definida para este mês"
                  hint={`${fmtMoney(goal.captured)} arrecadado até agora.`} />
              ) : (
                <div>
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                    <span className="font-semibold">{fmtMoney(goal.captured)} arrecadado</span>
                    <span className="text-neutral-600 dark:text-neutral-400">
                      meta de {fmtMoney(goal.amount)} · {Math.round((goal.progress ?? 0) * 100)}%
                    </span>
                  </div>
                  <div className="mt-2 h-3 overflow-hidden rounded-full bg-neutral-200 dark:bg-carbon-700"
                    role="progressbar" aria-label="Progresso da meta de arrecadação"
                    aria-valuemin={0} aria-valuemax={100}
                    aria-valuenow={Math.round((goal.progress ?? 0) * 100)}>
                    <div className="h-full rounded-full bg-calango"
                      style={{ width: `${Math.round((goal.progress ?? 0) * 100)}%` }} />
                  </div>
                </div>
              )}
              {canManage && (
                <div className="mt-4 flex flex-wrap items-end gap-2">
                  <Field label="Nova meta de arrecadação do mês (R$)">
                    <input className={inputCls} inputMode="decimal"
                      value={goalInput}
                      onChange={(event) => setGoalInput(event.target.value)}
                      placeholder={goal.amount === null ? '0,00' : String(goal.amount)} />
                  </Field>
                  <button type="button" className={btnPrimary}
                    disabled={savingGoal} onClick={() => void saveGoal()}>
                    {savingGoal ? 'Gravando…' : 'Salvar meta'}
                  </button>
                </div>
              )}
              {fullAccess && data.finance_goal_history.length > 0 && (
                <div className="mt-4">
                  <p className="mb-1 text-xs font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
                    Histórico da meta
                  </p>
                  <ul className="space-y-1 text-sm text-neutral-700 dark:text-neutral-300">
                    {[...data.finance_goal_history]
                      .sort((a, b) => b.created_at.localeCompare(a.created_at))
                      .slice(0, 6)
                      .map((entry) => (
                        <li key={entry.id}>
                          {fmtDate(entry.month)}: {entry.previous_amount === null
                            || entry.previous_amount === undefined
                            ? 'definida em' : `${fmtMoney(entry.previous_amount)} para`}{' '}
                          {fmtMoney(entry.amount)} · {fmtDateTime(entry.created_at)}
                          {entry.changed_by
                            ? ` · ${names.member(entry.changed_by)}` : ''}
                        </li>
                      ))}
                  </ul>
                </div>
              )}
            </SectionBlock>
            <SectionBlock title="Contas a pagar"
              subtitle="Despesas previstas em aberto, agregadas, sem credor nem lançamento individual.">
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-neutral-600 dark:text-neutral-400">Total em aberto</dt>
                  <dd className="text-lg font-bold">{fmtMoney(dashboard.payables.total)}</dd>
                  <dd className="text-xs text-neutral-600 dark:text-neutral-400">{dashboard.payables.count} contas</dd>
                </div>
                <div>
                  <dt className="text-neutral-600 dark:text-neutral-400">Vencidas</dt>
                  <dd className="text-lg font-bold">{fmtMoney(dashboard.payables.overdue_total)}</dd>
                  <dd className="text-xs text-neutral-600 dark:text-neutral-400">{dashboard.payables.overdue_count} contas</dd>
                </div>
                <div>
                  <dt className="text-neutral-600 dark:text-neutral-400">Próximos 30 dias</dt>
                  <dd className="text-lg font-bold">{fmtMoney(dashboard.payables.next_30_total)}</dd>
                  <dd className="text-xs text-neutral-600 dark:text-neutral-400">{dashboard.payables.next_30_count} contas</dd>
                </div>
                <div>
                  <dt className="text-neutral-600 dark:text-neutral-400">Próximo vencimento</dt>
                  <dd className="text-lg font-bold">
                    {dashboard.payables.next_due_at
                      ? fmtDate(dashboard.payables.next_due_at) : 'Sem vencimento futuro'}
                  </dd>
                  {dashboard.payables.next_due_at && (
                    <dd className="text-xs text-neutral-600 dark:text-neutral-400">
                      {fmtMoney(dashboard.payables.next_due_total)} no dia
                    </dd>
                  )}
                </div>
              </dl>
              {dashboard.payables.no_due_count !== null
                && dashboard.payables.no_due_count > 0 && (
                <p className="mt-3 break-words text-sm text-neutral-600 dark:text-neutral-400">
                  Destas, {fmtMoney(dashboard.payables.no_due_total ?? 0)} em{' '}
                  {dashboard.payables.no_due_count}{' '}
                  {dashboard.payables.no_due_count === 1
                    ? 'conta prevista sem vencimento cadastrado'
                    : 'contas previstas sem vencimento cadastrado'}:
                  entram no total em aberto e não aparecem como vencidas
                  nem nos próximos 30 dias.
                </p>
              )}
              {dashboard.payables.no_due_count === null
                && dashboard.payables.count > 0 && (
                <p className="mt-3 break-words text-sm text-neutral-600 dark:text-neutral-400">
                  O total em aberto inclui contas previstas sem
                  vencimento cadastrado, que não aparecem como vencidas
                  nem nos próximos 30 dias.
                </p>
              )}
            </SectionBlock>
          </div>
          <SpendingBySubsystemBlock
            rows={dashboard.subsystem_spending}
            total={dashboard.subsystem_spending_total}
            withoutTotal={
              dashboard.subsystem_spending_without_subsystem_total}
            year={year}
            action={(
              <Field label="Ano">
                <select className={inputCls} value={year}
                  onChange={(event) => setYear(Number(event.target.value))}>
                  {years.map((value) => (
                    <option key={value} value={value}>{value}</option>
                  ))}
                </select>
              </Field>
            )} />
        </>
      )}
      {!fullAccess && (
        <p className="mt-4 text-sm text-neutral-600 dark:text-neutral-400">
          Lançamentos individuais só para {FINANCE_FULL_ACCESS_LABEL}.
          Esta visão mostra apenas números gerais.
        </p>
      )}
      {fullAccess && (
        <>
          {totals ? (
            <IndicatorStrip label="Detalhe de quem tem acesso completo" items={[
              { label: 'Receitas realizadas', value: fmtMoney(totals.receitas_realizadas), tone: 'green' },
              { label: 'Arrecadações realizadas', value: fmtMoney(totals.arrecadacoes_realizadas), tone: 'green' },
              { label: 'Despesas realizadas', value: fmtMoney(totals.despesas_realizadas), tone: totals.despesas_realizadas ? 'red' : 'neutral' },
              {
                label: 'Lançamentos previstos', value: totals.previstos_count,
                hint: `${fmtMoney(totals.previstos_net)} líquido previsto, fora do saldo`,
                tone: totals.previstos_count ? 'yellow' : 'neutral',
              },
            ]} />
          ) : dashboard && (
            <p role="status" className="mb-4 rounded-lg border border-amber-500/60 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
              Totais do detalhe indisponíveis neste ambiente: o
              agregado ainda não traz receitas, arrecadações, despesas e previstos
              somados no servidor. A lista abaixo continua completa
              pela paginação, sem soma de subconjunto apresentada
              como total.
            </p>
          )}
          {transactionsInfo?.state === 'parcial' && (
            <p role="status" className="mb-4 rounded-lg border border-amber-500/60 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
              Lista de lançamentos parcial: mostrando {transactionsInfo.loaded}
              {transactionsInfo.total
                ? ` de ${transactionsInfo.total}` : ''} registros.
              Os totais acima vêm do agregado do servidor e não
              dependem desta lista.
            </p>
          )}
          {transactionsInfo?.state === 'erro' && (
            <p role="alert" className="mb-4 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
              Não foi possível ler os lançamentos individuais. A
              lista vazia abaixo é falha de leitura, não ausência de
              lançamento.
            </p>
          )}
          {/* L3: escopo só dentro do formulário, em uma linha curta;
              acima da lista ele repetia o que a cerca já impõe. */}
          <SectionBlock title="Lançamentos"
            subtitle="Previstos por vencimento, depois realizados recentes e cancelados por último.">
            <SimpleCrud
              collection="financial_transactions"
              rows={visibleTransactions as unknown as Rec[]}
              searchKeys={['description', 'category', 'type', 'status']}
              searchText={(r) => {
                const subsystem = typeof r.subsystem_id === 'string'
                  ? data.subsystems.find((item) => item.id === r.subsystem_id)
                  : null;
                return [
                  subsystem ? subsystem.name : 'equipe toda sem subsistema',
                  financialTransactionStatusLabel(String(r.status ?? '')),
                  financialTransactionTypeLabel(String(r.type ?? '')),
                ].join(' ');
              }}
              searchPlaceholder="Buscar lançamento…"
              searchLabel="Buscar lançamentos"
              toolbar={(
                <div className="flex flex-wrap gap-2" role="group"
                  aria-label="Filtrar lançamentos por tipo">
                  <button type="button" className={chipCls(typeFilter === '')}
                    aria-pressed={typeFilter === ''}
                    onClick={() => setTypeFilter('')}>
                    Todos
                  </button>
                  {FINANCIAL_TRANSACTION_TYPES.map((option) => (
                    <button key={option.value} type="button"
                      className={chipCls(typeFilter === option.value)}
                      aria-pressed={typeFilter === option.value}
                      onClick={() => setTypeFilter(option.value)}>
                      {option.label}
                    </button>
                  ))}
                </div>
              )}
              canManage={canManage}
              newLabel="Novo lançamento" newInHeader
              emptyTitle="Nenhum lançamento"
              modalWide scopeNoticeCompact
              tableClassName="financeiro-lancamentos"
              actionsWidth="7rem"
              columns={[
                {
                  key: 'description', label: 'Lançamento',
                  wrap: 'normal', mobileLabel: false,
                  mobileArea: 'lancamento',
                  render: (r) => {
                    const subsystemId = typeof r.subsystem_id === 'string'
                      && r.subsystem_id ? r.subsystem_id : null;
                    const subsystem = subsystemId
                      ? data.subsystems.find((item) => item.id === subsystemId)
                      : null;
                    return (
                      <>
                        <span className="fin-nome block font-semibold">
                          {String(r.description)}
                        </span>
                        <span className="fin-apoio mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-neutral-600 dark:text-neutral-400">
                          <Pill tone={isIncomeTransaction(String(r.type)) ? 'green' : 'red'}>
                            {financialTransactionTypeLabel(String(r.type))}
                          </Pill>
                          {r.category ? <span>{String(r.category)}</span> : null}
                          {subsystemId && (
                            <span className="inline-flex items-center gap-1.5">
                              <SubsystemDot subsystemId={subsystemId} />
                              {subsystem?.name ?? 'Subsistema removido'}
                            </span>
                          )}
                          {r.purchase_request_id ? (
                            <Pill tone="yellow">compra ligada</Pill>
                          ) : r.sponsorship_contribution_id ? (
                            <Pill tone="yellow">patrocínio da Gestão</Pill>
                          ) : null}
                        </span>
                      </>
                    );
                  },
                },
                {
                  key: 'amount', label: 'Valor', width: '9.5rem',
                  align: 'right', nowrap: true, mobileLabel: false,
                  mobileArea: 'valor',
                  render: (r) => {
                    const income = isIncomeTransaction(String(r.type));
                    const cancelled = r.status === 'cancelado';
                    return (
                      <span className={`font-semibold tabular-nums ${cancelled
                        ? 'text-neutral-600 line-through dark:text-neutral-400'
                        : income
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-red-700 dark:text-red-300'}`}>
                        {income ? '+ ' : '− '}
                        {fmtMoney(Math.abs(Number(r.amount ?? 0)))}
                      </span>
                    );
                  },
                },
                {
                  key: 'due_at', label: 'Vencimento', width: '7.5rem',
                  nowrap: true, mobileLabel: false,
                  mobileArea: 'vencimento',
                  render: (r) => {
                    const civil = civilDateOf(
                      typeof r.due_at === 'string' ? r.due_at : null);
                    if (!civil) {
                      return (
                        <span className="text-neutral-600 dark:text-neutral-400">
                          sem data
                        </span>
                      );
                    }
                    const [year, month, day] = civil.split('-');
                    const overdue = r.status === 'previsto'
                      && civil < civilToday();
                    return (
                      <span className={`tabular-nums ${overdue
                        ? 'font-bold text-red-700 dark:text-red-300' : ''}`}
                        title={overdue ? 'Vencido' : undefined}>
                        {overdue && <span className="sr-only">Vencido: </span>}
                        {`${day}/${month}/${year.slice(2)}`}
                      </span>
                    );
                  },
                },
                {
                  key: 'status', label: 'Situação', width: '8rem',
                  nowrap: true, mobileLabel: false,
                  mobileArea: 'situacao',
                  render: (r) => (
                    <Pill tone={r.status === 'realizado' ? 'green'
                      : r.status === 'previsto' ? 'yellow' : 'neutral'}>
                      {financialTransactionStatusLabel(String(r.status))}
                    </Pill>
                  ),
                },
              ]}
              rowLocked={(row) => (row.purchase_request_id
                ? 'Ligado a compra: ajuste pelo fluxo operacional; estorno entra ao cancelar a compra.'
                : row.sponsorship_contribution_id
                  ? 'Ligado a patrocínio: ajuste a contribuição em Patrocínios, na Gestão.'
                  : null)}
              fields={[
                { key: 'description', label: 'Descrição', required: true },
                {
                  key: 'type', label: 'Tipo', type: 'botoes',
                  required: true, span: 'metade',
                  options: FINANCIAL_TRANSACTION_TYPES,
                },
                {
                  key: 'category', label: 'Categoria', type: 'select',
                  required: true, span: 'metade', keepCurrentOption: true,
                  options: FINANCIAL_MANUAL_CATEGORIES
                    .map((v) => ({ value: v, label: v })),
                },
                {
                  key: 'amount', label: 'Valor', type: 'moeda',
                  required: true, span: 'metade',
                },
                {
                  key: 'status', label: 'Situação', type: 'botoes',
                  required: true, span: 'metade',
                  options: FINANCIAL_TRANSACTION_STATUSES,
                },
                {
                  key: 'due_at', label: 'Vencimento', type: 'date',
                  span: 'metade',
                },
                {
                  key: 'subsystem_id', label: 'Subsistema', type: 'select',
                  span: 'metade',
                  emptyLabel: 'Equipe toda, sem subsistema',
                  options: data.subsystems
                    .map((item) => ({ value: item.id, label: item.name })),
                },
              ]}
              defaults={{ type: 'despesa', status: 'previsto' }}
            />
          </SectionBlock>
        </>
      )}
    </div>
  );
}
