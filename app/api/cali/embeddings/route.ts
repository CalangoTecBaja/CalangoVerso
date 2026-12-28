import { NextResponse } from 'next/server';
import {
  caliServerError, guardCaliRoute, readJsonBody,
} from '@/lib/cali-api-guard';
import { parseCaliEmbeddingsRequest } from '@/lib/cali-contract';
import {
  recordCaliAudit, recordCaliUsage, reserveCaliProviderUsage,
  resolveCaliProviderReservation,
} from '@/lib/cali-context-server';
import {
  estimateEmbeddingReservedCostUsd, embeddingsReady, providerConfig,
} from '@/lib/cali-server';
import {
  indexChunkEmbeddings, semanticSearchServer,
} from '@/lib/cali-semantica-server';

// Embeddings e busca semântica (G5). Fronteira de confiança: o
// cliente pede buscar ou indexar, nunca manda texto de trecho nem
// vetor. Buscar embedda só a consulta e o ranking é a RPC
// cali_search_knowledge_semantic com a RLS de quem pergunta: trecho
// só volta com a permissão gravada e a fonte publicada ou conferida,
// com título, seção e link. Indexar grava vetor persistido nos
// trechos que faltam, em lote com teto declarado, só para quem
// gerencia a base e só trecho cuja fonte a pessoa pode ver.
// Sem modelo ou preço próprio de embeddings: desligado declarado,
// busca textual segue. Reserva atômica antes do gasto, pelo preço
// próprio, nas duas ações.
const MAX_INDEX_INPUT_CHARS = 40 * 4000;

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

  const cfg = providerConfig();
  const hasEmbeddingModel = Boolean(cfg?.embeddingModel);
  if (!embeddingsReady(cfg)) {
    return NextResponse.json({
      error: hasEmbeddingModel
        ? 'Busca semântica desligada: falta o preço próprio dos '
          + 'embeddings no servidor '
          + '(CALI_EMBEDDING_PRICE_PER_MILLION_USD). A busca textual '
          + 'segue valendo.'
        : 'Busca semântica desligada: sem provedor com embeddings '
          + 'no servidor. A busca textual segue valendo.',
      mode: 'local',
      embeddingsConfigured: false,
    }, { status: 409 });
  }
  if (!guard.supabase || !guard.userId) {
    return NextResponse.json({
      error: 'Busca semântica exige sessão.',
      mode: 'local',
    }, { status: 403 });
  }

  if (parsed.value.action === 'indexar') {
    if (!(await guard.hasPermission('ai.manage_knowledge'))) {
      return NextResponse.json({
        error: 'Sem ai.manage_knowledge para indexar vetores.',
      }, { status: 403 });
    }
    const reservation = await reserveCaliProviderUsage({
      supabase: guard.supabase, userId: guard.userId,
      route: 'embeddings', countDaily: true,
      reservedCostUsd: estimateEmbeddingReservedCostUsd(
        cfg, MAX_INDEX_INPUT_CHARS),
    });
    if (!reservation.ok) {
      return NextResponse.json(
        { error: reservation.error, mode: 'local' },
        { status: reservation.status });
    }
    try {
      const result = await indexChunkEmbeddings({
        supabase: guard.supabase, cfg,
        hasPermission: guard.hasPermission,
      });
      if (result.indexed > 0) {
        await recordCaliUsage(guard.supabase, guard.userId, {
          mode: 'provedor',
          provider: cfg.slug,
          model: cfg.embeddingModel,
          usage: result.usage,
          inputPricePerMillion: cfg.embeddingPricePerMillion,
          outputPricePerMillion: 0,
          action: 'embeddings',
          tool: 'conhecimento',
          detail: `Vetores indexados: ${result.indexed}; já atuais: `
            + `${result.alreadyCurrent}; fora do acesso de quem `
            + `indexou: ${result.skippedUnauthorized}; acima do teto `
            + `do lote: ${result.pendingOverCap}.`,
        });
        await recordCaliAudit(guard.supabase, guard.userId,
          'conhecimento_indexado', 'conhecimento',
          `Vetores gravados em ${result.indexed} trechos da base.`);
      }
      await resolveCaliProviderReservation({
        userId: guard.userId,
        reservationId: reservation.reservationId,
        outcome: result.indexed > 0 ? 'concluida' : 'liberada',
      });
      return NextResponse.json({
        action: 'indexar',
        indexed: result.indexed,
        alreadyCurrent: result.alreadyCurrent,
        skippedUnauthorized: result.skippedUnauthorized,
        pendingOverCap: result.pendingOverCap,
        model: cfg.embeddingModel,
        note: result.pendingOverCap > 0
          ? `Lote de até 40 trechos por vez: restam `
            + `${result.pendingOverCap} para a próxima indexação.`
          : 'Nenhum trecho pendente de vetor neste lote.',
      }, { headers: { 'x-cali-rate-limit': guard.rateLimitMode } });
    } catch (err) {
      await resolveCaliProviderReservation({
        userId: guard.userId,
        reservationId: reservation.reservationId,
        outcome: 'liberada',
      });
      await recordCaliAudit(guard.supabase, guard.userId,
        'embeddings_falhou', 'conhecimento',
        'Falha ao indexar vetores (detalhe no log do servidor).');
      return caliServerError('indexação de vetores', err);
    }
  }

  const query = parsed.value.query;
  const reservation = await reserveCaliProviderUsage({
    supabase: guard.supabase, userId: guard.userId,
    route: 'embeddings', countDaily: true,
    reservedCostUsd: estimateEmbeddingReservedCostUsd(cfg, query.length),
  });
  if (!reservation.ok) {
    return NextResponse.json(
      { error: reservation.error, mode: 'local' },
      { status: reservation.status });
  }
  try {
    const result = await semanticSearchServer({
      supabase: guard.supabase, cfg, query, limit: 5,
    });
    await recordCaliUsage(guard.supabase, guard.userId, {
      mode: 'provedor',
      provider: cfg.slug,
      model: cfg.embeddingModel,
      usage: result.usage,
      inputPricePerMillion: cfg.embeddingPricePerMillion,
      outputPricePerMillion: 0,
      action: 'embeddings',
      tool: 'conhecimento',
      detail: `Busca semântica com ranking no servidor: `
        + `${result.hits.length} trechos visíveis devolvidos.`,
    });
    await resolveCaliProviderReservation({
      userId: guard.userId,
      reservationId: reservation.reservationId,
      outcome: 'concluida',
    });
    return NextResponse.json({
      action: 'buscar',
      model: result.model,
      hits: result.hits.map((hit) => ({
        id: hit.chunkId,
        title: hit.title,
        section: hit.section,
        version: hit.version,
        content: hit.content,
        href: hit.href,
        score: hit.score,
        isRegulamento: hit.isRegulamento,
      })),
      note: result.hits.length
        ? 'Ranking no servidor sobre vetor persistido, só trecho de '
          + 'fonte visível para você.'
        : 'Nenhum trecho com vetor de fonte visível para você. '
          + 'Indexe os vetores na base ou use a busca textual.',
    }, { headers: { 'x-cali-rate-limit': guard.rateLimitMode } });
  } catch (err) {
    await resolveCaliProviderReservation({
      userId: guard.userId,
      reservationId: reservation.reservationId,
      outcome: 'liberada',
    });
    await recordCaliAudit(guard.supabase, guard.userId,
      'embeddings_falhou', 'conhecimento',
      'Falha na busca semântica (detalhe no log do servidor).');
    return caliServerError('busca semântica', err);
  }
}
