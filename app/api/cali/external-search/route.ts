import { NextResponse } from 'next/server';
import { guardCaliRoute } from '@/lib/cali-api-guard';
import { externalSearch, externalSearchConfig } from '@/lib/cali-server';

// Pesquisa externa: desligada por padrão. Exige ai.use_external_search
// (servidor, com Supabase) + configuração do servidor; sem config, 409
// indisponível declarado — nunca resultado simulado. O termo é sanitizado
// (sem dado interno/sensível) em lib/cali.ts e de novo no servidor.
export async function POST(request: Request) {
  const guard = await guardCaliRoute(request, 'ai.use_external_search', 10);
  if (!guard.ok) return guard.response;
  if (!externalSearchConfig()) {
    return NextResponse.json({
      error: 'Pesquisa externa indisponível: desligada ou sem provedor de busca configurado no servidor.',
    }, { status: 409 });
  }
  let body: { query?: string };
  try {
    body = await request.json() as { query?: string };
  } catch {
    return NextResponse.json({ error: 'JSON inválido.' }, { status: 400 });
  }
  if (!body.query?.trim()) {
    return NextResponse.json({ error: 'Informe o termo de busca.' }, { status: 400 });
  }
  try {
    const results = await externalSearch(body.query);
    return NextResponse.json({ results });
  } catch (err) {
    return NextResponse.json({
      error: err instanceof Error ? err.message : 'Falha na busca externa.',
    }, { status: 502 });
  }
}
