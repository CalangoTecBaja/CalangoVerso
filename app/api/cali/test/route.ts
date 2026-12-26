import { NextResponse } from 'next/server';
import { guardCaliRoute, readJsonBody } from '@/lib/cali-api-guard';
import { parseCaliTestRequest } from '@/lib/cali-contract';
import {
  estimateReservedCostUsd, recordCaliAudit, recordCaliUsage,
  reserveCaliProviderUsage, resolveCaliProviderReservation,
} from '@/lib/cali-context-server';
import { providerConfig, testProviderConnection } from '@/lib/cali-server';

// Teste de conexão real com o provedor (Control Center). Exige
// ai.manage_models com Supabase; em demo, flag + segredo (sem
// autenticação não se queima cota de teste). Corpo: vazio ou {} (Zod
// estrito). Uso/auditoria gravados no servidor; detalhe de erro do
// provedor fica no log do servidor.
export async function POST(request: Request) {
  const guard = await guardCaliRoute(request, {
    route: 'test',
    permissions: ['ai.use', 'ai.manage_models'],
    perMinute: 5,
    demoRequiresSecret: true,
  });
  if (!guard.ok) return guard.response;

  const hasBody = Number(request.headers.get('content-length') ?? 0) > 0;
  if (hasBody) {
    const json = await readJsonBody(request);
    if (!json.ok) return json.response;
    const parsed = parseCaliTestRequest(json.body);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }
  }

  // Reserva atômica antes do gasto, sem contar no limite diário
  // (teste é da administração), mas dentro do orçamento global.
  // Sem provedor configurado não há gasto nem reserva: o teste
  // declara o modo local.
  const cfgBefore = providerConfig();
  const reservation = cfgBefore
    ? await reserveCaliProviderUsage({
      supabase: guard.supabase, userId: guard.userId, route: 'test',
      countDaily: false,
      reservedCostUsd: estimateReservedCostUsd({
        inputChars: 64,
        maxOutputTokens: cfgBefore.maxOutputTokens,
        inputPricePerMillion: cfgBefore.inputPricePerMillion,
        outputPricePerMillion: cfgBefore.outputPricePerMillion,
      }),
    })
    : { ok: true as const, reservationId: null };
  if (!reservation.ok) {
    return NextResponse.json(
      { error: reservation.error, mode: 'local' },
      { status: reservation.status });
  }

  const result = await testProviderConnection();
  const cfg = providerConfig();
  if (result.mode === 'provedor' && result.ok) {
    await recordCaliUsage(guard.supabase, guard.userId, {
      mode: 'provedor',
      provider: result.provider ?? cfg?.slug ?? null,
      model: result.model ?? cfg?.model ?? null,
      usage: result.usage ?? { inputTokens: null, outputTokens: null },
      inputPricePerMillion: cfg?.inputPricePerMillion ?? null,
      outputPricePerMillion: cfg?.outputPricePerMillion ?? null,
      action: 'teste_conexao',
      tool: 'provedor',
      detail: 'Teste de conexão respondeu.',
    });
    await resolveCaliProviderReservation({
      userId: guard.userId,
      reservationId: reservation.reservationId,
      outcome: 'concluida',
    });
  } else {
    await resolveCaliProviderReservation({
      userId: guard.userId,
      reservationId: reservation.reservationId,
      outcome: 'liberada',
    });
    await recordCaliAudit(guard.supabase, guard.userId,
      'teste_conexao_falhou', 'provedor',
      result.mode === 'local'
        ? 'Teste sem provedor configurado: modo local declarado.'
        : 'Teste de conexão falhou (detalhe no log do servidor).');
  }
  const { usage: _usage, ...publicResult } = result;
  void _usage;
  return NextResponse.json(publicResult, {
    status: result.ok ? 200 : 409,
    headers: { 'x-cali-rate-limit': guard.rateLimitMode },
  });
}
