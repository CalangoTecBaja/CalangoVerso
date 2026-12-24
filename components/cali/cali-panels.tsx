'use client';

// Abas do CalangoGPT além da conversa: Memória (aprovação humana), Rascunhos e
// briefings, Base indexada (RAG) e Control Center (administração
// autorizada, sem ler conversa privada alheia).

import { Download, RefreshCw, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  DRAFT_KINDS, PENDING_SOURCES, READ_TOOLS, SPECIALTIES, WRITE_TOOLS,
  buildKnowledgeIndex, caliActor, canApproveMemory, cosineSimilarity,
  generateBriefing, generateDraft, searchChunks, summarizeUsageCost,
  validateMemoryProposal,
  type BriefingScope, type DraftKind,
} from '@/lib/cali';
import { fmtDate } from '@/lib/format';
import { can } from '@/lib/permissions';
import { useHub } from '@/lib/store';
import type { AiMemory, AiMemoryScope } from '@/lib/types';
import {
  btnGhost, btnPrimary, cardCls, inputCls, labelCls, PageHeader,
} from '../ui';
import { CaliMarkdown } from './markdown';
import { CaliModeBadge, useCaliStatus } from './cali-shared';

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

  const visible = data.ai_memories.filter((m) =>
    m.owner_id === currentUser?.id
    || m.scope === 'institucional'
    || canApproveMemory(actor, m)
    || (m.scope === 'subsistema' && currentUser?.subsystem_ids.includes(m.scope_id ?? '')));

  async function propose() {
    const error = validateMemoryProposal(content, scope);
    if (error) { toast(error, 'erro'); return; }
    const ok = await addRecord('ai_memories', {
      scope, scope_id: scopeId || null, content: content.trim(),
      status: 'pendente', origin: 'manual',
      owner_id: currentUser?.id ?? null, proposed_by: currentUser?.id ?? null,
      valid_until: validUntil ? new Date(validUntil).toISOString() : null,
    });
    if (ok) {
      setContent('');
      toast('Memória sugerida: só vale depois da aprovação humana.');
    }
  }

  return (
    <div>
      <PageHeader title="Memória do CalangoGPT"
        description="Memória por escopo com sugestão → aprovação humana. Nada permanente sozinho, nada sensível, e você pode excluir as suas (LGPD)." />
      <section className={`${cardCls} p-4`}>
        <h2 className="mb-3 font-display text-xl font-bold uppercase tracking-wide">Sugerir memória</h2>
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
                {data.subsystems.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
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
            <span className={labelCls}>Validade (opcional)</span>
            <input type="date" value={validUntil} className={inputCls}
              onChange={(e) => setValidUntil(e.target.value)} />
          </label>
        </div>
        <button type="button" className={`${btnPrimary} mt-3`} onClick={() => void propose()}>
          Sugerir para aprovação
        </button>
        <p className="mt-2 text-xs text-neutral-500">
          Institucional só é aprovada por Capitania/Administrador; subsistema/projeto
          por quem tem ai.approve_memories; individual/conversa pela própria pessoa.
        </p>
      </section>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {visible.map((m) => (
          <MemoryCard key={m.id} memory={m}
            canApprove={canApproveMemory(actor, m)}
            mine={m.owner_id === currentUser?.id}
            onStatus={(status) => void updateRecord('ai_memories', m.id, {
              status, approved_by: status === 'aprovada' ? currentUser?.id : undefined,
            })}
            onDelete={async () => {
              if (await removeRecord('ai_memories', m.id)) toast('Memória excluída.');
            }} />
        ))}
        {!visible.length && (
          <p className="text-sm text-neutral-500">Nenhuma memória visível para você.</p>
        )}
      </div>
    </div>
  );
}

function MemoryCard({
  memory, canApprove, mine, onStatus, onDelete,
}: {
  memory: AiMemory;
  canApprove: boolean;
  mine: boolean;
  onStatus: (status: AiMemory['status']) => void;
  onDelete: () => void;
}) {
  return (
    <section className={`${cardCls} p-4`}>
      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-neutral-500">
        <span>{SCOPE_LABELS[memory.scope]}</span>
        <span className={memory.status === 'aprovada'
          ? 'text-emerald-600 dark:text-emerald-300' : 'text-yellow-800 dark:text-calango'}>
          {memory.status}
        </span>
        <span>origem: {memory.origin}</span>
        {memory.valid_until && <span>válida até {fmtDate(memory.valid_until)}</span>}
      </div>
      <p className="mt-2 text-sm">{memory.content}</p>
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
        {memory.status === 'aprovada' && (canApprove || mine) && (
          <button type="button" className={btnGhost} onClick={() => onStatus('arquivada')}>
            Arquivar
          </button>
        )}
        {(mine || canApprove) && (
          <button type="button" className={btnGhost} onClick={onDelete}>
            <Trash2 size={14} /> Excluir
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
  const [preview, setPreview] = useState<{ title: string; content: string } | null>(null);

  const mine = data.ai_drafts.filter((d) => d.owner_id === currentUser?.id);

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
      <PageHeader title="Rascunhos e briefings"
        description="Gerados dos registros que você pode abrir, indicando faltas. Sempre rascunho para revisão humana — nunca aprovado oficial." />
      <section className={`${cardCls} p-4`}>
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
              onClick={() => setPreview(generateDraft(kind, data, actor))}>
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
                onClick={() => setPreview(generateBriefing(briefingScope, data, actor))}>
                Gerar
              </button>
            </div>
          </label>
        </div>
        <p className="mt-2 text-xs text-neutral-500">
          Exportação em Markdown é real. PDF/DOCX/CSV: viabilidade declarada —
          Markdown abre em qualquer editor e converte para PDF/DOCX; CSV só faz
          sentido para tabelas (a tabela do estoque já sai na conversa).
        </p>
        {preview && (
          <div className="mt-4 rounded-xl border border-calango/50 p-4">
            <div className="mb-2 flex flex-wrap gap-2">
              <button type="button" className={btnPrimary}
                onClick={async () => {
                  const ok = await addRecord('ai_drafts', {
                    owner_id: currentUser?.id ?? null, kind,
                    title: preview.title, content: preview.content,
                    status: 'rascunho',
                  });
                  if (ok) toast('Rascunho salvo para revisão.');
                }}>
                Salvar rascunho
              </button>
              <button type="button" className={btnGhost}
                onClick={() => download(preview.title, preview.content)}>
                <Download size={15} /> Exportar Markdown
              </button>
            </div>
            <CaliMarkdown text={preview.content} />
          </div>
        )}
      </section>

      <div className="mt-4 space-y-3">
        {mine.map((d) => (
          <section key={d.id} className={`${cardCls} p-4`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold">{d.title}</h3>
              <span className="text-xs uppercase tracking-wide text-neutral-500">
                {d.kind} · {d.status} · {fmtDate(d.created_at)}
              </span>
            </div>
            <div className="mt-2 max-h-64 overflow-y-auto">
              <CaliMarkdown text={d.content} />
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <button type="button" className={btnGhost}
                onClick={() => download(d.title, d.content)}>
                <Download size={14} /> Markdown
              </button>
              {d.status === 'rascunho' && (
                <button type="button" className={btnGhost}
                  onClick={() => void updateRecord('ai_drafts', d.id, { status: 'em_revisao' })}>
                  Marcar em revisão
                </button>
              )}
              <button type="button" className={btnGhost}
                onClick={async () => {
                  if (await removeRecord('ai_drafts', d.id)) toast('Rascunho descartado.');
                }}>
                <Trash2 size={14} /> Descartar
              </button>
            </div>
          </section>
        ))}
        {!mine.length && (
          <p className="text-sm text-neutral-500">Nenhum rascunho salvo ainda.</p>
        )}
      </div>
    </div>
  );
}

export function CaliKnowledgePanel() {
  const { data, currentUser, addRecord, removeRecord, toast } = useHub();
  const status = useCaliStatus();
  const actor = useMemo(() => caliActor(currentUser), [currentUser]);
  const [query, setQuery] = useState('');
  const [semantic, setSemantic] = useState<string | null>(null);
  const chunks = useMemo(() => buildKnowledgeIndex(data, actor), [data, actor]);
  const hits = useMemo(
    () => (query ? searchChunks(chunks, actor, query, 8) : []),
    [chunks, actor, query]);

  async function reindex() {
    if (!can(currentUser, 'ai.manage_knowledge')) {
      toast('Sem ai.manage_knowledge para gravar o retrato do índice.', 'erro');
      return;
    }
    for (const old of data.ai_knowledge_chunks) {
      await removeRecord('ai_knowledge_chunks', old.id);
    }
    let saved = 0;
    for (const chunk of chunks) {
      const ok = await addRecord('ai_knowledge_chunks', {
        source_type: chunk.source_type, source_id: chunk.source_id,
        title: chunk.title, section: chunk.section, version: chunk.version,
        content: chunk.content,
        required_permission: chunk.required_permission,
        subsystem_id: chunk.subsystem_id,
      });
      if (ok) saved += 1;
    }
    toast(`Índice atualizado: ${saved} trecho(s) gravados.`);
  }

  async function semanticSearch() {
    if (!status?.embeddingsConfigured) {
      setSemantic('Busca semântica indisponível: sem provedor/modelo de embeddings '
        + 'configurado no servidor. A busca textual acima continua valendo.');
      return;
    }
    // Fronteira de confiança: o cliente envia só a consulta + ids dos
    // trechos GRAVADOS; o servidor carrega o texto de ai_knowledge_chunks
    // com a RLS de quem busca. Trecho derivado não gravado não é embeddado.
    const persisted = data.ai_knowledge_chunks.slice(0, 40);
    if (!persisted.length) {
      setSemantic('Busca semântica precisa do retrato gravado: reindexe a '
        + 'base (ai.manage_knowledge) para gravar os trechos; o servidor só '
        + 'embedda trecho autorizado carregado do banco. A busca textual '
        + 'acima continua valendo.');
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
        `- ${r.chunk.title} (${r.chunk.section ?? ''}) — similaridade ${r.score.toFixed(3)}`).join('\n')
        + (json.missingChunkIds?.length
          ? `\n(${json.missingChunkIds.length} trecho(s) sem acesso não foram embeddados.)`
          : ''));
    } catch (err) {
      setSemantic(`Busca semântica falhou: ${err instanceof Error ? err.message : 'erro'}`);
    }
  }

  return (
    <div>
      <PageHeader title="Base indexada (RAG)"
        description="Artigos publicados, documentos e comunicados que você pode abrir, em trechos com documento/versão/seção. Permissão é verificada antes de recuperar; restrito nunca indexa." />
      <section className={`${cardCls} p-4`}>
        <div className="flex flex-wrap items-center gap-3">
          <CaliModeBadge status={status} />
          <p className="text-sm text-neutral-500">
            {chunks.length} trecho(s) derivados agora · {data.ai_knowledge_chunks.length} no retrato gravado
          </p>
          {can(currentUser, 'ai.manage_knowledge') && (
            <button type="button" className={btnGhost} onClick={() => void reindex()}>
              <RefreshCw size={15} /> Reindexar (gravar retrato)
            </button>
          )}
        </div>
        <p className="mt-2 text-xs text-neutral-500">
          Atualizar/excluir o registro remove os trechos da busca derivada na hora.
          PDF/planilha só entram com extração de texto cadastrada (pendente declarado);
          texto/markdown/atas/regulamentos entram quando cadastrados como artigo/documento.
        </p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <label className="relative flex-1">
            <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-400" />
            <input value={query} className={`${inputCls} pl-8`}
              placeholder="Buscar na base indexada…"
              aria-label="Buscar na base indexada"
              onChange={(e) => setQuery(e.target.value)} />
          </label>
          <button type="button" className={btnGhost} disabled={!query}
            onClick={() => void semanticSearch()}>
            Busca semântica (embeddings)
          </button>
        </div>
        {semantic && (
          <pre className="mt-3 whitespace-pre-wrap rounded-lg bg-neutral-100 p-3 text-sm dark:bg-carbon-800">{semantic}</pre>
        )}
        <div className="mt-4 space-y-3">
          {hits.map((hit) => (
            <article key={hit.chunk.id} className="rounded-lg border border-neutral-200 p-3 dark:border-carbon-700">
              <p className="text-sm font-bold">
                {hit.chunk.title}
                {hit.chunk.version ? ` · ${hit.chunk.version}` : ''}
                {hit.chunk.section ? ` · ${hit.chunk.section}` : ''}
              </p>
              <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-300">
                {hit.chunk.content.slice(0, 500)}
              </p>
            </article>
          ))}
          {query && !hits.length && (
            <p className="text-sm text-neutral-500">
              Nenhum trecho autorizado encontrado para “{query}”.
            </p>
          )}
        </div>
      </section>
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
  const status = useCaliStatus();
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
        description="Administração autorizada: provedor, ferramentas, limites, uso agregado, auditoria e retenção. Sem ler conversa privada alheia; chave só no servidor." />
      <div className="grid gap-4 lg:grid-cols-2">
        <section className={`${cardCls} p-4`}>
          <h2 className="mb-2 font-display text-xl font-bold uppercase tracking-wide">Provedor e modelos</h2>
          <CaliModeBadge status={status} />
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-neutral-600 dark:text-neutral-300">
            <li>Provedor/modelo definidos pela administração em variáveis de ambiente do servidor (CALI_PROVIDER, CALI_MODEL, chave do provedor).</li>
            <li>Adaptadores: OpenAI, Gemini, Anthropic, DeepSeek, Groq e OpenAI-compatível (fetch direto, sem SDK pesado).</li>
            <li>Fallback só entre provedores autorizados em CALI_FALLBACK_PROVIDERS.</li>
            <li>Embeddings: {status?.embeddingsConfigured ? 'configurados' : 'não configurados (busca textual local)'}.</li>
            <li>Pesquisa externa no servidor: {status?.externalSearchConfigured ? 'configurada' : 'não configurada (indisponível)'}.</li>
          </ul>
          {can(currentUser, 'ai.manage_models') && (
            <button type="button" className={`${btnGhost} mt-3`}
              onClick={() => void testConnection()}>
              Testar conexão real
            </button>
          )}
          {testResult && <p className="mt-2 text-sm">{testResult}</p>}
        </section>

        <section className={`${cardCls} p-4 lg:col-span-2`}>
          <h2 className="mb-2 font-display text-xl font-bold uppercase tracking-wide">Uso agregado</h2>
          {!canViewUsage ? (
            <p className="text-sm text-neutral-500">
              Indicadores de uso/custo exigem a permissão{' '}
              <code>ai.view_usage</code> (a RLS nem entrega os registros sem
              ela). Você pode administrar limites com{' '}
              <code>ai.manage_settings</code>, mas não ver o uso agregado.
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
                <p className="text-sm text-neutral-500">
                  Nenhum registro de uso neste recorte (período/modelo/usuário).
                  Isso é ausência de registro — não é custo zero medido.
                </p>
              ) : (
                <>
                  <dl className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-4">
                    <div><dt className="text-neutral-500">Respostas no recorte</dt><dd className="font-display text-2xl font-bold">{filtered.length}</dd></div>
                    <div><dt className="text-neutral-500">Locais (custo zero declarado)</dt><dd className="font-display text-2xl font-bold">{localCount}</dd></div>
                    <div><dt className="text-neutral-500">De provedor</dt><dd className="font-display text-2xl font-bold">{providerCount}</dd></div>
                    <div><dt className="text-neutral-500">Falhas auditadas no período</dt><dd className="font-display text-2xl font-bold">{failures.length}</dd></div>
                    <div className="col-span-2">
                      <dt className="text-neutral-500">Custo (estimativa rotulada; desconhecido nunca vira zero)</dt>
                      <dd className="font-display text-lg font-bold">{costSummary.label}</dd>
                    </div>
                    <div><dt className="text-neutral-500">Memórias pendentes</dt><dd className="font-display text-2xl font-bold">{pendingMemories}</dd></div>
                    <div><dt className="text-neutral-500">Trechos indexados (retrato)</dt><dd className="font-display text-2xl font-bold">{data.ai_knowledge_chunks.length}</dd></div>
                  </dl>

                  <h3 className="mb-1 mt-4 font-bold">Tokens e custo por origem</h3>
                  <ul className="space-y-1 text-sm">
                    {([
                      ['real', 'Real (informado pelo provedor)'],
                      ['estimado', 'Estimado (preço configurado)'],
                      ['desconhecido', 'Desconhecido (sem preço/tokens — não é zero)'],
                      ['local', 'Local (sem provedor, zero declarado)'],
                    ] as const).map(([source, label]) => {
                      const records = bySource[source];
                      const tokens = tokensOf(records);
                      return (
                        <li key={source} className="flex flex-wrap gap-x-3">
                          <strong>{label}:</strong>
                          <span>{records.length} resposta(s)</span>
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
                          <li key={row.key} className="flex flex-wrap gap-x-2">
                            <strong>{row.key === 'local' ? 'Modo local' : row.key}</strong>
                            <span>{row.count} resposta(s)</span>
                            <span className="text-neutral-500">{row.cost.label}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <h3 className="mb-1 font-bold">Por usuário (agregado)</h3>
                      <ul className="space-y-1 text-sm">
                        {byUser.map((row) => (
                          <li key={row.key} className="flex flex-wrap gap-x-2">
                            <strong>{userLabel(row.key)}</strong>
                            <span>{row.count} resposta(s)</span>
                            <span className="text-neutral-500">{row.cost.label}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </>
              )}
              <p className="mt-3 text-xs text-neutral-500">
                Estatística agregada apenas: o Control Center não abre conversa
                de outra pessoa. Token/custo nunca são inventados; estimativa
                só com preço configurado e uso de provedor sem preço aparece
                como desconhecido, nunca como US$ 0.
              </p>
            </>
          )}
        </section>

        <section className={`${cardCls} p-4`}>
          <h2 className="mb-2 font-display text-xl font-bold uppercase tracking-wide">Limites e retenção</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" checked={externalEnabled}
                disabled={!canManageSettings}
                onChange={(e) => setExternalEnabled(e.target.checked)} />
              Pesquisa externa liberada (ainda exige configuração no servidor e ai.use_external_search)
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
              <span className={labelCls}>Orçamento mensal (US$, opcional)</span>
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
          <p className="mt-2 text-xs text-neutral-500">
            Rate limit de 20 mensagens/minuto e tetos de anexo/contexto/chamadas de
            ferramenta valem sempre; no limite, o CalangoGPT bloqueia e declara.
          </p>
        </section>

        <section className={`${cardCls} p-4`}>
          <h2 className="mb-2 font-display text-xl font-bold uppercase tracking-wide">Especialidades e instruções</h2>
          <ul className="space-y-2 text-sm">
            {SPECIALTIES.map((s) => (
              <li key={s.slug}>
                <strong>{s.label}</strong> — {s.instructions}
                <span className="block text-xs text-neutral-500">
                  Ferramentas: {s.tools.join(', ') || 'todas permitidas'} · Fontes: {s.sources.join(', ')}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className={`${cardCls} p-4 lg:col-span-2`}>
          <h2 className="mb-2 font-display text-xl font-bold uppercase tracking-wide">Ferramentas registradas</h2>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <h3 className="mb-1 font-bold">Leitura</h3>
              <ul className="space-y-1 text-sm">
                {READ_TOOLS.map((t) => (
                  <li key={t.name}><code>{t.name}</code> · exige <code>{t.permission}</code> — {t.description}</li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="mb-1 font-bold">Escrita (prévia + confirmação)</h3>
              <ul className="space-y-1 text-sm">
                {WRITE_TOOLS.map((t) => (
                  <li key={t.name}><code>{t.name}</code> · exige <code>{t.permission}</code> — {t.description}</li>
                ))}
              </ul>
            </div>
          </div>
          <h3 className="mb-1 mt-4 font-bold">Fontes pendentes declaradas</h3>
          <ul className="list-disc space-y-1 pl-5 text-sm text-neutral-600 dark:text-neutral-300">
            {PENDING_SOURCES.map((p) => <li key={p}>{p}</li>)}
          </ul>
        </section>

        <section className={`${cardCls} p-4 lg:col-span-2`}>
          <h2 className="mb-2 font-display text-xl font-bold uppercase tracking-wide">Auditoria recente</h2>
          {!canViewUsage && (
            <p className="mb-2 text-sm text-neutral-500">
              Auditoria de uso exige <code>ai.view_usage</code>; sem ela a lista
              abaixo vem vazia da RLS, o que não significa “nada aconteceu”.
            </p>
          )}
          <ul className="max-h-64 space-y-1 overflow-y-auto text-sm">
            {data.ai_audit_logs
              .filter((a) => inPeriod(a.created_at, filters, now))
              .slice(0, 30).map((a) => (
              <li key={a.id} className="flex flex-wrap gap-2 border-b border-neutral-200 py-1 dark:border-carbon-800">
                <span className="text-neutral-500">{fmtDate(a.created_at)}</span>
                <strong>{a.action}</strong>
                {a.tool && <code>{a.tool}</code>}
                <span className="text-neutral-600 dark:text-neutral-300">{a.detail}</span>
              </li>
            ))}
            {!data.ai_audit_logs.filter(
              (a) => inPeriod(a.created_at, filters, now)).length && (
              <li className="text-neutral-500">
                Nenhum evento auditado no período selecionado.
              </li>
            )}
          </ul>
          <p className="mt-2 text-xs text-neutral-500">
            Auditoria guarda ação/ferramenta/resultado — nunca dado sensível nem
            texto integral de conversa alheia.
          </p>
        </section>
      </div>
    </div>
  );
}
