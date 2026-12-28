'use client';

// Painel Memória do CalangoGPT (OR7: separado de cali-panels.tsx).
// Aprovação humana de memória proposta; nada sensível.

import { Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { caliActor, canApproveMemory, canArchiveMemory, canDeleteMemory, canReopenMemory, memoryVisibleInPanel, validateMemoryProposal } from '@/lib/cali';
import { fmtDate } from '@/lib/format';
import { displayName } from '@/lib/members';
import { useHub } from '@/lib/store';
import type { AiMemory, AiMemoryScope } from '@/lib/types';
import { tabHeader } from '@/lib/nav';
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

  // Quem propôs/aprovou no card (G1): nome só do diretório que a
  // pessoa já pode ver, ou ela mesma. Sem diretório, papel genérico.
  const personLabel = (id: string | null | undefined): string | null => {
    if (!id) return null;
    if (id === currentUser?.id) return 'você';
    if (!actor.has('members.view_directory')) return 'outra pessoa';
    const member = data.members.find((m) => m.id === id);
    return member ? displayName(member) : 'pessoa fora do diretório';
  };

  async function propose() {
    const error = validateMemoryProposal(content, scope);
    if (error) { toast(error, 'erro'); return; }
    if (validUntil && new Date(`${validUntil}T23:59:59`).getTime() < Date.now()) {
      toast('Validade no passado: a memória nasceria vencida e fora das respostas. Escolha uma data futura ou deixe sem validade.', 'erro');
      return;
    }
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
      <PageHeader {...tabHeader('cali', 'memoria')} />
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
          },
          {
            label: 'Aprovadas', value: countByStatus('aprovada'),
            hint: 'No contexto do provedor',
            tone: 'green',
          },
          {
            label: 'Rejeitadas', value: countByStatus('rejeitada'),
            hint: 'Fora das respostas',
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
              min={new Date().toISOString().slice(0, 10)}
              onChange={(e) => setValidUntil(e.target.value)} />
          </label>
          {scope === 'conversa' && (
            <p className="break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400 md:col-span-3">
              Escopo conversa não se vincula a uma conversa específica
              hoje: o banco não aceita esse vínculo e a memória vale
              como individual depois de aprovada. Sem seletor fingido.
            </p>
          )}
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
            canReopen={canReopenMemory(actor, m)}
            canDelete={canDeleteMemory(actor, m)}
            mine={m.owner_id === currentUser?.id}
            proposerLabel={personLabel(m.proposed_by ?? m.owner_id)}
            approverLabel={personLabel(m.approved_by)}
            onStatus={async (status, reason) => {
              const patch: Record<string, unknown> = { status };
              if (status === 'aprovada') {
                patch.approved_by = currentUser?.id;
              }
              if (status === 'rejeitada') {
                patch.decision_reason = reason;
              }
              if (status === 'pendente') {
                patch.reopen_reason = reason;
                patch.approved_by = null;
              }
              const ok = await updateRecord('ai_memories', m.id, patch);
              if (ok) {
                toast(status === 'pendente'
                  ? 'Memória reaberta, aguardando nova aprovação de outra pessoa.'
                  : 'Memória atualizada.');
              }
              return Boolean(ok);
            }}
            onEdit={async (nextContent, nextValidUntil) => {
              const error = validateMemoryProposal(nextContent, m.scope);
              if (error) { toast(error, 'erro'); return false; }
              if (nextValidUntil
                && new Date(`${nextValidUntil}T23:59:59`).getTime() < Date.now()) {
                toast('Validade no passado: escolha uma data futura ou deixe sem validade.', 'erro');
                return false;
              }
              const ok = await updateRecord('ai_memories', m.id, {
                content: nextContent.trim(),
                valid_until: nextValidUntil
                  ? new Date(nextValidUntil).toISOString() : null,
              });
              if (ok) toast('Memória atualizada.');
              return ok;
            }}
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
  memory, canApprove, canArchive, canReopen, canDelete, mine,
  proposerLabel, approverLabel, onStatus, onEdit, onDelete,
}: {
  memory: AiMemory;
  canApprove: boolean;
  canArchive: boolean;
  canReopen: boolean;
  canDelete: boolean;
  mine: boolean;
  proposerLabel: string | null;
  approverLabel: string | null;
  onStatus: (
    status: AiMemory['status'], reason?: string,
  ) => Promise<boolean>;
  onEdit: (content: string, validUntil: string) => Promise<boolean>;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [editContent, setEditContent] = useState(memory.content);
  const [editValidUntil, setEditValidUntil] = useState(
    memory.valid_until ? memory.valid_until.slice(0, 10) : '');
  const [savingEdit, setSavingEdit] = useState(false);
  const [reason, setReason] = useState('');
  const [deciding, setDeciding] = useState(false);
  async function decide(status: AiMemory['status'], withReason = false) {
    if (withReason && !reason.trim()) return;
    setDeciding(true);
    try {
      if (await onStatus(status, withReason ? reason.trim() : undefined)) {
        setReason('');
      }
    } finally {
      setDeciding(false);
    }
  }
  // Editar a própria pendente, rejeitada ou arquivada (0067):
  // aprovada não se edita no banco. Editar não reabre sozinho: a
  // reabertura é o botão com motivo, para nova aprovação.
  const canEdit = mine && memory.status !== 'aprovada';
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
      <p className="mt-1 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
        {proposerLabel ? `Proposta por ${proposerLabel}` : 'Proponente não registrado'}
        {` em ${fmtDate(memory.created_at)}`}
        {memory.status === 'aprovada' && approverLabel
          ? ` · aprovada por ${approverLabel}` : ''}
        {memory.decided_at
          ? ` · decidida em ${fmtDate(memory.decided_at)}` : ''}
        {memory.reopened_at
          ? ` · reaberta em ${fmtDate(memory.reopened_at)}` : ''}
        {memory.updated_at && memory.updated_at !== memory.created_at
          ? ` · atualizada em ${fmtDate(memory.updated_at)}` : ''}
        .
      </p>
      {editing ? (
        <div className="mt-2 space-y-2">
          <label className="block">
            <span className={labelCls}>Conteúdo</span>
            <input value={editContent} className={inputCls}
              aria-label="Conteúdo da memória"
              onChange={(e) => setEditContent(e.target.value)} />
          </label>
          <label className="block">
            <span className={labelCls}>Validade</span>
            <input type="date" value={editValidUntil} className={inputCls}
              min={new Date().toISOString().slice(0, 10)}
              aria-label="Validade da memória"
              onChange={(e) => setEditValidUntil(e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={btnPrimary}
              disabled={savingEdit}
              onClick={async () => {
                if (savingEdit) return;
                setSavingEdit(true);
                try {
                  if (await onEdit(editContent, editValidUntil)) {
                    setEditing(false);
                  }
                } finally {
                  setSavingEdit(false);
                }
              }}>
              {savingEdit ? 'Salvando…' : 'Salvar edição'}
            </button>
            <button type="button" className={btnGhost}
              onClick={() => {
                setEditContent(memory.content);
                setEditValidUntil(
                  memory.valid_until ? memory.valid_until.slice(0, 10) : '');
                setEditing(false);
              }}>
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-2 break-words text-sm leading-relaxed">{memory.content}</p>
      )}
      {mine && memory.status === 'pendente' && (
        <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          Aguardando aprovação de outra pessoa com ai.approve_memories.
          Quem propôs não aprova a própria memória.
        </p>
      )}
      {memory.status === 'rejeitada' && (
        <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          {memory.decision_reason
            ? `Motivo da rejeição: ${memory.decision_reason}`
            : 'Rejeitada antes do registro de motivo.'}
          {canReopen
            ? ' Você pode reabrir com motivo: ela volta a pendente e '
              + 'precisa de nova aprovação de outra pessoa.'
            : ''}
        </p>
      )}
      {memory.status === 'arquivada' && (
        <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          Arquivada fora das respostas.
          {canReopen
            ? ' Você pode desarquivar com motivo: ela volta a '
              + 'pendente e precisa de nova aprovação de outra pessoa.'
            : ''}
        </p>
      )}
      {memory.reopen_reason && memory.status === 'pendente' && (
        <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          Motivo da reabertura: {memory.reopen_reason}
        </p>
      )}
      {((memory.status === 'pendente' && canApprove) || canReopen) && (
        <label className="mt-2 block">
          <span className={labelCls}>
            {canReopen
              ? 'Motivo para desarquivar ou reabrir (obrigatório)'
              : 'Motivo da rejeição (obrigatório para rejeitar)'}
          </span>
          <input value={reason} className={inputCls} maxLength={500}
            placeholder="Sem dado sensível"
            onChange={(e) => setReason(e.target.value)} />
        </label>
      )}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {canEdit && !editing && (
          <button type="button" className={btnGhost}
            onClick={() => setEditing(true)}>
            Editar
          </button>
        )}
        {memory.status === 'pendente' && canApprove && (
          <>
            <button type="button" className={btnPrimary} disabled={deciding}
              onClick={() => void decide('aprovada')}>
              Aprovar
            </button>
            <button type="button" className={btnGhost}
              disabled={deciding || !reason.trim()}
              title={reason.trim() ? undefined : 'Informe o motivo da rejeição'}
              onClick={() => void decide('rejeitada', true)}>
              Rejeitar com motivo
            </button>
          </>
        )}
        {canReopen && (
          <button type="button" className={btnPrimary}
            disabled={deciding || !reason.trim()}
            title={reason.trim() ? undefined : 'Informe o motivo'}
            onClick={() => void decide('pendente', true)}>
            {memory.status === 'arquivada'
              ? 'Desarquivar com motivo' : 'Reabrir com motivo'}
          </button>
        )}
        {canArchive && (
          <button type="button" className={btnGhost} disabled={deciding}
            onClick={() => void decide('arquivada')}>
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
