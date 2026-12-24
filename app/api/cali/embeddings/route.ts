import { NextResponse } from 'next/server';
import {
  caliServerError, guardCaliRoute, readJsonBody,
} from '@/lib/cali-api-guard';
import { parseCaliEmbeddingsRequest } from '@/lib/cali-contract';
import {
  checkCaliLimits, loadCaliSettings, recordCaliAudit, recordCaliUsage,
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
      error: 'Busca semântica indisponível: CALI_EMBEDDING_MODEL não configurado.',
      mode: 'local',
    }, { status: 409 });
  }
  if (!guard.supabase || !guard.userId) {
    // Sem banco não há trecho autorizado a carregar: texto arbitrário do
    // cliente nunca é embeddado.
    return NextResponse.json({
      error: 'Embeddings exigem sessão: os trechos são carregados do '
        + 'banco com a sua permissão.',
      mode: 'local',
    }, { status: 403 });
  }

  const settings = await loadCaliSettings(guard.supabase);
  const limits = await checkCaliLimits({
    supabase: guard.supabase, userId: guard.userId, settings,
    countDaily: true,
  });
  if (!limits.ok) {
    return NextResponse.json(
      { error: limits.error, mode: 'local' }, { status: limits.status });
  }

  const { data: rows, error } = await guard.supabase
    .from('ai_knowledge_chunks')
    .select('id, title, content')
    .in('id', chunkIds);
  if (error) return caliServerError('leitura de trechos p/ embeddings', error);
  const byId = new Map((rows ?? []).map((r) => [r.id as string, r]));
  const authorized = chunkIds.filter((id) => byId.has(id));
  const missingChunkIds = chunkIds.filter((id) => !byId.has(id));
  if (!authorized.length) {
    return NextResponse.json({
      error: 'Nenhum trecho autorizado encontrado para os ids enviados '
        + '(reindexe a base ou verifique a permissão dos trechos).',
    }, { status: 404 });
  }

  const perChunk = Math.max(200,
    Math.floor((MAX_TOTAL_CHARS - query.length) / authorized.length));
  const texts = [
    query,
    ...authorized.map((id) =>
      String(byId.get(id)?.content ?? '').slice(0, perChunk)),
  ];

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
      detail: `${authorized.length} trecho(s) autorizado(s) embeddado(s)`
        + `${missingChunkIds.length
          ? `; ${missingChunkIds.length} id(s) sem acesso/inexistente(s)` : ''}.`,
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
    await recordCaliAudit(guard.supabase, guard.userId,
      'embeddings_falhou', 'conhecimento',
      'Falha no provedor de embeddings (detalhe no log do servidor).');
    return caliServerError('embeddings', err);
  }
}
