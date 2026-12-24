/** @type {import('next').NextConfig} */
const nextConfig = {
  images: { remotePatterns: [{ hostname: '**.supabase.co', protocol: 'https' }] },
  reactStrictMode: true,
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
      { source: '/dashboard', destination: '/inicio?aba=dashboard', permanent: false },
      { source: '/minhas-atividades', destination: '/inicio?aba=minhas-atividades', permanent: false },
      { source: '/calendario', destination: '/inicio?aba=calendario', permanent: false },
      { source: '/comunicados', destination: '/inicio?aba=comunicados', permanent: false },
      { source: '/lembretes', destination: '/inicio?aba=lembretes', permanent: false },
      { source: '/modelo-cad', destination: '/engenharia?aba=modelo-cad', permanent: false },
      { source: '/testes', destination: '/engenharia?aba=testes', permanent: false },
      { source: '/conhecimento', destination: '/engenharia?aba=conhecimento', permanent: false },
      { source: '/mapa-dependencias', destination: '/engenharia?aba=mapa-dependencias', permanent: false },
      { source: '/oficina', has: [{ type: 'query', key: 'aba', value: 'ferramentas' }], destination: '/oficina-e-estoque?aba=ferramentas', permanent: false },
      { source: '/oficina', destination: '/oficina-e-estoque?aba=oficina', permanent: false },
      { source: '/ferramentas', destination: '/oficina-e-estoque?aba=ferramentas', permanent: false },
      { source: '/estoque', destination: '/oficina-e-estoque?aba=estoque', permanent: false },
      { source: '/compras', destination: '/financeiro?aba=compras', permanent: false },
      { source: '/patrocinios', destination: '/financeiro?aba=patrocinios', permanent: false },
      { source: '/membros', destination: '/equipe?aba=membros', permanent: false },
      { source: '/pilotos', destination: '/equipe?aba=pilotos', permanent: false },
      { source: '/processos-seletivos', destination: '/equipe?aba=processos-seletivos', permanent: false },
      { source: '/relatorios', destination: '/administracao?aba=relatorios', permanent: false },
      { source: '/configuracoes', destination: '/administracao?aba=configuracoes', permanent: false },
      { source: '/futuro/calango-ai', destination: '/cali?aba=conversa', permanent: false },
      { source: '/futuro/telemetria', destination: '/engenharia?aba=testes', permanent: false },
      { source: '/futuro/conformidade', destination: '/engenharia?aba=mapa-dependencias', permanent: false },
      { source: '/futuro/passaporte', destination: '/equipe?aba=membros', permanent: false },
      { source: '/futuro/garagem-virtual', destination: '/engenharia?aba=modelo-cad', permanent: false },
      { source: '/administracao', has: [{ type: 'query', key: 'aba', value: 'em-breve' }, { type: 'query', key: 'modulo', value: 'telemetria' }], destination: '/engenharia?aba=testes', permanent: false },
      { source: '/administracao', has: [{ type: 'query', key: 'aba', value: 'em-breve' }, { type: 'query', key: 'modulo', value: 'conformidade' }], destination: '/engenharia?aba=mapa-dependencias', permanent: false },
      { source: '/administracao', has: [{ type: 'query', key: 'aba', value: 'em-breve' }, { type: 'query', key: 'modulo', value: 'passaporte' }], destination: '/equipe?aba=membros', permanent: false },
      { source: '/administracao', has: [{ type: 'query', key: 'aba', value: 'em-breve' }], destination: '/administracao?aba=configuracoes', permanent: false },
    ];
  },
};
module.exports = nextConfig;
