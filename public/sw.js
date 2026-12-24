// Service worker mínimo do Calangoverso.
// Por segurança, NÃO cacheia rotas autenticadas, API nem dados da equipe:
// só mantém os ícones/manifest disponíveis e deixa o resto ir à rede.
const STATIC_CACHE = 'calangoverso-static-v1';
const STATIC_ASSETS = [
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
  '/logo-calangotec-baja.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(STATIC_ASSETS)).then(() => self.skipWaiting()),
  );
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
  if (!STATIC_ASSETS.includes(url.pathname)) return; // rede, sem cache
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request)),
  );
});
