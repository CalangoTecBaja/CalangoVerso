// PWA — fonte do service worker e regra do aviso de versão nova
// (Fase 10).
//
// Segurança inegociável (mantida da versão anterior): o service worker
// NÃO cacheia rota autenticada, API nem dado da equipe. Só os ativos
// públicos fixos abaixo (manifest/ícones/logo) entram em cache; todo o
// resto vai à rede, sem cache — dado interno nunca fica gravado no
// aparelho pelo SW.
//
// Versão: o script é servido por app/sw.js/route.ts com a versão do
// deploy embutida (commit/deployment da Vercel). Cada deploy muda os
// bytes do /sw.js, o navegador instala o novo SW em "waiting" e a
// interface oferece recarregar (components/pwa-update.tsx). Nada
// recarrega sozinho: a troca só acontece quando a pessoa confirma —
// formulário aberto não é interrompido. Sem versão de deploy (local),
// a versão é fixa e nenhum aviso aparece.

export const PWA_STATIC_ASSETS: readonly string[] = [
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
  '/logo-calangotec-baja.png',
];

/** Versão segura para embutir no script (sem aspas/quebra de linha). */
export function sanitizeSwVersion(raw: string | null | undefined): string {
  const clean = (raw ?? '').replace(/[^A-Za-z0-9._-]/g, '').slice(0, 64);
  return clean || 'local';
}

export function serviceWorkerSource(version: string): string {
  const v = sanitizeSwVersion(version);
  return `// Service worker do Calangoverso — versão ${v}.
// Por segurança, NÃO cacheia rotas autenticadas, API nem dados da equipe:
// só mantém manifest/ícones/logo disponíveis e deixa o resto ir à rede.
const STATIC_CACHE = 'calangoverso-static-${v}';
const STATIC_ASSETS = ${JSON.stringify(PWA_STATIC_ASSETS)};

self.addEventListener('install', (event) => {
  // Sem skipWaiting: a versão nova espera a pessoa confirmar na
  // interface (aviso de versão nova) — nada troca no meio de um uso.
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(STATIC_ASSETS)),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== STATIC_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;
  if (!STATIC_ASSETS.includes(url.pathname)) return; // rede, sem cache
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request)),
  );
});
`;
}

/**
 * O aviso de versão nova só aparece quando há um SW novo esperando E
 * já existe um SW controlando a página (primeira instalação não é
 * "versão nova"). Dispensado nesta sessão, não volta a incomodar.
 */
export function shouldOfferUpdate(input: {
  hasWaitingWorker: boolean;
  hasController: boolean;
  dismissed: boolean;
}): boolean {
  return input.hasWaitingWorker && input.hasController && !input.dismissed;
}
