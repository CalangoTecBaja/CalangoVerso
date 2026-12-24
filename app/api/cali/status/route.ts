import { NextResponse } from 'next/server';
import { guardCaliRoute } from '@/lib/cali-api-guard';
import { caliStatus } from '@/lib/cali-server';
import { getSupabaseServerClient } from '@/lib/supabase/server';

// Status honesto do CalangoGPT: modo local × provedor (nome/modelo, nunca
// chave). Com Supabase configurado exige sessão + ai.use. No demo sem
// sessão, só declara provedor se a administração ligou
// CALI_ALLOW_DEMO_PROVIDER=true; sem isso, modo local declarado.
export async function GET(request: Request) {
  const supabase = await getSupabaseServerClient();
  if (!supabase) {
    if (process.env.CALI_ALLOW_DEMO_PROVIDER !== 'true') {
      return NextResponse.json({
        mode: 'local',
        externalSearchConfigured: false,
        embeddingsConfigured: false,
      });
    }
    return NextResponse.json(caliStatus());
  }
  const guard = await guardCaliRoute(request, {
    route: 'status', permissions: ['ai.use'], perMinute: 60,
  });
  if (!guard.ok) return guard.response;
  return NextResponse.json(caliStatus(),
    { headers: { 'x-cali-rate-limit': guard.rateLimitMode } });
}
