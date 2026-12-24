// Service worker servido com a versão do deploy embutida (Fase 10).
// Cada deploy muda os bytes de /sw.js -> o navegador instala o SW novo
// em "waiting" -> components/pwa-update.tsx oferece recarregar. Sem
// versão de deploy (dev/local) a versão é fixa e nada é oferecido.
// O conteúdo e a regra de cache (só manifest/ícones/logo; rota
// autenticada/API/dado nunca em cache) vivem em lib/pwa.ts.

import { sanitizeSwVersion, serviceWorkerSource } from '@/lib/pwa';

export const dynamic = 'force-dynamic';

export function GET() {
  const version = sanitizeSwVersion(
    process.env.VERCEL_GIT_COMMIT_SHA
      ?? process.env.VERCEL_DEPLOYMENT_ID
      ?? process.env.NEXT_PUBLIC_APP_VERSION,
  );
  return new Response(serviceWorkerSource(version), {
    headers: {
      'content-type': 'application/javascript; charset=utf-8',
      // O navegador precisa ver a versão nova a cada checagem.
      'cache-control': 'no-cache, no-store, must-revalidate',
      'service-worker-allowed': '/',
    },
  });
}
