'use client';

// Abas do CalangoGPT além da conversa: Memória (aprovação humana), Rascunhos e
// briefings, Base indexada (RAG) e Control Center (administração
// autorizada, sem ler conversa privada alheia).

import { Download, RefreshCw, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DRAFT_KINDS, KNOWLEDGE_SOURCE_PERMISSION, PENDING_SOURCES, READ_TOOLS,
  SPECIALTIES, WRITE_TOOLS, buildKnowledgeIndex, caliActor,
  canApproveMemory, canArchiveMemory, canDeleteMemory, cosineSimilarity,
  generateBriefing, generateDraft, isChunkSourceIndexable,
  knowledgeSourceStates, memoryVisibleInPanel, planKnowledgeReindex,
  searchChunks, summarizeUsageCost, validateMemoryProposal,
  type BriefingScope, type DraftKind, type KnowledgeIndexStateKind,
} from '@/lib/cali';
import {
  reindexNote, runKnowledgeReindex,
} from '@/lib/escritas-seguras';
import { fmtDate } from '@/lib/format';
import { canHierarquia as can } from '@/lib/hierarquia';
import { useHub } from '@/lib/store';
import type { AiMemory, AiMemoryScope } from '@/lib/types';
import {
  btnGhost, btnPrimary, cardCls, ConfirmDeleteModal, inputCls, labelCls,
  PageHeader,
} from '../ui';
import {
  CompactEmpty, FilterBar, IndicatorStrip, Pill, SectionBlock,
} from '../modules/shared';
import { CaliMarkdown } from './markdown';
import {
  CaliLimitsStrip, CaliModeBadge, useCaliStatus,
} from './cali-shared';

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
          <p className="mt-2 break-words rounded-lg border border-calango/50 bg-calango/10 px-3 py-2 text-xs leading-relaxed">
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

export function CaliDraftsPanel() {
  const { data, currentUser, addRecord, updateRecord, removeRecord, toast } = useHub();
  const actor = useMemo(() => caliActor(currentUser), [currentUser]);
  const [kind, setKind] = useState<DraftKind>('relatorio_semanal');
  const [briefingScope, setBriefingScope] = useState<BriefingScope>('diario');
  const [briefingSubsystemId, setBriefingSubsystemId] = useState('');
  const [briefingProjectId, setBriefingProjectId] = useState('');
  const [preview, setPreview] = useState<{
    title: string; content: string; kind: string;
  } | null>(null);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'todos' | 'rascunho' | 'em_revisao' | 'descartado'>('todos');
  const [confirmDiscardDraft, setConfirmDiscardDraft] = useState<
    (typeof data.ai_drafts)[number] | null>(null);

  const mine = data.ai_drafts.filter((d) => d.owner_id === currentUser?.id);
  const countByStatus = (status: string) =>
    mine.filter((d) => d.status === status).length;
  const filtered = mine.filter((d) =>
    (statusFilter === 'todos' || d.status === statusFilter)
    && (!query.trim()
      || `${d.title} ${d.kind} ${d.content}`
        .toLowerCase().includes(query.trim().toLowerCase())));

  function download(title: string, content: string) {
    const url = URL.createObjectURL(new Blob([content], { type: 'text/markdown' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/gi, '-')}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div>
      <PageHeader title="Rascunhos"
        description="Só registros que você pode abrir. Revisão humana, nunca oficial." />
      <IndicatorStrip
        label="Seus rascunhos"
        items={[
          {
            label: 'Salvos', value: mine.length,
            onClick: () => setStatusFilter('todos'),
          },
          {
            label: 'Rascunhos', value: countByStatus('rascunho'),
            hint: 'Ainda não em revisão',
            tone: countByStatus('rascunho') ? 'yellow' : 'neutral',
            onClick: () => setStatusFilter('rascunho'),
          },
          {
            label: 'Em revisão', value: countByStatus('em_revisao'),
            onClick: () => setStatusFilter('em_revisao'),
          },
        ]}
      />
      <SectionBlock title="Gerar rascunho ou briefing">
        <div className="grid gap-3 md:grid-cols-3">
          <label className="block">
            <span className={labelCls}>Tipo de rascunho</span>
            <select value={kind} className={inputCls} aria-label="Tipo de rascunho"
              onChange={(e) => setKind(e.target.value as DraftKind)}>
              {DRAFT_KINDS.map((d) => <option key={d.slug} value={d.slug}>{d.label}</option>)}
            </select>
          </label>
          <div className="flex items-end">
            <button type="button" className={btnPrimary}
              onClick={() => setPreview({
                ...generateDraft(kind, data, actor), kind,
              })}>
              Gerar rascunho
            </button>
          </div>
          <label className="block">
            <span className={labelCls}>Briefing sob demanda</span>
            <div className="flex gap-1.5">
              <select value={briefingScope} className={inputCls} aria-label="Escopo do briefing"
                onChange={(e) => setBriefingScope(e.target.value as BriefingScope)}>
                <option value="diario">Diário</option>
                <option value="semanal">Semanal</option>
                <option value="subsistema">Subsistema</option>
                <option value="projeto">Projeto</option>
                <option value="temporada">Temporada</option>
                <option value="competicao">Competição</option>
              </select>
              <button type="button" className={btnGhost}
                onClick={() => setPreview({
                  ...generateBriefing(briefingScope, data, actor,
                    briefingScope === 'subsistema' && briefingSubsystemId
                      ? [{ kind: 'subsistema', id: briefingSubsystemId, label: '' }]
                      : briefingScope === 'projeto' && briefingProjectId
                        ? [{ kind: 'projeto', id: briefingProjectId, label: '' }]
                        : []),
                  kind: `briefing_${briefingScope}`,
                })}>
                Gerar
              </button>
            </div>
          </label>
        </div>
        {briefingScope === 'subsistema' && (
          <label className="mt-3 block max-w-md">
            <span className={labelCls}>Subsistema do briefing</span>
            {can(currentUser, 'subsystems.view') ? (
              <select value={briefingSubsystemId} className={inputCls}
                aria-label="Subsistema do briefing"
                onChange={(e) => setBriefingSubsystemId(e.target.value)}>
                <option value="">Escolher o subsistema…</option>
                {data.subsystems.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            ) : (
              <span className="block break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                Sem subsystems.view: o briefing sai com a declaração da
                falta, sem dado de subsistema.
              </span>
            )}
          </label>
        )}
        {briefingScope === 'projeto' && (
          <label className="mt-3 block max-w-md">
            <span className={labelCls}>Projeto do briefing</span>
            {can(currentUser, 'projects.view') ? (
              <select value={briefingProjectId} className={inputCls}
                aria-label="Projeto do briefing"
                onChange={(e) => setBriefingProjectId(e.target.value)}>
                <option value="">Escolher o projeto…</option>
                {data.projects.map((x) => (
                  <option key={x.id} value={x.id}>{x.name}</option>
                ))}
              </select>
            ) : (
              <span className="block break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                Sem projects.view: o briefing sai com a declaração da
                falta, sem dado de projeto.
              </span>
            )}
          </label>
        )}
        <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          Diário é o seu dia; semanal é a equipe nos próximos 7 dias.
          Seção sem a sua permissão sai só com a declaração da falta.
          Exportação em Markdown. PDF, DOCX e CSV ainda não.
        </p>
        {preview && (
          <div className="mt-4 min-w-0 rounded-xl border border-calango/50 p-4">
            <h3 className="mb-2 font-title text-xl leading-tight ">
              Prévia: {preview.title}
            </h3>
            <div className="mb-2 flex flex-wrap gap-2">
              <button type="button" className={btnPrimary}
                onClick={async () => {
                  const ok = await addRecord('ai_drafts', {
                    owner_id: currentUser?.id ?? null, kind: preview.kind,
                    title: preview.title, content: preview.content,
                    status: 'rascunho',
                  });
                  if (ok) toast('Rascunho salvo para revisão.');
                }}>
                Salvar rascunho
              </button>
              <button type="button" className={btnGhost}
                onClick={() => download(preview.title, preview.content)}>
                <Download size={15} aria-hidden /> Exportar (.md)
              </button>
            </div>
            <CaliMarkdown text={preview.content} />
          </div>
        )}
      </SectionBlock>

      <SectionBlock title="Meus rascunhos salvos" className="mt-4">
      <FilterBar
        query={query}
        onQuery={setQuery}
        placeholder="Buscar título ou conteúdo…"
        searchLabel="Buscar rascunhos"
        count={`${filtered.length} de ${mine.length}`}
      >
        <select value={statusFilter} className={`${inputCls} sm:w-56`}
          aria-label="Filtrar por status"
          onChange={(e) => setStatusFilter(
            e.target.value as 'todos' | 'rascunho' | 'em_revisao' | 'descartado')}>
          <option value="todos">Todos os status</option>
          <option value="rascunho">Rascunhos</option>
          <option value="em_revisao">Em revisão</option>
          <option value="descartado">Descartados</option>
        </select>
      </FilterBar>
      {filtered.length === 0 ? (
        <CompactEmpty
          title={mine.length ? 'Nenhum rascunho neste filtro' : 'Nenhum rascunho salvo'}
        />
      ) : (
      <div className="space-y-3">
        {filtered.map((d) => (
          <section key={d.id} className={`${cardCls} min-w-0 p-4`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h3 className="min-w-0 flex-1 basis-56 break-words font-bold leading-snug">{d.title}</h3>
              <span className="flex flex-wrap items-center gap-1.5 text-xs uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
                <Pill tone={d.status === 'em_revisao' ? 'yellow' : 'neutral'}>{d.status}</Pill>
                <span className="break-words">{d.kind} · {fmtDate(d.created_at)}</span>
              </span>
            </div>
            <div className="mt-2 max-h-64 overflow-y-auto">
              <CaliMarkdown text={d.content} />
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <button type="button" className={btnGhost}
                onClick={() => download(d.title, d.content)}>
                <Download size={14} aria-hidden /> Markdown
              </button>
              {d.status === 'rascunho' && (
                <button type="button" className={btnGhost}
                  onClick={() => void updateRecord('ai_drafts', d.id, { status: 'em_revisao' })}>
                  Marcar em revisão
                </button>
              )}
              <button type="button" className={btnGhost}
                onClick={() => setConfirmDiscardDraft(d)}>
                <Trash2 size={14} aria-hidden /> Descartar
              </button>
            </div>
          </section>
        ))}
      </div>
      )}
      </SectionBlock>
      <ConfirmDeleteModal
        open={confirmDiscardDraft !== null}
        title="Descartar rascunho?"
        body={confirmDiscardDraft ? (
          <p>
            Descarta o rascunho <strong>{confirmDiscardDraft.title}</strong>{' '}
            com todo o conteúdo salvo nele. Nada foi publicado a partir
            dele e não há desfazer.
          </p>
        ) : null}
        confirmLabel="Descartar rascunho"
        onClose={() => setConfirmDiscardDraft(null)}
        onConfirm={async () => {
          if (!confirmDiscardDraft) return false;
          const ok = await removeRecord('ai_drafts', confirmDiscardDraft.id);
          if (ok) toast('Rascunho descartado.');
          return ok;
        }}
      />
    </div>
  );
}

export function CaliKnowledgePanel() {
  const { data, currentUser, addRecord, removeRecord, toast, refreshCollections } = useHub();
  const { status } = useCaliStatus();
  const actor = useMemo(() => caliActor(currentUser), [currentUser]);
  const [query, setQuery] = useState('');
  const [semantic, setSemantic] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState('');
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const autoSyncDone = useRef(false);
  const chunks = useMemo(() => buildKnowledgeIndex(data, actor), [data, actor]);
  const allHits = useMemo(
    () => (query ? searchChunks(chunks, actor, query, 8) : []),
    [chunks, actor, query]);
  const hits = sourceFilter
    ? allHits.filter((hit) => hit.chunk.source_type === sourceFilter)
    : allHits;
  const sourceTypes = [...new Set(chunks.map((chunk) => chunk.source_type))].sort();
  const distinctSources = new Set(
    chunks.map((chunk) => `${chunk.source_type}:${chunk.source_id}`)).size;
  const SOURCE_LABELS: Record<string, string> = {
    artigo: 'Artigos', documento: 'Documentos', comunicado: 'Comunicados',
  };

  const sourceStates = useMemo(
    () => knowledgeSourceStates(data, actor), [data, actor]);
  const stateCount = (state: KnowledgeIndexStateKind) =>
    sourceStates.filter((x) => x.state === state).length;
  const plan = useMemo(
    () => planKnowledgeReindex(chunks, data.ai_knowledge_chunks, actor),
    [chunks, data.ai_knowledge_chunks, actor]);
  const canManageKnowledge = can(currentUser, 'ai.manage_knowledge');

  // Reindexação por diferença: cria só o que falta, apaga só órfão/
  // desatualizado visível para quem gerencia, preserva trecho de fonte
  // cuja permissão o ator não tem (nunca apaga no escuro). Ordem
  // segura: insere e confirma todos os novos ANTES de apagar qualquer
  // antigo; falha no meio mantém o retrato anterior utilizável e
  // declara parcial (runKnowledgeReindex). A automática ao abrir a
  // aba segue a mesma ordem e não degrada a base se falhar.
  async function reindex(origin: 'manual' | 'automatica') {
    if (!canManageKnowledge) {
      toast('Sem ai.manage_knowledge: retrato não gravado.', 'erro');
      return;
    }
    if (syncing) return;
    if (!plan.toCreate.length && !plan.toDeleteIds.length) {
      setSyncNote(`Retrato sincronizado: ${plan.unchanged} trechos conferidos`
        + `${plan.preserved ? `, ${plan.preserved} preservados sem sua permissão` : ''}.`);
      return;
    }
    setSyncing(true);
    try {
      const outcome = await runKnowledgeReindex({
        toCreate: plan.toCreate,
        toDeleteIds: plan.toDeleteIds,
        insert: (chunk) => addRecord('ai_knowledge_chunks', {
          source_type: chunk.source_type, source_id: chunk.source_id,
          title: chunk.title, section: chunk.section, version: chunk.version,
          content: chunk.content,
          required_permission: chunk.required_permission,
          subsystem_id: chunk.subsystem_id,
        }),
        remove: (id) => removeRecord('ai_knowledge_chunks', id),
      });
      const note = reindexNote(origin, outcome, plan.unchanged, plan.preserved);
      setSyncNote(note);
      toast(note, outcome.partial ? 'erro' : 'ok');
      void refreshCollections(['ai_knowledge_chunks', 'ai_audit_logs']);
    } finally {
      setSyncing(false);
    }
  }

  // Automática ao abrir a base (quem gerencia): publicar/despublicar já
  // muda a busca derivada na hora e a migration 0024 apaga o trecho no
  // banco; aqui o retrato converge sem clique. Uma vez por abertura.
  useEffect(() => {
    if (autoSyncDone.current || !canManageKnowledge) return;
    if (!plan.toCreate.length && !plan.toDeleteIds.length) return;
    autoSyncDone.current = true;
    void reindex('automatica');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManageKnowledge, plan.toCreate.length, plan.toDeleteIds.length]);

  async function semanticSearch() {
    if (!status?.embeddingsConfigured) {
      setSemantic('Busca semântica indisponível: sem embeddings no servidor. '
        + 'A busca textual segue valendo.');
      return;
    }
    // Fronteira de confiança: o cliente envia só a consulta + ids dos
    // trechos GRAVADOS; o servidor carrega o texto de ai_knowledge_chunks
    // com a RLS de quem busca. Trecho derivado não gravado não é embeddado.
    // Defesa em profundidade: id de trecho cuja fonte despublicou/saiu
    // de Aprovado nem é enviado (o servidor revalida de novo).
    const sourceOf = (c: (typeof data.ai_knowledge_chunks)[number]) => {
      if (c.source_type === 'artigo') {
        return data.knowledge_articles.find((a) => a.id === c.source_id);
      }
      if (c.source_type === 'documento') {
        return data.documents.find((d) => d.id === c.source_id);
      }
      if (c.source_type === 'comunicado') {
        return data.announcements.find((a) => a.id === c.source_id);
      }
      return undefined;
    };
    const eligible = data.ai_knowledge_chunks.filter((c) =>
      c.required_permission === KNOWLEDGE_SOURCE_PERMISSION[c.source_type]
      && isChunkSourceIndexable(c.source_type, sourceOf(c)));
    const excludedStale = data.ai_knowledge_chunks.length - eligible.length;
    const persisted = eligible.slice(0, 40);
    if (!persisted.length) {
      setSemantic('Busca semântica precisa do retrato gravado: reindexe a '
        + 'base (ai.manage_knowledge). A busca textual segue valendo.');
      return;
    }
    try {
      const res = await fetch('/api/cali/embeddings', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          query, chunkIds: persisted.map((c) => c.id),
        }),
      });
      const json = await res.json() as {
        queryEmbedding?: number[];
        embeddings?: { chunkId: string; embedding: number[] }[];
        missingChunkIds?: string[];
        error?: string;
      };
      if (!res.ok || !json.queryEmbedding || !json.embeddings) {
        throw new Error(json.error ?? 'embeddings falharam');
      }
      const byId = new Map(persisted.map((c) => [c.id, c]));
      const ranked = json.embeddings
        .filter((e) => byId.has(e.chunkId))
        .map((e) => ({
          chunk: byId.get(e.chunkId)!,
          score: cosineSimilarity(json.queryEmbedding!, e.embedding),
        }))
        .sort((a, b) => b.score - a.score).slice(0, 5);
      setSemantic(ranked.map((r) =>
        `- ${r.chunk.title} (${r.chunk.section ?? ''}): similaridade ${r.score.toFixed(3)}`).join('\n')
        + (json.missingChunkIds?.length
          ? `\n(${json.missingChunkIds.length} trechos sem acesso não embeddados.)`
          : '')
        + (excludedStale > 0
          ? `\n(${excludedStale} trechos órfãos não enviados.)`
          : ''));
    } catch (err) {
      setSemantic(`Busca semântica falhou: ${err instanceof Error ? err.message : 'erro'}`);
    }
  }

  return (
    <div>
      <PageHeader title="Base indexada (RAG)"
        description="Só fontes publicadas que você pode abrir. Permissão verificada antes da busca." />
      <IndicatorStrip
        label="Base indexada"
        items={[
          {
            label: 'Trechos', value: chunks.length,
          },
          {
            label: 'Retrato gravado', value: data.ai_knowledge_chunks.length,
            hint: 'Para busca semântica',
          },
          {
            label: 'Fontes', value: distinctSources,
          },
          {
            label: 'Embeddings',
            value: !status ? 'Verificando…' : status.embeddingsConfigured ? 'Ativos' : 'Sem provedor',
            hint: status?.embeddingsConfigured
              ? 'Busca semântica disponível'
              : 'Só busca textual',
            tone: status?.embeddingsConfigured ? 'green' : 'yellow',
          },
        ]}
      />
      {sourceTypes.length > 0 && (
        <IndicatorStrip
          label="Por tipo de fonte"
          items={sourceTypes.map((sourceType) => ({
            label: SOURCE_LABELS[sourceType] ?? sourceType,
            value: chunks.filter((chunk) => chunk.source_type === sourceType).length,
            hint: sourceFilter === sourceType ? 'Filtro ativo' : undefined,
            onClick: () => setSourceFilter(
              sourceFilter === sourceType ? '' : sourceType),
          }))}
        />
      )}
      <SectionBlock title="Estado da indexação por fonte" className="mb-4">
        <p className="break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          Indexadas {stateCount('indexado')} · Desatualizadas {stateCount('desatualizado')}
          {' · '}Aguardando gravação {stateCount('nao_gravado')} · Órfãs {stateCount('orfao')}
          {canManageKnowledge
            ? '. Reindexação automática ao abrir, se houver diferença.'
            : '. Reindexar exige ai.manage_knowledge.'}
        </p>
        {sourceStates.length === 0 ? (
          <CompactEmpty title="Nenhuma fonte publicada visível" />
        ) : (
          <ul className="mt-3 space-y-2">
            {sourceStates.map((st) => (
              <li key={`${st.sourceType}:${st.sourceId}:${st.title}`}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-neutral-200 px-3 py-2 text-sm dark:border-carbon-700">
                <Pill tone={st.state === 'indexado' ? 'green'
                  : st.state === 'orfao' ? 'red' : 'yellow'}>
                  {st.state === 'indexado' ? 'Indexado'
                    : st.state === 'desatualizado' ? 'Desatualizado'
                      : st.state === 'nao_gravado' ? 'Aguardando gravação'
                        : 'Órfão (não recuperado)'}
                </Pill>
                <span className="min-w-0 flex-1 basis-48 break-words font-medium leading-snug">
                  {st.title}
                </span>
                <span className="break-words text-xs text-neutral-600 dark:text-neutral-400">
                  {SOURCE_LABELS[st.sourceType] ?? st.sourceType} ·{' '}
                  {st.derivedChunks} derivados · {st.persistedChunks} gravados
                  {st.lastIndexedAt
                    ? ` · retrato de ${fmtDate(st.lastIndexedAt)}`
                    : ' · sem retrato'}
                </span>
                <Link href={st.href}
                  className="shrink-0 text-xs font-semibold text-yellow-800 underline dark:text-calango">
                  Abrir fonte
                </Link>
              </li>
            ))}
          </ul>
        )}
      </SectionBlock>
      <SectionBlock
        title="Buscar na base"
        action={(
          <>
            <CaliModeBadge status={status} />
            {canManageKnowledge && (
              <button type="button" className={btnGhost} disabled={syncing}
                onClick={() => void reindex('manual')}>
                <RefreshCw size={15} aria-hidden />
                {syncing ? 'Reindexando…' : 'Reindexar'}
              </button>
            )}
          </>
        )}
      >
        <p className="break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          Publicar ou despublicar muda a busca na hora. PDF e planilha só
          entram com extração de texto cadastrada (pendente).
        </p>
        <details className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
          <summary className="cursor-pointer">Detalhes técnicos</summary>
          <p className="mt-1 break-words leading-relaxed">
            Despublicar ou excluir a fonte apaga o trecho gravado no banco
            (migration 0024). O retrato para embeddings converge na
            reindexação automática ao abrir esta aba, para quem gerencia a
            base, ou no botão Reindexar. Texto, Markdown, atas e
            regulamentos entram como artigo ou documento cadastrado.
          </p>
        </details>
        {syncNote && (
          <p className="mt-2 break-words rounded-lg border border-calango/40 bg-calango/10 px-3 py-2 text-xs leading-relaxed">
            {syncNote}
          </p>
        )}
        <div className="mt-3">
        <FilterBar
          query={query}
          onQuery={setQuery}
          placeholder="Buscar na base indexada…"
          searchLabel="Buscar na base indexada"
          count={query ? `Trechos autorizados: ${hits.length}` : undefined}
          action={(
            <button type="button" className={btnGhost} disabled={!query}
              onClick={() => void semanticSearch()}>
              Busca semântica
            </button>
          )}
        >
          <select value={sourceFilter} className={`${inputCls} sm:w-56`}
            aria-label="Filtrar por tipo de fonte"
            onChange={(e) => setSourceFilter(e.target.value)}>
            <option value="">Todos os tipos de fonte</option>
            {sourceTypes.map((sourceType) => (
              <option key={sourceType} value={sourceType}>
                {SOURCE_LABELS[sourceType] ?? sourceType}
              </option>
            ))}
          </select>
        </FilterBar>
        </div>
        {semantic && (
          <pre className="mb-3 whitespace-pre-wrap break-words rounded-lg bg-neutral-100 p-3 text-sm dark:bg-carbon-800">{semantic}</pre>
        )}
        {!query ? (
          <CompactEmpty
            title={chunks.length ? 'Busque um termo' : 'Nenhum trecho autorizado ainda'}
          />
        ) : hits.length === 0 ? (
          <CompactEmpty
            title={`Nenhum trecho autorizado para “${query}”`}
          />
        ) : (
        <div className="space-y-3">
          {hits.map((hit) => (
            <article key={hit.chunk.id} className="min-w-0 rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
              <p className="break-words text-sm font-bold leading-snug">
                {hit.chunk.title}
                {hit.chunk.version ? ` · ${hit.chunk.version}` : ''}
                {hit.chunk.section ? ` · ${hit.chunk.section}` : ''}
              </p>
              <p className="mt-1 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
                {hit.chunk.content.slice(0, 500)}
              </p>
            </article>
          ))}
        </div>
        )}
      </SectionBlock>
    </div>
  );
}

// --- Control Center: filtros e agregados de uso (item 6) ------------------
// Só AGREGADOS de ai_usage_records/ai_audit_logs (que a RLS já limita a
// ai.view_usage): nenhuma conversa alheia é lida aqui. Custo segue a regra
// da casa — real × estimado × desconhecido × local, nunca zero silencioso.

type UsagePeriod = '7d' | '30d' | '90d' | 'tudo' | 'personalizado';

interface UsageFilters {
  period: UsagePeriod;
  from: string; // yyyy-mm-dd (personalizado)
  to: string;
  model: string; // '' = todos; 'local' = modo local sem modelo
  userId: string; // '' = todos; 'sem-usuario' = actor_id nulo
}

function usageModelKey(record: { mode: string; provider?: string | null; model?: string | null }): string {
  if (record.mode === 'local') return 'local';
  return `${record.provider ?? 'provedor?'} / ${record.model ?? 'modelo não registrado'}`;
}

function inPeriod(createdAt: string, filters: UsageFilters, now: number): boolean {
  const at = new Date(createdAt).getTime();
  if (!Number.isFinite(at)) return false;
  switch (filters.period) {
    case 'tudo': return true;
    case '7d': return at >= now - 7 * 86400000;
    case '30d': return at >= now - 30 * 86400000;
    case '90d': return at >= now - 90 * 86400000;
    case 'personalizado': {
      const from = filters.from ? new Date(`${filters.from}T00:00:00`).getTime() : -Infinity;
      const to = filters.to ? new Date(`${filters.to}T23:59:59`).getTime() : Infinity;
      return at >= from && at <= to;
    }
  }
}

export function CaliControlPanel() {
  const { data, currentUser, addRecord, updateRecord, toast } = useHub();
  const { status } = useCaliStatus();
  const [testResult, setTestResult] = useState<string | null>(null);
  const settings = data.ai_settings[0];
  const [externalEnabled, setExternalEnabled] = useState(
    Boolean(settings?.external_search_enabled));
  const [dailyLimit, setDailyLimit] = useState(
    settings?.daily_message_limit ?? 200);
  const [retention, setRetention] = useState(settings?.retention_days ?? 365);
  const [budget, setBudget] = useState(
    settings?.monthly_budget_usd != null ? String(settings.monthly_budget_usd) : '');

  const canViewUsage = can(currentUser, 'ai.view_usage');
  const canManageSettings = can(currentUser, 'ai.manage_settings');
  const [filters, setFilters] = useState<UsageFilters>({
    period: '30d', from: '', to: '', model: '', userId: '',
  });
  const now = Date.now();

  const usage = data.ai_usage_records;
  const modelOptions = useMemo(
    () => [...new Set(usage.map(usageModelKey))].sort(),
    [usage],
  );
  const userOptions = useMemo(() => {
    const ids = [...new Set(usage.map((u) => u.actor_id ?? 'sem-usuario'))];
    return ids.map((id) => ({
      id,
      label: id === 'sem-usuario'
        ? 'Sem usuário registrado'
        : data.members.find((m) => m.id === id)?.full_name ?? 'Usuário removido',
    })).sort((a, b) => a.label.localeCompare(b.label));
  }, [usage, data.members]);

  const filtered = usage.filter((u) =>
    inPeriod(u.created_at, filters, now)
    && (!filters.model || usageModelKey(u) === filters.model)
    && (!filters.userId || (u.actor_id ?? 'sem-usuario') === filters.userId));
  const localCount = filtered.filter((u) => u.mode === 'local').length;
  const providerCount = filtered.filter((u) => u.mode === 'provedor').length;
  // Origem dos tokens/custo, separada e rotulada (0018): real informado
  // pelo provedor, estimado, desconhecido (nunca zero) e local (zero
  // declarado, sem provedor). Registro antigo sem usage_source cai na
  // leitura honesta pelo modo/custo presente.
  const sourceOf = (u: (typeof filtered)[number]) =>
    u.usage_source ?? (u.mode === 'local' ? 'local'
      : u.estimated_cost_usd != null ? 'estimado' : 'desconhecido');
  const bySource = {
    real: filtered.filter((u) => sourceOf(u) === 'real'),
    estimado: filtered.filter((u) => sourceOf(u) === 'estimado'),
    desconhecido: filtered.filter((u) => sourceOf(u) === 'desconhecido'),
    local: filtered.filter((u) => sourceOf(u) === 'local'),
  };
  const tokensOf = (records: typeof filtered) => ({
    input: records.reduce((sum, u) => sum + (u.input_tokens ?? 0), 0),
    output: records.reduce((sum, u) => sum + (u.output_tokens ?? 0), 0),
    // Tokens nulos em uso de provedor = não informados, não zero medido.
    missing: records.filter(
      (u) => u.mode === 'provedor' && (u.input_tokens == null || u.output_tokens == null),
    ).length,
  });
  // Custo desconhecido (provedor sem preço/tokens) nunca soma como US$ 0.
  const costSummary = summarizeUsageCost(filtered);
  const breakdown = (keyOf: (u: (typeof filtered)[number]) => string) => {
    const groups = new Map<string, typeof filtered>();
    for (const record of filtered) {
      const key = keyOf(record);
      groups.set(key, [...(groups.get(key) ?? []), record]);
    }
    return [...groups.entries()]
      .map(([key, records]) => ({
        key,
        count: records.length,
        cost: summarizeUsageCost(records),
      }))
      .sort((a, b) => b.count - a.count);
  };
  const byModel = breakdown(usageModelKey);
  const userLabel = (id: string) => userOptions.find((o) => o.id === id)?.label ?? id;
  const byUser = breakdown((u) => u.actor_id ?? 'sem-usuario');
  const failures = data.ai_audit_logs.filter(
    (a) => /falh|erro/.test(a.action) && inPeriod(a.created_at, filters, now),
  );
  const pendingMemories = data.ai_memories.filter((m) => m.status === 'pendente').length;

  async function testConnection() {
    setTestResult('Testando conexão real com o provedor…');
    try {
      const res = await fetch('/api/cali/test', { method: 'POST' });
      const json = await res.json() as { message?: string; error?: string };
      setTestResult(json.message ?? json.error ?? `HTTP ${res.status}`);
    } catch (err) {
      setTestResult(`Falha: ${err instanceof Error ? err.message : 'erro'}`);
    }
  }

  async function saveSettings() {
    if (!can(currentUser, 'ai.manage_settings')) {
      toast('Sem ai.manage_settings.', 'erro');
      return;
    }
    const payload = {
      external_search_enabled: externalEnabled,
      daily_message_limit: Math.max(1, dailyLimit),
      retention_days: Math.max(1, retention),
      monthly_budget_usd: budget ? Number(budget) : null,
    };
    const ok = settings
      ? await updateRecord('ai_settings', settings.id, payload)
      : await addRecord('ai_settings', payload);
    if (ok) toast('Configuração do CalangoGPT salva.');
  }

  return (
    <div>
      <PageHeader title="CalangoGPT Control Center"
        description="Sem conversa alheia. Chave só no servidor." />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <SectionBlock title="Provedor e modelos">
          <CaliModeBadge status={status} />
          <div className="mt-3">
            <CaliLimitsStrip status={status} />
          </div>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300 [&>li]:break-words">
            <li>Provedor e modelo definidos no servidor pela administração. A chave nunca aparece aqui.</li>
            <li>Adaptadores: OpenAI, Gemini, Anthropic, DeepSeek, Groq e OpenAI-compatível.</li>
            <li>Fallback só entre provedores autorizados no servidor.</li>
            <li>Embeddings: {status?.embeddingsConfigured ? 'configurados' : 'não configurados (só busca textual)'}.</li>
            <li>Pesquisa externa: {status?.externalSearchConfigured ? 'configurada' : 'não configurada (indisponível)'}.</li>
          </ul>
          {can(currentUser, 'ai.manage_models') && (
            <button type="button" className={`${btnGhost} mt-3`}
              onClick={() => void testConnection()}>
              Testar conexão real
            </button>
          )}
          {testResult && <p className="mt-2 break-words text-sm leading-relaxed">{testResult}</p>}
        </SectionBlock>

        <SectionBlock title="Uso agregado" className="lg:col-span-2">
          {!canViewUsage ? (
            <p className="break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
              Uso e custo exigem <code>ai.view_usage</code>. Limites podem
              ser administrados com <code>ai.manage_settings</code>.
            </p>
          ) : (
            <>
              <div className="mb-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="block">
                  <span className={labelCls}>Período</span>
                  <select value={filters.period} className={inputCls}
                    aria-label="Período do uso"
                    onChange={(e) => setFilters(
                      { ...filters, period: e.target.value as UsagePeriod })}>
                    <option value="7d">Últimos 7 dias</option>
                    <option value="30d">Últimos 30 dias</option>
                    <option value="90d">Últimos 90 dias</option>
                    <option value="tudo">Todo o histórico</option>
                    <option value="personalizado">Personalizado…</option>
                  </select>
                </label>
                {filters.period === 'personalizado' && (
                  <>
                    <label className="block">
                      <span className={labelCls}>De</span>
                      <input type="date" value={filters.from} className={inputCls}
                        onChange={(e) => setFilters({ ...filters, from: e.target.value })} />
                    </label>
                    <label className="block">
                      <span className={labelCls}>Até</span>
                      <input type="date" value={filters.to} className={inputCls}
                        onChange={(e) => setFilters({ ...filters, to: e.target.value })} />
                    </label>
                  </>
                )}
                <label className="block">
                  <span className={labelCls}>Modelo</span>
                  <select value={filters.model} className={inputCls}
                    aria-label="Modelo do uso"
                    onChange={(e) => setFilters({ ...filters, model: e.target.value })}>
                    <option value="">Todos os modelos</option>
                    {modelOptions.map((model) => (
                      <option key={model} value={model}>
                        {model === 'local' ? 'Modo local (sem provedor)' : model}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className={labelCls}>Usuário</span>
                  <select value={filters.userId} className={inputCls}
                    aria-label="Usuário do uso"
                    onChange={(e) => setFilters({ ...filters, userId: e.target.value })}>
                    <option value="">Todos os usuários</option>
                    {userOptions.map((option) => (
                      <option key={option.id} value={option.id}>{option.label}</option>
                    ))}
                  </select>
                </label>
              </div>

              {filtered.length === 0 ? (
                <CompactEmpty
                  title="Nenhum registro de uso neste recorte"
                  hint="Ausência de registro não é custo zero."
                />
              ) : (
                <>
                  <dl className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-4">
                    <div><dt className="break-words text-neutral-600 dark:text-neutral-400">Respostas</dt><dd className="font-display text-2xl font-bold">{filtered.length}</dd></div>
                    <div><dt className="break-words text-neutral-600 dark:text-neutral-400">Locais (custo zero)</dt><dd className="font-display text-2xl font-bold">{localCount}</dd></div>
                    <div><dt className="break-words text-neutral-600 dark:text-neutral-400">De provedor</dt><dd className="font-display text-2xl font-bold">{providerCount}</dd></div>
                    <div><dt className="break-words text-neutral-600 dark:text-neutral-400">Falhas no período</dt><dd className="font-display text-2xl font-bold">{failures.length}</dd></div>
                    <div className="col-span-2 min-w-0">
                      <dt className="break-words text-neutral-600 dark:text-neutral-400">Custo (desconhecido nunca é zero)</dt>
                      <dd className="break-words font-display text-lg font-bold leading-snug">{costSummary.label}</dd>
                    </div>
                    <div><dt className="break-words text-neutral-600 dark:text-neutral-400">Memórias pendentes</dt><dd className="font-display text-2xl font-bold">{pendingMemories}</dd></div>
                    <div><dt className="break-words text-neutral-600 dark:text-neutral-400">Trechos no retrato</dt><dd className="font-display text-2xl font-bold">{data.ai_knowledge_chunks.length}</dd></div>
                  </dl>

                  <h3 className="mb-1 mt-4 font-bold">Tokens e custo por origem</h3>
                  <ul className="space-y-1 text-sm">
                    {([
                      ['real', 'Real (do provedor)'],
                      ['estimado', 'Estimado (preço configurado)'],
                      ['desconhecido', 'Desconhecido (não é zero)'],
                      ['local', 'Local (custo zero)'],
                    ] as const).map(([source, label]) => {
                      const records = bySource[source];
                      const tokens = tokensOf(records);
                      return (
                        <li key={source} className="flex flex-wrap gap-x-3 [&>*]:break-words">
                          <strong>{label}:</strong>
                          <span>Respostas: {records.length}</span>
                          {source !== 'local' && (
                            <span>
                              tokens entrada {tokens.input.toLocaleString('pt-BR')}
                              {' · '}saída {tokens.output.toLocaleString('pt-BR')}
                              {tokens.missing > 0
                                && ` · ${tokens.missing} sem tokens informados`}
                            </span>
                          )}
                          <span>custo: {records.length
                            ? summarizeUsageCost(records).label
                            : 'sem registro no recorte'}</span>
                        </li>
                      );
                    })}
                  </ul>

                  <div className="mt-4 grid gap-4 md:grid-cols-2">
                    <div>
                      <h3 className="mb-1 font-bold">Por modelo</h3>
                      <ul className="space-y-1 text-sm">
                        {byModel.map((row) => (
                          <li key={row.key} className="flex flex-wrap gap-x-2 [&>*]:break-words">
                            <strong>{row.key === 'local' ? 'Modo local' : row.key}</strong>
                            <span>Respostas: {row.count}</span>
                            <span className="text-neutral-600 dark:text-neutral-400">{row.cost.label}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <h3 className="mb-1 font-bold">Por usuário (agregado)</h3>
                      <ul className="space-y-1 text-sm">
                        {byUser.map((row) => (
                          <li key={row.key} className="flex flex-wrap gap-x-2 [&>*]:break-words">
                            <strong>{userLabel(row.key)}</strong>
                            <span>Respostas: {row.count}</span>
                            <span className="text-neutral-600 dark:text-neutral-400">{row.cost.label}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </>
              )}
              <p className="mt-3 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                Só agregados. Custo sem preço aparece como desconhecido,
                nunca US$ 0.
              </p>
            </>
          )}
        </SectionBlock>

        <SectionBlock
          title="Limites e retenção"
          subtitle={canManageSettings
            ? 'Valem para todo o CalangoGPT ao salvar.'
            : 'Somente leitura: salvar exige ai.manage_settings.'}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" checked={externalEnabled}
                disabled={!canManageSettings}
                onChange={(e) => setExternalEnabled(e.target.checked)} />
              Pesquisa externa liberada (exige servidor e ai.use_external_search)
            </label>
            <label className="block">
              <span className={labelCls}>Limite diário por usuário</span>
              <input type="number" min="1" value={dailyLimit} className={inputCls}
                disabled={!canManageSettings}
                onChange={(e) => setDailyLimit(Number(e.target.value))} />
            </label>
            <label className="block">
              <span className={labelCls}>Retenção (dias)</span>
              <input type="number" min="1" value={retention} className={inputCls}
                disabled={!canManageSettings}
                onChange={(e) => setRetention(Number(e.target.value))} />
            </label>
            <label className="block">
              <span className={labelCls}>Orçamento mensal (US$)</span>
              <input type="number" min="0" step="0.01" value={budget} className={inputCls}
                disabled={!canManageSettings}
                placeholder="Sem teto"
                onChange={(e) => setBudget(e.target.value)} />
            </label>
          </div>
          <button type="button" className={`${btnPrimary} mt-3`}
            disabled={!canManageSettings}
            onClick={() => void saveSettings()}>
            Salvar limites
          </button>
          <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
            Limite de 20 mensagens por minuto e tetos de anexo, contexto e
            ferramentas valem sempre.
          </p>
        </SectionBlock>

        <details className={`${cardCls} min-w-0 p-4`}>
          <summary className="cursor-pointer font-display text-lg font-bold uppercase tracking-wide">
            Especialidades ({SPECIALTIES.length})
          </summary>
          <ul className="mt-3 space-y-2 text-sm leading-relaxed">
            {SPECIALTIES.map((s) => (
              <li key={s.slug} className="break-words">
                <strong>{s.label}</strong>: {s.instructions}
                <span className="block break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                  Ferramentas: {s.tools.join(', ') || 'todas permitidas'} · Fontes: {s.sources.join(', ')}
                </span>
              </li>
            ))}
          </ul>
        </details>

        <details className={`${cardCls} min-w-0 p-4 lg:col-span-2`}>
          <summary className="cursor-pointer font-display text-lg font-bold uppercase tracking-wide">
            Ferramentas ({READ_TOOLS.length + WRITE_TOOLS.length})
          </summary>
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <div>
              <h3 className="mb-1 font-bold">Leitura</h3>
              <ul className="space-y-1 text-sm leading-relaxed">
                {READ_TOOLS.map((t) => (
                  <li key={t.name} className="break-words"><code className="break-all">{t.name}</code> · exige <code className="break-all">{t.permission}</code>: {t.description}</li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="mb-1 font-bold">Escrita (prévia + confirmação)</h3>
              <ul className="space-y-1 text-sm leading-relaxed">
                {WRITE_TOOLS.map((t) => (
                  <li key={t.name} className="break-words"><code className="break-all">{t.name}</code> · exige <code className="break-all">{t.permission}</code>: {t.description}</li>
                ))}
              </ul>
            </div>
          </div>
        </details>

        <details className={`${cardCls} min-w-0 p-4 lg:col-span-2`}>
          <summary className="cursor-pointer font-display text-lg font-bold uppercase tracking-wide">
            Fontes pendentes ({PENDING_SOURCES.length})
          </summary>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
            {PENDING_SOURCES.map((p) => <li key={p} className="break-words">{p}</li>)}
          </ul>
        </details>

        <SectionBlock
          title="Auditoria recente"
          subtitle="Período de Uso agregado. Sem dado sensível nem conversa alheia."
          className="lg:col-span-2"
        >
          {!canViewUsage && (
            <p className="mb-2 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-400">
              Auditoria exige <code>ai.view_usage</code>; lista vazia sem ela
              não significa que nada aconteceu.
            </p>
          )}
          {data.ai_audit_logs.filter(
            (a) => inPeriod(a.created_at, filters, now)).length === 0 ? (
            <CompactEmpty
              title="Nenhum evento auditado no período"
              hint={canViewUsage
                ? undefined
                : 'Sem ai.view_usage, lista vazia não significa que nada aconteceu.'}
            />
          ) : (
          <ul className="max-h-64 space-y-1 overflow-y-auto text-sm">
            {data.ai_audit_logs
              .filter((a) => inPeriod(a.created_at, filters, now))
              .slice(0, 30).map((a) => (
              <li key={a.id} className="flex flex-wrap gap-2 border-b border-neutral-200 py-1 dark:border-carbon-800">
                <span className="text-neutral-600 dark:text-neutral-400">{fmtDate(a.created_at)}</span>
                <strong className="break-words">{a.action}</strong>
                {a.tool && <code className="break-all">{a.tool}</code>}
                <span className="min-w-0 break-words text-neutral-600 dark:text-neutral-300">{a.detail}</span>
              </li>
            ))}
          </ul>
          )}
        </SectionBlock>
      </div>
    </div>
  );
}
