'use client';

// Painel Memória do CalangoGPT (OR7: separado de cali-panels.tsx).
// Aprovação humana de memória proposta; nada sensível.

import { Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { caliActor, canApproveMemory, canArchiveMemory, canDeleteMemory, memoryVisibleInPanel, validateMemoryProposal } from '@/lib/cali';
import { fmtDate } from '@/lib/format';
import { useHub } from '@/lib/store';
import type { AiMemory, AiMemoryScope } from '@/lib/types';
import { btnGhost, btnPrimary, cardCls, ConfirmDeleteModal, inputCls, labelCls, PageHeader } from '../ui';
import { CompactEmpty, FilterBar, IndicatorStrip, Pill, SectionBlock } from '../modules/shared';

const SCOPE_LABELS: Record<AiMemoryScope, string> = {
  conversa: 'Conversa', individual: 'Individual', subsistema: 'Subsistema',
  projeto: 'Projeto', prototipo: 'Protótipo', institucional: 'Institucional',
};

export function CaliMemoryPanel() {
  const { data, currentUser, addRecord, updateRecord, removeRecord, toast } = useHub();
  const actor = useMemo(() => caliActor(currentUser), [currentUser]);
  const [content, setContent] = useState('');
  const [scope, setScope] = useState<AiMemoryScope>('individual');
  const [scopeId, setScopeId] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'todas' | AiMemory['status']>('todas');
  const [scopeFilter, setScopeFilter] = useState<'todos' | AiMemoryScope>('todos');
  const [confirmDeleteMemory, setConfirmDeleteMemory] = useState<AiMemory | null>(null);

  // Espelho da policy de leitura da migration 0028: a própria, pendente
  // de qualquer escopo para quem aprova e coletiva aprovada do escopo.
  const visible = data.ai_memories.filter(
    (m) => memoryVisibleInPanel(data, actor, m));
  const countByStatus = (status: AiMemory['status']) =>
    visible.filter((m) => m.status === status).length;
  const filtered = visible.filter((m) =>
    (statusFilter === 'todas' || m.status === statusFilter)
    && (scopeFilter === 'todos' || m.scope === scopeFilter)
    && (!query.trim()
      || `${m.content} ${m.origin} ${SCOPE_LABELS[m.scope]} ${m.status}`
        .toLowerCase().includes(query.trim().toLowerCase())));

  async function propose() {
    const error = validateMemoryProposal(content, scope);
    if (error) { toast(error, 'erro'); return; }
    if (['subsistema', 'projeto', 'prototipo'].includes(scope) && !scopeId) {
      toast('Escolha o registro do escopo: o banco exige scope_id.', 'erro');
      return;
    }
    const ok = await addRecord('ai_memories', {
      scope, scope_id: scopeId || null, content: content.trim(),
      status: 'pendente', origin: 'manual',
      owner_id: currentUser?.id ?? null, proposed_by: currentUser?.id ?? null,
      valid_until: validUntil ? new Date(validUntil).toISOString() : null,
    });
    if (ok) {
      setContent('');
      toast('Memória sugerida, aguardando aprovação.');
    }
  }

  return (
    <div>
      <PageHeader title="Memória do CalangoGPT"
        description="Aprovação humana por escopo, nunca pela própria pessoa. Nada sensível; exclua as suas quando o banco permite (LGPD)." />
      <IndicatorStrip
        label="Memórias visíveis"
        items={[
          {
            label: 'Visíveis', value: visible.length,
            onClick: () => { setStatusFilter('todas'); setScopeFilter('todos'); },
          },
          {
            label: 'Pendentes', value: countByStatus('pendente'),
            tone: countByStatus('pendente') ? 'yellow' : 'neutral',
            onClick: () => setStatusFilter('pendente'),
          },
          {
            label: 'Aprovadas', value: countByStatus('aprovada'),
            hint: 'No contexto do provedor',
            tone: 'green',
            onClick: () => setStatusFilter('aprovada'),
          },
          {
            label: 'Rejeitadas', value: countByStatus('rejeitada'),
            hint: 'Fora das respostas',
            onClick: () => setStatusFilter('rejeitada'),
          },
          {
            label: 'Arquivadas', value: countByStatus('arquivada'),
            onClick: () => setStatusFilter('arquivada'),
          },
        ]}
      />
      <SectionBlock title="Sugerir memória">
        <div className="grid gap-3 md:grid-cols-3">
          <label className="block md:col-span-2">
            <span className={labelCls}>Conteúdo</span>
            <input value={content} className={inputCls}
              placeholder="Fato operacional útil (sem dado sensível)"
              onChange={(e) => setContent(e.target.value)} />
          </label>
          <label className="block">
            <span className={labelCls}>Escopo</span>
            <select value={scope} className={inputCls} aria-label="Escopo da memória"
              onChange={(e) => setScope(e.target.value as AiMemoryScope)}>
              {(Object.keys(SCOPE_LABELS) as AiMemoryScope[]).map((s) => (
                <option key={s} value={s}>{SCOPE_LABELS[s]}</option>
              ))}
            </select>
          </label>
          {scope === 'subsistema' && (
            <label className="block">
              <span className={labelCls}>Subsistema</span>
              <select value={scopeId} className={inputCls} aria-label="Subsistema da memória"
                onChange={(e) => setScopeId(e.target.value)}>
                <option value="">Escolher…</option>
                {data.subsystems
                  .filter((s) => currentUser?.subsystem_ids.includes(s.id))
                  .map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
          )}
          {scope === 'projeto' && (
            <label className="block">
              <span className={labelCls}>Projeto</span>
              <select value={scopeId} className={inputCls} aria-label="Projeto da memória"
                onChange={(e) => setScopeId(e.target.value)}>
                <option value="">Escolher…</option>
                {data.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          )}
          {scope === 'prototipo' && (
            <label className="block">
              <span className={labelCls}>Protótipo</span>
              <select value={scopeId} className={inputCls} aria-label="Protótipo da memória"
                onChange={(e) => setScopeId(e.target.value)}>
                <option value="">Escolher…</option>
                {data.prototypes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          )}
          <label className="block">
            <span className={labelCls}>Validade</span>
            <input type="date" value={validUntil} className={inputCls}
              onChange={(e) => setValidUntil(e.target.value)} />
          </label>
        </div>
        <button type="button" className={`${btnPrimary} mt-3`} onClick={() => void propose()}>
          Sugerir para aprovação
        </button>
        <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          Quem aprova: sempre outra pessoa com ai.approve_memories,
          nunca quem propôs. Institucional exige ainda Capitania ou
          Administrador. Memória aprovada entra nas respostas locais do
          servidor e no contexto do provedor.
        </p>
        {(scope === 'individual' || scope === 'conversa') && (
          <p className="mt-2 break-words rounded-lg border border-amber-500/70 bg-amber-50 dark:bg-amber-950 px-3 py-2 text-xs leading-relaxed">
            Atenção: memória {scope} nasce pendente e fica visível para
            quem aprova memórias até a decisão de outra pessoa. Você não
            aprova a própria. Depois de aprovada, ela volta a ser só sua
            e entra nas suas respostas.
          </p>
        )}
        {scope === 'subsistema' && (
          <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            Só subsistema do qual você faz parte, como exige o banco.
          </p>
        )}
      </SectionBlock>

      <SectionBlock title="Memórias visíveis" className="mt-4">
      <FilterBar
        query={query}
        onQuery={setQuery}
        placeholder="Buscar conteúdo, origem…"
        searchLabel="Buscar memórias"
        count={`${filtered.length} de ${visible.length}`}
      >
        <select value={statusFilter} className={`${inputCls} sm:w-56`}
          aria-label="Filtrar por status"
          onChange={(e) => setStatusFilter(e.target.value as 'todas' | AiMemory['status'])}>
          <option value="todas">Todos os status</option>
          <option value="pendente">Pendentes</option>
          <option value="aprovada">Aprovadas</option>
          <option value="rejeitada">Rejeitadas</option>
          <option value="arquivada">Arquivadas</option>
        </select>
        <select value={scopeFilter} className={`${inputCls} sm:w-56`}
          aria-label="Filtrar por escopo"
          onChange={(e) => setScopeFilter(e.target.value as 'todos' | AiMemoryScope)}>
          <option value="todos">Todos os escopos</option>
          {(Object.keys(SCOPE_LABELS) as AiMemoryScope[]).map((scope) => (
            <option key={scope} value={scope}>
              {SCOPE_LABELS[scope]} ({visible.filter((m) => m.scope === scope).length})
            </option>
          ))}
        </select>
      </FilterBar>
      {filtered.length === 0 ? (
        <CompactEmpty
          title={visible.length ? 'Nenhuma memória neste filtro' : 'Nenhuma memória visível'}
        />
      ) : (
      <div className="grid items-start gap-3 md:grid-cols-2">
        {filtered.map((m) => (
          <MemoryCard key={m.id} memory={m}
            canApprove={canApproveMemory(actor, m)}
            canArchive={canArchiveMemory(actor, m)}
            canDelete={canDeleteMemory(actor, m)}
            mine={m.owner_id === currentUser?.id}
            onStatus={(status) => void updateRecord('ai_memories', m.id, {
              status, approved_by: status === 'aprovada' ? currentUser?.id : undefined,
            })}
            onDelete={() => setConfirmDeleteMemory(m)} />
        ))}
      </div>
      )}
      </SectionBlock>
      <ConfirmDeleteModal
        open={confirmDeleteMemory !== null}
        title="Excluir memória?"
        body={confirmDeleteMemory ? (
          <p>
            Exclui a memória de escopo {SCOPE_LABELS[confirmDeleteMemory.scope]}:{' '}
            <strong>{confirmDeleteMemory.content}</strong>. Ela sai do
            contexto das respostas e não há desfazer. Conversas e
            rascunhos não apagam junto.
          </p>
        ) : null}
        onClose={() => setConfirmDeleteMemory(null)}
        onConfirm={async () => {
          if (!confirmDeleteMemory) return false;
          const ok = await removeRecord('ai_memories', confirmDeleteMemory.id);
          if (ok) toast('Memória excluída.');
          return ok;
        }}
      />
    </div>
  );
}

function MemoryCard({
  memory, canApprove, canArchive, canDelete, mine, onStatus, onDelete,
}: {
  memory: AiMemory;
  canApprove: boolean;
  canArchive: boolean;
  canDelete: boolean;
  mine: boolean;
  onStatus: (status: AiMemory['status']) => void;
  onDelete: () => void;
}) {
  return (
    <section className={`${cardCls} min-w-0 p-4`}>
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-neutral-600 dark:text-neutral-400">
        <Pill>{SCOPE_LABELS[memory.scope]}</Pill>
        <Pill tone={memory.status === 'aprovada' ? 'green'
          : memory.status === 'pendente' ? 'yellow' : 'neutral'}>
          {memory.status}
        </Pill>
        <span className="break-words">origem: {memory.origin}</span>
        {memory.valid_until && <span>válida até {fmtDate(memory.valid_until)}</span>}
      </div>
      <p className="mt-2 break-words text-sm leading-relaxed">{memory.content}</p>
      {mine && memory.status === 'pendente'
        && (memory.scope === 'individual' || memory.scope === 'conversa') && (
        <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          Aguardando aprovação de outra pessoa com ai.approve_memories.
          Quem propôs não aprova a própria memória.
        </p>
      )}
      {mine && memory.status === 'pendente'
        && memory.scope !== 'individual' && memory.scope !== 'conversa' && (
        <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          Aguardando aprovação de outra pessoa com ai.approve_memories.
          Quem propôs não aprova a própria memória.
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {memory.status === 'pendente' && canApprove && (
          <>
            <button type="button" className={btnPrimary} onClick={() => onStatus('aprovada')}>
              Aprovar
            </button>
            <button type="button" className={btnGhost} onClick={() => onStatus('rejeitada')}>
              Rejeitar
            </button>
          </>
        )}
        {canArchive && (
          <button type="button" className={btnGhost} onClick={() => onStatus('arquivada')}>
            Arquivar
          </button>
        )}
        {canDelete && (
          <button type="button" className={btnGhost} onClick={onDelete}>
            <Trash2 size={14} aria-hidden /> Excluir
          </button>
        )}
      </div>
    </section>
  );
}
