import { NextResponse } from 'next/server';
import {
  caliServerError, guardCaliRoute, readJsonBody,
} from '@/lib/cali-api-guard';
import { parseCaliExternalSearchRequest } from '@/lib/cali-contract';
import {
  checkCaliLimits, loadCaliSettings, recordCaliAudit, recordCaliUsage,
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
      error: 'Pesquisa externa indisponível: desligada ou sem provedor de '
        + 'busca configurado no servidor.',
    }, { status: 409 });
  }

  if (guard.supabase && guard.userId) {
    const settings = await loadCaliSettings(guard.supabase);
    if (!settings.external_search_enabled) {
      return NextResponse.json({
        error: 'Pesquisa externa desligada nas configurações do CalangoGPT '
          + '(ai_settings.external_search_enabled).',
      }, { status: 403 });
    }
    const limits = await checkCaliLimits({
      supabase: guard.supabase, userId: guard.userId, settings,
      countDaily: true,
    });
    if (!limits.ok) {
      return NextResponse.json(
        { error: limits.error, mode: 'local' }, { status: limits.status });
    }
  }
  // Demo com segredo: sem banco não há ai_settings; a trava é a flag do
  // demo + segredo + CALI_EXTERNAL_SEARCH_ENABLED (ver cali-api-guard).

  try {
    const results = await externalSearch(parsed.value.query);
    await recordCaliUsage(guard.supabase, guard.userId, {
      mode: 'provedor',
      provider: searchCfg.provider,
      model: null,
      usage: { inputTokens: null, outputTokens: null },
      inputPricePerMillion: null,
      outputPricePerMillion: null,
      action: 'busca_externa',
      tool: 'pesquisa_externa',
      detail: `${results.length} resultado(s) externo(s) retornado(s) `
        + '(termo sanitizado, sem dado interno).',
    });
    return NextResponse.json({ results },
      { headers: { 'x-cali-rate-limit': guard.rateLimitMode } });
  } catch (err) {
    await recordCaliAudit(guard.supabase, guard.userId,
      'busca_externa_falhou', 'pesquisa_externa',
      'Falha no provedor de busca externa (detalhe no log do servidor).');
    return caliServerError('busca externa', err);
  }
}
