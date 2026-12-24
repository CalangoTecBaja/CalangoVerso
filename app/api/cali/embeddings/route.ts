import { NextResponse } from 'next/server';
import { guardCaliRoute } from '@/lib/cali-api-guard';
import { embedTexts, providerConfig } from '@/lib/cali-server';

// Embeddings para busca semântica (RAG). Sem provedor/modelo de embedding
// configurado: 409 declarado e a busca textual local continua valendo.
export async function POST(request: Request) {
  const guard = await guardCaliRoute(request, 'ai.use_internal_tools', 10);
  if (!guard.ok) return guard.response;
  const cfg = providerConfig();
  if (!cfg?.embeddingModel) {
    return NextResponse.json({
      error: 'Busca semântica indisponível: CALI_EMBEDDING_MODEL não configurado.',
      mode: 'local',
    }, { status: 409 });
  }
  let body: { texts?: string[] };
  try {
    body = await request.json() as { texts?: string[] };
  } catch {
    return NextResponse.json({ error: 'JSON inválido.' }, { status: 400 });
  }
  const texts = (body.texts ?? []).filter((t) => typeof t === 'string')
    .slice(0, 64);
  if (!texts.length) {
    return NextResponse.json({ error: 'Sem textos.' }, { status: 400 });
  }
  try {
    const embeddings = await embedTexts(cfg, texts);
    return NextResponse.json({ embeddings, model: cfg.embeddingModel });
  } catch (err) {
    return NextResponse.json({
      error: err instanceof Error ? err.message : 'Falha nos embeddings.',
    }, { status: 502 });
  }
}
