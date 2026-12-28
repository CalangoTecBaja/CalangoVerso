import { NextResponse } from 'next/server';
import {
  caliServerError, guardCaliRoute, readJsonBody,
} from '@/lib/cali-api-guard';
import { parseCaliExternalSearchRequest } from '@/lib/cali-contract';
import {
  loadCaliSettings, recordCaliAudit, recordCaliUsage,
  reserveCaliProviderUsage, resolveCaliProviderReservation,
} from '@/lib/cali-context-server';
import { externalSearch, externalSearchConfig } from '@/lib/cali-server';

// Pesquisa externa: desligada por padrão. Exige ai.use_external_search
// (servidor) + ai_settings.external_search_enabled lido no servidor +
// configuração do servidor; sem qualquer um, indisponível declarado —
// nunca resultado simulado. O termo é sanitizado no servidor
// (lib/cali-server.ts) e uso/auditoria são gravados aqui.
export async function POST(request: Request) {
  const guard = await guardCaliRoute(request, {
    route: 'external-search',
    permissions: ['ai.use', 'ai.use_external_search'],
    perMinute: 10,
    demoRequiresSecret: true,
  });
  if (!guard.ok) return guard.response;

  const json = await readJsonBody(request);
  if (!json.ok) return json.response;
  const parsed = parseCaliExternalSearchRequest(json.body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const searchCfg = externalSearchConfig();
  if (!searchCfg) {
    return NextResponse.json({
      error: 'Pesquisa externa desligada no servidor: ela nasce '
        + 'desligada e só liga com configuração da equipe.',
    }, { status: 409 });
  }
  if (searchCfg.pricePerSearchUsd == null) {
    return NextResponse.json({
      error: 'Pesquisa externa desligada: falta o preço próprio por '
        + 'busca no servidor (CALI_SEARCH_PRICE_PER_SEARCH_USD).',
    }, { status: 409 });
  }

  if (guard.supabase && guard.userId) {
    const settings = await loadCaliSettings(guard.supabase);
    if (!settings.external_search_enabled) {
      return NextResponse.json({
        error: 'Pesquisa externa desligada nas configurações.',
      }, { status: 403 });
    }
  }
  // Demo com segredo: sem banco não há ai_settings; a trava é a flag do
  // demo + segredo + CALI_EXTERNAL_SEARCH_ENABLED (ver cali-api-guard).

  // Reserva atômica antes do gasto, pelo preço próprio por busca
  // (G4). Sem preço a rota já recusou acima: fail-closed declarado.
  // Demo sem banco não reserva.
  const reservation = await reserveCaliProviderUsage({
    supabase: guard.supabase, userId: guard.userId,
    route: 'external-search', countDaily: true,
    reservedCostUsd: searchCfg.pricePerSearchUsd,
  });
  if (!reservation.ok) {
    return NextResponse.json(
      { error: reservation.error, mode: 'local' },
      { status: reservation.status });
  }
  try {
    const results = await externalSearch(parsed.value.query);
    await recordCaliUsage(guard.supabase, guard.userId, {
      mode: 'provedor',
      provider: searchCfg.provider,
      model: null,
      usage: { inputTokens: null, outputTokens: null },
      inputPricePerMillion: null,
      outputPricePerMillion: null,
      estimatedCostUsdOverride: searchCfg.pricePerSearchUsd,
      action: 'busca_externa',
      tool: 'pesquisa_externa',
      detail: `Resultados externos: ${results.length} `
        + '(termo sanitizado, sem dado interno).',
    });
    await resolveCaliProviderReservation({
      userId: guard.userId,
      reservationId: reservation.reservationId,
      outcome: 'concluida',
    });
    return NextResponse.json({ results },
      { headers: { 'x-cali-rate-limit': guard.rateLimitMode } });
  } catch (err) {
    await resolveCaliProviderReservation({
      userId: guard.userId,
      reservationId: reservation.reservationId,
      outcome: 'liberada',
    });
    await recordCaliAudit(guard.supabase, guard.userId,
      'busca_externa_falhou', 'pesquisa_externa',
      'Falha no provedor de busca externa (detalhe no log do servidor).');
    return caliServerError('busca externa', err);
  }
}
