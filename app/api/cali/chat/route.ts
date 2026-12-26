import { NextResponse } from 'next/server';
import { CALI_LIMITS, sanitizeExternalQuery } from '@/lib/cali';
import { guardCaliRoute, readJsonBody } from '@/lib/cali-api-guard';
import { parseCaliChatRequest } from '@/lib/cali-contract';
import {
  buildCaliChatContext, buildCaliLocalAnswer,
  caliUsageRecordingConfigured, estimateReservedCostUsd,
  loadCaliSettings, recordCaliAudit, recordCaliUsage,
  reserveCaliProviderUsage, resolveCaliProviderReservation,
} from '@/lib/cali-context-server';
import {
  externalSearch, externalSearchConfig, fallbackConfigs, providerConfig,
  streamChat, type ExternalResult, type ProviderConfig, type ProviderUsage,
  type StreamEvent,
} from '@/lib/cali-server';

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
// Sem mode e sem provedor: 409 modo local declarado.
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
  // Reserva atômica ANTES de qualquer gasto externo (pesquisa
  // embutida e provedor): orçamento global e limite diário são
  // conferidos e reservados no banco numa transação só (0050). O
  // custo reservado é o teto estimável desta chamada: contexto no
  // limite do contrato mais pergunta e anexo, saída no teto
  // configurado, aos preços configurados. Sem preço e com
  // orçamento, bloqueia; modo local segue disponível.
  const reservation = await reserveCaliProviderUsage({
    supabase: guard.supabase, userId: guard.userId, route: 'chat',
    countDaily: true,
    reservedCostUsd: estimateReservedCostUsd({
      inputChars: CALI_LIMITS.maxContextCharsToProvider
        + input.question.length + (input.attachmentText?.length ?? 0),
      maxOutputTokens: cfg.maxOutputTokens,
      inputPricePerMillion: cfg.inputPricePerMillion,
      outputPricePerMillion: cfg.outputPricePerMillion,
    }),
  });
  if (!reservation.ok) {
    await recordCaliAudit(guard.supabase, guard.userId,
      'limite_excedido', 'provedor',
      'Provedor bloqueado por limite diário ou orçamento; modo local '
      + 'segue disponível.');
    return NextResponse.json(
      { error: reservation.error, mode: 'local' },
      { status: reservation.status });
  }
  const releaseReservation = () => resolveCaliProviderReservation({
    userId: guard.userId, reservationId: reservation.reservationId,
    outcome: 'liberada',
  });

  // Pesquisa externa embutida: permissão + ai_settings + config do
  // servidor, tudo conferido aqui (o cliente só pede o booleano).
  let externalResults: ExternalResult[] | undefined;
  let externalNote = '';
  if (input.externalSearch) {
    if (!guard.supabase
      || !(await guard.hasPermission('ai.use_external_search'))) {
      await releaseReservation();
      return NextResponse.json({
        error: 'Sem ai.use_external_search para pesquisa externa.',
      }, { status: 403 });
    }
    if (!settings.external_search_enabled) {
      await releaseReservation();
      return NextResponse.json({
        error: 'Pesquisa externa desligada nas configurações.',
      }, { status: 403 });
    }
    if (!externalSearchConfig()) {
      await releaseReservation();
      return NextResponse.json({
        error: 'Pesquisa externa indisponível: sem provedor de busca.',
      }, { status: 409 });
    }
    try {
      externalResults = await externalSearch(
        sanitizeExternalQuery(input.question));
    } catch (err) {
      console.error('[cali] busca externa no chat falhou:', err);
      externalNote = '\n\n> Pesquisa externa indisponível nesta resposta '
        + '(falha registrada no servidor); respondi com os registros internos.';
    }
  }

  const context = await buildCaliChatContext({
    supabase: guard.supabase,
    userId: guard.userId,
    hasPermission: guard.hasPermission,
    request: input,
    externalResults,
  });
  if ('error' in context) {
    await releaseReservation();
    return NextResponse.json(
      { error: context.error }, { status: context.status });
  }

  // Fallback só ANTES do primeiro delta: tentamos cada provedor autorizado
  // até o primeiro texto; depois disso, erro encerra a resposta declarando
  // a interrupção (nunca mistura dois provedores na mesma resposta).
  // Como o primeiro delta é aguardado antes de responder, os headers
  // refletem o provedor/modelo REAIS que responderam.
  const configs = [cfg, ...fallbackConfigs()];
  let chosen: ProviderConfig | null = null;
  let iterator: AsyncIterator<StreamEvent> | null = null;
  let firstDelta = '';
  let usage: ProviderUsage = { inputTokens: null, outputTokens: null };
  let lastError: unknown = null;

  for (const config of configs) {
    try {
      const it = streamChat(config, context.messages, request.signal)
        [Symbol.asyncIterator]();
      for (;;) {
        const next = await it.next();
        if (next.done) break;
        if (next.value.usage) usage = next.value.usage;
        if (next.value.delta) {
          chosen = config;
          iterator = it;
          firstDelta = next.value.delta;
          break;
        }
      }
      if (chosen) break;
      lastError = new Error(`Provedor ${config.slug} não retornou texto.`);
    } catch (err) {
      lastError = err;
      console.error(
        `[cali] chat: provedor ${config.slug} falhou antes do 1º delta:`, err);
    }
  }

  if (!chosen || !iterator) {
    await releaseReservation();
    await recordCaliAudit(guard.supabase, guard.userId,
      'consulta_provedor_falhou', context.toolsUsed.join(',') || 'nenhuma',
      `Especialidade ${context.specialtyUsed}; nenhum provedor autorizado `
      + 'respondeu (detalhe no log do servidor).');
    void lastError;
    return NextResponse.json({
      error: 'Provedor indisponível: resposta local.',
      mode: 'local',
    }, { status: 502 });
  }

  const encoder = new TextEncoder();
  const provider = chosen;
  const streamIterator = iterator;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let interrupted = false;
      try {
        controller.enqueue(encoder.encode(firstDelta));
        for (;;) {
          const next = await streamIterator.next();
          if (next.done) break;
          if (next.value.usage) usage = next.value.usage;
          if (next.value.delta) {
            controller.enqueue(encoder.encode(next.value.delta));
          }
        }
      } catch (err) {
        interrupted = true;
        console.error(
          `[cali] chat: provedor ${provider.slug} interrompeu após delta:`, err);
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
        usage,
        inputPricePerMillion: provider.inputPricePerMillion,
        outputPricePerMillion: provider.outputPricePerMillion,
        action: interrupted
          ? 'consulta_provedor_interrompida' : 'consulta_provedor',
        tool: context.toolsUsed.join(',') || 'nenhuma',
        detail: `Especialidade ${context.specialtyUsed}; ferramentas `
          + `${context.toolsUsed.join(', ') || 'nenhuma'}`
          + `${context.deniedTools.length
            ? `; negadas: ${context.deniedTools.join(', ')}` : ''}`
          + `${externalResults ? '; com pesquisa externa' : ''}`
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

  // Transparência (Fase 8): fontes/ferramentas REAIS executadas no
  // servidor vão em headers para a UI exibir [n] clicável e o modo
  // exato — o cliente não recalcula citação de resposta de provedor.
  // Citações são só registros que quem pergunta já pode abrir (RLS);
  // teto de tamanho do header corta a lista declarando o corte.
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
