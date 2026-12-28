// Download do PDF oficial do regulamento.
//
// O PDF mora no host público da SAE BRASIL; download entre origens é
// ignorado pelo navegador, então a aba pede o arquivo por aqui e a
// rota entrega como anexo. Só o host oficial é aceito: nada de
// buscar URL arbitrária em nome do servidor.

import { NextResponse } from 'next/server';
import {
  REGULATION_OFFICIAL_HOST, regulationFileName,
} from '@/lib/regulamento';

export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get('url') ?? '';
  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return NextResponse.json({ error: 'url inválida' }, { status: 400 });
  }
  if (target.protocol !== 'https:'
    || target.hostname !== REGULATION_OFFICIAL_HOST
    || !target.pathname.toLowerCase().endsWith('.pdf')) {
    return NextResponse.json({ error: 'origem não permitida' }, { status: 400 });
  }
  const upstream = await fetch(target, { redirect: 'follow' });
  if (!upstream.ok || !upstream.body) {
    return NextResponse.json(
      { error: 'PDF oficial indisponível no momento' }, { status: 502 });
  }
  return new Response(upstream.body, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition':
        `attachment; filename="${regulationFileName(raw)}"`,
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
