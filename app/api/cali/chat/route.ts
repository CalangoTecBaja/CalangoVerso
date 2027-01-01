import { NextResponse } from 'next/server';
import {
  CALI_LIMITS, caliOutputTokenCap, conversationalCaliReply,
  sanitizeExternalQuery,
} from '@/lib/cali';
import { guardCaliRoute, readJsonBody } from '@/lib/cali-api-guard';
import { parseCaliChatRequest } from '@/lib/cali-contract';
import {
  buildCaliChatContext, buildCaliLocalAnswer,
  caliUsageRecordingConfigured, loadCaliSettings, recordCaliAudit,
  recordCaliUsage, reserveCaliProviderUsage,
  resolveCaliProviderReservation,
} from '@/lib/cali-context-server';
import {
  eligibleFallbackConfigs, embeddingsReady,
  estimateChatReservedCostUsd, estimateEmbeddingReservedCostUsd,
  externalSearch, externalSearchConfig, providerConfig,
  type ExternalResult,
} from '@/lib/cali-server';
import { startProviderChat } from '@/lib/cali-provider-run';
import {
  semanticHitsCitations, semanticHitsMarkdown, semanticSearchServer,
} from '@/lib/cali-semantica-server';

// Chat com provedor real (streaming de texto). Fronteira de confiança
// P0 §4+§6: o cliente envia só {conversationId?, question, specialty,
// contextRefs?, attachmentText?, externalSearch?} (Zod estrito —
// messages/role/system são rejeitados). O servidor constrói o system
// prompt, lê histórico/memórias e executa as ferramentas internas com a
// RLS de quem pergunta; conteúdo recuperado vai como dado delimitado.
// Uso/auditoria são gravados aqui. Com mode 'local', a resposta
// determinística é montada no servidor (ferramentas com RLS, memórias
// aprovadas citadas, uso local custo zero e ferramenta negada
// registrados) e limite diário/orçamento de provedor não se aplicam.
// Sem mode e sem provedor: 409 modo local declarado. Com provedor
// (G4), a reserva é pelo pior caso entre principal e fallbacks com
// preço próprio, somando pesquisa externa e embeddings da pergunta
// quando ligados; sem preço, bloqueia e o local segue. Busca
// semântica (G5) entra no contexto só com vetor indexado de fonte
// visível, ranqueada no servidor.
export async function POST(request: Request) {
  const guard = await guardCaliRoute(request, {
    route: 'chat', permissions: ['ai.use'], perMinute: 20,
  });
  if (!guard.ok) return guard.response;

  const json = await readJsonBody(request);
  if (!json.ok) return json.response;
  const parsed = parseCaliChatRequest(json.body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const input = parsed.value;

  if (input.mode === 'local') {
    if (input.externalSearch) {
      return NextResponse.json({
        error: 'Pesquisa externa no modo local usa a rota '
          + '/api/cali/external-search.',
        mode: 'local',
      }, { status: 400 });
    }
    if (!guard.supabase || !guard.userId) {
      return NextResponse.json({
        error: 'Modo local do servidor exige sessão. No demo, a resposta '
          + 'local segue no cliente, sem memória do banco e sem registro.',
        mode: 'local',
      }, { status: 403 });
    }
    const local = await buildCaliLocalAnswer({
      supabase: guard.supabase,
      userId: guard.userId,
      hasPermission: guard.hasPermission,
      request: input,
    });
    if ('error' in local) {
      return NextResponse.json(
        { error: local.error, mode: 'local' }, { status: local.status });
    }
    const usageRecorded = await recordCaliUsage(
      guard.supabase, guard.userId, {
        mode: 'local',
        provider: null,
        model: null,
        usage: { inputTokens: 0, outputTokens: 0 },
        action: 'consulta_local',
        tool: local.toolsUsed.join(',') || 'nenhuma',
        detail: `Especialidade ${local.specialtyUsed}; ferramentas `
          + `${local.toolsUsed.join(', ') || 'nenhuma'}`
          + `${local.deniedTools.length
            ? `; negadas: ${local.deniedTools.join(', ')}` : ''}`
          + `; memórias aprovadas: ${local.memoriesUsed}`
          + `${local.internalContextIncluded
            ? '' : '; sem contexto interno'}`,
      });
    if (local.deniedTools.length) {
      await recordCaliAudit(guard.supabase, guard.userId,
        'ferramenta_negada', local.deniedTools.join(','),
        'Ferramenta fora do acesso de quem perguntou; nenhum registro '
        + 'foi lido por ela.');
    }
    return NextResponse.json(
      { ...local, usageRecorded },
      { headers: { 'x-cali-rate-limit': guard.rateLimitMode } });
  }


  const cfg = providerConfig();
  if (!cfg) {
    return NextResponse.json({
      error: 'Sem provedor no servidor: modo local.',
      mode: 'local',
    }, { status: 409 });
  }

  const settings = await loadCaliSettings(guard.supabase);
  const fallbacks = eligibleFallbackConfigs();
  // V1: teto de saída proporcional ao tipo da pergunta, aplicado ao
  // principal e aos fallbacks antes da reserva. Análise pedida usa o
  // teto configurado inteiro; o pior caso reservado segue sendo o
  // pior caso real de quem responder.
  const configs = [cfg, ...fallbacks].map((config) => ({
    ...config,
    maxOutputTokens: caliOutputTokenCap({
      question: input.question,
      configuredMax: config.maxOutputTokens,
      attachmentChars: input.attachmentText?.length ?? 0,
    }),
  }));

  // Pesquisa externa embutida: permissão, Control Center, config do
  // servidor e preço próprio conferidos antes da reserva. Desligada
  // por padrão; sem preço, desligada declarada.
  // Conversa social sem anexo não gasta busca externa nem
  // embeddings: a resposta é social e curta, sem fonte.
  const social = !input.attachmentText
    && conversationalCaliReply(input.question);
  let searchPrice: number | null = null;
  if (input.externalSearch && !social) {
    if (!guard.supabase
      || !(await guard.hasPermission('ai.use_external_search'))) {
      return NextResponse.json({
        error: 'Sem ai.use_external_search para pesquisa externa.',
      }, { status: 403 });
    }
    if (!settings.external_search_enabled) {
      return NextResponse.json({
        error: 'Pesquisa externa desligada nas configurações.',
      }, { status: 403 });
    }
    const searchCfg = externalSearchConfig();
    if (!searchCfg) {
      return NextResponse.json({
        error: 'Pesquisa externa desligada no servidor.',
      }, { status: 409 });
    }
    if (searchCfg.pricePerSearchUsd == null) {
      return NextResponse.json({
        error: 'Pesquisa externa desligada: falta o preço próprio '
          + 'por busca no servidor.',
      }, { status: 409 });
    }
    searchPrice = searchCfg.pricePerSearchUsd;
  }

  // Busca semântica só com embeddings prontos e vetor indexado
  // visível para quem pergunta. Sem vetor, não embedda a pergunta
  // à toa e o estado vai declarado no header.
  let semanticState: 'ativos' | 'sem-vetores' | 'desligado'
    | 'indisponivel' = !social && embeddingsReady(cfg)
      ? 'sem-vetores' : 'desligado';
  let semanticCost: number | null = null;
  if (!social && embeddingsReady(cfg) && guard.supabase && guard.userId
    && await guard.hasPermission('ai.use_internal_tools')) {
    const { count, error } = await guard.supabase
      .from('ai_knowledge_chunks')
      .select('id', { count: 'exact', head: true })
      .eq('embedding_model', cfg.embeddingModel);
    if (error) {
      semanticState = 'indisponivel';
      console.error('[cali] contagem de vetores falhou:', error.message);
    } else if ((count ?? 0) > 0) {
      semanticState = 'ativos';
      semanticCost = estimateEmbeddingReservedCostUsd(
        cfg, input.question.length);
    }
  }

  // Reserva atômica ANTES de qualquer gasto externo: pior caso do
  // chat entre principal e fallbacks elegíveis, mais pesquisa
  // externa e embeddings da pergunta quando ligados. Principal sem
  // preço devolve null e, com orçamento, o banco bloqueia.
  const chatReserved = estimateChatReservedCostUsd(
    configs,
    CALI_LIMITS.maxContextCharsToProvider
      + input.question.length + (input.attachmentText?.length ?? 0));
  const reservedCostUsd = chatReserved == null
    || (searchPrice != null && semanticCost == null
      && semanticState === 'ativos')
    ? null
    : chatReserved + (searchPrice ?? 0) + (semanticCost ?? 0);
  const reservation = await reserveCaliProviderUsage({
    supabase: guard.supabase, userId: guard.userId, route: 'chat',
    countDaily: true,
    reservedCostUsd,
  });
  if (!reservation.ok) {
    await recordCaliAudit(guard.supabase, guard.userId,
      'limite_excedido', 'provedor',
      'Provedor bloqueado por limite diário, orçamento ou preço '
      + 'não configurado; modo local segue disponível.');
    return NextResponse.json(
      { error: reservation.error, mode: 'local' },
      { status: reservation.status });
  }
  let companionCostRecorded = false;
  const releaseReservation = () => resolveCaliProviderReservation({
    userId: guard.userId, reservationId: reservation.reservationId,
    outcome: companionCostRecorded ? 'concluida' : 'liberada',
  });

  let externalResults: ExternalResult[] | undefined;
  let externalNote = '';
  if (input.externalSearch && searchPrice != null) {
    try {
      externalResults = await externalSearch(
        sanitizeExternalQuery(input.question));
      const searchCfg = externalSearchConfig();
      await recordCaliUsage(guard.supabase, guard.userId, {
        mode: 'provedor',
        provider: searchCfg?.provider ?? 'busca_externa',
        model: null,
        usage: { inputTokens: null, outputTokens: null },
        estimatedCostUsdOverride: searchPrice,
        countsDaily: false,
        action: 'busca_externa',
        tool: 'pesquisa_externa',
        detail: `Resultados externos: ${externalResults.length} `
          + '(termo sanitizado, sem dado interno).',
      });
      companionCostRecorded = true;
    } catch (err) {
      console.error('[cali] busca externa no chat falhou:', err);
      externalNote = '\n\n> Pesquisa externa indisponível nesta resposta '
        + '(falha registrada no servidor); respondi com os registros internos.';
    }
  }

  // Embeddings da pergunta e ranking no servidor. Falha aqui não
  // derruba a resposta: declara no header e segue com as
  // ferramentas textuais, sem fingir trecho semântico.
  let semantic: { markdown: string; citations: ReturnType<
    typeof semanticHitsCitations> } | undefined;
  if (semanticState === 'ativos' && embeddingsReady(cfg)
    && guard.supabase) {
    try {
      const result = await semanticSearchServer({
        supabase: guard.supabase, cfg, query: input.question, limit: 5,
      });
      await recordCaliUsage(guard.supabase, guard.userId, {
        mode: 'provedor',
        provider: cfg.slug,
        model: cfg.embeddingModel,
        usage: result.usage,
        inputPricePerMillion: cfg.embeddingPricePerMillion,
        outputPricePerMillion: 0,
        countsDaily: false,
        action: 'embeddings',
        tool: 'conhecimento',
        detail: 'Embeddings da pergunta com ranking no servidor: '
          + `${result.hits.length} trechos visíveis.`,
      });
      companionCostRecorded = true;
      if (result.hits.length) {
        semantic = {
          markdown: semanticHitsMarkdown(result.hits),
          citations: semanticHitsCitations(result.hits),
        };
      } else {
        semanticState = 'sem-vetores';
      }
    } catch (err) {
      semanticState = 'indisponivel';
      console.error('[cali] busca semântica no chat falhou:', err);
      await recordCaliAudit(guard.supabase, guard.userId,
        'embeddings_falhou', 'conhecimento',
        'Busca semântica indisponível nesta resposta; ferramentas '
        + 'textuais seguiram.');
    }
  }

  const context = await buildCaliChatContext({
    supabase: guard.supabase,
    userId: guard.userId,
    hasPermission: guard.hasPermission,
    request: input,
    externalResults,
    semantic,
  });
  if ('error' in context) {
    await releaseReservation();
    return NextResponse.json(
      { error: context.error }, { status: context.status });
  }

  // Fallback só antes do primeiro trecho, entre autorizados com
  // preço próprio. Depois dele, interrupção declarada sem misturar
  // provedores. Headers refletem quem respondeu de verdade.
  const started = await startProviderChat({
    configs, messages: context.messages, signal: request.signal,
  });
  if ('error' in started) {
    await releaseReservation();
    await recordCaliAudit(guard.supabase, guard.userId,
      'consulta_provedor_falhou', context.toolsUsed.join(',') || 'nenhuma',
      `Especialidade ${context.specialtyUsed}; nenhum provedor `
      + 'autorizado respondeu (detalhe no log do servidor).');
    return NextResponse.json({
      error: 'Provedor indisponível: resposta local.',
      mode: 'local',
    }, { status: 502 });
  }

  const encoder = new TextEncoder();
  const provider = started.config;
  const streamIterator = started.iterator;
  const usageRef = started.usageRef;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let interrupted = false;
      try {
        controller.enqueue(encoder.encode(started.firstDelta));
        for (;;) {
          const next = await streamIterator.next();
          if (next.done) break;
          if (next.value.usage) usageRef.current = next.value.usage;
          if (next.value.delta) {
            controller.enqueue(encoder.encode(next.value.delta));
          }
        }
      } catch (err) {
        interrupted = true;
        console.error(
          `[cali] chat: provedor ${provider.slug} interrompeu após trecho:`,
          err);
        controller.enqueue(encoder.encode(
          '\n\n> [CalangoGPT] O provedor interrompeu a resposta no meio; '
          + 'o texto acima pode estar incompleto. Sem fallback após o '
          + 'primeiro trecho, para não misturar provedores.'));
      }
      if (externalResults?.length) {
        controller.enqueue(encoder.encode(
          '\n\n### Fontes externas\n' + externalResults
            .map((r) => `- [${r.title}](${r.url}): ${r.snippet}`)
            .join('\n')));
      }
      if (externalNote) controller.enqueue(encoder.encode(externalNote));
      await recordCaliUsage(guard.supabase, guard.userId, {
        mode: 'provedor',
        provider: provider.slug,
        model: provider.model,
        usage: usageRef.current,
        inputPricePerMillion: provider.inputPricePerMillion,
        outputPricePerMillion: provider.outputPricePerMillion,
        action: interrupted
          ? 'consulta_provedor_interrompida' : 'consulta_provedor',
        tool: context.toolsUsed.join(',') || 'nenhuma',
        detail: `Especialidade ${context.specialtyUsed}; ferramentas `
          + `${context.toolsUsed.join(', ') || 'nenhuma'}`
          + `${provider.isFallback ? '; respondeu o fallback' : ''}`
          + `${started.attemptedSlugs.length
            ? `; tentados antes: ${started.attemptedSlugs.join(', ')}`
            : ''}`
          + `${context.deniedTools.length
            ? `; negadas: ${context.deniedTools.join(', ')}` : ''}`
          + `${externalResults ? '; com pesquisa externa' : ''}`
          + `; busca semântica: ${semanticState}`
          + `${context.internalContextIncluded
            ? '' : '; sem contexto interno'}`
          + `; memórias aprovadas: ${context.memoriesUsed}`,
      });
      await resolveCaliProviderReservation({
        userId: guard.userId,
        reservationId: reservation.reservationId,
        outcome: 'concluida',
      });
      if (context.deniedTools.length) {
        await recordCaliAudit(guard.supabase, guard.userId,
          'ferramenta_negada', context.deniedTools.join(','),
          'Ferramenta fora do acesso de quem perguntou; nenhum registro '
          + 'foi lido por ela.');
      }
      controller.close();
    },
  });

  let citationsHeader = encodeURIComponent(
    JSON.stringify(context.citations));
  let citationsTruncated = false;
  while (citationsHeader.length > 6000 && context.citations.length > 1) {
    context.citations.pop();
    citationsTruncated = true;
    citationsHeader = encodeURIComponent(
      JSON.stringify(context.citations));
  }
  return new Response(stream, {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'x-cali-provider': provider.slug,
      'x-cali-model': provider.model,
      'x-cali-fallback': provider.isFallback ? 'sim' : 'nao',
      'x-cali-semantic': semanticState,
      'x-cali-specialty': context.specialtyUsed,
      'x-cali-tools': context.toolsUsed.join(','),
      'x-cali-denied-tools': context.deniedTools.join(','),
      'x-cali-internal-context': context.internalContextIncluded
        ? 'incluido' : 'nao-incluido',
      'x-cali-citations': citationsHeader,
      ...(citationsTruncated
        ? { 'x-cali-citations-truncated': 'sim' } : {}),
      'x-cali-rate-limit': guard.rateLimitMode,
      'x-cali-usage-recorded': !guard.supabase
        ? 'demo-sem-banco'
        : caliUsageRecordingConfigured() ? 'servidor' : 'nao-configurado',
      'cache-control': 'no-store',
    },
  });
}
