'use client';

// Painel Base indexada do CalangoGPT (OR7: separado de cali-panels.tsx).
// Indexação com permissão da fonte e busca por termos com citação.

import { RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { buildKnowledgeIndex, caliActor, knowledgeSourceHref, knowledgeSourceStates, planKnowledgeReindex, searchChunks, type KnowledgeIndexStateKind } from '@/lib/cali';
import type { AiKnowledgeExtraction, Permission } from '@/lib/types';
import { reindexNote, runKnowledgeReindex } from '@/lib/escritas-seguras';
import { fmtDate } from '@/lib/format';
import { canHierarquia as can } from '@/lib/hierarquia';
import { useHub } from '@/lib/store';
import { tabHeader } from '@/lib/nav';
import { btnGhost, btnPrimary, inputCls, labelCls, PageHeader } from '../ui';
import { CompactEmpty, FilterBar, IndicatorStrip, Pill, SectionBlock } from '../modules/shared';
import { CaliModeBadge, useCaliStatus } from './cali-shared';

export function CaliKnowledgePanel() {
  const { data, currentUser, mode, addRecord, updateRecord, removeRecord, toast, refreshCollections } = useHub();
  const { status } = useCaliStatus();
  const actor = useMemo(() => caliActor(currentUser), [currentUser]);
  const [query, setQuery] = useState('');
  const [semantic, setSemantic] = useState<{
    note: string;
    hits: {
      id: string; title: string; section?: string | null;
      version?: string | null;
      content: string; href: string; score: number;
    }[];
  } | null>(null);
  const [sourceFilter, setSourceFilter] = useState('');
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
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
    extracao: 'Extrações conferidas',
  };

  const sourceStates = useMemo(
    () => knowledgeSourceStates(data, actor), [data, actor]);
  const stateCount = (state: KnowledgeIndexStateKind) =>
    sourceStates.filter((x) => x.state === state).length;
  const plan = useMemo(
    () => planKnowledgeReindex(chunks, data.ai_knowledge_chunks, actor),
    [chunks, data.ai_knowledge_chunks, actor]);
  const canManageKnowledge = can(currentUser, 'ai.manage_knowledge');

  // Reindexação por diferença, só com clique (G1: abrir a aba não
  // escreve): cria só o que falta, apaga só órfão/desatualizado
  // visível para quem gerencia, preserva trecho de fonte cuja
  // permissão o ator não tem (nunca apaga no escuro). Ordem segura:
  // insere e confirma todos os novos ANTES de apagar qualquer antigo;
  // falha no meio mantém o retrato anterior utilizável e declara
  // parcial (runKnowledgeReindex).
  async function reindex(origin: 'manual') {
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

  const [indexingVectors, setIndexingVectors] = useState(false);

  async function semanticSearch() {
    if (!status?.embeddingsConfigured) {
      setSemantic({
        note: 'Busca semântica desligada: sem modelo ou preço de '
          + 'embeddings no servidor. A busca textual segue valendo.',
        hits: [],
      });
      return;
    }
    try {
      const res = await fetch('/api/cali/embeddings', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'buscar', query }),
      });
      const json = await res.json() as {
        hits?: {
          id: string; title: string; section?: string | null;
          version?: string | null; content: string; href: string;
          score: number;
        }[];
        note?: string;
        error?: string;
      };
      if (!res.ok || !json.hits) {
        throw new Error(json.error ?? 'busca semântica falhou');
      }
      setSemantic({
        note: json.note ?? 'Ranking no servidor sobre vetor persistido.',
        hits: json.hits,
      });
    } catch (err) {
      setSemantic({
        note: `Busca semântica falhou: ${err instanceof Error ? err.message : 'erro'}`,
        hits: [],
      });
    }
  }

  async function indexVectors() {
    if (!canManageKnowledge || indexingVectors) return;
    setIndexingVectors(true);
    try {
      const res = await fetch('/api/cali/embeddings', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'indexar' }),
      });
      const json = await res.json() as {
        indexed?: number; alreadyCurrent?: number;
        skippedUnauthorized?: number; pendingOverCap?: number;
        note?: string; error?: string;
      };
      if (!res.ok) throw new Error(json.error ?? 'indexação falhou');
      const note = `Vetores gravados: ${json.indexed ?? 0}; já atuais: `
        + `${json.alreadyCurrent ?? 0}; fora do seu acesso: `
        + `${json.skippedUnauthorized ?? 0}. ${json.note ?? ''}`;
      setSyncNote(note);
      toast(note);
      void refreshCollections(['ai_knowledge_chunks', 'ai_audit_logs']);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Indexação falhou.', 'erro');
    } finally {
      setIndexingVectors(false);
    }
  }

  return (
    <div>
      <PageHeader {...tabHeader('cali', 'base-indexada')} />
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
            value: !status ? 'Verificando…' : status.embeddingsConfigured ? 'Prontos' : 'Desligados',
            hint: status?.embeddingsConfigured
              ? 'Modelo e preço configurados'
              : 'Sem modelo ou preço: só busca textual',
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
          }))}
        />
      )}
      <SectionBlock title="Estado da indexação por fonte" className="mb-4">
        <p className="break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          Indexadas {stateCount('indexado')} · Desatualizadas {stateCount('desatualizado')}
          {' · '}Aguardando gravação {stateCount('nao_gravado')} · Órfãs {stateCount('orfao')}
          {canManageKnowledge
            ? (plan.toCreate.length || plan.toDeleteIds.length
              ? `. Retrato com diferença: ${plan.toCreate.length} para gravar, ${plan.toDeleteIds.length} para remover. Abrir a aba não escreve: use o botão Reindexar.`
              : '. Retrato sincronizado com as fontes publicadas.')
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
              <>
                <button type="button" className={btnGhost} disabled={syncing}
                  onClick={() => void reindex('manual')}>
                  <RefreshCw size={15} aria-hidden />
                  {syncing ? 'Reindexando…' : 'Reindexar'}
                </button>
                <button type="button" className={btnGhost}
                  disabled={indexingVectors || !status?.embeddingsConfigured}
                  title={status?.embeddingsConfigured
                    ? 'Grava vetor nos trechos que faltam, em lote de até 40'
                    : 'Sem modelo ou preço de embeddings no servidor'}
                  onClick={() => void indexVectors()}>
                  {indexingVectors ? 'Indexando vetores…' : 'Indexar vetores'}
                </button>
              </>
            )}
          </>
        )}
      >
        <p className="break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          Publicar ou despublicar muda a busca na hora. PDF e planilha só
          entram com extração cadastrada e conferida por outra pessoa,
          na seção abaixo. Sem conferência, nenhum trecho entra.
        </p>
        <details className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
          <summary className="cursor-pointer">Detalhes técnicos</summary>
          <p className="mt-1 break-words leading-relaxed">
            Despublicar ou excluir a fonte apaga trecho e vetor no
            banco no mesmo ato. O retrato converge só no botão
            Reindexar e o vetor só no botão Indexar vetores, em lote
            de até 40 trechos com o restante declarado: abrir esta
            aba não escreve nada. A busca semântica ranqueia no
            servidor sobre o vetor persistido e só devolve trecho de
            fonte visível para você, com link e seção.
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
          <div className="mb-3 rounded-lg bg-neutral-100 p-3 dark:bg-carbon-800">
            <p className="break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
              {semantic.note}
            </p>
            {semantic.hits.length > 0 && (
              <div className="mt-2 space-y-2">
                {semantic.hits.map((hit) => (
                  <article key={hit.id} className="min-w-0 rounded-lg border border-neutral-200 bg-white p-3 dark:border-carbon-700 dark:bg-carbon-850">
                    <p className="break-words text-sm font-bold leading-snug">
                      <Link href={hit.href} className="underline-offset-2 hover:underline">
                        {hit.title}
                      </Link>
                      {hit.version ? ` · ${hit.version}` : ''}
                      {hit.section ? ` · ${hit.section}` : ''}
                      {` · similaridade ${hit.score.toFixed(3)}`}
                    </p>
                    <p className="mt-1 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
                      {hit.content.slice(0, 500)}
                    </p>
                  </article>
                ))}
              </div>
            )}
          </div>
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
                <Link href={knowledgeSourceHref(hit.chunk.source_type)}
                  className="underline-offset-2 hover:underline">
                  {hit.chunk.title}
                </Link>
                {hit.chunk.version ? ` · ${hit.chunk.version}` : ''}
                {hit.chunk.section ? ` · ${hit.chunk.section}` : ''}
              </p>
              <p className="mt-1 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
                {hit.chunk.content.slice(0, 500)}
              </p>
              <Link href={knowledgeSourceHref(hit.chunk.source_type)}
                className="mt-1 inline-flex min-h-10 items-center text-xs font-semibold text-yellow-800 underline dark:text-calango">
                Abrir fonte
              </Link>
            </article>
          ))}
        </div>
        )}
      </SectionBlock>
      <ExtractionSection
        extractions={data.ai_knowledge_extractions ?? []}
        documents={data.documents}
        currentUserId={currentUser?.id ?? null}
        canManage={canManageKnowledge}
        demo={mode === 'demo'}
        onCreate={async (record) => {
          const ok = await addRecord('ai_knowledge_extractions', record);
          if (ok) {
            toast('Extração cadastrada, aguardando conferência de outra pessoa.');
            void refreshCollections(['ai_knowledge_extractions']);
          }
          return Boolean(ok);
        }}
        onUpdate={async (id, patch) => {
          const ok = await updateRecord(
            'ai_knowledge_extractions', id, patch);
          if (ok) {
            void refreshCollections([
              'ai_knowledge_extractions', 'ai_knowledge_chunks',
            ]);
          }
          return Boolean(ok);
        }}
        onDelete={async (id) => {
          const ok = await removeRecord('ai_knowledge_extractions', id);
          if (ok) {
            toast('Extração excluída.');
            void refreshCollections(['ai_knowledge_extractions']);
          }
          return Boolean(ok);
        }}
        toast={toast}
      />
    </div>
  );
}

const EXTRACTION_PERMISSION_LABELS: Record<string, string> = {
  'dashboard.view': 'Toda a equipe aprovada',
  'knowledge.view': 'Quem lê Conhecimento',
  'engineering.view': 'Quem lê Engenharia',
  'announcements.view': 'Quem lê Comunicados',
};

/** Extração de PDF ou planilha (G5): cadastra quem gerencia a base,
 *  confere outra pessoa contra o arquivo, e só conferida indexa.
 *  Editar texto conferido devolve para pendente no banco e apaga os
 *  trechos. Regulamento é extração para toda a equipe aprovada. */
function ExtractionSection({
  extractions, documents, currentUserId, canManage, demo,
  onCreate, onUpdate, onDelete, toast,
}: {
  extractions: AiKnowledgeExtraction[];
  documents: { id: string; title: string; version: string; status: string; doc_type: string }[];
  currentUserId: string | null;
  canManage: boolean;
  demo: boolean;
  onCreate: (record: Record<string, unknown>) => Promise<boolean>;
  onUpdate: (id: string, patch: Record<string, unknown>) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
  toast: (message: string, kind?: 'ok' | 'erro') => void;
}) {
  const [kind, setKind] = useState<'pdf' | 'planilha'>('pdf');
  const [isRegulamento, setIsRegulamento] = useState(false);
  const [documentId, setDocumentId] = useState('');
  const [title, setTitle] = useState('');
  const [section, setSection] = useState('');
  const [pageLabel, setPageLabel] = useState('');
  const [version, setVersion] = useState('');
  const [permission, setPermission] = useState<Permission>('engineering.view');
  const [text, setText] = useState('');
  const [noteById, setNoteById] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const approvedDocuments = documents.filter((d) => d.status === 'Aprovado');

  async function create() {
    if (!title.trim() || !text.trim()) {
      toast('Informe o título da fonte e o texto extraído.', 'erro');
      return;
    }
    if (text.length > 20000) {
      toast('Texto acima de 20000 caracteres: cadastre por seção.', 'erro');
      return;
    }
    setSaving(true);
    try {
      const ok = await onCreate({
        kind,
        is_regulamento: isRegulamento,
        document_id: documentId || null,
        source_title: title.trim(),
        source_version: version.trim() || null,
        section: section.trim() || null,
        page_label: pageLabel.trim() || null,
        extracted_text: text.trim(),
        required_permission: isRegulamento ? 'dashboard.view' : permission,
        status: 'pendente',
        created_by: currentUserId,
      });
      if (ok) {
        setTitle(''); setSection(''); setPageLabel('');
        setVersion(''); setText('');
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <SectionBlock title="Extrações de PDF e planilha" className="mt-4">
      <p className="break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
        Cole aqui o texto extraído do arquivo, por seção ou aba. Quem
        cadastrou não confere a própria: outra pessoa com
        ai.manage_knowledge confere contra o PDF ou a planilha e só
        então o trecho entra na base, com a permissão da fonte.
        Regulamento sem extração conferida continua fora da leitura
        do assistente, declarado e sem regra inventada.
        {demo ? ' No demo, a conferência é simulada na tela.' : ''}
      </p>
      {canManage ? (
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          <label className="block">
            <span className={labelCls}>Tipo</span>
            <select value={kind} className={inputCls} aria-label="Tipo da extração"
              onChange={(e) => setKind(e.target.value as 'pdf' | 'planilha')}>
              <option value="pdf">PDF</option>
              <option value="planilha">Planilha</option>
            </select>
          </label>
          <label className="block">
            <span className={labelCls}>Documento ligado (opcional)</span>
            <select value={documentId} className={inputCls}
              aria-label="Documento ligado à extração"
              onChange={(e) => setDocumentId(e.target.value)}>
              <option value="">Sem documento ligado</option>
              {approvedDocuments.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.title} · {doc.version}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-h-10 items-center gap-2 text-sm">
            <input type="checkbox" checked={isRegulamento}
              onChange={(e) => setIsRegulamento(e.target.checked)} />
            É trecho do Regulamento
          </label>
          <label className="block md:col-span-2">
            <span className={labelCls}>Título da fonte</span>
            <input value={title} className={inputCls}
              placeholder="Ex.: Regulamento Administrativo e Técnico"
              onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="block">
            <span className={labelCls}>Versão</span>
            <input value={version} className={inputCls}
              placeholder="Ex.: emenda 06/2025"
              onChange={(e) => setVersion(e.target.value)} />
          </label>
          <label className="block">
            <span className={labelCls}>Seção ou aba</span>
            <input value={section} className={inputCls}
              placeholder="Ex.: Artigo 12, Freios"
              onChange={(e) => setSection(e.target.value)} />
          </label>
          <label className="block">
            <span className={labelCls}>Página ou célula</span>
            <input value={pageLabel} className={inputCls}
              placeholder="Ex.: página 34"
              onChange={(e) => setPageLabel(e.target.value)} />
          </label>
          <label className="block">
            <span className={labelCls}>Quem pode ver o trecho</span>
            <select value={isRegulamento ? 'dashboard.view' : permission}
              className={inputCls} disabled={isRegulamento}
              aria-label="Permissão da extração"
              onChange={(e) => setPermission(e.target.value as Permission)}>
              {Object.entries(EXTRACTION_PERMISSION_LABELS).map(
                ([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
            </select>
          </label>
          <label className="block md:col-span-3">
            <span className={labelCls}>Texto extraído, conferido contra o arquivo</span>
            <textarea value={text} className={inputCls} rows={5}
              maxLength={20000}
              placeholder="Cole o trecho exato. Sem CPF, e-mail ou contato."
              onChange={(e) => setText(e.target.value)} />
          </label>
          <div className="md:col-span-3">
            <button type="button" className={btnPrimary} disabled={saving}
              onClick={() => void create()}>
              {saving ? 'Cadastrando…' : 'Cadastrar para conferência'}
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-2 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
          Cadastrar e conferir extração exige ai.manage_knowledge.
          Você vê abaixo as conferidas cuja permissão você tem.
        </p>
      )}
      {extractions.length === 0 ? (
        <div className="mt-3">
          <CompactEmpty title="Nenhuma extração cadastrada visível" />
        </div>
      ) : (
        <ul className="mt-3 space-y-2">
          {extractions.map((extraction) => {
            const mine = extraction.created_by === currentUserId;
            const canCheck = canManage && !mine
              && extraction.status === 'pendente';
            return (
              <li key={extraction.id}
                className="rounded-lg border border-neutral-200 px-3 py-2 dark:border-carbon-700">
                <div className="flex flex-wrap items-center gap-2">
                  <Pill tone={extraction.status === 'conferida' ? 'green'
                    : extraction.status === 'pendente' ? 'yellow' : 'neutral'}>
                    {extraction.status}
                  </Pill>
                  <span className="min-w-0 flex-1 basis-48 break-words text-sm font-medium leading-snug">
                    {extraction.source_title}
                    {extraction.is_regulamento ? ' · Regulamento' : ''}
                  </span>
                  <span className="break-words text-xs text-neutral-600 dark:text-neutral-400">
                    {extraction.kind === 'pdf' ? 'PDF' : 'Planilha'}
                    {extraction.source_version
                      ? ` · ${extraction.source_version}` : ''}
                    {extraction.section ? ` · ${extraction.section}` : ''}
                    {extraction.page_label
                      ? ` · ${extraction.page_label}` : ''}
                    {' · '}
                    {EXTRACTION_PERMISSION_LABELS[extraction.required_permission]
                      ?? extraction.required_permission}
                  </span>
                </div>
                <p className="mt-1 break-words text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
                  {extraction.extracted_text.slice(0, 420)}
                </p>
                {extraction.status === 'pendente' && mine && (
                  <p className="mt-1 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                    Aguardando conferência de outra pessoa contra o
                    arquivo. Quem cadastrou não confere a própria.
                  </p>
                )}
                {extraction.check_note && (
                  <p className="mt-1 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                    Nota da conferência: {extraction.check_note}
                  </p>
                )}
                {canManage && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {canCheck && (
                      <>
                        <input
                          value={noteById[extraction.id] ?? ''}
                          className={`${inputCls} sm:w-64`}
                          placeholder="Nota ou motivo da rejeição"
                          aria-label="Nota da conferência"
                          onChange={(e) => setNoteById((prev) => ({
                            ...prev, [extraction.id]: e.target.value,
                          }))} />
                        <button type="button" className={btnPrimary}
                          onClick={() => void onUpdate(extraction.id, {
                            status: 'conferida',
                            check_note: noteById[extraction.id]?.trim() || null,
                          })}>
                          Conferi contra o arquivo
                        </button>
                        <button type="button" className={btnGhost}
                          onClick={() => {
                            const note = noteById[extraction.id]?.trim();
                            if (!note) {
                              toast('Rejeitar exige o motivo registrado.', 'erro');
                              return;
                            }
                            void onUpdate(extraction.id, {
                              status: 'rejeitada', check_note: note,
                            });
                          }}>
                          Rejeitar
                        </button>
                      </>
                    )}
                    {extraction.status !== 'arquivada' && (
                      <button type="button" className={btnGhost}
                        onClick={() => void onUpdate(extraction.id, {
                          status: 'arquivada',
                        })}>
                        Arquivar
                      </button>
                    )}
                    {(extraction.status === 'arquivada'
                      || extraction.status === 'rejeitada') && (
                      <button type="button" className={btnGhost}
                        onClick={() => void onUpdate(extraction.id, {
                          status: 'pendente',
                        })}>
                        Reabrir para conferência
                      </button>
                    )}
                    {extraction.status !== 'conferida' && (
                      <button type="button" className={btnGhost}
                        onClick={() => void onDelete(extraction.id)}>
                        Excluir
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </SectionBlock>
  );
}

// --- Control Center: filtros e agregados de uso (item 6) ------------------
// Só AGREGADOS de ai_usage_records/ai_audit_logs (que a RLS já limita a
// ai.view_usage): nenhuma conversa alheia é lida aqui. Custo segue a regra
// da casa — real × estimado × desconhecido × local, nunca zero silencioso.
