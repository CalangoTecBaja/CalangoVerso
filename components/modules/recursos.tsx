'use client';

import { Download, History, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { fmtDateTime, fmtMoney } from '@/lib/format';
import {
  inventoryDeleteSummary, type InventoryDeleteCounts,
} from '@/lib/inventory-delete';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { can } from '@/lib/permissions';
import { useHub } from '@/lib/store';
import { purchaseGroups } from '@/lib/schedule';
import {
  INVENTORY_CATEGORIES, type InventoryItem, type InventoryMoveType, type PurchaseRequest,
} from '@/lib/types';
import { AskCaliButton } from '../cali/cali-shared';
import { IntegracaoOperacionalPanel } from './integracao-operacional';
import { btnGhost, btnPrimary, cardCls, Field, inputCls, Modal, PageHeader, RestrictedNotice } from '../ui';
import {
  CompactEmpty, dateCell, FilterBar, IndicatorStrip, Pill, SectionBlock,
  SimpleCrud, SubsystemChip, SubsystemDot, useNames, ViewInMapLink, type Rec,
} from './shared';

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
    const header = 'nome;sku;categoria;quantidade;unidade;minimo;localizacao;subsistema';
    const lines = items.map((i) => [
      i.name, i.sku ?? '', i.category, i.quantity, i.unit, i.min_quantity,
      i.location, names.subsystem(i.subsystem_id),
    ].map((v) => `"${String(v).replaceAll('"', '""')}"`).join(';'));
    const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'calangoverso-estoque.csv';
    a.click();
    URL.revokeObjectURL(url);
    toast(`CSV exportado com ${items.length} item(ns).`);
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
    if (!moveItem) return;
    const result = await inventoryMove(
      moveItem.id, moveForm.type, Number(moveForm.quantity), moveForm.reason || undefined,
    );
    toast(result.message, result.ok ? 'ok' : 'erro');
    if (result.ok) setMoveItem(null);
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
        title="Estoque" status="completo"
        description="Peças e materiais internos (sem vendas). Saldo nunca fica negativo; toda movimentação registra responsável, data e hora."
        actions={(
          <>
            <AskCaliButton contextKind="geral" contextLabel="Estoque"
              question="Quais itens estão abaixo do estoque mínimo?" specialty="engenharia" />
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
          hint: `${new Set(activeItems.map((i) => i.category)).size} categoria(s) em uso · toque para limpar filtros`,
          onClick: clearFilters,
        },
        {
          label: 'No/abaixo do mínimo', value: lowCount,
          hint: 'Alerta de reposição · toque para filtrar',
          tone: lowCount ? 'red' : 'green',
          onClick: () => { setStatus(status === 'low' ? '' : 'low'); setOnlyMineOpen(false); },
        },
        {
          label: 'Minhas retiradas em aberto', value: myOpenItemIds.size,
          hint: 'Itens com retirada sua ainda não devolvida · toque para filtrar',
          tone: myOpenItemIds.size ? 'yellow' : 'neutral',
          onClick: () => { setOnlyMineOpen(!onlyMineOpen); setStatus(''); },
        },
        {
          label: 'Retiradas em aberto (equipe)', value: openWithdrawals,
          hint: `${data.inventory_transactions.length} movimentação(ões) no histórico`,
        },
      ]} />
      <SectionBlock title="Itens" subtitle="Busque, confira a localização física e movimente. No celular, retirar fica a poucos toques.">
      <FilterBar
        query={query} onQuery={setQuery}
        placeholder="Buscar nome, SKU, localização…"
        searchLabel="Buscar no estoque"
        count={`${items.length} item(ns)`}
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
        <CompactEmpty title="Nenhum item encontrado"
          hint="Ajuste a busca/filtros ou cadastre o primeiro item com sua localização física."
          action={(
            <>
              <button type="button" className={btnGhost} onClick={clearFilters}>Limpar filtros</button>
              {canManage && (
                <button type="button" className={btnPrimary} onClick={openNewItem}>
                  <Plus size={16} /> Novo item
                </button>
              )}
            </>
          )} />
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
                  .filter((t) => t !== 'ajuste' || canAdjust)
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
              Retirada maior que o saldo é bloqueada. Reserva registra a intenção sem baixar o saldo físico.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className={btnGhost} onClick={() => setMoveItem(null)}>Cancelar</button>
              <button type="button" className={btnPrimary} onClick={submitMove}>Registrar</button>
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
          {!editing && <p className="text-xs text-neutral-600 dark:text-neutral-400">O item nasce com saldo zero; dê entrada pela movimentação para ficar o histórico.</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className={btnGhost} onClick={() => setItemOpen(false)}>Cancelar</button>
            <button type="button" className={btnPrimary} onClick={submitItem}>Salvar</button>
          </div>
        </div>
      </Modal>

      <Modal open={historyItem !== null} onClose={() => setHistoryItem(null)} title={`Histórico: ${historyItem?.name ?? ''}`} wide>
        {history.length === 0 ? (
          <CompactEmpty title="Nenhuma movimentação registrada" hint="Entradas, retiradas e devoluções deste item aparecem aqui com responsável e data/hora." />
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
              Necessidades e compras ligadas sobrevivem desvinculadas; a exclusão
              fica registrada na auditoria com quem excluiu.
            </p>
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

export function FerramentasModule() {
  const { data, currentUser } = useHub();
  const names = useNames();
  return (
    <div>
      <PageHeader title="Ferramentas" status="parcial"
        description="Ferramental da oficina, localização e situação. A rotina de uso fica em Oficina." />
      <IndicatorStrip label="Ferramental em números" items={[
        { label: 'Ferramentas', value: data.tools.length, hint: `${new Set(data.tools.map((t) => t.category)).size} categoria(s) cadastrada(s)` },
        { label: 'Disponíveis', value: data.tools.filter((t) => t.status === 'disponivel').length, tone: 'green' },
        { label: 'Em uso', value: data.tools.filter((t) => t.status === 'em_uso').length, tone: 'yellow' },
        {
          label: 'Manutenção/indisponíveis',
          value: data.tools.filter((t) => t.status === 'manutencao' || t.status === 'indisponivel').length,
          hint: 'Fora de uso no momento',
          tone: data.tools.some((t) => t.status === 'manutencao' || t.status === 'indisponivel') ? 'red' : 'neutral',
        },
      ]} />
      <SectionBlock title="Ferramental" subtitle="Localização e situação de cada ferramenta; busque por nome, categoria ou localização.">
      <SimpleCrud
        collection="tools"
        rows={data.tools as unknown as Rec[]}
        searchKeys={['name', 'category', 'location']}
        canManage={can(currentUser, 'tools.manage')}
        newLabel="Nova ferramenta"
        emptyTitle="Nenhuma ferramenta cadastrada"
        columns={[
          { key: 'name', label: 'Ferramenta', render: (r) => <span className="font-semibold">{String(r.name)}</span> },
          { key: 'category', label: 'Categoria' },
          { key: 'location', label: 'Localização' },
          { key: 'status', label: 'Situação', render: (r) => <Pill tone={r.status === 'disponivel' ? 'green' : r.status === 'manutencao' ? 'red' : 'yellow'}>{String(r.status).replace('_', ' ')}</Pill> },
          { key: 'responsible_id', label: 'Responsável', render: (r) => names.member(r.responsible_id as string) },
        ]}
        fields={[
          { key: 'name', label: 'Nome', required: true },
          { key: 'category', label: 'Categoria', required: true },
          { key: 'location', label: 'Localização', required: true },
          { key: 'status', label: 'Situação', type: 'select', required: true, options: [{ value: 'disponivel', label: 'disponível' }, { value: 'em_uso', label: 'em uso' }, { value: 'manutencao', label: 'manutenção' }, { value: 'indisponivel', label: 'indisponível' }] },
          { key: 'notes', label: 'Observações', type: 'textarea' },
        ]}
        defaults={{ status: 'disponivel' }}
      />
      </SectionBlock>
    </div>
  );
}

const PURCHASE_STATUS_LABELS: Record<PurchaseRequest['status'], string> = {
  solicitada: 'Solicitada', em_cotacao: 'Em cotação', aprovada: 'Aprovada',
  rejeitada: 'Rejeitada', comprada: 'Comprada', recebida: 'Recebida',
};

/** Compras por subsistema (cor fixa), total estimado geral e por grupo
 *  derivados dos registros (rejeitadas fora do total), status inline para
 *  quem aprova, mantendo o fluxo solicitação → aprovação → recebimento. */
export function ComprasModule() {
  const { data, currentUser, addRecord, updateRecord, removeRecord, toast } = useHub();
  const names = useNames();
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | 'aguardando' | 'aprovada' | 'compradas' | 'rejeitada'>('');
  const [editing, setEditing] = useState<PurchaseRequest | 'new' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<PurchaseRequest | null>(null);
  const [form, setForm] = useState({
    title: '', description: '', subsystem_id: '', project_id: '',
    estimated_value: '', supplier_name: '',
  });
  const canRequest = can(currentUser, 'purchases.request') || can(currentUser, 'purchases.approve');
  const canApprove = can(currentUser, 'purchases.approve');
  if (!can(currentUser, 'purchases.view') && !canRequest) {
    return (
      <div>
        <PageHeader title="Compras" status="parcial" />
        <RestrictedNotice what="ver as compras da equipe" />
      </div>
    );
  }
  const visible = data.purchase_requests.filter((r) => {
    if (statusFilter === 'aguardando' && r.status !== 'solicitada' && r.status !== 'em_cotacao') return false;
    if (statusFilter === 'aprovada' && r.status !== 'aprovada') return false;
    if (statusFilter === 'compradas' && r.status !== 'comprada' && r.status !== 'recebida') return false;
    if (statusFilter === 'rejeitada' && r.status !== 'rejeitada') return false;
    return !query.trim() || r.title.toLowerCase().includes(query.trim().toLowerCase());
  });
  const { groups, grandTotal } = purchaseGroups(visible, data.subsystems);
  const openCount = data.purchase_requests.filter(
    (r) => r.status === 'solicitada' || r.status === 'em_cotacao').length;

  const openForm = (row: PurchaseRequest | 'new') => {
    setForm(row === 'new'
      ? { title: '', description: '', subsystem_id: '', project_id: '', estimated_value: '', supplier_name: '' }
      : {
          title: row.title, description: row.description ?? '',
          subsystem_id: row.subsystem_id ?? '',
          project_id: row.project_id ?? '',
          estimated_value: String(row.estimated_value),
          supplier_name: row.supplier_name ?? '',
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

  return (
    <div>
      <PageHeader title="Compras" status="parcial"
        description="Agrupadas por subsistema (cor fixa), com total estimado derivado. Fluxo solicitação → cotação → aprovação → compra → recebimento; cotações detalhadas por fornecedor são evolução planejada."
        actions={canRequest && (
          <button type="button" className={btnPrimary} onClick={() => openForm('new')}>
            <Plus size={16} /> Nova solicitação
          </button>
        )} />
      <IndicatorStrip label="Compras em números" items={[
        {
          label: 'Total estimado', value: fmtMoney(grandTotal),
          hint: 'Soma das solicitações visíveis, exceto rejeitadas',
        },
        {
          label: 'Aguardando aprovação', value: openCount,
          hint: 'Solicitadas ou em cotação · toque para filtrar',
          tone: openCount ? 'yellow' : 'neutral',
          onClick: () => setStatusFilter(statusFilter === 'aguardando' ? '' : 'aguardando'),
        },
        {
          label: 'Aprovadas',
          value: data.purchase_requests.filter((r) => r.status === 'aprovada').length,
          hint: 'Liberadas, ainda não compradas · toque para filtrar',
          onClick: () => setStatusFilter(statusFilter === 'aprovada' ? '' : 'aprovada'),
        },
        {
          label: 'Compradas/recebidas',
          value: data.purchase_requests.filter((r) => r.status === 'comprada' || r.status === 'recebida').length,
          hint: `${groups.length} subsistema(s) com compras visíveis · toque para filtrar`,
          tone: 'green',
          onClick: () => setStatusFilter(statusFilter === 'compradas' ? '' : 'compradas'),
        },
      ]} />
      <FilterBar
        query={query} onQuery={setQuery}
        placeholder="Buscar solicitação…" searchLabel="Buscar compras"
        count={`${visible.length} solicitação(ões)`}
      >
        <select aria-label="Filtrar situação da compra" value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          className="min-h-10 max-w-full rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm dark:border-carbon-700 dark:bg-carbon-850">
          <option value="">Todas as situações</option>
          <option value="aguardando">Aguardando aprovação</option>
          <option value="aprovada">Aprovadas</option>
          <option value="compradas">Compradas/recebidas</option>
          <option value="rejeitada">Rejeitadas</option>
        </select>
      </FilterBar>
      {groups.length === 0 ? (
        <CompactEmpty title="Nenhuma solicitação de compra"
          hint="Ajuste a busca/filtro ou solicite a primeira compra indicando o subsistema e o valor estimado."
          action={(
            <>
              <button type="button" className={btnGhost}
                onClick={() => { setQuery(''); setStatusFilter(''); }}>
                Limpar filtros
              </button>
              {canRequest && (
                <button type="button" className={btnPrimary} onClick={() => openForm('new')}>
                  <Plus size={16} /> Nova solicitação
                </button>
              )}
            </>
          )} />
      ) : (
        <div className="space-y-4">
          {groups.map((group) => (
            <section key={group.subsystem?.id ?? 'geral'} className={`${cardCls} overflow-hidden`}>
              <header className="flex flex-wrap items-center gap-2 px-4 py-3"
                style={{ borderLeft: `6px solid ${group.color}` }}>
                <SubsystemDot subsystemId={group.subsystem?.id} size={12} />
                <h2 className="min-w-0 break-words font-display text-xl font-bold uppercase leading-tight tracking-wide">
                  {group.subsystem?.name ?? 'Geral'}
                </h2>
                <span className="text-xs text-neutral-600 dark:text-neutral-400">
                  {group.items.length} item(ns)
                </span>
                <span className="ml-auto font-display text-2xl font-bold" style={{ color: group.color }}>
                  {fmtMoney(group.total)}
                </span>
              </header>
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
                      </p>
                    </div>
                    <span className="font-display text-xl font-bold">{fmtMoney(Number(row.estimated_value ?? 0))}</span>
                    {canApprove && !row.material_need_id ? (
                      <select
                        aria-label={`Status de ${row.title}`}
                        className="min-h-10 max-w-full rounded-md border border-neutral-300 bg-white px-1.5 py-1 text-xs dark:border-carbon-700 dark:bg-carbon-850"
                        value={row.status}
                        onChange={(e) => void setStatus(row, e.target.value as PurchaseRequest['status'])}
                      >
                        {Object.entries(PURCHASE_STATUS_LABELS).map(([v, l]) => (
                          <option key={v} value={v}>{l}</option>
                        ))}
                      </select>
                    ) : (
                      <Pill tone={row.status === 'aprovada' || row.status === 'recebida' ? 'green' : row.status === 'rejeitada' ? 'red' : 'yellow'}>
                        {PURCHASE_STATUS_LABELS[row.status]}
                      </Pill>
                    )}
                    {row.material_need_id && (
                      <span className="text-xs text-neutral-600 dark:text-neutral-400">
                        ligada a necessidade · decida em Oficina e estoque › Estoque › Integração operacional
                      </span>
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
                    <ViewInMapLink type="compra" id={row.id} compact />
                    {(canApprove || row.requested_by === currentUser?.id) && (
                      <>
                        <button type="button" aria-label={`Editar ${row.title}`}
                          className="grid h-10 w-10 place-items-center rounded-lg border border-neutral-300 dark:border-carbon-700"
                          onClick={() => openForm(row)}>
                          <Pencil size={15} />
                        </button>
                        {!row.material_need_id && (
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
          <Field label="Fornecedor sugerido">
            <input className={inputCls} value={form.supplier_name}
              onChange={(e) => setForm({ ...form, supplier_name: e.target.value })} />
          </Field>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className={btnGhost} onClick={() => setEditing(null)}>Cancelar</button>
            <button type="button" className={btnPrimary} onClick={submit}>Salvar</button>
          </div>
        </div>
      </Modal>
      <Modal open={confirmDelete !== null} onClose={() => setConfirmDelete(null)} title="Excluir solicitação?">
        <p className="text-sm text-neutral-600 dark:text-neutral-300">
          Esta ação remove a solicitação de compra.
        </p>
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

export function FinanceiroModule() {
  const { data, currentUser } = useHub();
  const names = useNames();
  if (!can(currentUser, 'finance.view')) {
    return (
      <div>
        <PageHeader title="Financeiro" status="parcial" description="Acesso restrito por permissão." />
        <RestrictedNotice what="ver o financeiro da equipe" />
      </div>
    );
  }
  const realized = data.financial_transactions.filter((t) => t.status === 'realizado');
  const receitas = realized.filter((t) => t.type === 'receita').reduce((s, t) => s + t.amount, 0);
  const despesas = realized.filter((t) => t.type === 'despesa').reduce((s, t) => s + t.amount, 0);
  const previsto = data.financial_transactions.filter((t) => t.status === 'previsto');
  return (
    <div>
      <PageHeader title="Financeiro" status="parcial"
        description="Lançamentos de receita e despesa (acesso restrito). Saldo = receitas realizadas − despesas realizadas; previstos não entram no saldo."
        actions={<AskCaliButton contextKind="geral" contextLabel="Financeiro"
          question="Como está o financeiro realizado × previsto?" specialty="financeiro" />} />
      <IndicatorStrip label="Financeiro em números" items={[
        { label: 'Receitas realizadas', value: fmtMoney(receitas), tone: 'green' },
        { label: 'Despesas realizadas', value: fmtMoney(despesas), tone: despesas ? 'red' : 'neutral' },
        {
          label: 'Saldo realizado', value: fmtMoney(receitas - despesas),
          hint: 'Receitas − despesas realizadas',
          tone: receitas - despesas < 0 ? 'red' : 'green',
        },
        {
          label: 'Lançamentos previstos', value: previsto.length,
          hint: `Saldo previsto ${fmtMoney(previsto.reduce((sum, t) => sum + (t.type === 'receita' ? t.amount : -t.amount), 0))} · não entra no saldo`,
          tone: previsto.length ? 'yellow' : 'neutral',
        },
      ]} />
      <SectionBlock title="Lançamentos" subtitle="Receitas e despesas com categoria, subsistema e vencimento; previstos ficam fora do saldo realizado.">
      <SimpleCrud
        collection="financial_transactions"
        rows={data.financial_transactions as unknown as Rec[]}
        searchKeys={['description', 'category']}
        canManage={can(currentUser, 'finance.manage')}
        newLabel="Novo lançamento"
        emptyTitle="Nenhum lançamento"
        columns={[
          { key: 'description', label: 'Descrição', render: (r) => <span className="font-semibold">{String(r.description)}</span> },
          { key: 'category', label: 'Categoria' },
          { key: 'type', label: 'Tipo', render: (r) => <Pill tone={r.type === 'receita' ? 'green' : 'red'}>{String(r.type)}</Pill> },
          { key: 'amount', label: 'Valor', render: (r) => fmtMoney(Number(r.amount ?? 0)) },
          { key: 'status', label: 'Status' },
          { key: 'subsystem_id', label: 'Subsistema', render: (r) => names.subsystem(r.subsystem_id as string) },
          { key: 'due_at', label: 'Vencimento', render: (r) => dateCell(r.due_at) },
        ]}
        fields={[
          { key: 'description', label: 'Descrição', required: true },
          { key: 'category', label: 'Categoria', type: 'select', required: true, options: ['Patrocínio', 'Competição', 'Oficina', 'Peças', 'Transporte', 'Alimentação', 'Outros'].map((v) => ({ value: v, label: v })) },
          { key: 'type', label: 'Tipo', type: 'select', required: true, options: [{ value: 'receita', label: 'Receita' }, { value: 'despesa', label: 'Despesa' }] },
          { key: 'amount', label: 'Valor (R$)', type: 'number', step: '0.01', required: true },
          { key: 'status', label: 'Status', type: 'select', required: true, options: ['previsto', 'realizado', 'cancelado'].map((v) => ({ value: v, label: v })) },
          { key: 'due_at', label: 'Vencimento', type: 'date' },
          { key: 'subsystem_id', label: 'Subsistema', type: 'select', options: data.subsystems.map((s) => ({ value: s.id, label: s.name })) },
        ]}
        defaults={{ type: 'despesa', status: 'previsto' }}
      />
      </SectionBlock>
    </div>
  );
}

const SPONSOR_STAGES = [
  { value: 'prospecto', label: 'Prospecto' },
  { value: 'contato', label: 'Contato' },
  { value: 'proposta', label: 'Proposta enviada' },
  { value: 'negociacao', label: 'Negociação' },
  { value: 'fechado', label: 'Fechado' },
  { value: 'encerrado', label: 'Encerrado' },
] as const;

export function PatrociniosModule() {
  const { data, currentUser, updateRecord, toast } = useHub();
  const canManage = can(currentUser, 'sponsors.manage');
  if (!can(currentUser, 'sponsors.view')) {
    return (
      <div>
        <PageHeader title="Patrocínios" status="parcial" />
        <RestrictedNotice what="ver o funil de patrocínios" />
      </div>
    );
  }
  return (
    <div>
      <PageHeader title="Patrocínios" status="parcial"
        description="Funil de patrocinadores. Interações detalhadas e contrapartidas são evolução planejada." />
      <IndicatorStrip label="Funil por etapa" items={SPONSOR_STAGES.map((stage) => {
        const rows = data.sponsors.filter((sp) => sp.stage === stage.value);
        return {
          label: stage.label, value: rows.length,
          hint: fmtMoney(rows.reduce((sum, r) => sum + (r.estimated_value ?? 0), 0)),
          tone: stage.value === 'fechado' && rows.length ? 'green' as const : 'neutral' as const,
        };
      })} />
      <SectionBlock title="Patrocinadores" subtitle="Empresa, segmento, etapa e valor estimado; avance a etapa pelo botão da linha.">
      <SimpleCrud
        collection="sponsors"
        rows={data.sponsors as unknown as Rec[]}
        searchKeys={['name', 'segment']}
        canManage={canManage}
        newLabel="Novo patrocinador"
        emptyTitle="Nenhum patrocinador no funil"
        columns={[
          { key: 'name', label: 'Empresa', render: (r) => <span className="font-semibold">{String(r.name)}</span> },
          { key: 'segment', label: 'Segmento' },
          { key: 'stage', label: 'Etapa', render: (r) => <Pill tone={r.stage === 'fechado' ? 'green' : 'yellow'}>{SPONSOR_STAGES.find((s) => s.value === r.stage)?.label ?? String(r.stage)}</Pill> },
          { key: 'estimated_value', label: 'Valor estimado', render: (r) => (r.estimated_value ? fmtMoney(Number(r.estimated_value)) : 'não informado') },
        ]}
        fields={[
          { key: 'name', label: 'Empresa', required: true },
          { key: 'segment', label: 'Segmento' },
          { key: 'contact_name', label: 'Contato' },
          { key: 'stage', label: 'Etapa', type: 'select', required: true, options: SPONSOR_STAGES.map((s) => ({ ...s })) },
          { key: 'estimated_value', label: 'Valor estimado (R$)', type: 'number', step: '0.01' },
          { key: 'notes', label: 'Observações', type: 'textarea' },
        ]}
        defaults={{ stage: 'prospecto' }}
        extraActions={canManage ? (row) => {
          const idx = SPONSOR_STAGES.findIndex((s) => s.value === row.stage);
          const next = SPONSOR_STAGES[idx + 1];
          if (!next || row.stage === 'fechado' || row.stage === 'encerrado') return null;
          return (
            <button type="button" className="inline-flex min-h-10 items-center rounded-lg bg-calango px-2.5 py-1.5 text-xs font-bold text-black"
              onClick={async () => {
                if (await updateRecord('sponsors', row.id, { stage: next.value })) toast(`Movido para ${next.label}.`);
              }}>
              Avançar →
            </button>
          );
        } : undefined}
      />
      </SectionBlock>
    </div>
  );
}
