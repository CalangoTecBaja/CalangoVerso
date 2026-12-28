import { NextResponse } from 'next/server';
import { CALI_LIMITS_UNAVAILABLE } from '@/lib/cali';
import { guardCaliRoute } from '@/lib/cali-api-guard';
import {
  caliUsageRecordingConfigured, loadCaliLimitsStatus,
} from '@/lib/cali-context-server';
import { caliStatus } from '@/lib/cali-server';
import { getSupabaseServerClient } from '@/lib/supabase/server';

// Status honesto do CalangoGPT: modo local × provedor (nome/modelo, nunca
// chave) + limites restantes em agregados da RPC cali_limits_status
// (usos de provedor da pessoa hoje e orçamento global da equipe no
// mês, sem registro de outra pessoa; desconhecido é null declarado,
// nunca zero presumido). Com Supabase configurado exige sessão + ai.use. No demo sem
// sessão, só declara provedor se a administração ligou
// CALI_ALLOW_DEMO_PROVIDER=true; sem isso, modo local declarado e limites
// indisponíveis (sem banco não há número para mostrar). Também declara
// o contrato vigente: limite diário só para provedor, resposta local do
// servidor com memória aprovada e se uso/auditoria têm caminho de
// gravação fechado configurado (0028).
export async function GET(request: Request) {
  const supabase = await getSupabaseServerClient();
  if (!supabase) {
    if (process.env.CALI_ALLOW_DEMO_PROVIDER !== 'true') {
      return NextResponse.json({
        mode: 'local',
        externalSearchConfigured: false,
        embeddingsConfigured: false,
        providerPriceConfigured: false,
        fallbackConfigured: 0,
        fallbackWithoutPrice: 0,
        limits: CALI_LIMITS_UNAVAILABLE,
        dailyLimitAppliesTo: 'provedor',
        localServerAnswer: false,
        usageRecording: 'demo-sem-banco',
      });
    }
    return NextResponse.json({
      ...caliStatus(), limits: CALI_LIMITS_UNAVAILABLE,
      dailyLimitAppliesTo: 'provedor',
      localServerAnswer: false,
      usageRecording: 'demo-sem-banco',
    });
  }
  const guard = await guardCaliRoute(request, {
    route: 'status', permissions: ['ai.use'], perMinute: 60,
  });
  if (!guard.ok) return guard.response;
  const limits = await loadCaliLimitsStatus(
    guard.supabase, guard.userId);
  return NextResponse.json(
    {
      ...caliStatus(), limits,
      dailyLimitAppliesTo: 'provedor',
      localServerAnswer: true,
      localApprovedMemories: true,
      usageRecording: caliUsageRecordingConfigured()
        ? 'servidor' : 'nao-configurado',
    },
    { headers: { 'x-cali-rate-limit': guard.rateLimitMode } });
}
