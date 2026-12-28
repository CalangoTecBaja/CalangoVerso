import { NextResponse } from 'next/server';
import { guardCaliRoute, readJsonBody } from '@/lib/cali-api-guard';
import { parseCaliAuditExportRequest } from '@/lib/cali-contract';
import { recordCaliAudit } from '@/lib/cali-context-server';

// Auditoria de exportação da própria conversa (G5): o cliente avisa
// o evento fechado e o servidor grava com o ator da sessão, sem
// conteúdo da conversa. Exportar continua sendo da pessoa dona; o
// evento existe para o Control Center enxergar a exportação.
export async function POST(request: Request) {
  const guard = await guardCaliRoute(request, {
    route: 'audit', permissions: ['ai.use'], perMinute: 20,
    demoRequiresSecret: true,
  });
  if (!guard.ok) return guard.response;
  const json = await readJsonBody(request);
  if (!json.ok) return json.response;
  const parsed = parseCaliAuditExportRequest(json.body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const recorded = await recordCaliAudit(
    guard.supabase, guard.userId, 'exportacao_conversa', 'conversa',
    'Conversa exportada pela pessoa dona dela.');
  return NextResponse.json(
    { recorded },
    { headers: { 'x-cali-rate-limit': guard.rateLimitMode } });
}
