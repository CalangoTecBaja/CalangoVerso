import { NextResponse } from 'next/server';
import { guardCaliRoute } from '@/lib/cali-api-guard';
import { testProviderConnection } from '@/lib/cali-server';

// Teste de conexão real com o provedor (Control Center). Exige
// ai.manage_models com Supabase; em demo, a trava CALI_ALLOW_DEMO_PROVIDER.
export async function POST(request: Request) {
  const guard = await guardCaliRoute(request, 'ai.manage_models', 5);
  if (!guard.ok) return guard.response;
  const result = await testProviderConnection();
  return NextResponse.json(result, { status: result.ok ? 200 : 409 });
}
