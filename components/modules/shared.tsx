'use client';

import { Network, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState, type ReactNode } from 'react';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { mapHref } from '@/lib/graph';
import { can } from '@/lib/permissions';
import { colorForSubsystemId } from '@/lib/schedule';
import { useHub } from '@/lib/store';
import type { Collection, GraphEntityType } from '@/lib/types';
import { btnGhost, btnPrimary, cardCls, EmptyState, Field, inputCls, Modal } from '../ui';

export function useNames() {
  const { data } = useHub();
  return useMemo(() => ({
    member: (id?: string | null) =>
      data.members.find((m) => m.id === id)?.full_name ?? '—',
    subsystem: (id?: string | null) =>
      data.subsystems.find((s) => s.id === id)?.name ?? '—',
    prototype: (id?: string | null) =>
      data.prototypes.find((p) => p.id === id)?.name ?? '—',
    project: (id?: string | null) =>
      data.projects.find((p) => p.id === id)?.name ?? '—',
    subsystemColor: (id?: string | null) => colorForSubsystemId(data.subsystems, id),
  }), [data]);
}

export function StatCard({ label, value, hint, href }: {
  label: string; value: ReactNode; hint?: string; href?: string;
}) {
  const inner = (
    <>
      <p title={label} className="break-words text-[11px] font-bold uppercase leading-snug tracking-widest text-neutral-600 dark:text-neutral-400">{label}</p>
      <p title={typeof value === 'string' || typeof value === 'number' ? String(value) : undefined} className="mt-1 break-words font-display text-3xl font-bold leading-none text-neutral-900 dark:text-neutral-50 sm:text-4xl">{value}</p>
      {hint && <p className="mt-1.5 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">{hint}</p>}
    </>
  );
  const cls = `${cardCls} block min-w-0 p-4 ${href ? 'transition hover:border-calango-dark' : ''}`;
  return href ? <a href={href} className={cls}>{inner}</a> : <div className={cls}>{inner}</div>;
}

export type Rec = Record<string, unknown> & { id: string };

export interface CrudField {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'date' | 'textarea' | 'select';
  options?: { value: string; label: string }[];
  required?: boolean;
  step?: string;
}

export interface CrudColumn {
  key: string;
  label: string;
  render?: (row: Rec) => ReactNode;
}

/** CRUD simples e real (demo: localStorage; Supabase: tabela) para os módulos
 *  parciais: listar, buscar, criar, editar e excluir com confirmação. */
export function SimpleCrud({
  collection, rows, columns, fields, canManage, newLabel, emptyTitle, emptyHint,
  searchKeys, defaults, extraActions,
}: {
  collection: Collection;
  rows: Rec[];
  columns: CrudColumn[];
  fields: CrudField[];
  canManage: boolean;
  newLabel: string;
  emptyTitle: string;
  emptyHint?: string;
  searchKeys: string[];
  defaults?: Record<string, unknown>;
  extraActions?: (row: Rec) => ReactNode;
}) {
  const { addRecord, updateRecord, removeRecord, toast } = useHub();
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Rec | 'new' | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [confirmDelete, setConfirmDelete] = useState<Rec | null>(null);
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      searchKeys.some((k) => String(r[k] ?? '').toLowerCase().includes(q)));
  }, [rows, query, searchKeys]);

  const openForm = (row: Rec | 'new') => {
    const initial: Record<string, string> = {};
    for (const f of fields) {
      const v = row === 'new' ? defaults?.[f.key] : row[f.key];
      initial[f.key] = v === undefined || v === null ? '' : String(v).slice(0, f.type === 'date' ? 10 : undefined);
    }
    setForm(initial);
    setEditing(row);
  };

  const submit = async () => {
    const payload: Record<string, unknown> = { ...(editing === 'new' ? defaults : {}) };
    for (const f of fields) {
      const raw = form[f.key]?.trim() ?? '';
      if (f.required && !raw) { toast(`Preencha: ${f.label}`, 'erro'); return; }
      if (f.type === 'number') payload[f.key] = raw === '' ? undefined : Number(raw);
      // Select/data vazios viram null EXPLÍCITO: é o que limpa vínculo
      // (ex.: projeto do documento) no update; undefined não limparia.
      else if (f.type === 'date') payload[f.key] = raw === '' ? null : new Date(`${raw}T12:00:00`).toISOString();
      else if (f.type === 'select') payload[f.key] = raw === '' ? null : raw;
      else payload[f.key] = raw === '' ? undefined : raw;
    }
    setSaving(true);
    const ok = editing === 'new'
      ? await addRecord(collection, payload as never)
      : await updateRecord(collection, (editing as Rec).id, payload as never);
    setSaving(false);
    if (ok) {
      toast(editing === 'new' ? 'Registro criado.' : 'Registro atualizado.');
      setEditing(null);
    }
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-52 flex-1 sm:max-w-xs">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar…"
            aria-label="Buscar registros"
            className={`${inputCls} pl-9`}
          />
        </div>
        <span className="text-sm text-neutral-600 dark:text-neutral-400" aria-live="polite">
          {filtered.length} registro(s)
        </span>
        {canManage && (
          <button type="button" className={`${btnPrimary} ml-auto`} onClick={() => openForm('new')}>
            <Plus size={16} /> {newLabel}
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <EmptyState title={emptyTitle} hint={emptyHint} />
      ) : (
        <div className={`${cardCls} overflow-x-auto`}>
          <table className="w-full min-w-[480px] text-left text-sm">
            <thead>
              <tr className="border-b border-neutral-200 text-[11px] uppercase tracking-widest text-neutral-500 dark:border-carbon-700 dark:text-neutral-400">
                {columns.map((c) => <th key={c.key} scope="col" className="min-w-28 break-words px-4 py-3 font-bold leading-snug">{c.label}</th>)}
                <th className="px-4 py-3 text-right font-bold">Ações</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => (
                <tr key={row.id} className="border-b border-neutral-100 last:border-0 dark:border-carbon-800">
                  {columns.map((c) => (
                    <td key={c.key} className="min-w-28 break-words px-4 py-3 align-top leading-snug">
                      {c.render ? c.render(row) : String(row[c.key] ?? '—')}
                    </td>
                  ))}
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {extraActions?.(row)}
                      {canManage && (
                        <>
                          <button type="button" aria-label={`Editar ${String(row[columns[0]?.key] ?? 'registro')}`} className="grid h-10 w-10 place-items-center rounded-lg border border-neutral-300 dark:border-carbon-700" onClick={() => openForm(row)}>
                            <Pencil size={15} />
                          </button>
                          <button type="button" aria-label={`Excluir ${String(row[columns[0]?.key] ?? 'registro')}`} className="grid h-10 w-10 place-items-center rounded-lg border border-neutral-300 text-red-600 dark:border-carbon-700 dark:text-red-400" onClick={() => setConfirmDelete(row)}>
                            <Trash2 size={15} />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? newLabel : 'Editar registro'}
      >
        <div className="space-y-3">
          {fields.map((f) => (
            <Field key={f.key} label={`${f.label}${f.required ? ' *' : ''}`}>
              {f.type === 'textarea' ? (
                <textarea rows={4} className={inputCls} value={form[f.key] ?? ''}
                  onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
              ) : f.type === 'select' ? (
                <select className={inputCls} value={form[f.key] ?? ''}
                  onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}>
                  <option value="">Selecione…</option>
                  {(f.options ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              ) : (
                <input
                  type={f.type ?? 'text'}
                  step={f.step}
                  className={inputCls}
                  value={form[f.key] ?? ''}
                  onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                />
              )}
            </Field>
          ))}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className={btnGhost} onClick={() => setEditing(null)}>Cancelar</button>
            <button type="button" className={btnPrimary} disabled={saving} onClick={submit}>
              {saving ? 'Salvando…' : 'Salvar'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={confirmDelete !== null} onClose={() => setConfirmDelete(null)} title="Excluir registro?">
        <p className="text-sm text-neutral-600 dark:text-neutral-300">
          Esta ação remove o registro. Para membros e itens com histórico, prefira arquivar.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className={btnGhost} onClick={() => setConfirmDelete(null)}>Cancelar</button>
          <button
            type="button"
            className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700"
            onClick={async () => {
              if (confirmDelete && await removeRecord(collection, confirmDelete.id)) {
                toast('Registro excluído.');
              }
              setConfirmDelete(null);
            }}
          >
            Excluir
          </button>
        </div>
      </Modal>
    </div>
  );
}

export function dateCell(value: unknown): string {
  return fmtDate(typeof value === 'string' ? value : null);
}
export function dateTimeCell(value: unknown): string {
  return fmtDateTime(typeof value === 'string' ? value : null);
}

export function Pill({ children, tone = 'neutral' }: {
  children: ReactNode; tone?: 'neutral' | 'yellow' | 'green' | 'red';
}) {
  const tones = {
    neutral: 'bg-neutral-500/15 text-neutral-600 dark:text-neutral-300',
    yellow: 'bg-calango/20 text-yellow-800 dark:text-calango',
    green: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
    red: 'bg-red-500/15 text-red-700 dark:text-red-300',
  } as const;
  return (
    <span className={`inline-flex max-w-full items-center break-words rounded-full px-2 py-0.5 text-left text-[11px] font-bold leading-snug ${tones[tone]}`}>
      {children}
    </span>
  );
}

/** Ponto na cor fixa do subsistema (lib/schedule.ts). */
export function SubsystemDot({ subsystemId, size = 10 }: { subsystemId?: string | null; size?: number }) {
  const names = useNames();
  return (
    <span
      aria-hidden
      className="inline-block shrink-0 rounded-full"
      style={{ width: size, height: size, backgroundColor: names.subsystemColor(subsystemId) }}
    />
  );
}

/** Chip do subsistema com a cor fixa dele (borda + ponto). */
export function SubsystemChip({ subsystemId }: { subsystemId?: string | null }) {
  const names = useNames();
  const color = names.subsystemColor(subsystemId);
  return (
    <span
      title={subsystemId ? names.subsystem(subsystemId) : 'Geral'}
      className="inline-flex max-w-full items-center gap-1.5 break-words rounded-full border px-2 py-0.5 text-left text-[11px] font-bold leading-snug text-neutral-800 dark:text-neutral-100"
      style={{ borderColor: color }}
    >
      <span aria-hidden className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
      {subsystemId ? names.subsystem(subsystemId) : 'Geral'}
    </span>
  );
}

/**
 * Atalho "Ver no mapa" (Mapa de Dependências): abre Engenharia › Mapa
 * centrado/focado na entidade via ?foco=tipo:id. Só aparece para quem tem
 * engineering.view (a aba do mapa exige essa permissão; atalho para tela
 * restrita seria botão morto).
 */
export function ViewInMapLink({ type, id, compact }: {
  type: GraphEntityType; id: string; compact?: boolean;
}) {
  const { currentUser } = useHub();
  if (!can(currentUser, 'engineering.view')) return null;
  return (
    <Link
      href={mapHref(type, id)}
      title="Ver no Mapa de Dependências"
      aria-label="Ver no mapa de dependências"
      className={compact
        ? 'inline-flex min-h-10 items-center gap-1 rounded-lg border border-neutral-300 px-2.5 py-1 text-xs font-bold text-neutral-600 hover:border-calango-dark hover:text-neutral-900 dark:border-carbon-700 dark:text-neutral-300 dark:hover:text-white'
        : btnGhost}
    >
      <Network size={compact ? 13 : 15} /> Ver no mapa
    </Link>
  );
}
