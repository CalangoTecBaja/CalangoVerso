'use client';

// Painel Base indexada do CalangoGPT (OR7: separado de cali-panels.tsx).
// Indexação com permissão da fonte e busca por termos com citação.

import { RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { KNOWLEDGE_SOURCE_PERMISSION, buildKnowledgeIndex, caliActor, cosineSimilarity, isChunkSourceIndexable, knowledgeSourceStates, planKnowledgeReindex, searchChunks, type KnowledgeIndexStateKind } from '@/lib/cali';
import { reindexNote, runKnowledgeReindex } from '@/lib/escritas-seguras';
import { fmtDate } from '@/lib/format';
import { canHierarquia as can } from '@/lib/hierarquia';
import { useHub } from '@/lib/store';
import { btnGhost, inputCls, PageHeader } from '../ui';
import { CompactEmpty, FilterBar, IndicatorStrip, Pill, SectionBlock } from '../modules/shared';
import { CaliModeBadge, useCaliStatus } from './cali-shared';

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
