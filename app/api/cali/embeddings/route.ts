import { NextResponse } from 'next/server';
import {
  KNOWLEDGE_SOURCE_PERMISSION, isChunkSourceIndexable,
} from '@/lib/cali';
import {
  caliServerError, guardCaliRoute, readJsonBody,
} from '@/lib/cali-api-guard';
import { parseCaliEmbeddingsRequest } from '@/lib/cali-contract';
import {
  recordCaliAudit, recordCaliUsage, reserveCaliProviderUsage,
  resolveCaliProviderReservation,
} from '@/lib/cali-context-server';
import { embedTexts, providerConfig } from '@/lib/cali-server';

// Embeddings para busca semântica (RAG). Fronteira de confiança: o cliente
// envia só {query, chunkIds}; o texto dos trechos é carregado aqui de
// ai_knowledge_chunks com a RLS do usuário (trecho sem permissão não
// volta e não é embeddado). Teto total de caracteres aplicado no
// servidor. Sem provedor/modelo de embedding: 409 declarado e a busca
// textual local continua valendo.
const MAX_TOTAL_CHARS = 48000;

export async function POST(request: Request) {
  const guard = await guardCaliRoute(request, {
    route: 'embeddings',
    permissions: ['ai.use', 'ai.use_internal_tools'],
    perMinute: 10,
    demoRequiresSecret: true,
  });
  if (!guard.ok) return guard.response;

  const json = await readJsonBody(request);
  if (!json.ok) return json.response;
  const parsed = parseCaliEmbeddingsRequest(json.body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const { query, chunkIds } = parsed.value;

  const cfg = providerConfig();
  if (!cfg?.embeddingModel) {
    return NextResponse.json({
      error: 'Busca semântica indisponível: sem embeddings no servidor.',
      mode: 'local',
    }, { status: 409 });
  }
  if (!guard.supabase || !guard.userId) {
    // Sem banco não há trecho autorizado a carregar: texto arbitrário do
    // cliente nunca é embeddado.
    return NextResponse.json({
      error: 'Busca semântica exige sessão.',
      mode: 'local',
    }, { status: 403 });
  }

  const { data: rows, error } = await guard.supabase
    .from('ai_knowledge_chunks')
    .select('id, title, content, source_type, source_id, required_permission')
    .in('id', chunkIds);
  if (error) return caliServerError('leitura de trechos p/ embeddings', error);
  const byId = new Map((rows ?? []).map((r) => [r.id as string, r]));

  // Revalidação da FONTE no servidor (Fase 8): retrato gravado não basta.
  // Trecho cuja fonte despublicou (artigo), saiu de Aprovado (documento),
  // virou rascunho (comunicado), foi excluída, ou cuja permissão gravada
  // é mais fraca que a da fonte / que quem busca não tem, NÃO é
  // embeddado nem devolvido — quem não vê o documento não recebe o trecho.
  const sourceIds = (type: string) => [...new Set((rows ?? [])
    .filter((r) => r.source_type === type)
    .map((r) => r.source_id as string))];
  const [articles, documents, announcements] = await Promise.all([
    sourceIds('artigo').length
      ? guard.supabase.from('knowledge_articles')
        .select('id, is_published').in('id', sourceIds('artigo'))
      : Promise.resolve({ data: [], error: null }),
    sourceIds('documento').length
      ? guard.supabase.from('documents')
        .select('id, status').in('id', sourceIds('documento'))
      : Promise.resolve({ data: [], error: null }),
    sourceIds('comunicado').length
      ? guard.supabase.from('announcements')
        .select('id, category').in('id', sourceIds('comunicado'))
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (articles.error || documents.error || announcements.error) {
    return caliServerError('revalidação da fonte dos trechos',
      articles.error ?? documents.error ?? announcements.error);
  }
  const sourceByKey = new Map<string, {
    is_published?: boolean; status?: string; category?: string;
  }>();
  for (const a of articles.data ?? []) {
    sourceByKey.set(`artigo:${a.id}`, { is_published: a.is_published });
  }
  for (const d of documents.data ?? []) {
    sourceByKey.set(`documento:${d.id}`, { status: d.status });
  }
  for (const a of announcements.data ?? []) {
    sourceByKey.set(`comunicado:${a.id}`, { category: a.category });
  }
  const authorized: string[] = [];
  for (const id of chunkIds) {
    const row = byId.get(id);
    if (!row) continue;
    const expected = KNOWLEDGE_SOURCE_PERMISSION[row.source_type as string];
    if (!expected || row.required_permission !== expected) continue;
    if (!(await guard.hasPermission(expected))) continue;
    const source = sourceByKey.get(`${row.source_type}:${row.source_id}`);
    if (!isChunkSourceIndexable(row.source_type as string, source)) continue;
    authorized.push(id);
  }
  const missingChunkIds = chunkIds.filter((id) => !authorized.includes(id));
  if (!authorized.length) {
    return NextResponse.json({
      error: 'Nenhum trecho autorizado. Reindexe a base.',
    }, { status: 404 });
  }

  const perChunk = Math.max(200,
    Math.floor((MAX_TOTAL_CHARS - query.length) / authorized.length));
  const texts = [
    query,
    ...authorized.map((id) =>
      String(byId.get(id)?.content ?? '').slice(0, perChunk)),
  ];

  // Reserva atômica antes do gasto: embeddings não têm preço
  // próprio configurado, então o custo reservado é desconhecido e,
  // com orçamento mensal, o banco bloqueia (fail-closed declarado).
  const reservation = await reserveCaliProviderUsage({
    supabase: guard.supabase, userId: guard.userId,
    route: 'embeddings', countDaily: true, reservedCostUsd: null,
  });
  if (!reservation.ok) {
    return NextResponse.json(
      { error: reservation.error, mode: 'local' },
      { status: reservation.status });
  }
  try {
    const { embeddings, usage } = await embedTexts(cfg, texts);
    const [queryEmbedding, ...chunkEmbeddings] = embeddings;
    await recordCaliUsage(guard.supabase, guard.userId, {
      mode: 'provedor',
      provider: cfg.slug,
      model: cfg.embeddingModel,
      usage,
      // Preço de embeddings não é o preço do modelo de chat: sem preço
      // próprio configurado, custo é desconhecido (null), nunca estimado
      // com a tarifa errada.
      inputPricePerMillion: null,
      outputPricePerMillion: null,
      action: 'embeddings',
      tool: 'conhecimento',
      detail: `Trechos embeddados: ${authorized.length}`
        + `${missingChunkIds.length
          ? `; sem acesso: ${missingChunkIds.length}` : ''}.`,
    });
    await resolveCaliProviderReservation({
      userId: guard.userId,
      reservationId: reservation.reservationId,
      outcome: 'concluida',
    });
    return NextResponse.json({
      queryEmbedding,
      embeddings: authorized.map((chunkId, i) => ({
        chunkId, embedding: chunkEmbeddings[i] ?? [],
      })),
      missingChunkIds,
      model: cfg.embeddingModel,
    }, { headers: { 'x-cali-rate-limit': guard.rateLimitMode } });
  } catch (err) {
    await resolveCaliProviderReservation({
      userId: guard.userId,
      reservationId: reservation.reservationId,
      outcome: 'liberada',
    });
    await recordCaliAudit(guard.supabase, guard.userId,
      'embeddings_falhou', 'conhecimento',
      'Falha no provedor de embeddings (detalhe no log do servidor).');
    return caliServerError('embeddings', err);
  }
}
