'use client';

// Coluna lateral do CalangoGPT (L1, 2026-12-31): conversas encostadas
// na borda da área do hub, no padrão das outras IA, com a identidade
// da casa. Grupos Fixadas, Recentes e Arquivadas recolhida; ações da
// conversa no menu de três pontos; áreas secundárias (Memória,
// Rascunhos, Base indexada, Control Center) no rodapé da coluna, cada
// uma só para quem tem a permissão, no lugar da barra de abas do hub.
// URLs ?aba= continuam valendo. No celular a coluna vira gaveta.

import {
  Archive, ArchiveRestore, ChevronDown, MoreVertical, Package, PanelLeft,
  Pencil, Plus, Search, Star, Trash2, X,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  WRITE_TOOLS, caliActor, describeWrite, type WritePayload,
} from '@/lib/cali';
import {
  confirmadaIndeterminadaMessage, confirmadaState, resultTargetId,
} from '@/lib/escritas-seguras';
import { fmtDateTime } from '@/lib/format';
import { canHierarquia as can } from '@/lib/hierarquia';
import { findHub, permittedTabs, tabHref } from '@/lib/nav';
import { useHub } from '@/lib/store';
import type { AiConversation } from '@/lib/types';
import { NAV_ICONS } from '../nav-icons';
import {
  btnGhost, btnPrimary, ConfirmDeleteModal, inputCls, labelCls, Modal,
} from '../ui';
import { CompactEmpty } from '../modules/shared';

export function CaliSidebar({
  activeTab, activeConversationId, onSelectConversation, onNewConversation,
  onConversationDeleted,
}: {
  activeTab: string;
  activeConversationId: string | null;
  onSelectConversation: (conversation: AiConversation) => void;
  onNewConversation: () => void;
  onConversationDeleted: (id: string) => void;
}) {
  const {
    data, currentUser, mode, updateRecord, removeRecord, toast,
    refreshCollections,
  } = useHub();
  const [historyQuery, setHistoryQuery] = useState('');
  // V4: busca só com ícone até focar; abrir foca o campo e fechar
  // sem texto volta ao ícone. Teclado e leitor de tela alcançam os
  // dois estados pelos rótulos.
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (searchOpen) searchRef.current?.focus();
  }, [searchOpen]);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<AiConversation | null>(null);
  const [renameTitle, setRenameTitle] = useState('');
  const [confirmDeleteConversation, setConfirmDeleteConversation] =
    useState<AiConversation | null>(null);
  const [stuckOpen, setStuckOpen] = useState(false);
  const [reconcilingRunId, setReconcilingRunId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Trocar de área fecha a gaveta e o menu aberto.
  useEffect(() => { setDrawerOpen(false); setMenuFor(null); }, [activeTab]);

  // Menu de três pontos fecha ao clicar fora ou com Esc.
  useEffect(() => {
    if (!menuFor) return;
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuFor(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuFor(null);
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuFor]);

  const mine = useMemo(() => data.ai_conversations
    .filter((c) => c.owner_id === currentUser?.id)
    .filter((c) => !historyQuery
      || c.title.toLowerCase().includes(historyQuery.toLowerCase()))
    .sort((a, b) => String(b.updated_at ?? b.created_at)
      .localeCompare(String(a.updated_at ?? a.created_at))),
  [data.ai_conversations, currentUser, historyQuery]);
  const pinned = mine.filter((c) => c.is_favorite && !c.is_archived);
  const recent = mine.filter((c) => !c.is_favorite && !c.is_archived);
  const archived = mine.filter((c) => c.is_archived);

  // Prévias presas em "confirmada" (claim sem fechamento): aviso curto
  // acima do rodapé, detalhe recolhido. Conferir nunca reexecuta: o
  // servidor procura a evidência da execução ou declara indeterminado.
  const stuckRuns = useMemo(() => data.ai_action_runs
    .filter((r) => r.owner_id === currentUser?.id && r.status === 'confirmada')
    .sort((a, b) => String(b.updated_at ?? b.created_at)
      .localeCompare(String(a.updated_at ?? a.created_at))),
  [data.ai_action_runs, currentUser]);

  async function reconcileStuckRun(runId: string) {
    const run = data.ai_action_runs.find((r) => r.id === runId);
    if (!run || reconcilingRunId) return;
    setReconcilingRunId(runId);
    try {
      if (mode === 'supabase') {
        const res = await fetch('/api/cali/actions/confirm', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ runId }),
        });
        const json = await res.json().catch(() => ({})) as {
          ok?: boolean; summary?: string; error?: string;
          result?: { summary?: string } | null;
        };
        if (res.ok && json.ok) {
          toast(json.summary ?? json.result?.summary
            ?? 'Confirmação reconciliada, sem duplicar.');
        } else {
          toast(json.error ?? 'Estado indeterminado: confira o registro '
            + 'no módulo antes de qualquer nova ação.', 'erro');
        }
        void refreshCollections(['ai_action_runs', 'ai_audit_logs']);
        return;
      }
      const targetId = resultTargetId(run.result);
      const descriptor = (() => {
        try {
          return describeWrite(
            run.tool, JSON.parse(run.payload) as WritePayload,
            caliActor(currentUser));
        } catch { return null; }
      })();
      const found = Boolean(targetId && descriptor
        && (data[descriptor.collection] as { id: string }[])
          .some((row) => row.id === targetId));
      if (found && descriptor) {
        const closed = await updateRecord('ai_action_runs', runId, {
          status: 'executada',
        });
        toast(closed
          ? 'Confirmação reconciliada, sem duplicar.'
          : 'Evidência encontrada, mas o fechamento não gravou.',
        closed ? 'ok' : 'erro');
      } else {
        toast(confirmadaIndeterminadaMessage(descriptor?.href ?? '/cali'),
          'erro');
      }
    } catch {
      toast('Falha ao conferir o estado da prévia. Nada foi reexecutado.',
        'erro');
    } finally {
      setReconcilingRunId(null);
    }
  }

  const hub = findHub('cali');
  const areas = hub
    ? permittedTabs(hub, (p) => can(currentUser, p))
      .filter((t) => t.slug !== 'conversa')
    : [];

  const conversationRow = (c: AiConversation) => {
    const active = c.id === activeConversationId && activeTab === 'conversa';
    return (
      <li key={c.id} className="relative">
        <div className={`group relative flex items-center gap-1 rounded-lg pr-1 ${
          active
            ? 'bg-neutral-900/10 dark:bg-neutral-100/10'
            : 'hover:bg-neutral-900/5 dark:hover:bg-neutral-100/5'}`}>
          {active && (
            <span aria-hidden
              className="absolute bottom-1 left-0 top-1 w-1 rounded-full bg-calango" />
          )}
          <button
            type="button"
            title={c.title}
            aria-current={active ? 'true' : undefined}
            className={`min-h-10 min-w-0 flex-1 truncate py-2 pr-2.5 text-left text-sm leading-snug ${
              active ? 'pl-3.5 font-bold' : 'pl-2.5 font-medium'}`}
            onClick={() => {
              setDrawerOpen(false);
              onSelectConversation(c);
            }}
          >
            {c.is_favorite && !c.is_archived ? '★ ' : ''}{c.title}
          </button>
          <button
            type="button"
            aria-label={`Ações da conversa ${c.title}`}
            aria-haspopup="menu"
            aria-expanded={menuFor === c.id}
            className="grid h-10 w-8 shrink-0 place-items-center rounded-lg text-neutral-600 opacity-100 transition hover:bg-neutral-900/10 focus-visible:opacity-100 dark:text-neutral-400 dark:hover:bg-neutral-100/10 lg:opacity-0 lg:group-hover:opacity-100"
            onClick={() => setMenuFor(menuFor === c.id ? null : c.id)}
          >
            <MoreVertical size={16} aria-hidden />
          </button>
        </div>
        {menuFor === c.id && (
          <div
            ref={menuRef}
            role="menu"
            aria-label={`Ações da conversa ${c.title}`}
            className="absolute right-1 top-full z-40 w-52 max-w-[90vw] rounded-xl border border-neutral-200 bg-white p-1.5 shadow-xl dark:border-carbon-700 dark:bg-carbon-850"
          >
            <button type="button" role="menuitem"
              className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
              onClick={() => {
                setMenuFor(null);
                void updateRecord('ai_conversations', c.id,
                  { is_favorite: !c.is_favorite });
              }}>
              <Star size={15} aria-hidden />
              {c.is_favorite ? 'Desfixar' : 'Fixar'}
            </button>
            <button type="button" role="menuitem"
              className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
              onClick={() => {
                setMenuFor(null);
                setDrawerOpen(false);
                setRenameTarget(c);
                setRenameTitle(c.title);
              }}>
              <Pencil size={15} aria-hidden /> Renomear
            </button>
            <button type="button" role="menuitem"
              className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-neutral-100 dark:hover:bg-carbon-800"
              onClick={() => {
                setMenuFor(null);
                void updateRecord('ai_conversations', c.id,
                  { is_archived: !c.is_archived });
              }}>
              {c.is_archived
                ? <ArchiveRestore size={15} aria-hidden />
                : <Archive size={15} aria-hidden />}
              {c.is_archived ? 'Desarquivar' : 'Arquivar'}
            </button>
            <button type="button" role="menuitem"
              className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950"
              onClick={() => {
                setMenuFor(null);
                setDrawerOpen(false);
                setConfirmDeleteConversation(c);
              }}>
              <Trash2 size={15} aria-hidden /> Excluir conversa
            </button>
          </div>
        )}
      </li>
    );
  };

  // V4: Recentes sem título quando é o único grupo da coluna.
  const onlyRecent = pinned.length === 0 && archived.length === 0
    && recent.length > 0;
  const group = (
    label: string, rows: AiConversation[], hideLabel = false,
  ) => rows.length > 0 && (
    <div className="mt-3">
      {!hideLabel && (
        <p className="px-2.5 text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
          {label}
        </p>
      )}
      <ul className={`${hideLabel ? '' : 'mt-1'} space-y-0.5`}>
        {rows.map(conversationRow)}
      </ul>
    </div>
  );

  const column = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-2 px-1">
        <Link href="/cali?aba=conversa"
          className="font-title text-xl leading-tight"
          onClick={() => setDrawerOpen(false)}>
          CalangoGPT
        </Link>
        <button type="button" aria-label="Fechar conversas"
          className="grid h-10 w-10 place-items-center rounded-lg text-neutral-600 hover:bg-neutral-900/5 dark:text-neutral-400 dark:hover:bg-neutral-100/5 lg:hidden"
          onClick={() => setDrawerOpen(false)}>
          <X size={18} aria-hidden />
        </button>
      </div>
      <button type="button" className={`${btnPrimary} mt-3 w-full`}
        onClick={() => { setDrawerOpen(false); onNewConversation(); }}>
        <Plus size={16} aria-hidden /> Nova conversa
      </button>
      {searchOpen || historyQuery ? (
        <label className="relative mt-3 block">
          <Search size={15} aria-hidden
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-600 dark:text-neutral-400" />
          <input ref={searchRef} value={historyQuery}
            onChange={(e) => setHistoryQuery(e.target.value)}
            onBlur={() => { if (!historyQuery) setSearchOpen(false); }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setHistoryQuery('');
                setSearchOpen(false);
              }
            }}
            placeholder="Buscar conversa" aria-label="Buscar conversa"
            className={`${inputCls} pl-8 pr-9`} />
          <button type="button" aria-label="Fechar busca de conversa"
            className="absolute right-1 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-neutral-600 hover:bg-neutral-900/5 dark:text-neutral-400 dark:hover:bg-neutral-100/10"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => { setHistoryQuery(''); setSearchOpen(false); }}>
            <X size={14} aria-hidden />
          </button>
        </label>
      ) : (
        <div className="mt-3 flex justify-end">
          <button type="button" aria-label="Buscar conversa"
            aria-expanded={searchOpen}
            title="Buscar conversa"
            className="flex h-10 w-10 items-center justify-center rounded-lg border border-neutral-300 text-neutral-700 transition hover:border-calango-dark hover:text-neutral-900 dark:border-carbon-700 dark:text-neutral-300 dark:hover:text-white"
            onClick={() => setSearchOpen(true)}>
            <Search size={16} aria-hidden />
          </button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto pb-2">
        {group('Fixadas', pinned)}
        {group('Recentes', recent, onlyRecent)}
        {archived.length > 0 && (
          <div className="mt-3">
            <button type="button" aria-expanded={archivedOpen}
              className="flex min-h-10 w-full items-center gap-1 px-2.5 text-left text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400"
              onClick={() => setArchivedOpen((v) => !v)}>
              Arquivadas ({archived.length})
              <ChevronDown size={14} aria-hidden
                className={`transition-transform ${archivedOpen ? 'rotate-180' : ''}`} />
            </button>
            {archivedOpen && (
              <ul className="mt-1 space-y-0.5">{archived.map(conversationRow)}</ul>
            )}
          </div>
        )}
        {!mine.length && (
          <div className="mt-3">
            <CompactEmpty
              title={historyQuery
                ? 'Nenhuma conversa nesta busca' : 'Nenhuma conversa ainda'}
            />
          </div>
        )}
      </div>

      {stuckRuns.length > 0 && (
        <div className="mb-2 rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2">
          <button type="button" aria-expanded={stuckOpen}
            className="flex min-h-10 w-full items-center justify-between gap-2 text-left text-xs font-bold leading-snug"
            onClick={() => setStuckOpen((v) => !v)}>
            Confirmações aguardando fechamento ({stuckRuns.length})
            <ChevronDown size={14} aria-hidden
              className={`shrink-0 transition-transform ${stuckOpen ? 'rotate-180' : ''}`} />
          </button>
          {stuckOpen && (
            <>
              <p className="mt-1 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
                Prévia confirmada sem fechamento gravado. Conferir o
                estado nunca reexecuta a ação: ou a evidência fecha a
                prévia, ou o estado é declarado indeterminado com o
                caminho manual.
              </p>
              <ul className="mt-2 space-y-2">
                {stuckRuns.map((run) => {
                  const label = WRITE_TOOLS.find(
                    (t) => t.name === run.tool)?.label ?? run.tool;
                  const antiga = confirmadaState(
                    run.updated_at ?? run.created_at) === 'antiga';
                  return (
                    <li key={run.id} className="break-words text-xs leading-relaxed">
                      <span className="font-semibold">{label}</span>
                      {' · confirmada em '}
                      {fmtDateTime(run.updated_at ?? run.created_at)}
                      {antiga ? ' · fechamento perdido' : ' · em andamento'}
                      <button type="button" className={`${btnGhost} mt-1`}
                        disabled={reconcilingRunId !== null}
                        onClick={() => void reconcileStuckRun(run.id)}>
                        {reconcilingRunId === run.id
                          ? 'Conferindo…'
                          : 'Conferir estado sem reexecutar'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      )}

      {areas.length > 0 && hub && (
        <nav aria-label="Áreas do CalangoGPT"
          className="border-t border-neutral-200 pt-2 dark:border-carbon-700">
          <ul className="space-y-0.5">
            {areas.map((tab) => {
              const Icon = NAV_ICONS[tab.icon] ?? Package;
              const active = tab.slug === activeTab;
              return (
                <li key={tab.slug}>
                  <Link
                    href={tabHref(hub, tab)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex min-h-10 items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm leading-snug ${
                      active
                        ? 'bg-neutral-900 font-bold text-white dark:bg-neutral-100 dark:text-black'
                        : 'font-medium text-neutral-700 hover:bg-neutral-900/5 dark:text-neutral-300 dark:hover:bg-neutral-100/5'}`}
                    onClick={() => setDrawerOpen(false)}
                  >
                    <Icon size={16} aria-hidden className="shrink-0" />
                    <span className="min-w-0 truncate">{tab.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      )}
    </div>
  );

  return (
    <>
      {/* Celular: botão no topo do centro abre a gaveta, sem empurrar
          a conversa para baixo. */}
      <div className="mb-2 flex items-center gap-2 lg:hidden">
        <button type="button" aria-label="Abrir conversas"
          aria-expanded={drawerOpen}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-neutral-300 text-neutral-700 dark:border-carbon-700 dark:text-neutral-300"
          onClick={() => setDrawerOpen(true)}>
          <PanelLeft size={18} aria-hidden />
        </button>
        <span className="font-title text-lg leading-tight">CalangoGPT</span>
      </div>
      {drawerOpen && (
        <button type="button" aria-label="Fechar conversas"
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          onClick={() => setDrawerOpen(false)} />
      )}
      <aside
        aria-label="Conversas do CalangoGPT"
        className={`fixed inset-y-0 left-0 z-50 w-80 max-w-[88vw] border-r border-neutral-200 bg-white px-3 py-3 transition-transform dark:border-carbon-700 dark:bg-carbon-900 ${
          drawerOpen ? 'translate-x-0' : '-translate-x-full'
        } lg:sticky lg:top-14 lg:z-auto lg:h-[calc(100dvh-3.5rem)] lg:w-[280px] lg:shrink-0 lg:translate-x-0 lg:bg-transparent lg:py-0 lg:pl-5 lg:pr-4 dark:lg:bg-transparent`}
      >
        {column}
      </aside>

      <ConfirmDeleteModal
        open={confirmDeleteConversation !== null}
        title="Excluir conversa?"
        body={confirmDeleteConversation ? (
          <p>
            Exclui a conversa{' '}
            <strong>{confirmDeleteConversation.title}</strong> com todas
            as mensagens dela, de forma definitiva (LGPD). Memórias e
            rascunhos salvos não apagam junto. Não há desfazer.
          </p>
        ) : null}
        onClose={() => setConfirmDeleteConversation(null)}
        onConfirm={async () => {
          if (!confirmDeleteConversation) return false;
          const ok = await removeRecord(
            'ai_conversations', confirmDeleteConversation.id);
          if (ok) {
            onConversationDeleted(confirmDeleteConversation.id);
            toast('Conversa excluída.');
          }
          return ok;
        }}
      />
      <Modal open={Boolean(renameTarget)} onClose={() => setRenameTarget(null)}
        title="Renomear conversa">
        <label className="block">
          <span className={labelCls}>Título</span>
          <input value={renameTitle} className={inputCls} autoFocus
            onChange={(e) => setRenameTitle(e.target.value)} />
        </label>
        <div className="mt-4 flex gap-2">
          <button type="button" className={btnPrimary}
            onClick={async () => {
              if (renameTarget && renameTitle.trim()) {
                await updateRecord('ai_conversations', renameTarget.id, {
                  title: renameTitle.trim(),
                });
              }
              setRenameTarget(null);
            }}>
            Salvar
          </button>
          <button type="button" className={btnGhost}
            onClick={() => setRenameTarget(null)}>
            Cancelar
          </button>
        </div>
      </Modal>
    </>
  );
}
