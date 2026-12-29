// Emenda oficial conhecida do regulamento, servida pelo próprio site.
//
// Só o PDF oficial conhecido é buscado, sem URL arbitrária: a aba nunca
// incorpora Google Drive nem host externo. Leitura entrega inline e
// download entrega como anexo, os dois a partir desta rota. Quando a
// equipe hospeda o PDF da emenda vigente no bucket privado, a aba lê
// dele por URL assinada e esta rota vira só a versão conhecida.

import { REGULATION_KNOWN, regulationFileName } from '@/lib/regulamento';

export async function GET(request: Request) {
  const inline = new URL(request.url).searchParams.get('modo') === 'leitura';
  let upstream: Response;
  try {
    upstream = await fetch(REGULATION_KNOWN.url, { redirect: 'follow', signal: AbortSignal.timeout(15_000) });
  } catch {
    return Response.json({ error: 'PDF oficial conhecido indisponível no momento' }, { status: 502 });
  }
  if (!upstream.ok || !upstream.body || !upstream.headers.get('content-type')?.toLowerCase().includes('application/pdf')) {
    return Response.json(
      { error: 'PDF oficial conhecido indisponível no momento' },
      { status: 502 });
  }
  return new Response(upstream.body, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; `
        + `filename="${regulationFileName(REGULATION_KNOWN.version)}"`,
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
