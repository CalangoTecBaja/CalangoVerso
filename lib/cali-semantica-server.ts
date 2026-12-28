// CalangoGPT: busca semântica no servidor (G5). Servidor somente.
//
// Desenho: o vetor do trecho mora em ai_knowledge_chunks com modelo,
// dimensão e hash do conteúdo (migration 0065). A pergunta é
// embeddada pelo provedor configurado pela equipe e o ranking é a
// RPC cali_search_knowledge_semantic, com a sessão de quem pergunta:
// trecho só volta com a permissão gravada e a fonte publicada ou
// conferida no ato. Nada aqui usa service role para ler dado; a
// chave de serviço só grava o vetor no trecho já validado, na
// indexação pedida por quem gerencia a base.
//
// Sem provedor com embeddings e preço próprio, este módulo não é
// chamado: busca textual local segue e o estado é declarado.

import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  KNOWLEDGE_SOURCE_PERMISSION, isChunkSourceIndexable,
  knowledgeSourceHref, redactSensitive,
} from './cali';
import { caliServiceClient } from './cali-context-server';
import {
  embedTexts, embeddingsReady, type CaliFetch, type ProviderConfig,
  type ProviderUsage,
} from './cali-server';
import type { AiCitation, Permission } from './types';

export interface SemanticHit {
  chunkId: string;
  sourceType: string;
  sourceId: string;
  title: string;
  section: string | null;
  version: string | null;
  content: string;
  isRegulamento: boolean;
  score: number;
  href: string;
}

/** Texto que vira vetor: título, seção e conteúdo, já redigido. O
 *  hash é deste texto, para vetor velho nunca casar conteúdo novo. */
export function chunkEmbeddingText(chunk: {
  title: string; section?: string | null; content: string;
}): string {
  return redactSensitive(
    [chunk.title, chunk.section ?? '', chunk.content]
      .filter(Boolean).join('\n')).slice(0, 4000);
}

export function chunkContentHash(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function hitHref(sourceType: string, isRegulamento: boolean): string {
  return isRegulamento
    ? '/regulamento' : knowledgeSourceHref(sourceType);
}

/** Embedda a pergunta e ranqueia no banco. Devolve também o uso
 *  real dos embeddings para a rota gravar custo com preço próprio. */
export async function semanticSearchServer(input: {
  supabase: SupabaseClient;
  cfg: ProviderConfig;
  query: string;
  limit?: number;
  fetchImpl?: CaliFetch;
}): Promise<{
  hits: SemanticHit[];
  usage: ProviderUsage;
  model: string;
}> {
  if (!embeddingsReady(input.cfg)) {
    throw new Error(
      'Busca semântica desligada: sem modelo ou preço de embeddings.');
  }
  const { embeddings, usage } = await embedTexts(
    input.cfg, [input.query], input.fetchImpl);
  const queryEmbedding = embeddings[0];
  if (!queryEmbedding?.length) {
    throw new Error('Provedor de embeddings não retornou vetor.');
  }
  const { data, error } = await input.supabase.rpc(
    'cali_search_knowledge_semantic', {
      p_query_embedding: queryEmbedding,
      p_embedding_model: input.cfg.embeddingModel,
      p_limit: input.limit ?? 5,
      p_min_score: 0,
    });
  if (error) {
    console.error('[cali] ranking semântico falhou:', error.message);
    throw new Error(
      'Ranking semântico indisponível: falta aplicar a migration '
      + '0065 no Supabase.');
  }
  const rows = (data ?? []) as Record<string, unknown>[];
  return {
    model: input.cfg.embeddingModel!,
    usage,
    hits: rows.map((row) => ({
      chunkId: String(row.chunk_id),
      sourceType: String(row.source_type),
      sourceId: String(row.source_id),
      title: String(row.title),
      section: (row.section as string | null) ?? null,
      version: (row.version as string | null) ?? null,
      content: redactSensitive(String(row.content)),
      isRegulamento: Boolean(row.is_regulamento),
      score: Number(row.score) || 0,
      href: hitHref(String(row.source_type), Boolean(row.is_regulamento)),
    })),
  };
}

/** Trechos semânticos como bloco de ferramenta citável, com link e
 *  seção. O provedor recebe isto como dado delimitado, igual às
 *  outras ferramentas; no modo local não há embedding de pergunta,
 *  porque pergunta local não sai para provedor nenhum. */
export function semanticHitsMarkdown(hits: SemanticHit[]): string {
  if (!hits.length) return '';
  return '### Trechos da base por busca semântica (com citação)\n\n'
    + hits.map((hit) =>
      `**${hit.title}**${hit.version ? ` (${hit.version})` : ''}`
      + `${hit.section ? ` · ${hit.section}` : ''}\n`
      + `> ${hit.content.slice(0, 420)}`).join('\n\n');
}

export function semanticHitsCitations(hits: SemanticHit[]): AiCitation[] {
  return hits.map((hit) => ({
    kind: 'documento' as const,
    label: hit.title,
    href: hit.href,
    detail: [hit.section, hit.version, 'busca semântica']
      .filter(Boolean).join(' · '),
  }));
}

export interface IndexEmbeddingsResult {
  indexed: number;
  alreadyCurrent: number;
  skippedUnauthorized: number;
  pendingOverCap: number;
  usage: ProviderUsage;
  inputChars: number;
}

const MAX_INDEX_BATCH = 40;

/** Indexa vetores dos trechos gravados que faltam ou estão velhos,
 *  em lote com teto declarado. Só trecho cuja fonte continua
 *  publicada ou conferida e cuja permissão quem indexa tem: trecho
 *  fora do acesso de quem gerencia não é embeddado nem apagado. */
export async function indexChunkEmbeddings(input: {
  supabase: SupabaseClient;
  cfg: ProviderConfig;
  hasPermission: (permission: Permission) => Promise<boolean>;
  fetchImpl?: CaliFetch;
}): Promise<IndexEmbeddingsResult> {
  if (!embeddingsReady(input.cfg)) {
    throw new Error(
      'Indexação de vetores desligada: sem modelo ou preço de '
      + 'embeddings no servidor.');
  }
  const service = caliServiceClient();
  if (!service) {
    throw new Error(
      'Indexação de vetores exige SUPABASE_SERVICE_ROLE_KEY no '
      + 'servidor para gravar o vetor no trecho validado.');
  }
  const { data: rows, error } = await input.supabase
    .from('ai_knowledge_chunks')
    .select('id, title, section, content, source_type, source_id, '
      + 'required_permission, embedding_model, '
      + 'embedding_content_hash')
    .order('created_at', { ascending: true })
    .limit(500);
  if (error) {
    console.error('[cali] leitura de trechos p/ vetores:', error.message);
    throw new Error('Leitura dos trechos gravados falhou.');
  }
  const chunks = (rows ?? []) as unknown as Record<string, unknown>[];
  // Revalida a fonte de cada trecho antes de embeddar, igual à
  // busca: fonte despublicada não ganha vetor novo.
  const sourceIds = (type: string) => [...new Set(chunks
    .filter((c) => c.source_type === type)
    .map((c) => String(c.source_id)))];
  const loadSources = async (
    table: string, columns: string, ids: string[],
  ) => {
    if (!ids.length) return new Map<string, Record<string, unknown>>();
    const { data, error: sourceError } = await input.supabase
      .from(table).select(columns).in('id', ids);
    if (sourceError) {
      console.error('[cali] revalidação de fonte:', sourceError.message);
      throw new Error('Revalidação da fonte dos trechos falhou.');
    }
    return new Map(((data ?? []) as unknown as Record<string, unknown>[])
      .map((row) => [String(row.id), row]));
  };
  const [articles, documents, announcements, extractions] =
    await Promise.all([
      loadSources('knowledge_articles', 'id, is_published',
        sourceIds('artigo')),
      loadSources('documents', 'id, status', sourceIds('documento')),
      loadSources('announcements', 'id, category',
        sourceIds('comunicado')),
      loadSources('ai_knowledge_extractions',
        'id, status, required_permission', sourceIds('extracao')),
    ]);
  const sourceOf = (chunk: Record<string, unknown>) => {
    const id = String(chunk.source_id);
    switch (chunk.source_type) {
      case 'artigo': return articles.get(id);
      case 'documento': return documents.get(id);
      case 'comunicado': return announcements.get(id);
      case 'extracao': return extractions.get(id);
      default: return undefined;
    }
  };
  let alreadyCurrent = 0;
  let skippedUnauthorized = 0;
  const pending: {
    id: string; text: string; hash: string;
  }[] = [];
  for (const chunk of chunks) {
    const expected = (chunk.source_type === 'extracao'
      ? (extractions.get(String(chunk.source_id))
        ?.required_permission as Permission | undefined)
      : KNOWLEDGE_SOURCE_PERMISSION[String(chunk.source_type)]);
    if (!expected || chunk.required_permission !== expected
      || !(await input.hasPermission(expected))
      || !isChunkSourceIndexable(
        String(chunk.source_type), sourceOf(chunk))) {
      skippedUnauthorized += 1;
      continue;
    }
    const text = chunkEmbeddingText({
      title: String(chunk.title),
      section: (chunk.section as string | null) ?? null,
      content: String(chunk.content),
    });
    const hash = chunkContentHash(text);
    if (chunk.embedding_model === input.cfg.embeddingModel
      && chunk.embedding_content_hash === hash) {
      alreadyCurrent += 1;
      continue;
    }
    pending.push({ id: String(chunk.id), text, hash });
  }
  const batch = pending.slice(0, MAX_INDEX_BATCH);
  const pendingOverCap = pending.length - batch.length;
  if (!batch.length) {
    return {
      indexed: 0, alreadyCurrent, skippedUnauthorized,
      pendingOverCap,
      usage: { inputTokens: 0, outputTokens: 0 }, inputChars: 0,
    };
  }
  const inputChars = batch.reduce((sum, item) => sum + item.text.length, 0);
  const { embeddings, usage } = await embedTexts(
    input.cfg, batch.map((item) => item.text), input.fetchImpl);
  if (embeddings.length !== batch.length
    || embeddings.some((vector) => !vector?.length)) {
    throw new Error('Provedor de embeddings retornou vetor incompleto.');
  }
  let indexed = 0;
  for (const [index, item] of batch.entries()) {
    const vector = embeddings[index];
    const { error: updateError } = await service
      .from('ai_knowledge_chunks')
      .update({
        embedding_values: vector,
        embedding_model: input.cfg.embeddingModel,
        embedding_dimensions: vector.length,
        embedding_content_hash: item.hash,
        embedded_at: new Date().toISOString(),
      })
      .eq('id', item.id);
    if (updateError) {
      console.error('[cali] gravar vetor falhou:', updateError.message);
      throw new Error(
        'Gravar vetor falhou no meio do lote: os já gravados valem, '
        + 'rode a indexação de novo para o restante.');
    }
    indexed += 1;
  }
  return {
    indexed, alreadyCurrent, skippedUnauthorized, pendingOverCap,
    usage, inputChars,
  };
}
