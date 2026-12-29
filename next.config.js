/** @type {import('next').NextConfig} */

// Cabeçalhos de segurança (0018). CSP sem nonce, declarado: nonce via
// middleware forçaria renderização dinâmica em todas as rotas (perde o
// estático) e o Next injeta scripts inline próprios (payload RSC), que
// hash do script de tema/SW (app/layout.tsx) não cobre — por isso
// script-src mantém 'unsafe-inline' (e 'unsafe-eval' só em dev, para o
// HMR; 'wasm-unsafe-eval' é do decoder meshopt do viewer CAD). O resto
// é fechado: frame-ancestors 'none', object-src 'none', base-uri e
// form-action 'self'. frame-src libera só a rota do próprio site
// (emenda conhecida do regulamento) e URL assinada do bucket privado
// no Supabase, nunca incorporação do Google; connect-src libera Supabase (REST/Auth/
// Storage/Realtime) e blob: (GLB local do viewer CAD); script-src
// libera cdn.jsdelivr.net só para o loader WASM do MediaPipe da foto
// de perfil (versão fixada em lib/background-removal.ts): sem isso o
// navegador bloqueia o script do modelo em produção e a remoção de
// fundo cai sempre no algoritmo clássico. img-src https:
// porque photo_url de membro pode ser URL externa colada pela equipe.
const isProd = process.env.NODE_ENV === 'production';
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://cdn.jsdelivr.net${isProd ? '' : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' blob: https://*.supabase.co wss://*.supabase.co https://cdn.jsdelivr.net https://storage.googleapis.com",
  "media-src 'self' blob: https://*.supabase.co",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "frame-src 'self' https://*.supabase.co",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  ...(isProd ? ['upgrade-insecure-requests'] : []),
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  // HSTS só em produção (dev local é http; max-age em localhost grudaria).
  ...(isProd
    ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }]
    : []),
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
  },
];

const nextConfig = {
  images: { remotePatterns: [{ hostname: '**.supabase.co', protocol: 'https' }] },
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
  // Otimização de GLB no navegador (@gltf-transform, lib/cad-optimize.ts):
  // o pacote traz NodeIO com node:fs/node:path, que nunca roda no cliente
  // (usamos WebIO). Fallback vazio só no bundle do navegador.
  webpack: (config, { isServer, webpack }) => {
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        path: false,
      };
      config.plugins.push(
        new webpack.NormalModuleReplacementPlugin(/^node:/, (resource) => {
          resource.request = resource.request.replace(/^node:/, '');
        }),
      );
    }
    return config;
  },
  // R1 (2026-12-23): 15 hubs viraram 12 (Calendário -> aba do Início,
  // Compras -> aba do Financeiro, Oficina+Ferramentas+Estoque -> hub
  // Oficina e estoque) e as prévias superadas do Em breve saíram. Toda
  // rota antiga redireciona (307) para o hub+aba exata — nenhum link
  // antigo morre, e /futuro/* das prévias removidas cai no módulo real
  // mais próximo do assunto. Esta lista espelha LEGACY_REDIRECTS em
  // lib/nav.ts (fonte única; next.config não importa TypeScript) e
  // scripts/test-nav.mjs confere o espelho. As bases que continuam hub
  // não estão aqui: a base abre a aba padrão ou a primeira permitida.
  async redirects() {
    return [
      { source: '/documentos-assinaturas', destination: '/documentos-e-assinaturas?aba=para-assinar', permanent: false },
      { source: '/dashboard', destination: '/inicio?aba=dashboard', permanent: false },
      { source: '/minhas-atividades', destination: '/inicio?aba=minhas-atividades', permanent: false },
      { source: '/calendario', destination: '/inicio?aba=calendario', permanent: false },
      { source: '/comunicados', destination: '/inicio?aba=comunicados', permanent: false },
      { source: '/lembretes', destination: '/inicio?aba=lembretes', permanent: false },
      { source: '/modelo-cad', destination: '/engenharia?aba=modelo-cad', permanent: false },
      { source: '/testes', destination: '/engenharia?aba=testes', permanent: false },
      { source: '/conhecimento', destination: '/engenharia?aba=conhecimento', permanent: false },
      { source: '/mapa-dependencias', destination: '/projetos?aba=mapa-dependencias', permanent: false },
      { source: '/engenharia', has: [{ type: 'query', key: 'aba', value: 'mapa-dependencias' }], destination: '/projetos?aba=mapa-dependencias', permanent: false },
      { source: '/oficina', has: [{ type: 'query', key: 'aba', value: 'ferramentas' }], destination: '/oficina-e-estoque?aba=oficina', permanent: false },
      { source: '/oficina', destination: '/oficina-e-estoque?aba=oficina', permanent: false },
      { source: '/ferramentas', destination: '/oficina-e-estoque?aba=oficina', permanent: false },
      { source: '/estoque', destination: '/oficina-e-estoque?aba=estoque', permanent: false },
      { source: '/compras', destination: '/financeiro?aba=compras', permanent: false },
      { source: '/membros', destination: '/equipe?aba=membros', permanent: false },
      { source: '/pilotos', destination: '/equipe?aba=pilotos', permanent: false },
      { source: '/processos-seletivos', destination: '/equipe?aba=processos-seletivos', permanent: false },
      { source: '/relatorios', destination: '/administracao?aba=relatorios', permanent: false },
      { source: '/configuracoes', destination: '/administracao?aba=configuracoes', permanent: false },
      { source: '/futuro/calango-ai', destination: '/cali?aba=conversa', permanent: false },
      { source: '/futuro/telemetria', destination: '/engenharia?aba=testes', permanent: false },
      { source: '/futuro/conformidade', destination: '/projetos?aba=mapa-dependencias', permanent: false },
      { source: '/futuro/passaporte', destination: '/equipe?aba=membros', permanent: false },
      { source: '/futuro/garagem-virtual', destination: '/engenharia?aba=modelo-cad', permanent: false },
      { source: '/administracao', has: [{ type: 'query', key: 'aba', value: 'em-breve' }, { type: 'query', key: 'modulo', value: 'telemetria' }], destination: '/engenharia?aba=testes', permanent: false },
      { source: '/administracao', has: [{ type: 'query', key: 'aba', value: 'em-breve' }, { type: 'query', key: 'modulo', value: 'conformidade' }], destination: '/projetos?aba=mapa-dependencias', permanent: false },
      { source: '/administracao', has: [{ type: 'query', key: 'aba', value: 'em-breve' }, { type: 'query', key: 'modulo', value: 'passaporte' }], destination: '/equipe?aba=membros', permanent: false },
      { source: '/administracao', has: [{ type: 'query', key: 'aba', value: 'em-breve' }], destination: '/administracao?aba=configuracoes', permanent: false },
    ];
  },
};
module.exports = nextConfig;
